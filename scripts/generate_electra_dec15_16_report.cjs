const { createClient } = require('@supabase/supabase-js');
const ExcelJS = require('exceljs');
const path = require('path');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';

const supabase = createClient(supabaseUrl, supabaseKey);

const ELECTRA_ORG_ID = 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
const DATES = ['2026-12-15', '2026-12-16'];
const DATE_LABELS = {
  '2026-12-15': { full: '15-Dec-2026', short: '15-Dec', dayFull: 'Tuesday', dayShort: 'Tue' },
  '2026-12-16': { full: '16-Dec-2026', short: '16-Dec', dayFull: 'Wednesday', dayShort: 'Wed' },
};

const DEPT_ORDER = [
  'BESS',
  'B-PACK',
  'MPL (Stores)',
  'QC',
  'E-BOX',
  'House Keeping',
  'Maintenance',
  'IT',
  'EHS',
];

const DEPT_RECIPIENTS = {
  BESS: 'Sathish.kumar@electraev.com, Nirmal.kumar@electraev.com',
  'B-PACK': 'Sakthivel.g@electraev.com, Dinesh.kumar@electraev.com, Gunasekaran.k@electraev.com',
  'MPL (Stores)': 'Srinath@electraev.com, Lenin.rajkumar@electraev.com, Utthirasamy@electraev.com',
  QC: 'Overall HR/Admin Only',
  'E-BOX': 'Kannan.m@electraev.com, Drivetrain@electraev.com',
  'House Keeping': 'Overall HR/Admin Only',
  Maintenance: 'Overall HR/Admin Only',
  IT: 'Overall HR/Admin Only',
  EHS: 'Overall HR/Admin Only',
};

