require('dotenv').config({ path: '.env.local' });
require('dotenv').config({ path: '.env' });
const { createClient } = require('@supabase/supabase-js');
const ExcelJS = require('exceljs');
const path = require('path');

const sb = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
);

const ORG_ID = 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
const DATES = [
  '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24',
  '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29',
  '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03',
];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

async function main() {
  const { data: emps, error: empErr } = await sb
    .from('employees')
    .select('id, employee_code, first_name, last_name, department_id, designation_id, created_at')
    .eq('organization_id', ORG_ID)
    .order('employee_code');
  if (empErr) throw empErr;

  const { data: depts } = await sb.from('departments').select('id, name').eq('organization_id', ORG_ID);
  const deptMap = Object.fromEntries((depts || []).map(d => [d.id, d.name]));
  const { data: desigs } = await sb.from('designations').select('id, name').eq('organization_id', ORG_ID);
  const desigMap = Object.fromEntries((desigs || []).map(d => [d.id, d.name]));
  const { data: shifts } = await sb.from('shifts').select('id, code, name').eq('organization_id', ORG_ID);
  const shiftMap = Object.fromEntries((shifts || []).map(s => [s.id, s.code]));

  let allDaily = [];
  let from = 0;
  while (true) {
    const { data, error } = await sb
      .from('attendance_daily')
      .select('attendance_date, employee_id, shift_id, status, first_check_in, last_check_out, gross_presence_minutes')
      .eq('organization_id', ORG_ID)
      .gte('attendance_date', DATES[0])
      .lte('attendance_date', DATES[DATES.length - 1])
      .range(from, from + 999);
    if (error) throw error;
    if (!data || data.length === 0) break;
    allDaily.push(...data);
    if (data.length < 1000) break;
    from += 1000;
  }

  const byEmpDate = {};
  const byDate = {};
  for (const dt of DATES) {
    byDate[dt] = { total: new Set(), present: new Set(), half: new Set(), missed: new Set(), shifts: {} };
  }

  for (const r of allDaily) {
    if (!r.first_check_in && r.status === 'ABSENT') continue;
    if (!byEmpDate[r.employee_id]) byEmpDate[r.employee_id] = {};
    byEmpDate[r.employee_id][r.attendance_date] = r;

    const d = byDate[r.attendance_date];
    if (!d) continue;
    d.total.add(r.employee_id);
    if (r.status === 'PRESENT') d.present.add(r.employee_id);
    else if (r.status === 'HALF_DAY') d.half.add(r.employee_id);
    else if (r.status === 'MISSED_PUNCH') d.missed.add(r.employee_id);
    else if (r.first_check_in) d.present.add(r.employee_id);

    const sc = shiftMap[r.shift_id] || 'UNASSIGNED';
    if (!d.shifts[sc]) d.shifts[sc] = new Set();
    d.shifts[sc].add(r.employee_id);
  }

  const totalEmployees = emps.length;
  const enrolledCount = Object.keys(byEmpDate).length;
  const neverPunchedEmps = emps.filter(e => !byEmpDate[e.id]);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Joy PeopleHR';
  wb.created = new Date();

  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C3A' } };
  const headerFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  const fillWarn = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
  const fillRed = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
  const fillSun = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  const borderThin = {
    top: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    left: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    bottom: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    right: { style: 'thin', color: { argb: 'FFD0D7DE' } },
  };

  // --- SHEET 1: Day & Shift Summary ---
  const ws1 = wb.addWorksheet('Day & Shift Summary', { views: [{ state: 'frozen', ySplit: 5 }] });
  ws1.mergeCells('A1:L1');
  ws1.getCell('A1').value = 'ELECTRA EV — DAILY & SHIFT-WISE ATTENDANCE SUMMARY (2026-11-20 TO 2026-12-03)';
  ws1.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0F4C3A' } };

  ws1.mergeCells('A2:L2');
  ws1.getCell('A2').value = `Total Employees: ${totalEmployees} | Enrolled & Punched at least once: ${enrolledCount} | Not Enrolled / Never Punched on Biometric: ${neverPunchedEmps.length} (Device JNP2263200782 enrolled 2026-11-19)`;
  ws1.getCell('A2').font = { bold: true, size: 10, color: { argb: 'FF1E293B' } };

  ws1.mergeCells('A3:L3');
  ws1.getCell('A3').value = 'Note: Some dates show lower attendance because employees were still being enrolled onto the biometric terminal (Nov 20–23 ramp-up) or were not available for enrollment / off on Sunday.';
  ws1.getCell('A3').font = { italic: true, size: 9.5, color: { argb: 'FF475569' } };

  ws1.getRow(5).values = [
    'Date', 'Day', 'Total Staff', 'Total Punched', 'Present', 'Half Day',
    'GEN-01 (08:30-17:00)', 'SHIFT-1 (06:00-14:30)', 'SHIFT-2 (14:30-23:00)', 'SHIFT-3 (23:00-06:00)',
    'Not Punched / Not Enrolled', 'Enrollment & Availability Notes'
  ];
  ws1.getRow(5).eachCell(c => {
    c.fill = headerFill; c.font = headerFont; c.border = borderThin;
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  ws1.getRow(5).height = 28;

  DATES.forEach((dt, idx) => {
    const d = byDate[dt];
    const dow = DOW[new Date(`${dt}T00:00:00+05:30`).getDay()];
    const notPunched = totalEmployees - d.total.size;
    let note = '';
    if (dt === '2026-11-20') note = 'Initial rollout day — partial biometric enrollment (74 enrolled/punched)';
    else if (dt === '2026-11-21') note = 'Biometric enrollment ongoing (88 punched); Shift-3 started';
    else if (dow === 'Sun') note = 'Sunday Weekly Off — skeleton/OT staff only';
    else if (dt === '2026-11-23') note = 'Shift-1 & Shift-2 enrollment expanded (122 punched)';
    else if (dt === '2026-12-03') note = 'Partial day as of 05:07 PM IST (Shift-3 night punches start 11:00 PM)';
    else note = `Includes ${neverPunchedEmps.length} employees not yet enrolled / 0 punches`;

    const row = ws1.getRow(6 + idx);
    row.values = [
      dt, dow, totalEmployees, d.total.size, d.present.size, d.half.size,
      d.shifts['GEN-01']?.size || 0,
      d.shifts['SHIFT-1']?.size || 0,
      d.shifts['SHIFT-2']?.size || 0,
      d.shifts['SHIFT-3']?.size || 0,
      notPunched,
      note
    ];
    row.eachCell((c, colNum) => {
      c.border = borderThin; c.font = { size: 9.5 };
      if (colNum >= 3 && colNum <= 11) c.alignment = { horizontal: 'right', vertical: 'middle' };
      if (dow === 'Sun') c.fill = fillSun;
    });
  });
  ws1.columns = [
    { width: 13 }, { width: 7 }, { width: 11 }, { width: 13 }, { width: 10 }, { width: 10 },
    { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 },
    { width: 18 }, { width: 52 }
  ];

  // --- SHEET 2: Employee Attendance Matrix (All 226) ---
  const ws2 = wb.addWorksheet('Employee Matrix (226 Staff)', { views: [{ state: 'frozen', xSplit: 4, ySplit: 4 }] });
  ws2.mergeCells('A1:T1');
  ws2.getCell('A1').value = 'ELECTRA EV — ALL 226 EMPLOYEES DAY-BY-DAY SHIFT & ENROLLMENT STATUS (NOV 20 – DEC 03, 2026)';
  ws2.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF0F4C3A' } };

  ws2.getRow(4).values = [
    'Emp Code', 'Employee Name', 'Department', 'Biometric Enrollment Status', 'Days Punched',
    ...DATES.map(d => d.slice(5))
  ];
  ws2.getRow(4).eachCell(c => {
    c.fill = headerFill; c.font = headerFont; c.border = borderThin;
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  ws2.autoFilter = 'A4:S4';

  emps.forEach((emp, idx) => {
    const empDaily = byEmpDate[emp.id] || {};
    const punchedDays = Object.keys(empDaily).length;
    const isEnrolled = punchedDays > 0;
    const fullName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim();

    const dayCells = DATES.map(dt => {
      const r = empDaily[dt];
      if (!r) return isEnrolled ? '-' : 'NOT ENROLLED';
      const sc = shiftMap[r.shift_id] || 'GEN';
      const st = r.status === 'HALF_DAY' ? 'HD' : 'P';
      return `${sc} (${st})`;
    });

    const row = ws2.getRow(5 + idx);
    row.values = [
      emp.employee_code,
      fullName,
      deptMap[emp.department_id] || '',
      isEnrolled ? 'Enrolled / Active' : 'Not Available / Never Punched',
      punchedDays,
      ...dayCells
    ];
    row.eachCell((c, colNum) => {
      c.border = borderThin; c.font = { size: 8.5 };
      if (!isEnrolled) c.fill = fillRed;
      else if (colNum >= 6 && row.getCell(colNum).value?.toString().includes('(HD)')) c.fill = fillWarn;
    });
  });
  ws2.columns = [
    { width: 11 }, { width: 24 }, { width: 22 }, { width: 26 }, { width: 12 },
    ...DATES.map(() => ({ width: 13 }))
  ];

  // --- SHEET 3: Never Punched / Not Available for Enrollment (39 Staff) ---
  const ws3 = wb.addWorksheet(`Not Available-Enrolled (${neverPunchedEmps.length})`, { views: [{ state: 'frozen', ySplit: 4 }] });
  ws3.mergeCells('A1:F1');
  ws3.getCell('A1').value = `ELECTRA EV — ${neverPunchedEmps.length} EMPLOYEES WITH 0 PUNCHES / NOT AVAILABLE FOR ENROLLMENT (NOV 20 – DEC 03, 2026)`;
  ws3.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF991B1B' } };

  ws3.getRow(4).values = ['Emp Code', 'Employee Name', 'Department', 'Designation', 'Profile Created', 'Remarks'];
  ws3.getRow(4).eachCell(c => { c.fill = headerFill; c.font = headerFont; c.border = borderThin; });

  neverPunchedEmps.forEach((emp, idx) => {
    const row = ws3.getRow(5 + idx);
    row.values = [
      emp.employee_code,
      `${emp.first_name || ''} ${emp.last_name || ''}`.trim(),
      deptMap[emp.department_id] || '',
      desigMap[emp.designation_id] || '',
      emp.created_at ? emp.created_at.slice(0, 10) : '',
      'No biometric punches recorded between 2026-11-20 and 2026-12-03 (Verify enrollment / leave / exit)'
    ];
    row.eachCell(c => { c.border = borderThin; c.font = { size: 9 }; c.fill = fillRed; });
  });
  ws3.columns = [{ width: 12 }, { width: 24 }, { width: 22 }, { width: 22 }, { width: 15 }, { width: 58 }];

  const outPath = path.join(process.cwd(), 'Electra_EV_Enrolled_Daily_Shift_Attendance_2026-11-20_to_2026-12-03.xlsx');
  await wb.xlsx.writeFile(outPath);
  console.log('ELECTRA_EXCEL_WRITTEN:', outPath);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
