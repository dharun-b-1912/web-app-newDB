const { createClient } = require('@supabase/supabase-js');
const ExcelJS = require('exceljs');
const path = require('path');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';

const supabase = createClient(supabaseUrl, supabaseKey);

const JAWIN_ORG_ID = 'c2946ee3-a16b-4691-8192-4f5a56ca5005';
const START_DATE = '2026-12-01';
const END_DATE = '2026-12-17';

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

function fmtCode(d) {
  if (!d) return '-';
  if (d.status === 'HALF_DAY') return 'HD';
  if (d.status === 'ABSENT') return 'A';
  if ((d.late_entry_minutes || 0) > 0) return 'L';
  return d.status === 'PRESENT' ? 'P' : '-';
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

async function main() {
  console.log('Pulling Jawin Technocrafts ADMS & employee attendance data...');
  const dates = dateRange(START_DATE, END_DATE);

  const [departments, shifts, devices, employees, dailyRows, punchRows, unmappedLogs] = await Promise.all([
    fetchAll(() => supabase.from('departments').select('id, name').eq('organization_id', JAWIN_ORG_ID)),
    fetchAll(() => supabase.from('shifts').select('id, name, code').eq('organization_id', JAWIN_ORG_ID)),
    fetchAll(() => supabase.from('biometric_devices').select('id, device_name, serial_number, is_active, last_heartbeat_at').eq('organization_id', JAWIN_ORG_ID)),
    fetchAll(() =>
      supabase
        .from('employees')
        .select('id, employee_code, first_name, middle_name, last_name, display_name, department_id, employment_status, work_email, phone, deleted_at')
        .eq('organization_id', JAWIN_ORG_ID)
        .is('deleted_at', null)
    ),
    fetchAll(() =>
      supabase
        .from('attendance_daily')
        .select('id, employee_id, shift_id, attendance_date, first_check_in, last_check_out, total_work_minutes, overtime_minutes, late_entry_minutes, status')
        .eq('organization_id', JAWIN_ORG_ID)
        .gte('attendance_date', START_DATE)
        .lte('attendance_date', END_DATE)
    ),
    fetchAll(() =>
      supabase
        .from('attendance_punches')
        .select('id, employee_id, device_id, punch_time, punch_type, punch_source, verification_mode, attendance_date')
        .eq('organization_id', JAWIN_ORG_ID)
        .gte('attendance_date', START_DATE)
        .lte('attendance_date', END_DATE)
        .order('punch_time', { ascending: true })
    ),
    fetchAll(() =>
      supabase
        .from('attendance_ingestion_audit_logs')
        .select('device_id, outcome, reason, raw_payload, received_at')
        .eq('organization_id', JAWIN_ORG_ID)
        .order('received_at', { ascending: false })
    ),
  ]);

  const deptById = new Map(departments.map((d) => [d.id, (d.name || 'Unassigned').trim()]));
  const shiftById = new Map(shifts.map((s) => [s.id, s.code || s.name]));
  const emps = employees
    .map((e) => ({
      ...e,
      name: (e.display_name && e.display_name.trim()) || [e.first_name, e.middle_name, e.last_name].filter(Boolean).join(' ').trim() || e.employee_code || 'Unknown',
      dept: deptById.get(e.department_id) || 'Unassigned',
      statusLabel: e.employment_status === 'ACTIVE' ? 'ACTIVE' : e.employment_status || 'LEFT',
    }))
    .sort((a, b) => (a.employee_code || '').localeCompare(b.employee_code || ''));

  const empById = new Map(emps.map((e) => [e.id, e]));
  const deptNames = Array.from(new Set(emps.map((e) => e.dept))).sort();

  const dailyByEmpDate = new Map();
  for (const d of dailyRows) {
    if (!dailyByEmpDate.has(d.employee_id)) dailyByEmpDate.set(d.employee_id, new Map());
    dailyByEmpDate.get(d.employee_id).set(d.attendance_date, d);
  }

  const punchesByDate = {};
  for (const dt of dates) punchesByDate[dt] = [];
  for (const p of punchRows) {
    const dt = p.attendance_date || toISTParts(p.punch_time).dateStr;
    if (punchesByDate[dt]) punchesByDate[dt].push(p);
  }

  const activeEmps = emps.filter((e) => e.employment_status === 'ACTIVE').length;
  const leftEmps = emps.length - activeEmps;
  const periodLabel = `${fmtDateLabels(START_DATE).full} – ${fmtDateLabels(END_DATE).full}`;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'JOY PeopleHR';
  wb.created = new Date();

  // 1. 1_Overview_&_ADMS_Devices
  const s1 = wb.addWorksheet('1_Overview_&_ADMS');
  s1.views = [{ state: 'normal', showGridLines: true }];
  s1.mergeCells('A1:H1');
  s1.getCell('A1').value = `JAWIN TECHNOCRAFTS — ADMS & BIOMETRIC ATTENDANCE REPORT (${periodLabel})`;
  s1.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s1.getRow(1).height = 24;
  s1.mergeCells('A2:H2');
  s1.getCell('A2').value = `Active Employees: ${activeEmps} | Left/Resigned: ${leftEmps} | Total Daily Records: ${dailyRows.length} | Total Punches: ${punchRows.length}`;
  s1.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s1.getRow(2).height = 18;

  s1.getCell('A4').value = 'A. DEPARTMENT-WISE SUMMARY';
  s1.getCell('A4').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  const s1Hdr = s1.getRow(5);
  s1Hdr.height = 24;
  ['Department', 'Active Staff', 'Left Staff', 'Present Days', 'Absent Days', 'Late Marks', 'Worked (Hrs)', 'OT (Hrs)'].forEach((h, i) => {
    const c = s1Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });

  let tA = 0, tL = 0, tP = 0, tAb = 0, tLt = 0, tW = 0, tOt = 0;
  deptNames.forEach((dept, idx) => {
    const dEmps = emps.filter((e) => e.dept === dept);
    const a = dEmps.filter((e) => e.employment_status === 'ACTIVE').length;
    const l = dEmps.length - a;
    const ids = new Set(dEmps.map((e) => e.id));
    const dd = dailyRows.filter((d) => ids.has(d.employee_id));
    const p = dd.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const ab = dd.filter((d) => d.status === 'ABSENT').length;
    const lt = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const w = dd.reduce((acc, d) => acc + (d.total_work_minutes || 0), 0);
    const ot = dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    tA += a; tL += l; tP += p; tAb += ab; tLt += lt; tW += w; tOt += ot;
    const r = s1.getRow(6 + idx);
    r.height = 20;
    r.values = [dept, a, l, p, ab, lt, round2(w / 60), round2(ot / 60)];
    styleDataRow(r, idx % 2 === 1, false);
    for (let c = 2; c <= 8; c++) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(7).numFmt = '0.00';
    r.getCell(8).numFmt = '0.00';
  });
  const totRow = s1.getRow(6 + deptNames.length);
  totRow.height = 22;
  totRow.values = ['TOTAL', tA, tL, tP, tAb, tLt, round2(tW / 60), round2(tOt / 60)];
  styleDataRow(totRow, false, true);
  for (let c = 2; c <= 8; c++) totRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
  totRow.getCell(7).numFmt = '0.00';
  totRow.getCell(8).numFmt = '0.00';

  const devStart = 8 + deptNames.length;
  s1.getCell(`A${devStart}`).value = 'B. ADMS BIOMETRIC DEVICES';
  s1.getCell(`A${devStart}`).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  const devHdr = s1.getRow(devStart + 1);
  devHdr.height = 24;
  ['Device Name', 'Serial Number', 'Active', 'Last Heartbeat (IST)', 'Unmapped Audit Logs'].forEach((h, i) => {
    const c = devHdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF334155', 10);
  });
  devices.forEach((dev, idx) => {
    const hb = dev.last_heartbeat_at ? toISTParts(dev.last_heartbeat_at) : { dateStr: '', time12: '' };
    const r = s1.getRow(devStart + 2 + idx);
    r.height = 20;
    r.values = [dev.device_name, dev.serial_number, dev.is_active ? 'YES' : 'NO', hb.dateStr ? `${hb.dateStr} ${hb.time12}` : '-', unmappedLogs.length];
    styleDataRow(r, idx % 2 === 1, false);
  });
  s1.columns = [{ width: 28 }, { width: 18 }, { width: 12 }, { width: 24 }, { width: 18 }, { width: 12 }, { width: 14 }, { width: 12 }];

  // 2. 2_Date_Day_Summary
  const s2 = wb.addWorksheet('2_Date_Day_Summary');
  s2.views = [{ state: 'frozen', xSplit: 2, ySplit: 4, topLeftCell: 'C5', showGridLines: true }];
  s2.mergeCells('A1:I1');
  s2.getCell('A1').value = `JAWIN TECHNOCRAFTS — DATE & DAY SUMMARY (${periodLabel})`;
  s2.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s2.getRow(1).height = 24;
  s2.mergeCells('A2:I2');
  s2.getCell('A2').value = 'Daily Present / Late / Punches / Live ADMS vs Offline .DAT / OT';
  s2.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s2.getRow(2).height = 18;
  const s2Hdr = s2.getRow(4);
  s2Hdr.height = 24;
  ['Date', 'Day', 'Present', 'Absent', 'Late', 'Total Punches', 'Live ADMS', 'Offline .DAT', 'OT (Hrs)'].forEach((h, i) => {
    const c = s2Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  dates.forEach((dt, idx) => {
    const meta = fmtDateLabels(dt);
    const dd = dailyRows.filter((d) => d.attendance_date === dt);
    const pres = dd.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const abs = dd.filter((d) => d.status === 'ABSENT').length;
    const late = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const ot = dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    const dp = punchesByDate[dt] || [];
    const liveCnt = dp.filter((p) => p.punch_source === 'BIOMETRIC').length;
    const datCnt = dp.filter((p) => p.punch_source === 'BIOMETRIC_OFFLINE_DAT').length;
    const r = s2.getRow(5 + idx);
    r.height = 20;
    r.values = [meta.full, meta.dayFull, pres, abs, late, dp.length, liveCnt, datCnt, round2(ot / 60)];
    styleDataRow(r, idx % 2 === 1, false);
    for (let c = 3; c <= 9; c++) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(9).numFmt = '0.00';
  });
  s2.autoFilter = `A4:I${4 + dates.length}`;
  s2.columns = [{ width: 14 }, { width: 12 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 14 }, { width: 12 }, { width: 13 }, { width: 11 }];

  // 3. 3_Attendance_Matrix (All 60 employees sorted by Emp ID)
  const s3 = wb.addWorksheet('3_Attendance_Matrix');
  s3.views = [{ state: 'frozen', xSplit: 5, ySplit: 4, topLeftCell: 'F5', showGridLines: true }];
  const s3Cols = 9 + dates.length;
  s3.mergeCells(1, 1, 1, s3Cols);
  s3.getCell('A1').value = `JAWIN TECHNOCRAFTS — EMPLOYEE ID-WISE ATTENDANCE MATRIX (${periodLabel})`;
  s3.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s3.getRow(1).height = 24;
  s3.mergeCells(2, 1, 2, s3Cols);
  s3.getCell('A2').value = 'P = Present | L = Late | HD = Half Day | A = Absent | - = No Record';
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
  emps.forEach((emp, idx) => {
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
    for (let c = 1; c <= s3Cols; c++) if (c !== 3 && c !== 4) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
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
  s3.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + emps.length, column: s3Cols } };
  s3.columns = [{ width: 7 }, { width: 12 }, { width: 26 }, { width: 22 }, { width: 10 }, ...dates.map(() => ({ width: 8 })), { width: 10 }, { width: 10 }, { width: 10 }, { width: 11 }];

  // 4. 4_Daily_In_Out_Log
  const s4 = wb.addWorksheet('4_Daily_In_Out_Log');
  s4.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];
  s4.mergeCells('A1:K1');
  s4.getCell('A1').value = `JAWIN TECHNOCRAFTS — DAILY CHECK-IN & CHECK-OUT LOG (${periodLabel})`;
  s4.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s4.getRow(1).height = 24;
  s4.mergeCells('A2:K2');
  s4.getCell('A2').value = `All ${dailyRows.length} daily records in 12-hour IST`;
  s4.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s4.getRow(2).height = 18;
  const s4Hdr = s4.getRow(4);
  s4Hdr.height = 24;
  ['Date', 'Day', 'Emp ID', 'Employee Name', 'Department', 'Shift', 'Status', 'In Time (IST)', 'Out Time (IST)', 'Worked (Hrs)', 'OT (Hrs)'].forEach((h, i) => {
    const c = s4Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  const sortedDaily = [...dailyRows].sort((a, b) => {
    if (a.attendance_date !== b.attendance_date) return b.attendance_date.localeCompare(a.attendance_date);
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
  s4.columns = [{ width: 14 }, { width: 12 }, { width: 12 }, { width: 26 }, { width: 22 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 13 }, { width: 11 }];

  // 5. 5_Raw_Punches (All ADMS + Offline DAT + Mobile punches)
  const s5 = wb.addWorksheet('5_Raw_Punches');
  s5.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];
  s5.mergeCells('A1:I1');
  s5.getCell('A1').value = `JAWIN TECHNOCRAFTS — RAW BIOMETRIC & ADMS PUNCH LOGS (${periodLabel})`;
  s5.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s5.getRow(1).height = 24;
  s5.mergeCells('A2:I2');
  s5.getCell('A2').value = `All ${punchRows.length} punches in 12-hour IST`;
  s5.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s5.getRow(2).height = 18;
  const s5Hdr = s5.getRow(4);
  s5Hdr.height = 24;
  ['Date', 'Day', 'Time (IST)', 'Emp ID', 'Employee Name', 'Department', 'Punch Type', 'Source', 'Verify Mode'].forEach((h, i) => {
    const c = s5Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  punchRows.forEach((p, idx) => {
    const emp = empById.get(p.employee_id) || {};
    const { dateStr, time12 } = toISTParts(p.punch_time);
    const meta = fmtDateLabels(p.attendance_date || dateStr);
    const r = s5.getRow(5 + idx);
    r.height = 19;
    r.values = [meta.full, meta.dayFull, time12, emp.employee_code || '', emp.name || 'Unknown', emp.dept || '', p.punch_type || '', p.punch_source || '', p.verification_mode || ''];
    styleDataRow(r, idx % 2 === 1, false);
    [1, 3, 4, 7, 8, 9].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
  });
  s5.autoFilter = `A4:I${4 + punchRows.length}`;
  s5.columns = [{ width: 14 }, { width: 12 }, { width: 13 }, { width: 12 }, { width: 26 }, { width: 22 }, { width: 13 }, { width: 22 }, { width: 13 }];

  // 6. 6_Employee_ID_Summary
  const s6 = wb.addWorksheet('6_Employee_ID_Summary');
  s6.views = [{ state: 'frozen', xSplit: 3, ySplit: 4, topLeftCell: 'D5', showGridLines: true }];
  s6.mergeCells('A1:L1');
  s6.getCell('A1').value = `JAWIN TECHNOCRAFTS — EMPLOYEE MASTER & ATTENDANCE SUMMARY (${periodLabel})`;
  s6.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s6.getRow(1).height = 24;
  s6.mergeCells('A2:L2');
  s6.getCell('A2').value = `All ${emps.length} employees sorted by Emp ID`;
  s6.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s6.getRow(2).height = 18;
  const s6Hdr = s6.getRow(4);
  s6Hdr.height = 24;
  ['S.No', 'Emp ID', 'Employee Name', 'Department', 'Status', 'Phone', 'Present Days', 'Half Days', 'Late Marks', 'Total Punches', 'Worked (Hrs)', 'OT (Hrs)'].forEach((h, i) => {
    const c = s6Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  emps.forEach((emp, idx) => {
    const dd = dailyRows.filter((d) => d.employee_id === emp.id);
    const pp = punchRows.filter((p) => p.employee_id === emp.id);
    const pres = dd.filter((d) => d.status === 'PRESENT').length;
    const hd = dd.filter((d) => d.status === 'HALF_DAY').length;
    const late = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const wMin = dd.reduce((acc, d) => acc + (d.total_work_minutes || 0), 0);
    const oMin = dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    const r = s6.getRow(5 + idx);
    r.height = 19;
    r.values = [idx + 1, emp.employee_code, emp.name, emp.dept, emp.statusLabel, emp.phone || '', pres + hd, hd, late, pp.length, round2(wMin / 60), round2(oMin / 60)];
    styleDataRow(r, idx % 2 === 1, false);
    [1, 2, 5, 6, 7, 8, 9, 10, 11, 12].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
    r.getCell(11).numFmt = '0.00';
    r.getCell(12).numFmt = '0.00';
  });
  s6.autoFilter = `A4:L${4 + emps.length}`;
  s6.columns = [{ width: 7 }, { width: 12 }, { width: 26 }, { width: 22 }, { width: 10 }, { width: 14 }, { width: 13 }, { width: 11 }, { width: 11 }, { width: 13 }, { width: 13 }, { width: 11 }];

  const outFile = path.join('D:', 'web-app (2)', 'Joy PeopleHR', 'public', 'Jawin_Technocrafts_ADMS_Attendance_Report_Dec_2026.xlsx');
  await wb.xlsx.writeFile(outFile);
  console.log('Generated:', outFile);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
