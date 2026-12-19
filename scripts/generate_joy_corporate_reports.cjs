const { createClient } = require('@supabase/supabase-js');
const ExcelJS = require('exceljs');
const { chromium } = require('playwright');
const path = require('path');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';

const supabase = createClient(supabaseUrl, supabaseKey);

const JOY_ORG_ID = '0c621892-e938-4707-9957-13534ea32c19';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dateRange(startStr, endStr) {
  const out = [];
  const cur = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  while (cur <= end) {
    out.push(cur.toISOString().split('T')[0]);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

function fmtDateLabels(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTH_NAMES[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  const dow = d.getUTCDay();
  return {
    full: `${dd}-${mon}-${yyyy}`,
    short: `${dd}-${mon}`,
    dayFull: DAY_FULL[dow],
    dayShort: DAY_SHORT[dow],
  };
}

function toISTParts(isoStr) {
  if (!isoStr) return { dateStr: '', time12: '' };
  const d = new Date(isoStr);
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  let hh = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12 || 12;
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    time12: `${String(hh).padStart(2, '0')}:${min} ${ampm}`,
  };
}

function round2(n) {
  return Math.round((n || 0) * 100) / 100;
}

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeSheetName(name) {
  return name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
}

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

function styleHeaderCell(cell, bgArgb = 'FF1E293B', fontSize = 10) {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
  cell.font = { name: 'Calibri', size: fontSize, bold: true, color: { argb: 'FFFFFFFF' } };
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  cell.border = THIN_BORDER;
}

function styleDataRow(row, isAlt = false, isTotal = false) {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: isTotal, color: { argb: 'FF0F172A' } };
    if (isTotal) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    } else if (isAlt) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    }
    cell.border = THIN_BORDER;
    if (!cell.alignment) cell.alignment = { vertical: 'middle' };
  });
}

