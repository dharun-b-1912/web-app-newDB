const { createClient } = require('@supabase/supabase-js');
const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';

const supabase = createClient(supabaseUrl, supabaseKey);

const JOY_ORG_ID = '0c621892-e938-4707-9957-13534ea32c19';
const TODAY = '2026-12-16';
const TODAY_LABEL = '16-Dec-2026';
const TODAY_DAY = 'Wednesday';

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

function safeSheetName(name) {
  return name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
}

async function main() {
  // 1. Add Dharun (dharun@joyglobalcorp.com) to mis_report_recipients
  const now = new Date().toISOString();
  const { data: recData, error: recErr } = await supabase
    .from('mis_report_recipients')
    .upsert(
      {
        organization_id: JOY_ORG_ID,
        employee_id: '0ce6436c-e9b4-4e0e-9102-93ea238be0df',
        name: 'DHARUN B',
        email: 'dharun@joyglobalcorp.com',
        phone: '919944399088',
        designation: 'DIGITAL MARKETING',
        department_id: '2a5f0b0b-7262-4894-9a5e-51ea09694bbf',
        role_type: 'RECIPIENT',
        permitted_report_types: ['MORNING_CHECKIN', 'EVENING_FINAL', 'DAILY', 'WEEKLY', 'MONTHLY'],
        delivery_channels: ['EMAIL', 'WHATSAPP'],
        scheduled_morning: true,
        scheduled_evening: true,
        scheduled_weekly: true,
        scheduled_monthly: true,
        allow_bot_self_service: true,
        workforce_scope: 'ORGANIZATION',
        is_verified: true,
        is_active: true,
        verified_at: now,
        updated_at: now,
      },
      { onConflict: 'organization_id,phone' }
    )
    .select()
    .single();
  if (recErr) throw new Error(`Failed to add Dharun: ${recErr.message}`);
  console.log('Added/updated recipient:', recData.name, recData.email, recData.phone);

  // 2. Fetch strictly TODAY (2026-12-16) data for Joy Corporate
  const [
    { data: departments },
    { data: shifts },
    { data: employees },
    { data: dailyRows },
    { data: punchRowsRaw },
    { data: recipients },
  ] = await Promise.all([
    supabase.from('departments').select('id, name').eq('organization_id', JOY_ORG_ID),
    supabase.from('shifts').select('id, name, code').eq('organization_id', JOY_ORG_ID),
    supabase
      .from('employees')
      .select('id, employee_code, first_name, middle_name, last_name, display_name, department_id, employment_status, deleted_at')
      .eq('organization_id', JOY_ORG_ID)
      .is('deleted_at', null),
    supabase
      .from('attendance_daily')
      .select('id, employee_id, shift_id, attendance_date, first_check_in, last_check_out, total_work_minutes, overtime_minutes, late_entry_minutes, status')
      .eq('organization_id', JOY_ORG_ID)
      .eq('attendance_date', TODAY),
    supabase
      .from('attendance_punches')
      .select('id, employee_id, punch_time, punch_type, punch_source')
      .eq('organization_id', JOY_ORG_ID)
      .gte('punch_time', '2026-12-15T18:30:00Z')
      .lt('punch_time', '2026-12-16T18:30:00Z')
      .order('punch_time', { ascending: true }),
    supabase
      .from('mis_report_recipients')
      .select('name, email, phone, role_type, delivery_channels, workforce_scope')
      .eq('organization_id', JOY_ORG_ID)
      .eq('is_active', true),
  ]);

  const punchRows = (punchRowsRaw || []).filter((p) => toISTParts(p.punch_time).dateStr === TODAY);
  const deptById = new Map((departments || []).map((d) => [d.id, (d.name || 'Unassigned').trim()]));
  const shiftById = new Map((shifts || []).map((s) => [s.id, s.code || s.name]));
  const emps = (employees || []).map((e) => ({
    ...e,
    name: (e.display_name && e.display_name.trim()) || [e.first_name, e.middle_name, e.last_name].filter(Boolean).join(' ').trim() || e.employee_code || 'Unknown',
    dept: deptById.get(e.department_id) || 'Unassigned',
    statusLabel: e.employment_status === 'ACTIVE' ? 'ACTIVE' : 'LEFT',
  }));
  const empById = new Map(emps.map((e) => [e.id, e]));
  const empsByCode = [...emps].sort((a, b) => (a.employee_code || '').localeCompare(b.employee_code || ''));
  const deptNames = Array.from(new Set(emps.map((e) => e.dept))).sort();

  const dailyByEmp = new Map((dailyRows || []).map((d) => [d.employee_id, d]));
  const activeEmps = emps.filter((e) => e.employment_status === 'ACTIVE').length;
  const leftEmps = emps.length - activeEmps;
  const recipientSummary = (recipients || []).map((r) => `${r.name} (${r.email || r.phone})`).join(', ');

  // 3. Build single multi-sheet Excel for TODAY ONLY (16-Dec-2026)
  const wb = new ExcelJS.Workbook();
  wb.creator = 'JOY PeopleHR';
  wb.created = new Date();

  // Sheet 1: 1_Overview_&_Hierarchy
  const s1 = wb.addWorksheet('1_Overview_&_Hierarchy');
  s1.views = [{ state: 'normal', showGridLines: true }];
  s1.mergeCells('A1:H1');
  s1.getCell('A1').value = `JOY CORPORATE SOLUTIONS — TODAY'S ATTENDANCE REPORT (${TODAY_LABEL})`;
  s1.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s1.getRow(1).height = 24;
  s1.mergeCells('A2:H2');
  s1.getCell('A2').value = `Active Employees: ${activeEmps} | Left: ${leftEmps} | Today Daily Records: ${dailyRows.length} | Today Raw Punches: ${punchRows.length}`;
  s1.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s1.getRow(2).height = 18;
  s1.getCell('A4').value = 'A. DEPARTMENT-WISE SUMMARY (16-DEC-2026)';
  s1.getCell('A4').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };

  const s1Hdr = s1.getRow(5);
  s1Hdr.height = 24;
  ['Department', 'Active Staff', 'Left Staff', 'Present Today', 'Absent Today', 'Late Marks', 'OT (Hrs)', 'Recipients'].forEach((h, i) => {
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
    const dd = (dailyRows || []).filter((d) => ids.has(d.employee_id));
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
  s1.columns = [{ width: 22 }, { width: 14 }, { width: 12 }, { width: 15 }, { width: 14 }, { width: 12 }, { width: 12 }, { width: 52 }];

  // Sheet 2: 2_Date_Day_Summary
  const s2 = wb.addWorksheet('2_Date_Day_Summary');
  s2.views = [{ state: 'frozen', xSplit: 2, ySplit: 4, topLeftCell: 'C5', showGridLines: true }];
  const s2Cols = 6 + deptNames.length;
  s2.mergeCells(1, 1, 1, s2Cols);
  s2.getCell('A1').value = `JOY CORPORATE SOLUTIONS — TODAY'S DATE SUMMARY (${TODAY_LABEL})`;
  s2.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s2.getRow(1).height = 24;
  s2.mergeCells(2, 1, 2, s2Cols);
  s2.getCell('A2').value = 'Today Present / Absent / Punches / OT & Department-wise Headcount';
  s2.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s2.getRow(2).height = 18;
  const s2Hdr = s2.getRow(4);
  s2Hdr.height = 24;
  ['Date', 'Day', 'Present', 'Absent', 'Punches', 'OT (Hrs)', ...deptNames].forEach((h, i) => {
    const c = s2Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  const presToday = (dailyRows || []).filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY');
  const absToday = (dailyRows || []).filter((d) => d.status === 'ABSENT');
  const otToday = (dailyRows || []).reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
  const dCounts = deptNames.map((dn) => presToday.filter((d) => empById.get(d.employee_id)?.dept === dn).length);
  const r2 = s2.getRow(5);
  r2.height = 20;
  r2.values = [TODAY_LABEL, TODAY_DAY, presToday.length, absToday.length, punchRows.length, round2(otToday / 60), ...dCounts];
  styleDataRow(r2, false, false);
  for (let c = 3; c <= s2Cols; c++) r2.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
  r2.getCell(6).numFmt = '0.00';
  s2.autoFilter = { from: { row: 4, column: 1 }, to: { row: 5, column: s2Cols } };
  s2.columns = [{ width: 14 }, { width: 12 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 11 }, ...deptNames.map((d) => ({ width: Math.max(13, d.length + 3) }))];

  // Sheet 3: 3_Attendance_Matrix (Employee ID-wise)
  const s3 = wb.addWorksheet('3_Attendance_Matrix');
  s3.views = [{ state: 'frozen', xSplit: 5, ySplit: 4, topLeftCell: 'F5', showGridLines: true }];
  s3.mergeCells('A1:J1');
  s3.getCell('A1').value = `JOY CORPORATE SOLUTIONS — TODAY'S ATTENDANCE MATRIX (${TODAY_LABEL})`;
  s3.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s3.getRow(1).height = 24;
  s3.mergeCells('A2:J2');
  s3.getCell('A2').value = 'Sorted by Emp ID | P = Present | L = Late | HD = Half Day | A = Absent | - = Not Marked';
  s3.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s3.getRow(2).height = 18;
  const r3Hdr = ['S.No', 'Emp ID', 'Employee Name', 'Department', 'Status', '16-Dec', 'Present', 'Absent', 'Late', 'OT (Hrs)'];
  const r4Hdr = ['', '', '', '', '', 'Wed', 'Days', 'Days', 'Days', 'Hrs'];
  s3.getRow(3).height = 22;
  s3.getRow(4).height = 20;
  r3Hdr.forEach((h, i) => {
    styleHeaderCell(s3.getRow(3).getCell(i + 1), 'FF1E293B', 10);
    s3.getRow(3).getCell(i + 1).value = h;
    styleHeaderCell(s3.getRow(4).getCell(i + 1), i >= 5 ? 'FF334155' : 'FF1E293B', 9);
    s3.getRow(4).getCell(i + 1).value = r4Hdr[i];
  });
  empsByCode.forEach((emp, idx) => {
    const d = dailyByEmp.get(emp.id);
    const code = fmtCode(d);
    const pDays = d && (d.status === 'PRESENT' || d.status === 'HALF_DAY') ? 1 : 0;
    const aDays = d && d.status === 'ABSENT' ? 1 : 0;
    const lDays = d && (d.late_entry_minutes || 0) > 0 ? 1 : 0;
    const r = s3.getRow(5 + idx);
    r.height = 19;
    r.values = [idx + 1, emp.employee_code, emp.name, emp.dept, emp.statusLabel, code, pDays, aDays, lDays, round2((d?.overtime_minutes || 0) / 60)];
    styleDataRow(r, idx % 2 === 1, false);
    for (let c = 1; c <= 10; c++) if (c !== 3 && c !== 4) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(10).numFmt = '0.00';
    const c6 = r.getCell(6);
    if (code === 'P') {
      c6.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
      c6.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
    } else if (code === 'L' || code === 'HD') {
      c6.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      c6.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
    } else {
      c6.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      c6.font = { name: 'Calibri', size: 10, color: { argb: 'FF64748B' } };
    }
  });
  s3.autoFilter = `A4:J${4 + empsByCode.length}`;
  s3.columns = [{ width: 7 }, { width: 12 }, { width: 26 }, { width: 20 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 11 }];

  // Sheet 4: 4_Daily_In_Out_Log
  const s4 = wb.addWorksheet('4_Daily_In_Out_Log');
  s4.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];
  s4.mergeCells('A1:K1');
  s4.getCell('A1').value = `JOY CORPORATE SOLUTIONS — TODAY'S CHECK-IN & CHECK-OUT LOG (${TODAY_LABEL})`;
  s4.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s4.getRow(1).height = 24;
  s4.mergeCells('A2:K2');
  s4.getCell('A2').value = `All ${dailyRows.length} entries for ${TODAY_LABEL} in 12-hour IST`;
  s4.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s4.getRow(2).height = 18;
  const s4Hdr = s4.getRow(4);
  s4Hdr.height = 24;
  ['Date', 'Day', 'Emp ID', 'Employee Name', 'Department', 'Shift', 'Status', 'In Time (IST)', 'Out Time (IST)', 'Worked (Hrs)', 'OT (Hrs)'].forEach((h, i) => {
    const c = s4Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  const sortedDaily = [...(dailyRows || [])].sort((a, b) => (empById.get(a.employee_id)?.employee_code || '').localeCompare(empById.get(b.employee_id)?.employee_code || ''));
  sortedDaily.forEach((d, idx) => {
    const emp = empById.get(d.employee_id) || {};
    const r = s4.getRow(5 + idx);
    r.height = 19;
    r.values = [
      TODAY_LABEL,
      TODAY_DAY,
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

  // Sheet 5: 5_Raw_Punches
  const s5 = wb.addWorksheet('5_Raw_Punches');
  s5.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];
  s5.mergeCells('A1:H1');
  s5.getCell('A1').value = `JOY CORPORATE SOLUTIONS — TODAY'S RAW PUNCHES (${TODAY_LABEL})`;
  s5.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s5.getRow(1).height = 24;
  s5.mergeCells('A2:H2');
  s5.getCell('A2').value = `All ${punchRows.length} punches for ${TODAY_LABEL} in 12-hour IST`;
  s5.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s5.getRow(2).height = 18;
  const s5Hdr = s5.getRow(4);
  s5Hdr.height = 24;
  ['Date', 'Day', 'Time (IST)', 'Emp ID', 'Employee Name', 'Department', 'Punch Type', 'Source'].forEach((h, i) => {
    const c = s5Hdr.getCell(i + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });
  punchRows.forEach((p, idx) => {
    const emp = empById.get(p.employee_id) || {};
    const { time12 } = toISTParts(p.punch_time);
    const r = s5.getRow(5 + idx);
    r.height = 19;
    r.values = [TODAY_LABEL, TODAY_DAY, time12, emp.employee_code || '', emp.name || 'Unknown', emp.dept || '', p.punch_type || '', p.punch_source || ''];
    styleDataRow(r, idx % 2 === 1, false);
    [1, 3, 4, 7, 8].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
  });
  s5.autoFilter = `A4:H${4 + punchRows.length}`;
  s5.columns = [{ width: 14 }, { width: 12 }, { width: 13 }, { width: 12 }, { width: 26 }, { width: 20 }, { width: 14 }, { width: 14 }];

  // Sheet 6+: Department-wise sheets
  for (const dept of deptNames) {
    const dEmps = empsByCode.filter((e) => e.dept === dept);
    if (dEmps.length === 0) continue;
    const ws = wb.addWorksheet(safeSheetName(`Dept_${dept}`));
    ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 4, topLeftCell: 'D5', showGridLines: true }];
    ws.mergeCells('A1:J1');
    ws.getCell('A1').value = `JOY CORPORATE — ${dept.toUpperCase()} (${TODAY_LABEL})`;
    ws.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    ws.getRow(1).height = 24;
    ws.mergeCells('A2:J2');
    ws.getCell('A2').value = `Employees: ${dEmps.length} | Today Only (${TODAY_LABEL})`;
    ws.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    ws.getRow(2).height = 18;
    const hdr = ws.getRow(4);
    hdr.height = 24;
    ['S.No', 'Emp ID', 'Employee Name', 'Status', 'Today Code', 'Attendance Status', 'In (IST)', 'Out (IST)', 'Worked (Hrs)', 'OT (Hrs)'].forEach((h, i) => {
      const c = hdr.getCell(i + 1);
      c.value = h;
      styleHeaderCell(c, 'FF1E293B', 10);
    });
    dEmps.forEach((emp, idx) => {
      const d = dailyByEmp.get(emp.id);
      const r = ws.getRow(5 + idx);
      r.height = 19;
      r.values = [
        idx + 1,
        emp.employee_code,
        emp.name,
        emp.statusLabel,
        fmtCode(d),
        d?.status || 'NOT_MARKED',
        d?.first_check_in ? toISTParts(d.first_check_in).time12 : '-',
        d?.last_check_out ? toISTParts(d.last_check_out).time12 : '-',
        round2((d?.total_work_minutes || 0) / 60),
        round2((d?.overtime_minutes || 0) / 60),
      ];
      styleDataRow(r, idx % 2 === 1, false);
      [1, 2, 4, 5, 6, 7, 8, 9, 10].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
      r.getCell(9).numFmt = '0.00';
      r.getCell(10).numFmt = '0.00';
    });
    ws.autoFilter = `A4:J${4 + dEmps.length}`;
    ws.columns = [{ width: 7 }, { width: 12 }, { width: 26 }, { width: 10 }, { width: 12 }, { width: 16 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 11 }];
  }

  const outFile = path.join('D:', 'web-app (2)', 'Joy PeopleHR', 'public', 'Joy_Corporate_Today_Attendance_Report_16_Dec_2026.xlsx');
  await wb.xlsx.writeFile(outFile);
  console.log(`Generated Today Excel (${wb.worksheets.length} sheets):`, outFile);

  // 4. Send to dharun@joyglobalcorp.com via Resend
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) throw new Error('RESEND_API_KEY missing in .env');

  const fileB64 = fs.readFileSync(outFile).toString('base64');
  const emailResp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Joy PeopleHR <noreply@joypeoplehr.com>',
      to: ['dharun@joyglobalcorp.com'],
      subject: `Joy Corporate Solutions — Today's Attendance Report (${TODAY_LABEL})`,
      html: `
        <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5;">
          <h2 style="margin-bottom: 6px;">Joy Corporate Solutions — Today's Attendance Report (${TODAY_LABEL})</h2>
          <p>Hi Dharun,</p>
          <p>Please find attached today's (<b>${TODAY_LABEL}</b>) multi-sheet attendance workbook with live records only:</p>
          <ul>
            <li><b>Active Employees:</b> ${activeEmps} (Left: ${leftEmps})</li>
            <li><b>Present Today:</b> ${presToday.length}</li>
            <li><b>Today Raw Punches:</b> ${punchRows.length}</li>
            <li><b>Sheets Included:</b> Overview & Hierarchy, Date Summary, Employee ID-Wise Matrix, Daily In/Out Log (12-hr IST), Raw Punches, and Department-Wise Breakdowns (${wb.worksheets.length} sheets total)</li>
          </ul>
          <p>Regards,<br/><b>JOY PeopleHR</b></p>
        </div>
      `,
      attachments: [
        {
          filename: 'Joy_Corporate_Today_Attendance_Report_16_Dec_2026.xlsx',
          content: fileB64,
        },
      ],
    }),
  });

  const respJson = await emailResp.json();
  console.log('Resend status:', emailResp.status, respJson);
  if (!emailResp.ok) throw new Error(`Resend failed: ${JSON.stringify(respJson)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