const HIERARCHY_ROWS = [
  ['HR / Admin (Overall)', 'Bavithra@electraev.com', 'OVERALL', 'All 9 Departments', 'SHIFT-1 (06:30/15:00), GEN-01 (09:00/17:30), SHIFT-2 (15:00/23:30), SHIFT-3 (23:30/06:30)', 'Active Now'],
  ['HR / Admin (Overall)', 'Meganathan@electraev.com', 'OVERALL', 'All 9 Departments', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['B-Pack Leads', 'Sakthivel.g@electraev.com', 'DEPARTMENT', 'B-PACK Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['B-Pack Leads', 'Dinesh.kumar@electraev.com', 'DEPARTMENT', 'B-PACK Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['B-Pack Leads', 'Gunasekaran.k@electraev.com', 'DEPARTMENT', 'B-PACK Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['E-Box / Drivetrain', 'Kannan.m@electraev.com', 'DEPARTMENT', 'E-BOX Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['E-Box / Drivetrain', 'Drivetrain@electraev.com', 'DEPARTMENT', 'E-BOX Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['Stores - MPL Leads', 'Srinath@electraev.com', 'DEPARTMENT', 'MPL (Stores) Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['Stores - MPL Leads', 'Lenin.rajkumar@electraev.com', 'DEPARTMENT', 'MPL (Stores) Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['Stores - MPL Leads', 'Utthirasamy@electraev.com', 'DEPARTMENT', 'MPL (Stores) Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['BESS Leads', 'Sathish.kumar@electraev.com', 'DEPARTMENT', 'BESS Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
  ['BESS Leads', 'Nirmal.kumar@electraev.com', 'DEPARTMENT', 'BESS Only', 'SHIFT-1, GEN-01, SHIFT-2, SHIFT-3', 'Active Now (From 15-Dec-2026)'],
];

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

function normalizeDept(rawName) {
  if (!rawName) return 'Unassigned';
  if (rawName === 'MPL' || rawName === 'Stores') return 'MPL (Stores)';
  return rawName;
}

function getEmpName(e) {
  if (e.display_name && e.display_name.trim()) return e.display_name.trim();
  return [e.first_name, e.middle_name, e.last_name].filter(Boolean).join(' ').trim() || e.employee_code || 'Unknown';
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
    if (!cell.alignment) {
      cell.alignment = { vertical: 'middle' };
    }
  });
}

async function main() {
  console.log('Fetching Electra EV data from Supabase...');

  const [departments, shifts, employees, dailyRows, punchRows] = await Promise.all([
    fetchAll(() => supabase.from('departments').select('id, name').eq('organization_id', ELECTRA_ORG_ID)),
    fetchAll(() => supabase.from('shifts').select('id, name, code').eq('organization_id', ELECTRA_ORG_ID)),
    fetchAll(() =>
      supabase
        .from('employees')
        .select('id, employee_code, first_name, middle_name, last_name, display_name, department_id, employment_status, deleted_at')
        .eq('organization_id', ELECTRA_ORG_ID)
        .is('deleted_at', null)
    ),
    fetchAll(() =>
      supabase
        .from('attendance_daily')
        .select('id, employee_id, shift_id, attendance_date, first_check_in, last_check_out, total_work_minutes, overtime_minutes, late_entry_minutes, status')
        .eq('organization_id', ELECTRA_ORG_ID)
        .in('attendance_date', DATES)
    ),
    fetchAll(() =>
      supabase
        .from('attendance_punches')
        .select('id, employee_id, punch_time, punch_type, punch_source, attendance_date')
        .eq('organization_id', ELECTRA_ORG_ID)
        .gte('punch_time', '2026-12-14T18:30:00Z')
        .lt('punch_time', '2026-12-16T18:30:00Z')
        .order('punch_time', { ascending: true })
    ),
  ]);

  const deptById = new Map(departments.map((d) => [d.id, normalizeDept(d.name)]));
  const shiftById = new Map(shifts.map((s) => [s.id, s.code || s.name]));
  const empById = new Map();
  for (const e of employees) {
    empById.set(e.id, {
      ...e,
      name: getEmpName(e),
      dept: deptById.get(e.department_id) || 'Unassigned',
      statusLabel: e.employment_status === 'ACTIVE' ? 'ACTIVE' : 'LEFT',
    });
  }

  const activeEmps = employees.filter((e) => e.employment_status === 'ACTIVE').length;
  const leftEmps = employees.length - activeEmps;

  // Index daily records by employee_id -> date -> row
  const dailyByEmpDate = new Map();
  for (const d of dailyRows) {
    if (!dailyByEmpDate.has(d.employee_id)) dailyByEmpDate.set(d.employee_id, new Map());
    dailyByEmpDate.get(d.employee_id).set(d.attendance_date, d);
  }

  // Group punches by IST date
  const punchesByDate = { '2026-12-15': [], '2026-12-16': [] };
  for (const p of punchRows) {
    const { dateStr, time12 } = toISTParts(p.punch_time);
    if (punchesByDate[dateStr]) {
      punchesByDate[dateStr].push({ ...p, istDate: dateStr, istTime: time12 });
    }
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'JOY PeopleHR';
  wb.created = new Date();

  // =========================================================================
  // SHEET 1: 1_Overview_&_Hierarchy
  // =========================================================================
  const s1 = wb.addWorksheet('1_Overview_&_Hierarchy');
  s1.views = [{ state: 'normal', showGridLines: true }];

  s1.mergeCells('A1:H1');
  s1.getCell('A1').value = 'ELECTRA EV — ATTENDANCE & REPORT HIERARCHY (15 DEC – 16 DEC 2026)';
  s1.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s1.getRow(1).height = 24;

  s1.mergeCells('A2:H2');
  s1.getCell('A2').value = `Active Employees: ${activeEmps} | Left: ${leftEmps} | Total Daily Records: ${dailyRows.length} | Raw Punches: ${punchRows.length}`;
  s1.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s1.getRow(2).height = 18;

  s1.getCell('A4').value = 'A. DEPARTMENT-WISE SUMMARY';
  s1.getCell('A4').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };

  const s1Headers = [
    'Department',
    'Active Staff',
    'Left Staff',
    'Total Present Days',
    'Total Absent Days',
    'Late Marks',
    'Total OT (Hrs)',
    'Report Recipients',
  ];
  const s1HdrRow = s1.getRow(5);
  s1HdrRow.height = 24;
  s1Headers.forEach((h, idx) => {
    const c = s1HdrRow.getCell(idx + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });

  let totActive = 0;
  let totLeft = 0;
  let totPresent = 0;
  let totAbsent = 0;
  let totLate = 0;
  let totOtMin = 0;

  DEPT_ORDER.forEach((dept, idx) => {
    const deptEmps = Array.from(empById.values()).filter((e) => e.dept === dept);
    const active = deptEmps.filter((e) => e.employment_status === 'ACTIVE').length;
    const left = deptEmps.length - active;
    const empIds = new Set(deptEmps.map((e) => e.id));

    const deptDaily = dailyRows.filter((d) => empIds.has(d.employee_id));
    const present = deptDaily.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const absent = deptDaily.filter((d) => d.status === 'ABSENT').length;
    const late = deptDaily.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const otMin = deptDaily.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);

    totActive += active;
    totLeft += left;
    totPresent += present;
    totAbsent += absent;
    totLate += late;
    totOtMin += otMin;

    const r = s1.getRow(6 + idx);
    r.height = 20;
    r.values = [
      dept,
      active,
      left,
      present,
      absent,
      late,
      round2(otMin / 60),
      DEPT_RECIPIENTS[dept] || 'Overall HR/Admin Only',
    ];
    styleDataRow(r, idx % 2 === 1, false);
    for (let c = 2; c <= 7; c++) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(7).numFmt = '0.00';
  });

  const totRow = s1.getRow(6 + DEPT_ORDER.length);
  totRow.height = 22;
  totRow.values = [
    'TOTAL',
    totActive,
    totLeft,
    totPresent,
    totAbsent,
    totLate,
    round2(totOtMin / 60),
    'HR/Admin: Meganathan@electraev.com, Bavithra@electraev.com',
  ];
  styleDataRow(totRow, false, true);
  for (let c = 2; c <= 7; c++) totRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
  totRow.getCell(7).numFmt = '0.00';

  s1.getCell('A17').value = 'B. REPORT HIERARCHY & SHIFT SCHEDULE (EFFECTIVE FROM 15-DEC-2026 FOR NEW RECIPIENTS)';
  s1.getCell('A17').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };

  const hHeaders = ['Group / Role', 'Email ID', 'Scope', 'Department Access', 'Shift Dispatch Timings (IST)', 'Effective From'];
  const hHdrRow = s1.getRow(18);
  hHdrRow.height = 24;
  hHeaders.forEach((h, idx) => {
    const c = hHdrRow.getCell(idx + 1);
    c.value = h;
    styleHeaderCell(c, 'FF334155', 10);
  });

  HIERARCHY_ROWS.forEach((hr, idx) => {
    const r = s1.getRow(19 + idx);
    r.height = 20;
    r.values = hr;
    styleDataRow(r, idx % 2 === 1, false);
  });

  s1.columns = [
    { width: 22 },
    { width: 28 },
    { width: 14 },
    { width: 22 },
    { width: 42 },
    { width: 28 },
    { width: 16 },
    { width: 58 },
  ];

  // =========================================================================
  // SHEET 2: 2_Date_Day_Summary
  // =========================================================================
  const s2 = wb.addWorksheet('2_Date_Day_Summary');
  s2.views = [{ state: 'frozen', xSplit: 2, ySplit: 4, topLeftCell: 'C5', showGridLines: true }];

  s2.mergeCells('A1:O1');
  s2.getCell('A1').value = 'ELECTRA EV — DATE & DAY-WISE ATTENDANCE SUMMARY (15 DEC – 16 DEC 2026)';
  s2.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s2.getRow(1).height = 24;

  s2.mergeCells('A2:O2');
  s2.getCell('A2').value = 'Daily Present / Absent / OT & Department-wise Present Headcount';
  s2.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s2.getRow(2).height = 18;

  const s2Headers = ['Date', 'Day', 'Present', 'Absent', 'Punches', 'OT (Hrs)', ...DEPT_ORDER];
  const s2HdrRow = s2.getRow(4);
  s2HdrRow.height = 24;
  s2Headers.forEach((h, idx) => {
    const c = s2HdrRow.getCell(idx + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });

  DATES.forEach((dt, idx) => {
    const dayDaily = dailyRows.filter((d) => d.attendance_date === dt);
    const presentRecs = dayDaily.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY');
    const absentRecs = dayDaily.filter((d) => d.status === 'ABSENT');
    const otMin = dayDaily.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    const punchCount = (punchesByDate[dt] || []).length;

    const deptCounts = DEPT_ORDER.map(
      (dept) => presentRecs.filter((d) => (empById.get(d.employee_id)?.dept || '') === dept).length
    );

    const r = s2.getRow(5 + idx);
    r.height = 20;
    r.values = [
      DATE_LABELS[dt].full,
      DATE_LABELS[dt].dayFull,
      presentRecs.length,
      absentRecs.length,
      punchCount,
      round2(otMin / 60),
      ...deptCounts,
    ];
    styleDataRow(r, idx % 2 === 1, false);
    for (let c = 3; c <= 15; c++) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(6).numFmt = '0.00';
  });

  s2.autoFilter = `A4:O${4 + DATES.length}`;
  s2.columns = [
    { width: 15 },
    { width: 14 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 11 },
    ...DEPT_ORDER.map((d) => ({ width: Math.max(12, d.length + 3) })),
  ];

  // =========================================================================
  // SHEET 3: 3_Attendance_Matrix
  // =========================================================================
  const s3 = wb.addWorksheet('3_Attendance_Matrix');
  s3.views = [{ state: 'frozen', xSplit: 5, ySplit: 4, topLeftCell: 'F5', showGridLines: true }];

  s3.mergeCells('A1:K1');
  s3.getCell('A1').value = 'ELECTRA EV — SINGLE-GLANCE ATTENDANCE MATRIX (15 DEC – 16 DEC 2026)';
  s3.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s3.getRow(1).height = 24;

  s3.mergeCells('A2:K2');
  s3.getCell('A2').value = 'P = Present | L = Late | HD = Half Day | A = Absent | - = No Record (Filter by Department in D4)';
  s3.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s3.getRow(2).height = 18;

  const s3Row3 = ['S.No', 'Emp ID', 'Employee Name', 'Department', 'Status', '15-Dec', '16-Dec', 'Present', 'Absent', 'Late', 'OT (Hrs)'];
  const s3Row4 = ['', '', '', '', '', 'Tue', 'Wed', 'Days', 'Days', 'Days', 'Hrs'];

  s3.getRow(3).height = 22;
  s3.getRow(4).height = 20;
  s3Row3.forEach((h, idx) => {
    const c3 = s3.getRow(3).getCell(idx + 1);
    c3.value = h;
    styleHeaderCell(c3, 'FF1E293B', 10);

    const c4 = s3.getRow(4).getCell(idx + 1);
    c4.value = s3Row4[idx];
    styleHeaderCell(c4, idx >= 5 ? 'FF334155' : 'FF1E293B', 9);
  });

  const sortedEmps = Array.from(empById.values()).sort((a, b) => {
    const da = DEPT_ORDER.indexOf(a.dept);
    const db = DEPT_ORDER.indexOf(b.dept);
    if (da !== db) return (da === -1 ? 99 : da) - (db === -1 ? 99 : db);
    return (a.employee_code || '').localeCompare(b.employee_code || '');
  });

  sortedEmps.forEach((emp, idx) => {
    const empMap = dailyByEmpDate.get(emp.id) || new Map();
    const codes = [];
    let pDays = 0;
    let aDays = 0;
    let lDays = 0;
    let otMin = 0;

    for (const dt of DATES) {
      const d = empMap.get(dt);
      if (!d) {
        codes.push('-');
      } else {
        otMin += d.overtime_minutes || 0;
        const isLate = (d.late_entry_minutes || 0) > 0;
        if (isLate) lDays++;
        if (d.status === 'HALF_DAY') {
          codes.push('HD');
          pDays++;
        } else if (d.status === 'ABSENT') {
          codes.push('A');
          aDays++;
        } else if (isLate) {
          codes.push('L');
          pDays++;
        } else if (d.status === 'PRESENT') {
          codes.push('P');
          pDays++;
        } else {
          codes.push('-');
        }
      }
    }

    const r = s3.getRow(5 + idx);
    r.height = 19;
    r.values = [
      idx + 1,
      emp.employee_code || '',
      emp.name,
      emp.dept,
      emp.statusLabel,
      codes[0],
      codes[1],
      pDays,
      aDays,
      lDays,
      round2(otMin / 60),
    ];
    styleDataRow(r, idx % 2 === 1, false);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    for (let c = 6; c <= 11; c++) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(11).numFmt = '0.00';

    [6, 7].forEach((colIdx) => {
      const val = r.getCell(colIdx).value;
      if (val === 'P') {
        r.getCell(colIdx).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        r.getCell(colIdx).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
      } else if (val === 'L' || val === 'HD') {
        r.getCell(colIdx).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        r.getCell(colIdx).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
      } else if (val === 'A') {
        r.getCell(colIdx).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        r.getCell(colIdx).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
      } else {
        r.getCell(colIdx).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        r.getCell(colIdx).font = { name: 'Calibri', size: 10, color: { argb: 'FF64748B' } };
      }
    });
  });

  s3.autoFilter = `A4:K${4 + sortedEmps.length}`;
  s3.columns = [
    { width: 7 },
    { width: 12 },
    { width: 26 },
    { width: 16 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 11 },
  ];

  // =========================================================================
  // SHEET 4: 4_Daily_In_Out_Log
  // =========================================================================
  const s4 = wb.addWorksheet('4_Daily_In_Out_Log');
  s4.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];

  s4.mergeCells('A1:K1');
  s4.getCell('A1').value = 'ELECTRA EV — DAILY CHECK-IN & CHECK-OUT LOG (15 DEC – 16 DEC 2026)';
  s4.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s4.getRow(1).height = 24;

  s4.mergeCells('A2:K2');
  s4.getCell('A2').value = `All ${dailyRows.length} daily attendance entries in 12-hour IST (Filter by Date or Department)`;
  s4.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s4.getRow(2).height = 18;

  const s4Headers = [
    'Date',
    'Day',
    'Emp ID',
    'Employee Name',
    'Department',
    'Shift',
    'Status',
    'In Time (IST)',
    'Out Time (IST)',
    'Worked (Hrs)',
    'OT (Hrs)',
  ];
  const s4HdrRow = s4.getRow(4);
  s4HdrRow.height = 24;
  s4Headers.forEach((h, idx) => {
    const c = s4HdrRow.getCell(idx + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });

  const sortedDaily = [...dailyRows].sort((a, b) => {
    if (a.attendance_date !== b.attendance_date) return a.attendance_date.localeCompare(b.attendance_date);
    const ea = empById.get(a.employee_id);
    const eb = empById.get(b.employee_id);
    const da = DEPT_ORDER.indexOf(ea?.dept || '');
    const db = DEPT_ORDER.indexOf(eb?.dept || '');
    if (da !== db) return (da === -1 ? 99 : da) - (db === -1 ? 99 : db);
    return (ea?.employee_code || '').localeCompare(eb?.employee_code || '');
  });

  sortedDaily.forEach((d, idx) => {
    const emp = empById.get(d.employee_id) || {};
    const dtMeta = DATE_LABELS[d.attendance_date] || { full: d.attendance_date, dayFull: '' };
    const inTime = d.first_check_in ? toISTParts(d.first_check_in).time12 : '-';
    const outTime = d.last_check_out ? toISTParts(d.last_check_out).time12 : '-';
    const shiftCode = d.shift_id ? shiftById.get(d.shift_id) || '' : '';

    const r = s4.getRow(5 + idx);
    r.height = 19;
    r.values = [
      dtMeta.full,
      dtMeta.dayFull,
      emp.employee_code || '',
      emp.name || 'Unknown',
      emp.dept || '',
      shiftCode,
      d.status || '',
      inTime,
      outTime,
      round2((d.total_work_minutes || 0) / 60),
      round2((d.overtime_minutes || 0) / 60),
    ];
    styleDataRow(r, idx % 2 === 1, false);
    [1, 3, 6, 7, 8, 9, 10, 11].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
    r.getCell(10).numFmt = '0.00';
    r.getCell(11).numFmt = '0.00';
  });

  s4.autoFilter = `A4:K${4 + sortedDaily.length}`;
  s4.columns = [
    { width: 14 },
    { width: 12 },
    { width: 12 },
    { width: 26 },
    { width: 16 },
    { width: 12 },
    { width: 12 },
    { width: 14 },
    { width: 14 },
    { width: 13 },
    { width: 11 },
  ];

  // =========================================================================
  // SHEET 5: 5_Raw_Punches
  // =========================================================================
  const s5 = wb.addWorksheet('5_Raw_Punches');
  s5.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];

  s5.mergeCells('A1:H1');
  s5.getCell('A1').value = 'ELECTRA EV — BIOMETRIC PUNCH LOGS (15 DEC – 16 DEC 2026)';
  s5.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  s5.getRow(1).height = 24;

  s5.mergeCells('A2:H2');
  s5.getCell('A2').value = `All ${punchRows.length} raw biometric punches in 12-hour IST`;
  s5.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  s5.getRow(2).height = 18;

  const s5Headers = ['Date', 'Day', 'Time (IST)', 'Emp ID', 'Employee Name', 'Department', 'Punch Type', 'Source'];
  const s5HdrRow = s5.getRow(4);
  s5HdrRow.height = 24;
  s5Headers.forEach((h, idx) => {
    const c = s5HdrRow.getCell(idx + 1);
    c.value = h;
    styleHeaderCell(c, 'FF1E293B', 10);
  });

  punchRows.forEach((p, idx) => {
    const emp = empById.get(p.employee_id) || {};
    const { dateStr, time12 } = toISTParts(p.punch_time);
    const dtMeta = DATE_LABELS[dateStr] || { full: dateStr, dayFull: '' };

    const r = s5.getRow(5 + idx);
    r.height = 19;
    r.values = [
      dtMeta.full,
      dtMeta.dayFull,
      time12,
      emp.employee_code || '',
      emp.name || 'Unknown',
      emp.dept || '',
      p.punch_type || '',
      p.punch_source || '',
    ];
    styleDataRow(r, idx % 2 === 1, false);
    [1, 3, 4, 7, 8].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
  });

  s5.autoFilter = `A4:H${4 + punchRows.length}`;
  s5.columns = [
    { width: 14 },
    { width: 12 },
    { width: 13 },
    { width: 12 },
    { width: 26 },
    { width: 16 },
    { width: 14 },
    { width: 14 },
  ];

  const outPath = path.join('D:', 'web-app (2)', 'Joy PeopleHR', 'public', 'Electra_EV_Attendance_Report_15_16_Dec_2026.xlsx');

  // =========================================================================
  // SEPARATE DATE-WISE SHEETS: Date_15-Dec-2026, Date_16-Dec-2026
  // =========================================================================
  for (const dt of DATES) {
    const dtMeta = DATE_LABELS[dt];
    const ws = wb.addWorksheet(`Date_${dtMeta.full}`);
    ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }];

    const dayRows = sortedDaily.filter((d) => d.attendance_date === dt);
    const dayLate = dayRows.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const dayOt = round2(dayRows.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0) / 60);
    const dayPunches = (punchesByDate[dt] || []).length;

    ws.mergeCells('A1:J1');
    ws.getCell('A1').value = `ELECTRA EV — ${dtMeta.full.toUpperCase()} (${dtMeta.dayFull.toUpperCase()}) ATTENDANCE LOG`;
    ws.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    ws.getRow(1).height = 24;

    ws.mergeCells('A2:J2');
    ws.getCell('A2').value = `Present: ${dayRows.length} | Late Marks: ${dayLate} | Raw Punches: ${dayPunches} | Total OT: ${dayOt} Hrs`;
    ws.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    ws.getRow(2).height = 18;

    const dHeaders = [
      'S.No',
      'Emp ID',
      'Employee Name',
      'Department',
      'Shift',
      'Status',
      'In Time (IST)',
      'Out Time (IST)',
      'Worked (Hrs)',
      'OT (Hrs)',
    ];
    const dHdrRow = ws.getRow(4);
    dHdrRow.height = 24;
    dHeaders.forEach((h, idx) => {
      const c = dHdrRow.getCell(idx + 1);
      c.value = h;
      styleHeaderCell(c, 'FF1E293B', 10);
    });

    dayRows.forEach((d, idx) => {
      const emp = empById.get(d.employee_id) || {};
      const inTime = d.first_check_in ? toISTParts(d.first_check_in).time12 : '-';
      const outTime = d.last_check_out ? toISTParts(d.last_check_out).time12 : '-';
      const shiftCode = d.shift_id ? shiftById.get(d.shift_id) || '' : '';

      const r = ws.getRow(5 + idx);
      r.height = 19;
      r.values = [
        idx + 1,
        emp.employee_code || '',
        emp.name || 'Unknown',
        emp.dept || '',
        shiftCode,
        d.status || '',
        inTime,
        outTime,
        round2((d.total_work_minutes || 0) / 60),
        round2((d.overtime_minutes || 0) / 60),
      ];
      styleDataRow(r, idx % 2 === 1, false);
      [1, 2, 5, 6, 7, 8, 9, 10].forEach((c) => (r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' }));
      r.getCell(9).numFmt = '0.00';
      r.getCell(10).numFmt = '0.00';
    });

    ws.autoFilter = `A4:J${4 + dayRows.length}`;
    ws.columns = [
      { width: 7 },
      { width: 12 },
      { width: 26 },
      { width: 16 },
      { width: 12 },
      { width: 12 },
      { width: 14 },
      { width: 14 },
      { width: 13 },
      { width: 11 },
    ];
  }

  // =========================================================================
  // SEPARATE DEPARTMENT-WISE SHEETS: Dept_<Name>
  // =========================================================================
  const DEPT_SHEET_NAMES = {
    BESS: 'Dept_BESS',
    'B-PACK': 'Dept_B-PACK',
    'MPL (Stores)': 'Dept_MPL_Stores',
    QC: 'Dept_QC',
    'E-BOX': 'Dept_E-BOX',
    'House Keeping': 'Dept_House_Keeping',
    Maintenance: 'Dept_Maintenance',
    IT: 'Dept_IT',
    EHS: 'Dept_EHS',
  };

  for (const dept of DEPT_ORDER) {
    const sheetName = DEPT_SHEET_NAMES[dept];
    const ws = wb.addWorksheet(sheetName);
    ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 4, topLeftCell: 'D5', showGridLines: true }];

    const deptEmps = sortedEmps.filter((e) => e.dept === dept);
    const activeCount = deptEmps.filter((e) => e.employment_status === 'ACTIVE').length;
    const leftCount = deptEmps.length - activeCount;
    const empIds = new Set(deptEmps.map((e) => e.id));
    const deptDaily = dailyRows.filter((d) => empIds.has(d.employee_id));
    const deptPresent = deptDaily.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const deptLate = deptDaily.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const deptOt = round2(deptDaily.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0) / 60);

    ws.mergeCells('A1:P1');
    ws.getCell('A1').value = `ELECTRA EV — ${dept.toUpperCase()} DEPARTMENT ATTENDANCE (15 DEC – 16 DEC 2026)`;
    ws.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    ws.getRow(1).height = 24;

    ws.mergeCells('A2:P2');
    ws.getCell('A2').value = `Active: ${activeCount} | Left: ${leftCount} | Present Days: ${deptPresent} | Late Marks: ${deptLate} | Total OT: ${deptOt} Hrs | Recipients: ${DEPT_RECIPIENTS[dept] || 'Overall HR/Admin Only'}`;
    ws.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    ws.getRow(2).height = 18;

    const deptHeaders = [
      'S.No',
      'Emp ID',
      'Employee Name',
      'Status',
      '15-Dec Status',
      '15-Dec In (IST)',
      '15-Dec Out (IST)',
      '15-Dec OT',
      '16-Dec Status',
      '16-Dec In (IST)',
      '16-Dec Out (IST)',
      '16-Dec OT',
      'Present Days',
      'Late Marks',
      'Worked (Hrs)',
      'Total OT (Hrs)',
    ];
    const deptHdrRow = ws.getRow(4);
    deptHdrRow.height = 24;
    deptHeaders.forEach((h, idx) => {
      const c = deptHdrRow.getCell(idx + 1);
      c.value = h;
      styleHeaderCell(c, 'FF1E293B', 10);
    });

    let sumPresent = 0;
    let sumLate = 0;
    let sumWorkedMin = 0;
    let sumOtMin = 0;

    deptEmps.forEach((emp, idx) => {
      const empMap = dailyByEmpDate.get(emp.id) || new Map();
      const d15 = empMap.get('2026-12-15');
      const d16 = empMap.get('2026-12-16');

      const fmtCode = (d) => {
        if (!d) return '-';
        if (d.status === 'HALF_DAY') return 'HD';
        if (d.status === 'ABSENT') return 'A';
        if ((d.late_entry_minutes || 0) > 0) return 'L';
        return d.status === 'PRESENT' ? 'P' : '-';
      };

      const pDays = [d15, d16].filter((d) => d && (d.status === 'PRESENT' || d.status === 'HALF_DAY')).length;
      const lDays = [d15, d16].filter((d) => d && (d.late_entry_minutes || 0) > 0).length;
      const wMin = (d15?.total_work_minutes || 0) + (d16?.total_work_minutes || 0);
      const oMin = (d15?.overtime_minutes || 0) + (d16?.overtime_minutes || 0);

      sumPresent += pDays;
      sumLate += lDays;
      sumWorkedMin += wMin;
      sumOtMin += oMin;

      const r = ws.getRow(5 + idx);
      r.height = 19;
      r.values = [
        idx + 1,
        emp.employee_code || '',
        emp.name,
        emp.statusLabel,
        fmtCode(d15),
        d15?.first_check_in ? toISTParts(d15.first_check_in).time12 : '-',
        d15?.last_check_out ? toISTParts(d15.last_check_out).time12 : '-',
        d15 ? round2((d15.overtime_minutes || 0) / 60) : 0,
        fmtCode(d16),
        d16?.first_check_in ? toISTParts(d16.first_check_in).time12 : '-',
        d16?.last_check_out ? toISTParts(d16.last_check_out).time12 : '-',
        d16 ? round2((d16.overtime_minutes || 0) / 60) : 0,
        pDays,
        lDays,
        round2(wMin / 60),
        round2(oMin / 60),
      ];
      styleDataRow(r, idx % 2 === 1, false);
      for (let c = 1; c <= 16; c++) {
        if (c !== 3) r.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
      }
      [8, 12, 15, 16].forEach((c) => (r.getCell(c).numFmt = '0.00'));

      [5, 9].forEach((colIdx) => {
        const val = r.getCell(colIdx).value;
        if (val === 'P') {
          r.getCell(colIdx).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
          r.getCell(colIdx).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
        } else if (val === 'L' || val === 'HD') {
          r.getCell(colIdx).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
          r.getCell(colIdx).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
        } else {
          r.getCell(colIdx).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
          r.getCell(colIdx).font = { name: 'Calibri', size: 10, color: { argb: 'FF64748B' } };
        }
      });
    });

    const deptTotRow = ws.getRow(5 + deptEmps.length);
    deptTotRow.height = 22;
    deptTotRow.values = [
      '',
      '',
      'TOTAL',
      `${deptEmps.length}`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      sumPresent,
      sumLate,
      round2(sumWorkedMin / 60),
      round2(sumOtMin / 60),
    ];
    styleDataRow(deptTotRow, false, true);
    for (let c = 4; c <= 16; c++) deptTotRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    [15, 16].forEach((c) => (deptTotRow.getCell(c).numFmt = '0.00'));

    ws.autoFilter = `A4:P${4 + deptEmps.length}`;
    ws.columns = [
      { width: 7 },
      { width: 12 },
      { width: 26 },
      { width: 10 },
      { width: 13 },
      { width: 14 },
      { width: 14 },
      { width: 11 },
      { width: 13 },
      { width: 14 },
      { width: 14 },
      { width: 11 },
      { width: 13 },
      { width: 12 },
      { width: 13 },
      { width: 14 },
    ];
  }

  await wb.xlsx.writeFile(outPath);
  console.log('Generated:', outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