async function fetchAll(buildQuery) {
  const pageSize = 1000;
  let from = 0;
  const all = [];
  while (true) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

function fmtCode(d) {
  if (!d) return '-';
  if (d.status === 'HALF_DAY') return 'HD';
  if (d.status === 'ABSENT') return 'A';
  if ((d.late_entry_minutes || 0) > 0) return 'L';
  return d.status === 'PRESENT' ? 'P' : '-';
}

async function buildExcelWorkbook({ titlePrefix, dates, outFile, emps, deptNames, shiftById, dailyRows, punchRows, recipients }) {
  const dateSet = new Set(dates);
  const periodDaily = dailyRows.filter((d) => dateSet.has(d.attendance_date));
  const periodPunches = punchRows.filter((p) => dateSet.has(toISTParts(p.punch_time).dateStr));

  const empById = new Map(emps.map((e) => [e.id, e]));
  const dailyByEmpDate = new Map();
  for (const d of periodDaily) {
    if (!dailyByEmpDate.has(d.employee_id)) dailyByEmpDate.set(d.employee_id, new Map());
    dailyByEmpDate.get(d.employee_id).set(d.attendance_date, d);
  }

  const punchesByDate = {};
  for (const dt of dates) punchesByDate[dt] = [];
  for (const p of periodPunches) {
    const { dateStr, time12 } = toISTParts(p.punch_time);
    if (punchesByDate[dateStr]) punchesByDate[dateStr].push({ ...p, istDate: dateStr, istTime: time12 });
  }

  const activeEmps = emps.filter((e) => e.employment_status === 'ACTIVE').length;
  const leftEmps = emps.length - activeEmps;
  const periodLabel = `${fmtDateLabels(dates[0]).full} – ${fmtDateLabels(dates[dates.length - 1]).full}`;
  const recipientSummary = recipients.map((r) => `${r.name} (${r.phone || r.email})`).join(', ') || 'HR Admin';

  const wb = new ExcelJS.Workbook();
  wb.creator = 'JOY PeopleHR';
  wb.created = new Date();

  // 1. 1_Overview_&_Hierarchy
  const s1 = wb.addWorksheet('1_Overview_&_Hierarchy');
  s1.views = [{ state: 'normal', showGridLines: true }];
  s1.mergeCells('A1:H1');
  s1.getCell('A1').value = `JOY CORPORATE SOLUTIONS — ${titlePrefix.toUpperCase()} (${periodLabel})`;
  s1.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s1.getRow(1).height = 24;

  s1.mergeCells('A2:H2');
  s1.getCell('A2').value = `Active Employees: ${activeEmps} | Left: ${leftEmps} | Total Daily Records: ${periodDaily.length} | Raw Punches: ${periodPunches.length}`;
  s1.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s1.getRow(2).height = 18;

  s1.getCell('A4').value = 'A. DEPARTMENT-WISE SUMMARY';
  s1.getCell('A4').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };

  const s1Hdr = s1.getRow(5);
  s1Hdr.height = 24;
  ['Department', 'Active Staff', 'Left Staff', 'Total Present Days', 'Total Absent Days', 'Late Marks', 'Total OT (Hrs)', 'Report Recipients'].forEach((h, i) => {
    const c = s1Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });

  let tA = 0, tL = 0, tP = 0, tAb = 0, tLt = 0, tOt = 0;
  deptNames.forEach((dept, idx) => {
    const dEmps = emps.filter((e) => e.dept === dept);
    const a = dEmps.filter((e) => e.employment_status === 'ACTIVE').length;
    const l = dEmps.length - a;
    const ids = new Set(dEmps.map((e) => e.id));
    const dd = periodDaily.filter((d) => ids.has(d.employee_id));
    const p = dd.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const ab = dd.filter((d) => d.status === 'ABSENT').length;
    const lt = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const ot = dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    tA += a; tL += l; tP += p; tAb += ab; tLt += lt; tOt += ot;
    const r = s1.getRow(6 + idx);
    r.height = 20;
    r.values = [dept, a, l, p, ab, lt, round2(ot / 60), recipientSummary];
    styleDataRow(r, idx % 2 === 1, false);
    for (let c = 2; c <= 7; c++) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(7).numFmt = '0.00';
  });

  const totRow = s1.getRow(6 + deptNames.length);
  totRow.height = 22;
  totRow.values = ['TOTAL', tA, tL, tP, tAb, tLt, round2(tOt / 60), recipientSummary];
  styleDataRow(totRow, false, true);
  for (let c = 2; c <= 7; c++) totRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
  totRow.getCell(7).numFmt = '0.00';

  const hStart = 8 + deptNames.length;
  s1.getCell(`A${hStart}`).value = 'B. MIS RECIPIENTS & DELIVERY CHANNELS';
  s1.getCell(`A${hStart}`).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  const hHdr = s1.getRow(hStart + 1);
  hHdr.height = 24;
  ['Recipient Name', 'Email ID', 'WhatsApp', 'Role', 'Channels', 'Scope'].forEach((h, i) => {
    const c = hHdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF334155', 10);
  });
  recipients.forEach((rec, idx) => {
    const r = s1.getRow(hStart + 2 + idx);
    r.height = 20;
    r.values = [rec.name, rec.email || '-', rec.phone || '-', rec.role_type, (rec.delivery_channels || []).join(', '), rec.workforce_scope];
    styleDataRow(r, idx % 2 === 1, false);
  });
  s1.columns = [{ width: 22 }, { width: 28 }, { width: 16 }, { width: 18 }, { width: 20 }, { width: 16 }, { width: 16 }, { width: 52 }];

  // 2. 2_Date_Day_Summary
  const s2 = wb.addWorksheet('2_Date_Day_Summary');
  s2.views = [{ state: 'frozen', xSplit: 2, ySplit: 4, topLeftCell: 'C5', showGridLines: true }];
  const s2LastCol = 6 + deptNames.length;
  s2.mergeCells(1, 1, 1, s2LastCol);
  s2.getCell('A1').value = `JOY CORPORATE SOLUTIONS — DATE & DAY-WISE SUMMARY (${periodLabel})`;
  s2.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s2.getRow(1).height = 24;
  s2.mergeCells(2, 1, 2, s2LastCol);
  s2.getCell('A2').value = 'Daily Present / Absent / Punches / OT & Department-wise Present Headcount';
  s2.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s2.getRow(2).height = 18;

  const s2Hdr = s2.getRow(4);
  s2Hdr.height = 24;
  ['Date', 'Day', 'Present', 'Absent', 'Punches', 'OT (Hrs)', ...deptNames].forEach((h, i) => {
    const c = s2Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  dates.forEach((dt, idx) => {
    const meta = fmtDateLabels(dt);
    const dd = periodDaily.filter((d) => d.attendance_date === dt);
    const pres = dd.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY');
    const abs = dd.filter((d) => d.status === 'ABSENT');
    const ot = dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    const pCnt = (punchesByDate[dt] || []).length;
    const dCounts = deptNames.map((dn) => pres.filter((d) => empById.get(d.employee_id)?.dept === dn).length);
    const r = s2.getRow(5 + idx);
    r.height = 20;
    r.values = [meta.full, meta.dayFull, pres.length, abs.length, pCnt, round2(ot / 60), ...dCounts];
    styleDataRow(r, idx % 2 === 1, false);
    for (let c = 3; c <= s2LastCol; c++) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(6).numFmt = '0.00';
  });
  s2.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + dates.length, column: s2LastCol } };
  s2.columns = [{ width: 14 }, { width: 12 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 11 }, ...deptNames.map((d) => ({ width: Math.max(13, d.length + 3) }))];

  // 3. 3_Attendance_Matrix (Sorted by Employee ID)
  const s3 = wb.addWorksheet('3_Attendance_Matrix');
  s3.views = [{ state: 'frozen', xSplit: 5, ySplit: 4, topLeftCell: 'F5', showGridLines: true }];
  const s3Cols = 9 + dates.length;
  s3.mergeCells(1, 1, 1, s3Cols);
  s3.getCell('A1').value = `JOY CORPORATE SOLUTIONS — EMPLOYEE ID-WISE ATTENDANCE MATRIX (${periodLabel})`;
  s3.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s3.getRow(1).height = 24;
  s3.mergeCells(2, 1, 2, s3Cols);
  s3.getCell('A2').value = 'Sorted by Emp ID | P = Present | L = Late | HD = Half Day | A = Absent | - = No Record';
  s3.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s3.getRow(2).height = 18;

  const r3Hdr = ['S.No', 'Emp ID', 'Employee Name', 'Department', 'Status', ...dates.map((dt) => fmtDateLabels(dt).short), 'Present', 'Absent', 'Late', 'OT (Hrs)'];
  const r4Hdr = ['', '', '', '', '', ...dates.map((dt) => fmtDateLabels(dt).dayShort), 'Days', 'Days', 'Days', 'Hrs'];
  s3.getRow(3).height = 22;
  s3.getRow(4).height = 20;
  r3Hdr.forEach((h, i) => {
    styleHeaderCell(s3.getRow(3).getCell(i + 1), 'FF1E293B', 10);
    s3.getRow(3).getCell(i + 1).value = h;
    styleHeaderCell(s3.getRow(4).getCell(i + 1), i >= 5 ? 'FF334155' : 'FF1E293B', 9);
    s3.getRow(4).getCell(i + 1).value = r4Hdr[i];
  });

  const empsByCode = [...emps].sort((a, b) => (a.employee_code || '').localeCompare(b.employee_code || ''));
  empsByCode.forEach((emp, idx) => {
    const m = dailyByEmpDate.get(emp.id) || new Map();
    const codes = [];
    let pDays = 0, aDays = 0, lDays = 0, otMin = 0;
    for (const dt of dates) {
      const d = m.get(dt);
      const code = fmtCode(d);
      codes.push(code);
      if (d) {
        otMin += d.overtime_minutes || 0;
        if ((d.late_entry_minutes || 0) > 0) lDays++;
        if (d.status === 'PRESENT' || d.status === 'HALF_DAY') pDays++;
        if (d.status === 'ABSENT') aDays++;
      }
    }
    const r = s3.getRow(5 + idx);
    r.height = 19;
    r.values = [idx + 1, emp.employee_code, emp.name, emp.dept, emp.statusLabel, ...codes, pDays, aDays, lDays, round2(otMin / 60)];
    styleDataRow(r, idx % 2 === 1, false);
    for (let c = 1; c <= s3Cols; c++) {
      if (c !== 3 && c !== 4) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    }
    r.getCell(s3Cols).numFmt = '0.00';
    for (let i = 0; i < dates.length; i++) {
      const cell = r.getCell(6 + i);
      if (cell.value === 'P') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
      } else if (cell.value === 'L' || cell.value === 'HD') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
      } else if (cell.value === 'A') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
      } else {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF64748B' } };
      }
    }
  });
  s3.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + empsByCode.length, column: s3Cols } };
  s3.columns = [{ width: 7 }, { width: 12 }, { width: 26 }, { width: 20 }, { width: 10 }, ...dates.map(() => ({ width: 9 })), { width: 10 }, { width: 10 }, { width: 10 }, { width: 11 }];

  // 4. 4_Daily_In_Out_Log
  const s4 = wb.addWorksheet('4_Daily_In_Out_Log');
  s4.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];
  s4.mergeCells('A1:K1');
  s4.getCell('A1').value = `JOY CORPORATE SOLUTIONS — DAILY CHECK-IN & CHECK-OUT LOG (${periodLabel})`;
  s4.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s4.getRow(1).height = 24;
  s4.mergeCells('A2:K2');
  s4.getCell('A2').value = `All ${periodDaily.length} daily attendance entries in 12-hour IST (Sorted by Date & Emp ID)`;
  s4.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s4.getRow(2).height = 18;
  const s4Hdr = s4.getRow(4);
  s4Hdr.height = 24;
  ['Date', 'Day', 'Emp ID', 'Employee Name', 'Department', 'Shift', 'Status', 'In Time (IST)', 'Out Time (IST)', 'Worked (Hrs)', 'OT (Hrs)'].forEach((h, i) => {
    const c = s4Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  const sortedDaily = [...periodDaily].sort((a, b) => {
    if (a.attendance_date !== b.attendance_date) return a.attendance_date.localeCompare(b.attendance_date);
    return (empById.get(a.employee_id)?.employee_code || '').localeCompare(empById.get(b.employee_id)?.employee_code || '');
  });
  sortedDaily.forEach((d, idx) => {
    const emp = empById.get(d.employee_id) || {};
    const meta = fmtDateLabels(d.attendance_date);
    const r = s4.getRow(5 + idx);
    r.height = 19;
    r.values = [
      meta.full,
      meta.dayFull,
      emp.employee_code || '',
      emp.name || 'Unknown',
      emp.dept || '',
      d.shift_id ? shiftById.get(d.shift_id) || '' : '',
      d.status || '',
      d.first_check_in ? toISTParts(d.first_check_in).time12 : '-',
      d.last_check_out ? toISTParts(d.last_check_out).time12 : '-',
      round2((d.total_work_minutes || 0) / 60),
      round2((d.overtime_minutes || 0) / 60),
    ];
    styleDataRow(r, idx % 2 === 1, false);
    [1, 3, 6, 7, 8, 9, 10, 11].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
    r.getCell(10).numFmt = '0.00';
    r.getCell(11).numFmt = '0.00';
  });
  s4.autoFilter = `A4:K${4 + sortedDaily.length}`;
  s4.columns = [{ width: 14 }, { width: 12 }, { width: 12 }, { width: 26 }, { width: 20 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 13 }, { width: 11 }];

  // 5. 5_Raw_Punches
  const s5 = wb.addWorksheet('5_Raw_Punches');
  s5.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];
  s5.mergeCells('A1:H1');
  s5.getCell('A1').value = `JOY CORPORATE SOLUTIONS — RAW BIOMETRIC & MOBILE PUNCH LOGS (${periodLabel})`;
  s5.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s5.getRow(1).height = 24;
  s5.mergeCells('A2:H2');
  s5.getCell('A2').value = `All ${periodPunches.length} raw punches in 12-hour IST`;
  s5.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s5.getRow(2).height = 18;
  const s5Hdr = s5.getRow(4);
  s5Hdr.height = 24;
  ['Date', 'Day', 'Time (IST)', 'Emp ID', 'Employee Name', 'Department', 'Punch Type', 'Source'].forEach((h, i) => {
    const c = s5Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  periodPunches.forEach((p, idx) => {
    const emp = empById.get(p.employee_id) || {};
    const { dateStr, time12 } = toISTParts(p.punch_time);
    const meta = fmtDateLabels(dateStr);
    const r = s5.getRow(5 + idx);
    r.height = 19;
    r.values = [meta.full, meta.dayFull, time12, emp.employee_code || '', emp.name || 'Unknown', emp.dept || '', p.punch_type || '', p.punch_source || ''];
    styleDataRow(r, idx % 2 === 1, false);
    [1, 3, 4, 7, 8].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
  });
  s5.autoFilter = `A4:H${4 + periodPunches.length}`;
  s5.columns = [{ width: 14 }, { width: 12 }, { width: 13 }, { width: 12 }, { width: 26 }, { width: 20 }, { width: 14 }, { width: 14 }];

  // 6. 6_Employee_ID_Summary (Employee ID-wise)
  const s6 = wb.addWorksheet('6_Employee_ID_Summary');
  s6.views = [{ state: 'frozen', xSplit: 3, ySplit: 4, topLeftCell: 'D5', showGridLines: true }];
  s6.mergeCells('A1:K1');
  s6.getCell('A1').value = `JOY CORPORATE SOLUTIONS — EMPLOYEE ID-WISE SUMMARY (${periodLabel})`;
  s6.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s6.getRow(1).height = 24;
  s6.mergeCells('A2:K2');
  s6.getCell('A2').value = `Sorted by Emp ID | Total Employees: ${empsByCode.length}`;
  s6.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s6.getRow(2).height = 18;
  const s6Hdr = s6.getRow(4);
  s6Hdr.height = 24;
  ['S.No', 'Emp ID', 'Employee Name', 'Department', 'Status', 'Present Days', 'Half Days', 'Absent Days', 'Late Marks', 'Worked (Hrs)', 'OT (Hrs)'].forEach((h, i) => {
    const c = s6Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  empsByCode.forEach((emp, idx) => {
    const dd = periodDaily.filter((d) => d.employee_id === emp.id);
    const pres = dd.filter((d) => d.status === 'PRESENT').length;
    const hd = dd.filter((d) => d.status === 'HALF_DAY').length;
    const abs = dd.filter((d) => d.status === 'ABSENT').length;
    const late = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const wMin = dd.reduce((acc, d) => acc + (d.total_work_minutes || 0), 0);
    const oMin = dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    const r = s6.getRow(5 + idx);
    r.height = 19;
    r.values = [idx + 1, emp.employee_code, emp.name, emp.dept, emp.statusLabel, pres + hd, hd, abs, late, round2(wMin / 60), round2(oMin / 60)];
    styleDataRow(r, idx % 2 === 1, false);
    [1, 2, 5, 6, 7, 8, 9, 10, 11].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
    r.getCell(10).numFmt = '0.00';
    r.getCell(11).numFmt = '0.00';
  });
  s6.autoFilter = `A4:K${4 + empsByCode.length}`;
  s6.columns = [{ width: 7 }, { width: 12 }, { width: 26 }, { width: 20 }, { width: 10 }, { width: 13 }, { width: 11 }, { width: 12 }, { width: 12 }, { width: 13 }, { width: 11 }];

  // 7. Separate Department-wise sheets
  for (const dept of deptNames) {
    const dEmps = empsByCode.filter((e) => e.dept === dept);
    if (dEmps.length === 0) continue;
    const ws = wb.addWorksheet(safeSheetName(`Dept_${dept}`));
    ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 4, topLeftCell: 'D5', showGridLines: true }];
    ws.mergeCells('A1:J1');
    ws.getCell('A1').value = `JOY CORPORATE — ${dept.toUpperCase()} DEPARTMENT (${periodLabel})`;
    ws.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    ws.getRow(1).height = 24;
    ws.mergeCells('A2:J2');
    ws.getCell('A2').value = `Employees: ${dEmps.length} | Sorted by Emp ID`;
    ws.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    ws.getRow(2).height = 18;
    const hdr = ws.getRow(4);
    hdr.height = 24;
    ['S.No', 'Emp ID', 'Employee Name', 'Status', 'Present Days', 'Half Days', 'Absent Days', 'Late Marks', 'Worked (Hrs)', 'OT (Hrs)'].forEach((h, i) => {
      const c = hdr.getCell(i + 1);
      c.value = h;
      styleHeaderCell(c, 'FF1E293B', 10);
    });
    dEmps.forEach((emp, idx) => {
      const dd = periodDaily.filter((d) => d.employee_id === emp.id);
      const pres = dd.filter((d) => d.status === 'PRESENT').length;
      const hd = dd.filter((d) => d.status === 'HALF_DAY').length;
      const abs = dd.filter((d) => d.status === 'ABSENT').length;
      const late = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
      const wMin = dd.reduce((acc, d) => acc + (d.total_work_minutes || 0), 0);
      const oMin = dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
      const r = ws.getRow(5 + idx);
      r.height = 19;
      r.values = [idx + 1, emp.employee_code, emp.name, emp.statusLabel, pres + hd, hd, abs, late, round2(wMin / 60), round2(oMin / 60)];
      styleDataRow(r, idx % 2 === 1, false);
      [1, 2, 4, 5, 6, 7, 8, 9, 10].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
      r.getCell(9).numFmt = '0.00';
      r.getCell(10).numFmt = '0.00';
    });
    ws.autoFilter = `A4:J${4 + dEmps.length}`;
    ws.columns = [{ width: 7 }, { width: 12 }, { width: 26 }, { width: 10 }, { width: 13 }, { width: 11 }, { width: 12 }, { width: 12 }, { width: 13 }, { width: 11 }];
  }

  await wb.xlsx.writeFile(outFile);
  console.log(`Generated Excel (${wb.worksheets.length} sheets):`, outFile);
}

async function buildMonthlyPdf({ dates, outPdf, emps, deptNames, shiftById, dailyRows, punchRows }) {
  const dateSet = new Set(dates);
  const periodDaily = dailyRows.filter((d) => dateSet.has(d.attendance_date));
  const periodPunches = punchRows.filter((p) => dateSet.has(toISTParts(p.punch_time).dateStr));
  const empById = new Map(emps.map((e) => [e.id, e]));
  const empsByCode = [...emps].sort((a, b) => (a.employee_code || '').localeCompare(b.employee_code || ''));
  const periodLabel = `${fmtDateLabels(dates[0]).full} – ${fmtDateLabels(dates[dates.length - 1]).full}`;

  const activeEmps = emps.filter((e) => e.employment_status === 'ACTIVE').length;
  const totalLate = periodDaily.filter((d) => (d.late_entry_minutes || 0) > 0).length;
  const totalOtMin = periodDaily.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);

  const dateRowsHtml = dates.map((dt) => {
    const meta = fmtDateLabels(dt);
    const dd = periodDaily.filter((d) => d.attendance_date === dt);
    const pres = dd.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const late = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const ot = round2(dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0) / 60).toFixed(2);
    const pCnt = periodPunches.filter((p) => toISTParts(p.punch_time).dateStr === dt).length;
    return `<tr><td><b>${meta.full}</b></td><td>${meta.dayFull}</td><td class="c"><b>${pres}</b></td><td class="c">${late}</td><td class="c">${pCnt}</td><td class="c">${ot}</td></tr>`;
  }).join('');

  const deptRowsHtml = deptNames.map((dept) => {
    const dEmps = emps.filter((e) => e.dept === dept);
    const ids = new Set(dEmps.map((e) => e.id));
    const dd = periodDaily.filter((d) => ids.has(d.employee_id));
    const pres = dd.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const late = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const wHrs = round2(dd.reduce((acc, d) => acc + (d.total_work_minutes || 0), 0) / 60).toFixed(2);
    const ot = round2(dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0) / 60).toFixed(2);
    return `<tr><td><b>${esc(dept)}</b></td><td class="c">${dEmps.length}</td><td class="c"><b>${pres}</b></td><td class="c">${late}</td><td class="c">${wHrs}</td><td class="c">${ot}</td></tr>`;
  }).join('');

  const empRowsHtml = empsByCode.map((emp, idx) => {
    const dd = periodDaily.filter((d) => d.employee_id === emp.id);
    const pres = dd.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const hd = dd.filter((d) => d.status === 'HALF_DAY').length;
    const late = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const wHrs = round2(dd.reduce((acc, d) => acc + (d.total_work_minutes || 0), 0) / 60).toFixed(2);
    const ot = round2(dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0) / 60).toFixed(2);
    return `<tr><td class="c">${idx + 1}</td><td class="c"><b>${esc(emp.employee_code)}</b></td><td>${esc(emp.name)}</td><td>${esc(emp.dept)}</td><td class="c">${esc(emp.statusLabel)}</td><td class="c"><b>${pres}</b></td><td class="c">${hd}</td><td class="c">${late}</td><td class="c">${wHrs}</td><td class="c">${ot}</td></tr>`;
  }).join('');

  const logRowsHtml = [...periodDaily]
    .sort((a, b) => b.attendance_date.localeCompare(a.attendance_date) || (empById.get(a.employee_id)?.employee_code || '').localeCompare(empById.get(b.employee_id)?.employee_code || ''))
    .map((d) => {
      const emp = empById.get(d.employee_id) || {};
      const meta = fmtDateLabels(d.attendance_date);
      return `<tr><td class="c">${meta.full}</td><td class="c">${esc(emp.employee_code)}</td><td>${esc(emp.name)}</td><td>${esc(emp.dept)}</td><td class="c">${esc(d.shift_id ? shiftById.get(d.shift_id) || '' : '')}</td><td class="c">${esc(d.status)}</td><td class="c">${d.first_check_in ? toISTParts(d.first_check_in).time12 : '-'}</td><td class="c">${d.last_check_out ? toISTParts(d.last_check_out).time12 : '-'}</td><td class="c">${round2((d.total_work_minutes || 0) / 60).toFixed(2)}</td><td class="c">${round2((d.overtime_minutes || 0) / 60).toFixed(2)}</td></tr>`;
    }).join('');

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>
    @page { size: A4 landscape; margin: 12mm 10mm 14mm 10mm; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; font-size: 9px; margin: 0; }
    .hero { background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); color: #fff; padding: 14px 18px; border-radius: 8px; margin-bottom: 12px; }
    .hero h1 { margin: 0 0 4px 0; font-size: 16px; }
    .hero p { margin: 0; font-size: 10px; color: #cbd5e1; }
    .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi .lbl { font-size: 8px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .kpi .val { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; }
    h2 { font-size: 12px; margin: 12px 0 6px 0; border-left: 4px solid #16a34a; padding-left: 8px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th { background: #1e293b; color: #fff; padding: 5px 4px; border: 1px solid #334155; font-size: 8.5px; text-align: center; }
    td { padding: 4px 5px; border: 1px solid #cbd5e1; font-size: 8.5px; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    .c { text-align: center; }
    .page-break { page-break-before: always; break-before: page; }
  </style></head><body>
    <div class="hero">
      <h1>JOY CORPORATE SOLUTIONS — ATTENDANCE REPORT (${periodLabel})</h1>
      <p>Daily, Weekly & Monthly Breakdown • Department-Wise & Employee ID-Wise (12-Hour IST)</p>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="lbl">Active Employees</div><div class="val">${activeEmps}</div></div>
      <div class="kpi"><div class="lbl">Daily Records</div><div class="val">${periodDaily.length}</div></div>
      <div class="kpi"><div class="lbl">Raw Punches</div><div class="val">${periodPunches.length}</div></div>
      <div class="kpi"><div class="lbl">Late Marks</div><div class="val">${totalLate}</div></div>
      <div class="kpi"><div class="lbl">Total OT (Hrs)</div><div class="val">${round2(totalOtMin / 60).toFixed(2)}</div></div>
    </div>
    <h2>1. Date-Wise Summary</h2>
    <table><thead><tr><th>Date</th><th>Day</th><th>Present</th><th>Late</th><th>Punches</th><th>OT (Hrs)</th></tr></thead><tbody>${dateRowsHtml}</tbody></table>
    <h2>2. Department-Wise Summary</h2>
    <table><thead><tr><th>Department</th><th>Staff</th><th>Present Days</th><th>Late Marks</th><th>Worked (Hrs)</th><th>OT (Hrs)</th></tr></thead><tbody>${deptRowsHtml}</tbody></table>
    <div class="page-break"></div>
    <h2>3. Employee ID-Wise Summary (${empsByCode.length} Employees)</h2>
    <table><thead><tr><th>S.No</th><th>Emp ID</th><th>Employee Name</th><th>Department</th><th>Status</th><th>Present</th><th>Half Day</th><th>Late</th><th>Worked (Hrs)</th><th>OT (Hrs)</th></tr></thead><tbody>${empRowsHtml}</tbody></table>
    <div class="page-break"></div>
    <h2>4. Daily In / Out Log (${periodDaily.length} Records)</h2>
    <table><thead><tr><th>Date</th><th>Emp ID</th><th>Employee Name</th><th>Department</th><th>Shift</th><th>Status</th><th>In (IST)</th><th>Out (IST)</th><th>Worked (Hrs)</th><th>OT (Hrs)</th></tr></thead><tbody>${logRowsHtml}</tbody></table>
  </body></html>`;

  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: 'msedge' });
  } catch {
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  }
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({
      path: outPdf,
      format: 'A4',
      landscape: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div style="font-size:7px;color:#64748b;width:100%;text-align:right;padding-right:10mm;">JOY CORPORATE SOLUTIONS — Attendance Report (Dec 2026)</div>',
      footerTemplate: '<div style="font-size:7px;color:#64748b;width:100%;display:flex;justify-content:space-between;padding:0 10mm;"><span>JOY PeopleHR</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
      margin: { top: '12mm', right: '10mm', bottom: '14mm', left: '10mm' },
    });
  } finally {
    await browser.close();
  }
  console.log('Generated PDF:', outPdf);
}

async function main() {
  console.log('Fetching Joy Corporate Solutions live data...');
  const [departments, shifts, employees, dailyRows, punchRows, recipients] = await Promise.all([
    fetchAll(() => supabase.from('departments').select('id, name').eq('organization_id', JOY_ORG_ID)),
    fetchAll(() => supabase.from('shifts').select('id, name, code').eq('organization_id', JOY_ORG_ID)),
    fetchAll(() =>
      supabase
        .from('employees')
        .select('id, employee_code, first_name, middle_name, last_name, display_name, department_id, employment_status, deleted_at')
        .eq('organization_id', JOY_ORG_ID)
        .is('deleted_at', null)
    ),
    fetchAll(() =>
      supabase
        .from('attendance_daily')
        .select('id, employee_id, shift_id, attendance_date, first_check_in, last_check_out, total_work_minutes, overtime_minutes, late_entry_minutes, status')
        .eq('organization_id', JOY_ORG_ID)
        .gte('attendance_date', '2026-12-01')
        .lte('attendance_date', '2026-12-16')
    ),
    fetchAll(() =>
      supabase
        .from('attendance_punches')
        .select('id, employee_id, punch_time, punch_type, punch_source')
        .eq('organization_id', JOY_ORG_ID)
        .gte('punch_time', '2026-11-30T18:30:00Z')
        .lt('punch_time', '2026-12-16T18:30:00Z')
        .order('punch_time', { ascending: true })
    ),
    fetchAll(() =>
      supabase
        .from('mis_report_recipients')
        .select('name, email, phone, role_type, delivery_channels, workforce_scope')
        .eq('organization_id', JOY_ORG_ID)
        .eq('is_active', true)
    ),
  ]);

  const deptById = new Map(departments.map((d) => [d.id, (d.name || 'Unassigned').trim()]));
  const shiftById = new Map(shifts.map((s) => [s.id, s.code || s.name]));
  const emps = employees.map((e) => ({
    ...e,
    name: (e.display_name && e.display_name.trim()) || [e.first_name, e.middle_name, e.last_name].filter(Boolean).join(' ').trim() || e.employee_code || 'Unknown',
    dept: deptById.get(e.department_id) || 'Unassigned',
    statusLabel: e.employment_status === 'ACTIVE' ? 'ACTIVE' : 'LEFT',
  }));
  const deptNames = Array.from(new Set(emps.map((e) => e.dept))).sort();

  const pubDir = path.join('D:', 'web-app (2)', 'Joy PeopleHR', 'public');

  await buildExcelWorkbook({
    titlePrefix: 'Daily Attendance Report',
    dates: dateRange('2026-12-15', '2026-12-16'),
    outFile: path.join(pubDir, 'Joy_Corporate_Daily_Attendance_Report_15_16_Dec_2026.xlsx'),
    emps,
    deptNames,
    shiftById,
    dailyRows,
    punchRows,
    recipients,
  });

  await buildExcelWorkbook({
    titlePrefix: 'Weekly Attendance Report',
    dates: dateRange('2026-12-10', '2026-12-16'),
    outFile: path.join(pubDir, 'Joy_Corporate_Weekly_Attendance_Report_10_16_Dec_2026.xlsx'),
    emps,
    deptNames,
    shiftById,
    dailyRows,
    punchRows,
    recipients,
  });

  await buildExcelWorkbook({
    titlePrefix: 'Monthly Attendance Report',
    dates: dateRange('2026-12-01', '2026-12-16'),
    outFile: path.join(pubDir, 'Joy_Corporate_Monthly_Attendance_Report_Dec_2026.xlsx'),
    emps,
    deptNames,
    shiftById,
    dailyRows,
    punchRows,
    recipients,
  });

  await buildMonthlyPdf({
    dates: dateRange('2026-12-01', '2026-12-16'),
    outPdf: path.join(pubDir, 'Joy_Corporate_Attendance_Report_Dec_2026.pdf'),
    emps,
    deptNames,
    shiftById,
    dailyRows,
    punchRows,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
