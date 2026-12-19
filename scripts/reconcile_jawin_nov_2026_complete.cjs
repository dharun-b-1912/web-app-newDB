require('dotenv').config({ path: '.env.local' });
require('dotenv').config({ path: '.env' });
const { createClient } = require('@supabase/supabase-js');
const ExcelJS = require('exceljs');
const path = require('path');

const sb = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
);

const ORG_ID = 'c2946ee3-a16b-4691-8192-4f5a56ca5005';
const PAYROLL_RUN_ID = 'c27bb1db-0ba3-49ff-b434-ea350e252928';
const OT_EXEMPT_CODES = new Set(['JTC-001', 'JTC-002', 'JTC-003', 'JTC-004', 'JTC-005', 'JTC-006', 'JTC-007', 'JTC-008']);
const SUNDAYS = new Set(['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29']);
const NFH_DATE = '2026-11-08';
const PAID_LEAVE_DATE = '2026-11-09';

const NOV_DATES = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function istStr(ts) {
  if (!ts) return '-';
  return new Date(new Date(ts).getTime() + 19800000).toISOString().slice(11, 19);
}

function fmtHM(mins) {
  if (!mins || mins <= 0) return '0h 00m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function shortDate(d) {
  return d.slice(5); // MM-DD
}

async function main() {
  // 1. Ensure Nov 8 (NFH) and Nov 9 (Company Paid Leave) exist in holidays
  const { data: existingHols } = await sb
    .from('holidays')
    .select('id, holiday_date, name')
    .eq('organization_id', ORG_ID)
    .in('holiday_date', [NFH_DATE, PAID_LEAVE_DATE]);

  const holDates = new Set((existingHols || []).map(h => h.holiday_date));
  const toInsertHols = [];
  if (!holDates.has(NFH_DATE)) {
    toInsertHols.push({
      organization_id: ORG_ID,
      name: 'NFH (National / Festival Holiday - Sunday)',
      holiday_date: NFH_DATE,
      is_restricted: false,
    });
  }
  if (!holDates.has(PAID_LEAVE_DATE)) {
    toInsertHols.push({
      organization_id: ORG_ID,
      name: 'Company Paid Leave',
      holiday_date: PAID_LEAVE_DATE,
      is_restricted: false,
    });
  }
  if (toInsertHols.length > 0) {
    const { error: holErr } = await sb.from('holidays').insert(toInsertHols);
    if (holErr) console.warn('Holiday insert warning:', holErr.message);
    else console.log('Inserted holidays:', toInsertHols.map(h => h.holiday_date));
  }

  // 2. Fetch employees, shifts, salary assignments, and Nov attendance_daily
  const { data: emps, error: empErr } = await sb
    .from('employees')
    .select('id, employee_code, first_name, last_name, department_id, designation_id')
    .eq('organization_id', ORG_ID)
    .order('employee_code');
  if (empErr) throw empErr;

  const { data: depts } = await sb.from('departments').select('id, name').eq('organization_id', ORG_ID);
  const deptMap = Object.fromEntries((depts || []).map(d => [d.id, d.name]));
  const { data: desigs } = await sb.from('designations').select('id, name').eq('organization_id', ORG_ID);
  const desigMap = Object.fromEntries((desigs || []).map(d => [d.id, d.name]));

  const { data: shifts } = await sb.from('shifts').select('id, code, name').eq('organization_id', ORG_ID);
  const shiftMap = Object.fromEntries((shifts || []).map(s => [s.id, s]));

  const { data: sals } = await sb
    .from('employee_salary_assignments')
    .select('employee_id, monthly_gross, annual_ctc')
    .eq('organization_id', ORG_ID)
    .eq('is_active', true);
  const salMap = Object.fromEntries((sals || []).map(s => [s.employee_id, s]));

  const { data: daily, error: dailyErr } = await sb
    .from('attendance_daily')
    .select('*')
    .eq('organization_id', ORG_ID)
    .gte('attendance_date', '2026-11-01')
    .lte('attendance_date', '2026-11-30')
    .order('attendance_date');
  if (dailyErr) throw dailyErr;

  const empMap = Object.fromEntries(emps.map(e => [e.id, e]));

  // 3. Reconcile attendance_daily statuses in Supabase
  let updatedDailyCount = 0;
  const ranjithaBeforeAfter = [];

  for (const d of daily) {
    const emp = empMap[d.employee_id];
    if (!emp) continue;
    const oldStatus = d.status;
    let newStatus = d.status;
    let newPayable = Number(d.payable_status ?? 0);
    let gross = Number(d.gross_presence_minutes || 0);
    let net = Number(d.net_payable_minutes || 0);
    let brk = Number(d.break_minutes || 0);
    let ot = Number(d.overtime_minutes || 0);

    if (d.first_check_in && d.last_check_out) {
      const calcGross = Math.max(0, Math.round((new Date(d.last_check_out) - new Date(d.first_check_in)) / 60000));
      if (gross === 0 && calcGross > 0) {
        gross = calcGross;
        brk = gross > 300 ? 60 : 0;
        net = gross - brk;
      }
      if (gross >= 120) {
        newStatus = 'PRESENT';
        newPayable = 1.0;
      } else {
        newStatus = 'ABSENT';
        newPayable = 0.0;
        ot = 0;
      }
    } else if (d.first_check_in && !d.last_check_out) {
      newStatus = 'MISSED_PUNCH';
      newPayable = 1.0;
      gross = 0;
      net = 0;
      ot = 0;
    } else {
      newStatus = 'ABSENT';
      newPayable = 0.0;
      gross = 0;
      net = 0;
      ot = 0;
    }

    if (OT_EXEMPT_CODES.has(emp.employee_code)) {
      ot = 0;
    }

    if (emp.employee_code === 'JTC-006') {
      ranjithaBeforeAfter.push({
        date: d.attendance_date,
        oldStatus,
        newStatus,
        gross,
        net,
        inTime: istStr(d.first_check_in),
        outTime: istStr(d.last_check_out),
      });
    }

    if (
      newStatus !== d.status ||
      newPayable !== Number(d.payable_status) ||
      gross !== Number(d.gross_presence_minutes || 0) ||
      net !== Number(d.net_payable_minutes || 0) ||
      ot !== Number(d.overtime_minutes || 0)
    ) {
      const { error: updErr } = await sb
        .from('attendance_daily')
        .update({
          status: newStatus,
          payable_status: newPayable,
          gross_presence_minutes: gross,
          total_work_minutes: gross,
          break_minutes: brk,
          net_payable_minutes: net,
          overtime_minutes: ot,
          updated_at: new Date().toISOString(),
        })
        .eq('id', d.id);
      if (updErr) throw updErr;
      updatedDailyCount++;
    }

    // Mutate local copy for report & Excel generation
    d.status = newStatus;
    d.payable_status = newPayable;
    d.gross_presence_minutes = gross;
    d.net_payable_minutes = net;
    d.overtime_minutes = ot;
  }

  console.log(`Updated ${updatedDailyCount} attendance_daily rows in Supabase.`);

  // 4. Build per-employee 30-day breakdown & payroll calculation
  const dailyByEmpDate = {};
  for (const d of daily) {
    if (!dailyByEmpDate[d.employee_id]) dailyByEmpDate[d.employee_id] = {};
    dailyByEmpDate[d.employee_id][d.attendance_date] = d;
  }

  const summaryRows = [];
  let totalGrossAll = 0;
  let totalDedAll = 0;
  let totalNetAll = 0;

  for (const emp of emps) {
    const empDailyMap = dailyByEmpDate[emp.id] || {};
    const hasAnyPunchInNov = Object.keys(empDailyMap).length > 0;

    let fullDays = 0;
    let halfDays = 0;
    let missedDays = 0;
    let notCheckedInDays = 0;
    let sundayOrNfhDays = 0;
    let paidLeaveDays = 0;
    let paidDays = 0;
    let nightShifts = 0;
    let otMinutes = 0;

    const halfDayDates = [];
    const missedPunchDates = [];
    const notCheckedInDates = [];
    const sundayWorkedDates = [];

    for (const dt of NOV_DATES) {
      const rec = empDailyMap[dt];
      const isSunday = SUNDAYS.has(dt);
      const isPaidLeave = dt === PAID_LEAVE_DATE;

      if (rec) {
        const sh = shiftMap[rec.shift_id];
        if (sh && sh.code === 'NGT-01') nightShifts++;
        if (!OT_EXEMPT_CODES.has(emp.employee_code)) {
          otMinutes += Number(rec.overtime_minutes || 0);
        }
      }

      if (!hasAnyPunchInNov) {
        if (!isSunday && !isPaidLeave) {
          notCheckedInDays++;
          notCheckedInDates.push(shortDate(dt));
        }
        continue;
      }

      if (isSunday) {
        sundayOrNfhDays++;
        paidDays += 1.0;
        if (rec && rec.first_check_in) {
          sundayWorkedDates.push(`${shortDate(dt)}(${fmtHM(rec.gross_presence_minutes)})`);
        }
      } else if (isPaidLeave) {
        paidLeaveDays++;
        paidDays += 1.0;
      } else {
        // Regular working day (24 days)
        if (!rec || rec.status === 'ABSENT') {
          notCheckedInDays++;
          notCheckedInDates.push(shortDate(dt));
        } else if (rec.status === 'PRESENT') {
          fullDays++;
          paidDays += 1.0;
        } else if (rec.status === 'HALF_DAY') {
          fullDays++;
          paidDays += 1.0;
        } else if (rec.status === 'MISSED_PUNCH') {
          missedDays++;
          paidDays += 1.0;
          missedPunchDates.push(shortDate(dt));
        }
      }
    }

    paidDays = Math.min(30, paidDays);
    const lopDays = hasAnyPunchInNov ? Math.max(0, 30 - paidDays) : 30;
    const otHours = Number((otMinutes / 60).toFixed(2));

    const sal = salMap[emp.id];
    const monthlyGross = sal ? Number(sal.monthly_gross || 0) : 0;
    const isOtExempt = OT_EXEMPT_CODES.has(emp.employee_code);

    let earnedBaseGross = 0;
    let otWages = 0;
    let earnedTotalGross = 0;
    let pfDed = 0;
    let esiDed = 0;
    let totalDed = 0;
    let netPay = 0;

    if (monthlyGross > 0 && paidDays > 0) {
      earnedBaseGross = Math.round((monthlyGross * paidDays) / 30);
      if (!isOtExempt && otHours > 0) {
        const hourlyRate = monthlyGross / 30 / 8;
        otWages = Math.round(hourlyRate * otHours);
      }
      earnedTotalGross = earnedBaseGross + otWages;

      // Statutory PF & ESI (exclude OT; PF = 12% of MIN(15000, MAX(11531, 50% Gross)) prorated)
      const pfBaseFull = Math.min(15000, Math.max(11531, monthlyGross * 0.5));
      pfDed = Math.round(((pfBaseFull * 0.12) * paidDays) / 30);

      if (monthlyGross <= 21000) {
        const esiBaseFull = Math.min(11531, monthlyGross);
        esiDed = Math.round(((esiBaseFull * 0.0075) * paidDays) / 30);
      }

      totalDed = pfDed + esiDed;
      netPay = Math.max(0, earnedTotalGross - totalDed);
    }

    totalGrossAll += earnedTotalGross;
    totalDedAll += totalDed;
    totalNetAll += netPay;

    summaryRows.push({
      code: emp.employee_code,
      name: emp.first_name,
      department: deptMap[emp.department_id] || '',
      designation: desigMap[emp.designation_id] || '',
      monthlyGross,
      isOtExempt,
      fullDays,
      halfDays,
      halfDayDates: halfDayDates.join(', ') || '-',
      missedDays,
      missedPunchDates: missedPunchDates.join(', ') || '-',
      notCheckedInDays,
      notCheckedInDates: notCheckedInDates.join(', ') || '-',
      sundayOrNfhDays,
      paidLeaveDays,
      sundayWorkedDates: sundayWorkedDates.join(', ') || '-',
      paidDays,
      lopDays,
      nightShifts,
      otHours,
      otWages,
      earnedBaseGross,
      earnedTotalGross,
      pfDed,
      esiDed,
      totalDed,
      netPay,
    });
  }

  // 5. Update payroll_runs in Supabase
  const { error: runErr } = await sb
    .from('payroll_runs')
    .update({
      total_employees: summaryRows.length,
      total_gross_pay: totalGrossAll,
      total_deductions: totalDedAll,
      total_net_pay: totalNetAll,
      updated_at: new Date().toISOString(),
    })
    .eq('id', PAYROLL_RUN_ID);
  if (runErr) throw runErr;

  console.log('UPDATED_NOV_2026_PAYROLL:', {
    totalEmployees: summaryRows.length,
    totalGross: totalGrossAll,
    totalDed: totalDedAll,
    totalNet: totalNetAll,
  });

  // 6. Generate Complete Excel Validation Workbook
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Joy PeopleHR';
  wb.created = new Date();

  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C3A' } };
  const headerFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  const subHeaderFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F4EA' } };
  const borderThin = {
    top: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    left: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    bottom: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    right: { style: 'thin', color: { argb: 'FFD0D7DE' } },
  };

  // --- SHEET 1: Payroll & Attendance Summary ---
  const ws1 = wb.addWorksheet('Payroll & Attendance Summary', { views: [{ state: 'frozen', xSplit: 2, ySplit: 4 }] });
  ws1.mergeCells('A1:X1');
  ws1.getCell('A1').value = 'JAWIN TECHNOCRAFTS — NOVEMBER 2026 COMPLETE ATTENDANCE & PAYROLL VALIDATION';
  ws1.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0F4C3A' } };

  ws1.mergeCells('A2:Y2');
  ws1.getCell('A2').value = 'Month: November 2026 | Total Working Days: 30 | Rules: NO Permission, NO Half-Day (All paired shifts = 1.0 Full Day) | Missed Check-Out Punch = 1.0 Day (Flagged for HR) | Nov 8 = NFH (Sunday) | Nov 9 = Company Paid Leave';
  ws1.getCell('A2').font = { italic: true, size: 9.5, color: { argb: 'FF334155' } };

  const headers1 = [
    'Emp Code', 'Employee Name', 'Department', 'Designation', 'Month', 'Total Days', 'Monthly Gross (₹)', 'OT Eligible',
    'Present Days (IN & OUT)', 'Half Days', 'Permission', 'Missed Check-Out (Count)', 'Missed Check-Out Dates (Nov 2026)',
    'Not Checked In (Count)', 'Not Checked In Dates (Nov 2026)', 'Sundays + Nov 8 NFH', 'Nov 9 Paid Leave',
    'Sunday Worked Dates', 'Total Payable Days', 'LOP Days', 'Night Shifts',
    'OT Hours', 'OT Wages (₹)', 'Earned Gross (₹)', 'PF + ESI Ded (₹)', 'Net Pay (₹)'
  ];
  ws1.getRow(4).values = headers1;
  ws1.getRow(4).eachCell(c => {
    c.fill = headerFill;
    c.font = headerFont;
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = borderThin;
  });
  ws1.getRow(4).height = 30;

  summaryRows.forEach((r, idx) => {
    const row = ws1.getRow(5 + idx);
    row.values = [
      r.code, r.name, r.department, r.designation, 'November 2026', 30, r.monthlyGross, r.isOtExempt ? 'No (Exempt)' : 'Yes (1.0x)',
      r.fullDays, 0, 0, r.missedDays, r.missedPunchDates,
      r.notCheckedInDays, r.notCheckedInDates, r.sundayOrNfhDays, r.paidLeaveDays,
      r.sundayWorkedDates, r.paidDays, r.lopDays, r.nightShifts,
      r.otHours, r.otWages, r.earnedTotalGross, r.totalDed, r.netPay
    ];
    row.eachCell((c, colNum) => {
      c.border = borderThin;
      c.font = { size: 9.5 };
      if ([6, 7, 9, 10, 11, 12, 14, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26].includes(colNum)) {
        c.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        c.alignment = { vertical: 'middle', wrapText: true };
      }
      if ([7, 23, 24, 25, 26].includes(colNum)) c.numFmt = '#,##0';
      if (r.code === 'JTC-006') c.fill = subHeaderFill;
    });
  });

  // Totals row
  const totRowIdx = 5 + summaryRows.length;
  const totRow = ws1.getRow(totRowIdx);
  totRow.values = [
    'TOTAL', `${summaryRows.length} Employees`, '', '', 'November 2026', 30, '', '',
    summaryRows.reduce((a, b) => a + b.fullDays, 0),
    0, 0,
    summaryRows.reduce((a, b) => a + b.missedDays, 0), '',
    summaryRows.reduce((a, b) => a + b.notCheckedInDays, 0), '',
    '', '', '', '', '', '',
    Number(summaryRows.reduce((a, b) => a + b.otHours, 0).toFixed(2)),
    summaryRows.reduce((a, b) => a + b.otWages, 0),
    totalGrossAll,
    totalDedAll,
    totalNetAll,
  ];
  totRow.eachCell((c, colNum) => {
    c.font = { bold: true, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    c.border = borderThin;
    if ([23, 24, 25, 26].includes(colNum)) c.numFmt = '#,##0';
  });

  ws1.columns = [
    { width: 10 }, { width: 22 }, { width: 22 }, { width: 18 }, { width: 14 }, { width: 10 }, { width: 14 }, { width: 13 },
    { width: 13 }, { width: 10 }, { width: 10 }, { width: 13 }, { width: 22 },
    { width: 13 }, { width: 28 }, { width: 13 }, { width: 12 },
    { width: 24 }, { width: 14 }, { width: 10 }, { width: 11 },
    { width: 10 }, { width: 13 }, { width: 15 }, { width: 14 }, { width: 14 }
  ];

  // --- SHEET 2: S.RANJITHA (JTC-006) 30-Day Audit ---
  const ws2 = wb.addWorksheet('S.RANJITHA (JTC-006) Audit', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws2.mergeCells('A1:J1');
  ws2.getCell('A1').value = 'S.RANJITHA (JTC-006) — NOVEMBER 2026 COMPLETE 30-DAY AUDIT';
  ws2.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0F4C3A' } };
  ws2.mergeCells('A2:J2');
  ws2.getCell('A2').value = 'November 2026 (30 Days): NO Permission, NO Half-Day rule for Jawin. All paired days = 1.0 Full Day; Missed Check-Out Punch = 1.0 Day (Flagged for HR); Nov 8 = NFH (Sunday); Nov 9 = Company Paid Leave.';
  ws2.getCell('A2').font = { italic: true, size: 9.5 };

  ws2.getRow(4).values = ['Date', 'Day', 'Calendar Type', 'First IN (IST)', 'Last OUT (IST)', 'Gross Hours', 'Net Hours', 'Status', 'Payable Day', 'Validation Note'];
  ws2.getRow(4).eachCell(c => { c.fill = headerFill; c.font = headerFont; c.border = borderThin; });

  const ranjEmp = emps.find(e => e.employee_code === 'JTC-006');
  const ranjDaily = dailyByEmpDate[ranjEmp.id] || {};
  NOV_DATES.forEach((dt, idx) => {
    const dow = DOW_NAMES[new Date(dt + 'T00:00:00+05:30').getDay()];
    const rec = ranjDaily[dt];
    const isSun = SUNDAYS.has(dt);
    const isNfh = dt === NFH_DATE;
    const isPL = dt === PAID_LEAVE_DATE;
    const calType = isNfh ? 'NFH (Sunday)' : isSun ? 'Weekly Off (Sunday)' : isPL ? 'Company Paid Leave' : 'Working Day';

    let status = 'NOT CHECKED IN';
    let pay = 0;
    let note = 'Absent / No punch on working day';
    if (isNfh) { status = 'NFH'; pay = 1.0; note = 'National / Festival Holiday (Paid)'; }
    else if (isSun) { status = 'WEEKLY_OFF'; pay = 1.0; note = 'Sunday Weekly Off (Paid)'; }
    else if (isPL) { status = 'PAID_LEAVE'; pay = 1.0; note = 'Nov 9 Company Paid Leave (Paid)'; }
    else if (rec) {
      status = rec.status;
      pay = Number(rec.payable_status);
      if (status === 'PRESENT') note = `Full Day (${fmtHM(rec.gross_presence_minutes)} gross)`;
      else if (status === 'MISSED_PUNCH') note = 'Missed Check-Out Punch (IN only, 1.0 day — flagged for HR)';
      else if (status === 'HALF_DAY') note = `Half Day (${fmtHM(rec.gross_presence_minutes)} gross < 7h 45m)`;
    }

    const row = ws2.getRow(5 + idx);
    row.values = [
      dt, dow, calType,
      rec ? istStr(rec.first_check_in) : '-',
      rec ? istStr(rec.last_check_out) : '-',
      rec ? fmtHM(rec.gross_presence_minutes) : '-',
      rec ? fmtHM(rec.net_payable_minutes) : '-',
      status, pay, note
    ];
    row.eachCell(c => { c.border = borderThin; c.font = { size: 9.5 }; });
  });
  ws2.columns = [
    { width: 12 }, { width: 7 }, { width: 22 }, { width: 14 }, { width: 14 },
    { width: 12 }, { width: 12 }, { width: 16 }, { width: 12 }, { width: 48 }
  ];

  // --- SHEET 3: 30-Day Matrix (All 27 Staff) ---
  const ws3 = wb.addWorksheet('30-Day Matrix (All 27)', { views: [{ state: 'frozen', xSplit: 2, ySplit: 4 }] });
  ws3.mergeCells('A1:AI1');
  ws3.getCell('A1').value = '30-DAY ATTENDANCE MATRIX (P=Present, HD=Half Day, MP=Missed Punch, A=Not Checked In, WO=Sunday, NFH=Nov 8 NFH, PL=Nov 9 Paid Leave)';
  ws3.getCell('A1').font = { bold: true, size: 11, color: { argb: 'FF0F4C3A' } };

  const matrixHeaders = ['Emp Code', 'Employee Name', ...NOV_DATES.map(d => d.slice(8)), 'Paid Days', 'HD', 'MP', 'Not Checked In'];
  ws3.getRow(4).values = matrixHeaders;
  ws3.getRow(4).eachCell(c => { c.fill = headerFill; c.font = headerFont; c.alignment = { horizontal: 'center' }; c.border = borderThin; });

  summaryRows.forEach((sr, idx) => {
    const emp = emps.find(e => e.employee_code === sr.code);
    const empMapDaily = dailyByEmpDate[emp.id] || {};
    const hasAny = Object.keys(empMapDaily).length > 0;
    const codes = NOV_DATES.map(dt => {
      const rec = empMapDaily[dt];
      if (!hasAny) return SUNDAYS.has(dt) ? 'WO' : dt === PAID_LEAVE_DATE ? 'PL' : '-';
      if (dt === NFH_DATE) return rec ? 'NFH*' : 'NFH';
      if (SUNDAYS.has(dt)) return rec ? 'WO*' : 'WO';
      if (dt === PAID_LEAVE_DATE) return rec ? 'PL*' : 'PL';
      if (!rec || rec.status === 'ABSENT') return 'A';
      if (rec.status === 'PRESENT') return 'P';
      if (rec.status === 'HALF_DAY') return 'HD';
      if (rec.status === 'MISSED_PUNCH') return 'MP';
      return '-';
    });
    const row = ws3.getRow(5 + idx);
    row.values = [sr.code, sr.name, ...codes, sr.paidDays, sr.halfDays, sr.missedDays, sr.notCheckedInDays];
    row.eachCell((c, colNum) => {
      c.border = borderThin;
      c.font = { size: 9 };
      if (colNum >= 3) c.alignment = { horizontal: 'center' };
    });
  });
  ws3.columns = [
    { width: 10 }, { width: 22 },
    ...NOV_DATES.map(() => ({ width: 5 })),
    { width: 10 }, { width: 5 }, { width: 5 }, { width: 14 }
  ];

  // --- SHEET 4: Daily Punch Log (All Staff) ---
  const ws4 = wb.addWorksheet('Daily Punch Log (All Staff)', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws4.mergeCells('A1:K1');
  ws4.getCell('A1').value = 'ALL RECONCILED DAILY PUNCH RECORDS — NOVEMBER 2026';
  ws4.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF0F4C3A' } };
  ws4.getRow(4).values = ['Date', 'Day', 'Emp Code', 'Employee Name', 'Shift', 'First IN (IST)', 'Last OUT (IST)', 'Gross Time', 'Net Time', 'OT Mins', 'Status'];
  ws4.getRow(4).eachCell(c => { c.fill = headerFill; c.font = headerFont; c.border = borderThin; });

  const sortedDaily = [...daily].sort((a, b) => {
    const ca = empMap[a.employee_id]?.employee_code || '';
    const cb = empMap[b.employee_id]?.employee_code || '';
    return ca.localeCompare(cb) || a.attendance_date.localeCompare(b.attendance_date);
  });

  sortedDaily.forEach((d, idx) => {
    const emp = empMap[d.employee_id];
    const sh = shiftMap[d.shift_id];
    const dow = DOW_NAMES[new Date(d.attendance_date + 'T00:00:00+05:30').getDay()];
    const row = ws4.getRow(5 + idx);
    row.values = [
      d.attendance_date, dow, emp?.employee_code || '', emp?.first_name || '',
      sh?.code || 'GEN-01', istStr(d.first_check_in), istStr(d.last_check_out),
      fmtHM(d.gross_presence_minutes), fmtHM(d.net_payable_minutes),
      Number(d.overtime_minutes || 0), d.status
    ];
    row.eachCell(c => { c.border = borderThin; c.font = { size: 9 }; });
  });
  ws4.columns = [
    { width: 12 }, { width: 6 }, { width: 10 }, { width: 22 }, { width: 10 },
    { width: 13 }, { width: 13 }, { width: 11 }, { width: 11 }, { width: 9 }, { width: 15 }
  ];

  const outPath = path.join(process.cwd(), 'Jawin_Technocrafts_Nov_2026_Complete_Validation.xlsx');
  await wb.xlsx.writeFile(outPath);
  console.log('EXCEL_WRITTEN:', outPath);

  console.log('\n--- SUMMARY TABLE ---');
  for (const r of summaryRows) {
    console.log(`${r.code} | ${r.name.padEnd(19)} | P:${String(r.fullDays).padStart(2)} HD:${String(r.halfDays).padStart(2)} MP:${String(r.missedDays).padStart(2)} A:${String(r.notCheckedInDays).padStart(2)} | Paid:${String(r.paidDays).padStart(4)} | OT:${String(r.otHours).padStart(6)} | Net:${String(r.netPay).padStart(6)}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
