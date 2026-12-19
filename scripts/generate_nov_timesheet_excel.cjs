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

function istTime(ts) {
  if (!ts) return '-';
  return new Date(new Date(ts).getTime() + 19800000).toISOString().slice(11, 16); // HH:MM
}

function istTimeFull(ts) {
  if (!ts) return '-';
  return new Date(new Date(ts).getTime() + 19800000).toISOString().slice(11, 19); // HH:MM:SS
}

function fmtHM(mins) {
  if (!mins || mins <= 0) return '-';
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

async function main() {
  const { data: emps, error: empErr } = await sb
    .from('employees')
    .select('id, employee_code, first_name, department_id')
    .eq('organization_id', ORG_ID)
    .order('employee_code');
  if (empErr) throw empErr;

  const { data: depts } = await sb.from('departments').select('id, name').eq('organization_id', ORG_ID);
  const deptMap = Object.fromEntries((depts || []).map(d => [d.id, d.name]));
  const { data: shifts } = await sb.from('shifts').select('id, code').eq('organization_id', ORG_ID);
  const shiftMap = Object.fromEntries((shifts || []).map(s => [s.id, s.code]));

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
  const headerFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9.5 };
  const empBannerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  const fillMissed = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
  const fillAbsent = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
  const fillNfh = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
  const fillPaidLeave = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
  const fillSun = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  const borderThin = {
    top: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    left: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    bottom: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    right: { style: 'thin', color: { argb: 'FFD0D7DE' } },
  };

  // --- SHEET 1: 30-Day Timesheet Grid (IN / OUT / Status per Employee) ---
  const ws1 = wb.addWorksheet('Nov 30-Day Timesheet Grid', { views: [{ state: 'frozen', xSplit: 3, ySplit: 5 }] });
  ws1.mergeCells('A1:AH1');
  ws1.getCell('A1').value = 'JAWIN TECHNOCRAFTS — NOVEMBER 2026 ATTENDANCE TIMESHEET (30 DAYS: IN / OUT / NFH / MISSED PUNCH OUT / NOT CHECKED IN)';
  ws1.getCell('A1').font = { bold: true, size: 12.5, color: { argb: 'FF0F4C3A' } };
  ws1.mergeCells('A2:AH2');
  ws1.getCell('A2').value = 'Legend: P = Present | MP = Missed Punch Out (IN only) | NCI = Not Checked In | NFH = Nov 8 NFH (Sunday) | PL = Nov 9 Company Paid Leave | WO = Sunday Weekly Off';
  ws1.getCell('A2').font = { italic: true, size: 9.5, color: { argb: 'FF334155' } };

  const dateRow = ['Emp Code', 'Employee Name', 'Row Type', ...NOV_DATES.map(d => `${d.slice(8)}-Nov`), 'Payable Days'];
  const dowRow = ['', '', '', ...NOV_DATES.map(d => DOW_NAMES[new Date(`${d}T00:00:00+05:30`).getDay()]), 'Out of 30'];
  ws1.getRow(4).values = dateRow;
  ws1.getRow(5).values = dowRow;
  [4, 5].forEach(rn => {
    ws1.getRow(rn).eachCell(c => {
      c.fill = headerFill;
      c.font = headerFont;
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      c.border = borderThin;
    });
  });

  let rIdx = 6;
  const summaryData = [];

  for (const emp of emps) {
    const empDaily = dailyByEmpDate[emp.id] || {};
    const hasAny = Object.keys(empDaily).length > 0;
    const isOtExempt = OT_EXEMPT_CODES.has(emp.employee_code);

    const inVals = [emp.employee_code, emp.first_name, 'IN Time'];
    const outVals = ['', '', 'OUT Time'];
    const stVals = ['', '', 'Status / Hrs'];
    const dayStyles = [];

    let presentCnt = 0;
    let missedCnt = 0;
    let nciCnt = 0;
    let payable = 0;
    let otMinsTotal = 0;
    const missedList = [];
    const nciList = [];

    for (const dt of NOV_DATES) {
      const rec = empDaily[dt];
      const isSun = SUNDAYS.has(dt);
      const isNfh = dt === NFH_DATE;
      const isPL = dt === PAID_LEAVE_DATE;

      let inStr = rec ? istTime(rec.first_check_in) : '-';
      let outStr = rec ? istTime(rec.last_check_out) : '-';
      let stStr = 'NCI';
      let styleType = 'absent';

      if (!hasAny) {
        if (isNfh) { stStr = 'NFH'; styleType = 'nfh'; }
        else if (isSun) { stStr = 'WO'; styleType = 'sun'; }
        else if (isPL) { stStr = 'PL'; styleType = 'pl'; }
        else { stStr = 'NCI'; styleType = 'absent'; nciCnt++; nciList.push(dt.slice(5)); }
      } else if (isNfh) {
        stStr = rec && rec.first_check_in ? `NFH (${fmtHM(rec.gross_presence_minutes)})` : 'NFH';
        styleType = 'nfh';
        payable += 1;
      } else if (isSun) {
        stStr = rec && rec.first_check_in ? `WO* (${fmtHM(rec.gross_presence_minutes)})` : 'WO';
        styleType = 'sun';
        payable += 1;
      } else if (isPL) {
        stStr = rec && rec.first_check_in ? `PL* (${fmtHM(rec.gross_presence_minutes)})` : 'PL';
        styleType = 'pl';
        payable += 1;
      } else if (!rec || rec.status === 'ABSENT') {
        stStr = 'NCI';
        styleType = 'absent';
        nciCnt++;
        nciList.push(dt.slice(5));
      } else if (rec.status === 'MISSED_PUNCH') {
        stStr = 'MP (No OUT)';
        styleType = 'missed';
        missedCnt++;
        payable += 1;
        missedList.push(`${dt.slice(5)} (IN ${inStr})`);
      } else {
        stStr = `P (${fmtHM(rec.gross_presence_minutes)})`;
        styleType = 'present';
        presentCnt++;
        payable += 1;
        if (!isOtExempt) otMinsTotal += Number(rec.overtime_minutes || 0);
      }

      inVals.push(inStr);
      outVals.push(outStr);
      stVals.push(stStr);
      dayStyles.push(styleType);
    }

    payable = Math.min(30, payable);
    inVals.push('');
    outVals.push('');
    stVals.push(payable);

    const rowIn = ws1.getRow(rIdx);
    const rowOut = ws1.getRow(rIdx + 1);
    const rowSt = ws1.getRow(rIdx + 2);
    rowIn.values = inVals;
    rowOut.values = outVals;
    rowSt.values = stVals;

    [rowIn, rowOut, rowSt].forEach((row, sub) => {
      row.eachCell((c, colNum) => {
        c.border = borderThin;
        c.font = { size: 8.5, bold: sub === 0 && colNum <= 2 };
        if (colNum >= 4) c.alignment = { horizontal: 'center', vertical: 'middle' };
        if (colNum >= 4 && colNum <= 33) {
          const st = dayStyles[colNum - 4];
          if (st === 'missed') c.fill = fillMissed;
          else if (st === 'absent') c.fill = fillAbsent;
          else if (st === 'nfh') c.fill = fillNfh;
          else if (st === 'pl') c.fill = fillPaidLeave;
          else if (st === 'sun') c.fill = fillSun;
        }
      });
    });
    rowSt.getCell(34).font = { bold: true, size: 9.5 };
    rIdx += 3;

    summaryData.push({
      code: emp.employee_code,
      name: emp.first_name,
      dept: deptMap[emp.department_id] || '',
      presentCnt,
      missedCnt,
      missedList: missedList.join(', ') || '-',
      nciCnt,
      nciList: nciList.join(', ') || '-',
      payable,
      otHrs: Number((otMinsTotal / 60).toFixed(2)),
    });
  }

  ws1.columns = [
    { width: 10 }, { width: 22 }, { width: 11 },
    ...NOV_DATES.map(() => ({ width: 11 })),
    { width: 12 }
  ];

  // --- SHEET 2: Employee-Wise 30-Day Vertical Timesheet ---
  const ws2 = wb.addWorksheet('Employee-Wise 30-Day Blocks', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws2.mergeCells('A1:I1');
  ws2.getCell('A1').value = 'EMPLOYEE-WISE NOVEMBER 2026 30-DAY ATTENDANCE TIMESHEET (DATE, IN, OUT, WORK HRS, OT, STATUS)';
  ws2.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF0F4C3A' } };

  let rowPtr = 3;
  for (const emp of emps) {
    const empDaily = dailyByEmpDate[emp.id] || {};
    const hasAny = Object.keys(empDaily).length > 0;
    const isOtExempt = OT_EXEMPT_CODES.has(emp.employee_code);
    const sum = summaryData.find(s => s.code === emp.employee_code);

    ws2.mergeCells(`A${rowPtr}:I${rowPtr}`);
    const banner = ws2.getCell(`A${rowPtr}`);
    banner.value = `${emp.employee_code} — ${emp.first_name} (${deptMap[emp.department_id] || ''}) | Present: ${sum.presentCnt} | Missed Out: ${sum.missedCnt} | Not Checked In: ${sum.nciCnt} | Payable Days: ${sum.payable}/30 | OT: ${sum.otHrs}h`;
    banner.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
    banner.fill = empBannerFill;
    banner.border = borderThin;
    rowPtr++;

    const hdr = ws2.getRow(rowPtr);
    hdr.values = ['Date', 'Day', 'Shift', 'Check-In (IST)', 'Check-Out (IST)', 'Work Hours', 'OT Mins', 'Status', 'Payable Day'];
    hdr.eachCell(c => { c.fill = headerFill; c.font = headerFont; c.border = borderThin; c.alignment = { horizontal: 'center' }; });
    rowPtr++;

    for (const dt of NOV_DATES) {
      const dow = DOW_NAMES[new Date(`${dt}T00:00:00+05:30`).getDay()];
      const rec = empDaily[dt];
      const isSun = SUNDAYS.has(dt);
      const isNfh = dt === NFH_DATE;
      const isPL = dt === PAID_LEAVE_DATE;

      let status = 'NOT CHECKED IN';
      let pay = 0;
      let fill = fillAbsent;
      if (!hasAny) {
        if (isNfh) { status = 'NFH (SUNDAY)'; fill = fillNfh; }
        else if (isSun) { status = 'WEEKLY OFF (SUNDAY)'; fill = fillSun; }
        else if (isPL) { status = 'COMPANY PAID LEAVE'; fill = fillPaidLeave; }
      } else if (isNfh) {
        status = rec && rec.first_check_in ? 'NFH (SUNDAY - WORKED)' : 'NFH (SUNDAY)';
        pay = 1; fill = fillNfh;
      } else if (isSun) {
        status = rec && rec.first_check_in ? 'WEEKLY OFF (WORKED)' : 'WEEKLY OFF (SUNDAY)';
        pay = 1; fill = fillSun;
      } else if (isPL) {
        status = rec && rec.first_check_in ? 'COMPANY PAID LEAVE (WORKED)' : 'COMPANY PAID LEAVE';
        pay = 1; fill = fillPaidLeave;
      } else if (!rec || rec.status === 'ABSENT') {
        status = 'NOT CHECKED IN';
        pay = 0; fill = fillAbsent;
      } else if (rec.status === 'MISSED_PUNCH') {
        status = 'MISSED PUNCH OUT';
        pay = 1; fill = fillMissed;
      } else {
        status = 'PRESENT';
        pay = 1; fill = null;
      }

      const dr = ws2.getRow(rowPtr);
      dr.values = [
        dt, dow, rec && shiftMap[rec.shift_id] ? shiftMap[rec.shift_id] : 'GEN-01',
        rec ? istTimeFull(rec.first_check_in) : '-',
        rec ? istTimeFull(rec.last_check_out) : '-',
        rec ? fmtHM(rec.gross_presence_minutes) : '-',
        rec && !isOtExempt ? Number(rec.overtime_minutes || 0) : 0,
        status, pay
      ];
      dr.eachCell(c => {
        c.border = borderThin; c.font = { size: 9 };
        if (fill) c.fill = fill;
      });
      rowPtr++;
    }
    rowPtr++;
  }
  ws2.columns = [
    { width: 12 }, { width: 6 }, { width: 9 }, { width: 14 }, { width: 14 },
    { width: 12 }, { width: 9 }, { width: 26 }, { width: 12 }
  ];

  // --- SHEET 3: NFH, Missed Out & Not Checked In Summary ---
  const ws3 = wb.addWorksheet('NFH, Missed & Not Checked In', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws3.mergeCells('A1:I1');
  ws3.getCell('A1').value = 'NOVEMBER 2026 — NFH (NOV 8), PAID LEAVE (NOV 9), MISSED PUNCH OUT & NOT CHECKED IN DATES';
  ws3.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF0F4C3A' } };
  ws3.getRow(4).values = [
    'Emp Code', 'Employee Name', 'Department', 'Present (P)',
    'Missed Punch Out (Count)', 'Missed Punch Out (Dates & IN Time)',
    'Not Checked In (Count)', 'Not Checked In (Dates)', 'Payable Days (of 30)'
  ];
  ws3.getRow(4).eachCell(c => { c.fill = headerFill; c.font = headerFont; c.border = borderThin; c.alignment = { horizontal: 'center', wrapText: true }; });
  summaryData.forEach((s, idx) => {
    const row = ws3.getRow(5 + idx);
    row.values = [s.code, s.name, s.dept, s.presentCnt, s.missedCnt, s.missedList, s.nciCnt, s.nciList, s.payable];
    row.eachCell(c => { c.border = borderThin; c.font = { size: 9.5 }; c.alignment = { vertical: 'middle', wrapText: true }; });
  });
  ws3.columns = [
    { width: 10 }, { width: 22 }, { width: 22 }, { width: 12 },
    { width: 14 }, { width: 42 }, { width: 14 }, { width: 32 }, { width: 14 }
  ];

  const outPath = path.join(process.cwd(), 'Jawin_Technocrafts_Nov_2026_Attendance_Timesheet.xlsx');
  await wb.xlsx.writeFile(outPath);
  console.log('TIMESHEET_EXCEL_WRITTEN:', outPath);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
