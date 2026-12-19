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
const OT_EXEMPT_CODES = new Set(['JTC-001', 'JTC-002', 'JTC-003', 'JTC-004', 'JTC-005', 'JTC-006', 'JTC-007', 'JTC-008']);
const SUNDAYS = new Set(['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29']);
const NFH_DATE = '2026-11-08';
const PAID_LEAVE_DATE = '2026-11-09';
const NOV_DATES = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function istDateObj(ts) {
  if (!ts) return null;
  return new Date(new Date(ts).getTime() + 19800000);
}

function istTimeStr(ts) {
  const d = istDateObj(ts);
  return d ? d.toISOString().slice(11, 19) : '-';
}

function fmtHM(mins) {
  if (!mins || mins <= 0) return '-';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function computeLateAndEarly(dateStr, shiftCode, inTs, outTs) {
  if (!inTs) return { lateMins: 0, earlyMins: 0 };
  const isNight = shiftCode === 'NGT-01';
  const shiftStartIso = isNight ? `${dateStr}T21:00:00+05:30` : `${dateStr}T09:00:00+05:30`;
  const graceEndMs = new Date(shiftStartIso).getTime() + 15 * 60000;
  const inMs = new Date(inTs).getTime();
  const lateMins = inMs > graceEndMs ? Math.round((inMs - new Date(shiftStartIso).getTime()) / 60000) : 0;

  let earlyMins = 0;
  if (outTs) {
    let shiftEndMs;
    if (isNight) {
      const nextDay = new Date(new Date(`${dateStr}T00:00:00+05:30`).getTime() + 86400000)
        .toISOString()
        .slice(0, 10);
      shiftEndMs = new Date(`${nextDay}T06:00:00+05:30`).getTime();
    } else {
      shiftEndMs = new Date(`${dateStr}T18:00:00+05:30`).getTime();
    }
    const outMs = new Date(outTs).getTime();
    if (outMs < shiftEndMs) {
      earlyMins = Math.round((shiftEndMs - outMs) / 60000);
    }
  }
  return { lateMins, earlyMins };
}

async function main() {
  const { data: emps, error: empErr } = await sb
    .from('employees')
    .select('id, employee_code, first_name, department_id, designation_id')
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
    .select('employee_id, monthly_gross')
    .eq('organization_id', ORG_ID)
    .eq('is_active', true);
  const salMap = Object.fromEntries((sals || []).map(s => [s.employee_id, Number(s.monthly_gross || 0)]));

  const { data: daily, error: dailyErr } = await sb
    .from('attendance_daily')
    .select('*')
    .eq('organization_id', ORG_ID)
    .gte('attendance_date', '2026-11-01')
    .lte('attendance_date', '2026-11-30')
    .order('attendance_date');
  if (dailyErr) throw dailyErr;

  const dailyByEmpDate = {};
  for (const d of daily) {
    if (!dailyByEmpDate[d.employee_id]) dailyByEmpDate[d.employee_id] = {};
    dailyByEmpDate[d.employee_id][d.attendance_date] = d;
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Joy PeopleHR';
  wb.created = new Date();

  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C3A' } };
  const headerFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  const borderThin = {
    top: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    left: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    bottom: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    right: { style: 'thin', color: { argb: 'FFD0D7DE' } },
  };
  const fillMissed = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
  const fillAbsent = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
  const fillHoliday = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };

  const registerRows = [];
  const exceptionRows = [];
  const summaryRows = [];

  for (const emp of emps) {
    const empDaily = dailyByEmpDate[emp.id] || {};
    const hasAnyPunch = Object.keys(empDaily).length > 0;
    const isOtExempt = OT_EXEMPT_CODES.has(emp.employee_code);
    const dept = deptMap[emp.department_id] || '';
    const desig = desigMap[emp.designation_id] || '';
    const monthlyGross = salMap[emp.id] || 0;

    let presentCnt = 0;
    let missedCnt = 0;
    let notCheckedInCnt = 0;
    let lateCnt = 0;
    let earlyCnt = 0;
    let sundayNfhCnt = 0;
    let paidLeaveCnt = 0;
    let paidDays = 0;
    let otMinutesTotal = 0;

    const missedDates = [];
    const notCheckedInDates = [];

    for (const dt of NOV_DATES) {
      const dow = DOW_NAMES[new Date(`${dt}T00:00:00+05:30`).getDay()];
      const rec = empDaily[dt];
      const isSun = SUNDAYS.has(dt);
      const isNfh = dt === NFH_DATE;
      const isPL = dt === PAID_LEAVE_DATE;
      const calType = isNfh ? 'NFH (Sunday)' : isSun ? 'Sunday (Weekly Off)' : isPL ? 'Company Paid Leave' : 'Working Day';

      const shCode = rec && shiftMap[rec.shift_id] ? shiftMap[rec.shift_id].code : 'GEN-01';
      const inTime = rec ? istTimeStr(rec.first_check_in) : '-';
      const outTime = rec ? istTimeStr(rec.last_check_out) : '-';
      const grossMins = rec ? Number(rec.gross_presence_minutes || 0) : 0;
      const otMins = rec && !isOtExempt ? Number(rec.overtime_minutes || 0) : 0;
      const { lateMins, earlyMins } = rec ? computeLateAndEarly(dt, shCode, rec.first_check_in, rec.last_check_out) : { lateMins: 0, earlyMins: 0 };

      let status = 'NOT CHECKED IN';
      let payable = 0;
      let hrNote = '';

      if (!hasAnyPunch) {
        if (isNfh) { status = 'NFH (SUNDAY)'; payable = 0; hrNote = 'Inactive in Nov (0 punches)'; }
        else if (isSun) { status = 'WEEKLY OFF (SUNDAY)'; payable = 0; hrNote = 'Inactive in Nov (0 punches)'; }
        else if (isPL) { status = 'COMPANY PAID LEAVE'; payable = 0; hrNote = 'Inactive in Nov (0 punches)'; }
        else { status = 'NOT CHECKED IN'; payable = 0; notCheckedInCnt++; notCheckedInDates.push(dt.slice(5)); hrNote = 'No punch in Nov'; }
      } else if (isNfh) {
        status = rec && rec.first_check_in ? 'NFH (WORKED)' : 'NFH (SUNDAY)';
        payable = 1;
        sundayNfhCnt++;
        paidDays += 1;
        hrNote = rec && rec.first_check_in ? 'Worked on NFH Sunday' : 'NFH Paid Holiday';
      } else if (isSun) {
        status = rec && rec.first_check_in ? 'SUNDAY (WORKED)' : 'WEEKLY OFF (SUNDAY)';
        payable = 1;
        sundayNfhCnt++;
        paidDays += 1;
        hrNote = rec && rec.first_check_in ? 'Worked on Sunday Weekly Off' : 'Sunday Weekly Off';
      } else if (isPL) {
        status = rec && rec.first_check_in ? 'PAID LEAVE (WORKED)' : 'COMPANY PAID LEAVE';
        payable = 1;
        paidLeaveCnt++;
        paidDays += 1;
        hrNote = 'Nov 9 Company Paid Leave';
      } else if (!rec || rec.status === 'ABSENT') {
        status = 'NOT CHECKED IN';
        payable = 0;
        notCheckedInCnt++;
        notCheckedInDates.push(dt.slice(5));
        hrNote = 'Absent — Verify Leave / LOP';
      } else if (rec.status === 'MISSED_PUNCH') {
        status = 'MISSED CHECK-OUT PUNCH';
        payable = 1;
        missedCnt++;
        missedDates.push(dt.slice(5));
        hrNote = 'Single IN punch — Verify Check-Out';
      } else {
        status = 'PRESENT';
        payable = 1;
        presentCnt++;
        paidDays += 1;
        if (otMins > 0) hrNote = `OT ${fmtHM(otMins)}`;
      }

      if (lateMins > 0 && status !== 'NOT CHECKED IN') lateCnt++;
      if (earlyMins > 0 && status === 'PRESENT') earlyCnt++;
      otMinutesTotal += otMins;

      const rowObj = {
        date: dt,
        dow,
        calType,
        code: emp.employee_code,
        name: emp.first_name,
        dept,
        shift: shCode,
        inTime,
        outTime,
        grossHM: fmtHM(grossMins),
        lateHM: lateMins > 0 ? fmtHM(lateMins) : '-',
        earlyHM: earlyMins > 0 ? fmtHM(earlyMins) : '-',
        otHM: otMins > 0 ? fmtHM(otMins) : '-',
        otDec: otMins > 0 ? Number((otMins / 60).toFixed(2)) : 0,
        status,
        payable,
        hrNote,
      };
      registerRows.push(rowObj);
      if (status === 'MISSED CHECK-OUT PUNCH' || status === 'NOT CHECKED IN') {
        exceptionRows.push(rowObj);
      }
    }

    paidDays = Math.min(30, paidDays);
    const lopDays = hasAnyPunch ? Math.max(0, 30 - paidDays) : 30;
    const otHours = Number((otMinutesTotal / 60).toFixed(2));
    let otWages = 0;
    let earnedGross = 0;
    let totalDed = 0;
    let netPay = 0;
    if (monthlyGross > 0 && paidDays > 0) {
      const baseEarned = Math.round((monthlyGross * paidDays) / 30);
      if (!isOtExempt && otHours > 0) {
        otWages = Math.round((monthlyGross / 30 / 8) * otHours);
      }
      earnedGross = baseEarned + otWages;
      const pfBase = Math.min(15000, Math.max(11531, monthlyGross * 0.5));
      const pf = Math.round(((pfBase * 0.12) * paidDays) / 30);
      const esi = monthlyGross <= 21000 ? Math.round(((Math.min(11531, monthlyGross) * 0.0075) * paidDays) / 30) : 0;
      totalDed = pf + esi;
      netPay = Math.max(0, earnedGross - totalDed);
    }

    summaryRows.push({
      code: emp.employee_code,
      name: emp.first_name,
      dept,
      desig,
      totalDays: 30,
      presentCnt,
      missedCnt,
      missedDates: missedDates.join(', ') || '-',
      notCheckedInCnt,
      notCheckedInDates: notCheckedInDates.join(', ') || '-',
      lateCnt,
      earlyCnt,
      sundayNfhCnt,
      paidLeaveCnt,
      paidDays,
      lopDays,
      otHours,
      otWages,
      earnedGross,
      totalDed,
      netPay,
    });
  }

  // --- SHEET 1: HR Summary (27 Staff) ---
  const ws1 = wb.addWorksheet('HR Summary (27 Staff)', { views: [{ state: 'frozen', xSplit: 2, ySplit: 4 }] });
  ws1.mergeCells('A1:V1');
  ws1.getCell('A1').value = 'JAWIN TECHNOCRAFTS — NOVEMBER 2026 HR MANUAL VALIDATION SUMMARY (27 EMPLOYEES)';
  ws1.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0F4C3A' } };
  ws1.mergeCells('A2:V2');
  ws1.getCell('A2').value = 'Month: November 2026 (30 Days) | Half-Day: 0 | Permission: 0 | Nov 8: NFH (Sunday) | Nov 9: Company Paid Leave | Late In = >15m grace | Early Out = before shift end';
  ws1.getCell('A2').font = { italic: true, size: 9.5, color: { argb: 'FF334155' } };

  ws1.getRow(4).values = [
    'Emp Code', 'Employee Name', 'Department', 'Total Days',
    'Present (IN & OUT)', 'Half Days', 'Permission',
    'Missed Check-Out', 'Missed Check-Out Dates (Nov 2026)',
    'Not Checked In', 'Not Checked In Dates (Nov 2026)',
    'Late In Days', 'Early Out Days',
    'Sundays + Nov 8 NFH', 'Nov 9 Paid Leave',
    'Total Payable Days', 'LOP Days', 'OT Hours', 'OT Wages (₹)',
    'Earned Gross (₹)', 'PF + ESI (₹)', 'Net Pay (₹)', 'HR Manual Sign-Off'
  ];
  ws1.getRow(4).eachCell(c => {
    c.fill = headerFill; c.font = headerFont; c.border = borderThin;
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  ws1.getRow(4).height = 30;

  summaryRows.forEach((r, idx) => {
    const row = ws1.getRow(5 + idx);
    row.values = [
      r.code, r.name, r.dept, r.totalDays,
      r.presentCnt, 0, 0,
      r.missedCnt, r.missedDates,
      r.notCheckedInCnt, r.notCheckedInDates,
      r.lateCnt, r.earlyCnt,
      r.sundayNfhCnt, r.paidLeaveCnt,
      r.paidDays, r.lopDays, r.otHours, r.otWages,
      r.earnedGross, r.totalDed, r.netPay, ''
    ];
    row.eachCell((c, colNum) => {
      c.border = borderThin; c.font = { size: 9.5 };
      if ([19, 20, 21, 22].includes(colNum)) c.numFmt = '#,##0';
      if ([4,5,6,7,8,10,12,13,14,15,16,17,18,19,20,21,22].includes(colNum)) c.alignment = { horizontal: 'right', vertical: 'middle' };
      else c.alignment = { vertical: 'middle', wrapText: true };
    });
  });
  ws1.columns = [
    { width: 10 }, { width: 22 }, { width: 22 }, { width: 10 },
    { width: 12 }, { width: 9 }, { width: 10 },
    { width: 12 }, { width: 22 },
    { width: 12 }, { width: 28 },
    { width: 10 }, { width: 11 },
    { width: 13 }, { width: 12 },
    { width: 13 }, { width: 9 }, { width: 10 }, { width: 13 },
    { width: 14 }, { width: 12 }, { width: 13 }, { width: 18 }
  ];

  // --- SHEET 2: Full Nov Daily Register (810 Rows) ---
  const ws2 = wb.addWorksheet('Full Nov Daily Register (810)', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws2.mergeCells('A1:Q1');
  ws2.getCell('A1').value = 'NOVEMBER 2026 COMPLETE DAILY REGISTER — ALL 27 EMPLOYEES × 30 DAYS (810 RECORDS)';
  ws2.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF0F4C3A' } };
  ws2.mergeCells('A2:Q2');
  ws2.getCell('A2').value = 'Use column filters on Row 4 to filter by Employee, Date, Status (MISSED CHECK-OUT PUNCH / NOT CHECKED IN / PRESENT), Late In, Early Out, or OT.';
  ws2.getCell('A2').font = { italic: true, size: 9.5 };

  ws2.getRow(4).values = [
    'Date', 'Day', 'Calendar Type', 'Emp Code', 'Employee Name', 'Department', 'Shift',
    'Check-In (IST)', 'Check-Out (IST)', 'Gross Work Hrs', 'Late In', 'Early Out',
    'OT (HH:MM)', 'OT (Hrs)', 'Status', 'Payable Day', 'HR Manual Validation / Remarks'
  ];
  ws2.getRow(4).eachCell(c => {
    c.fill = headerFill; c.font = headerFont; c.border = borderThin;
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  ws2.getRow(4).height = 26;
  ws2.autoFilter = 'A4:Q4';

  registerRows.forEach((r, idx) => {
    const row = ws2.getRow(5 + idx);
    row.values = [
      r.date, r.dow, r.calType, r.code, r.name, r.dept, r.shift,
      r.inTime, r.outTime, r.grossHM, r.lateHM, r.earlyHM,
      r.otHM, r.otDec, r.status, r.payable, r.hrNote
    ];
    row.eachCell(c => {
      c.border = borderThin; c.font = { size: 9 };
      if (r.status === 'MISSED CHECK-OUT PUNCH') c.fill = fillMissed;
      else if (r.status === 'NOT CHECKED IN') c.fill = fillAbsent;
      else if (r.status.includes('NFH') || r.status.includes('PAID LEAVE') || r.status.includes('WEEKLY OFF')) c.fill = fillHoliday;
    });
  });
  ws2.columns = [
    { width: 12 }, { width: 6 }, { width: 20 }, { width: 10 }, { width: 22 }, { width: 22 }, { width: 9 },
    { width: 13 }, { width: 13 }, { width: 13 }, { width: 10 }, { width: 10 },
    { width: 11 }, { width: 9 }, { width: 24 }, { width: 11 }, { width: 32 }
  ];

  // --- SHEET 3: Missed Check-Out & Not Checked In ---
  const ws3 = wb.addWorksheet('Missed Out & Not Checked In', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws3.mergeCells('A1:J1');
  ws3.getCell('A1').value = 'EXCEPTIONS FOR HR VALIDATION — MISSED CHECK-OUT PUNCH & NOT CHECKED IN (NOVEMBER 2026)';
  ws3.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF0F4C3A' } };

  ws3.getRow(4).values = [
    'Emp Code', 'Employee Name', 'Department', 'Date', 'Day', 'Shift',
    'Check-In (IST)', 'Check-Out (IST)', 'Exception Type', 'HR Approval / Remarks'
  ];
  ws3.getRow(4).eachCell(c => {
    c.fill = headerFill; c.font = headerFont; c.border = borderThin;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  ws3.autoFilter = 'A4:J4';

  exceptionRows.forEach((r, idx) => {
    const row = ws3.getRow(5 + idx);
    row.values = [
      r.code, r.name, r.dept, r.date, r.dow, r.shift,
      r.inTime, r.outTime, r.status, r.hrNote
    ];
    row.eachCell(c => {
      c.border = borderThin; c.font = { size: 9.5 };
      c.fill = r.status === 'MISSED CHECK-OUT PUNCH' ? fillMissed : fillAbsent;
    });
  });
  ws3.columns = [
    { width: 10 }, { width: 22 }, { width: 22 }, { width: 12 }, { width: 6 }, { width: 9 },
    { width: 13 }, { width: 13 }, { width: 24 }, { width: 34 }
  ];

  const outPath = path.join(process.cwd(), 'Jawin_Technocrafts_Nov_2026_HR_Manual_Validation.xlsx');
  await wb.xlsx.writeFile(outPath);
  console.log('HR_EXCEL_WRITTEN:', outPath);
  console.log('REGISTER_ROWS:', registerRows.length, 'EXCEPTION_ROWS:', exceptionRows.length);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
