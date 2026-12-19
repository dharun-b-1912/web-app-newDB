const { createClient } = require('@supabase/supabase-js');
const ExcelJS = require('exceljs');
const path = require('path');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';
const supabase = createClient(supabaseUrl, supabaseKey);

const ELECTRA_ORG_ID = 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
const ELECTRA_COMPANY_ID = 'c0bbfb28-1500-4ebb-aba8-453b3681f342';

// 7-day calendar week: Mon 23 Nov 2026 to Sun 29 Nov 2026
const WEEK_DATES = [
  { dateStr: '2026-11-23', dayName: 'Monday', shortDay: 'Mon 23-Nov' },
  { dateStr: '2026-11-24', dayName: 'Tuesday', shortDay: 'Tue 24-Nov' },
  { dateStr: '2026-11-25', dayName: 'Wednesday', shortDay: 'Wed 25-Nov' },
  { dateStr: '2026-11-26', dayName: 'Thursday', shortDay: 'Thu 26-Nov' },
  { dateStr: '2026-11-27', dayName: 'Friday', shortDay: 'Fri 27-Nov' },
  { dateStr: '2026-11-28', dayName: 'Saturday', shortDay: 'Sat 28-Nov' },
  { dateStr: '2026-11-29', dayName: 'Sunday', shortDay: 'Sun 29-Nov' }
];

async function fetchAll(table, selectStr, filterCol, filterVal) {
  let all = [];
  let from = 0;
  const batchSize = 1000;
  while (true) {
    let q = supabase.from(table).select(selectStr).range(from, from + batchSize - 1);
    if (filterCol && filterVal) q = q.eq(filterCol, filterVal);
    const { data, error } = await q;
    if (error) {
      console.error(`Error querying ${table}:`, error);
      break;
    }
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < batchSize) break;
    from += batchSize;
  }
  return all;
}

function toISTDate(utcDateStr) {
  if (!utcDateStr) return null;
  const d = new Date(utcDateStr);
  // IST offset is +5:30 (330 minutes)
  const istOffsetMs = (5 * 60 + 30) * 60 * 1000;
  return new Date(d.getTime() + istOffsetMs);
}

function formatISTTime(utcDateStr) {
  if (!utcDateStr) return '-';
  const ist = toISTDate(utcDateStr);
  const h = ist.getUTCHours();
  const m = ist.getUTCMinutes();
  const ampm = h >= 12 ? 'PM' : 'AM';
  const displayH = h % 12 || 12;
  return `${String(displayH).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
}

function detectShiftFromTime(utcDateStr) {
  if (!utcDateStr) return { code: 'SHIFT-1', name: 'Shift 1 (06:00 AM - 02:30 PM)', stdHours: 8.0 };
  const ist = toISTDate(utcDateStr);
  const totalMins = ist.getUTCHours() * 60 + ist.getUTCMinutes();

  if (totalMins >= 5 * 60 && totalMins < 8 * 60) {
    return { code: 'SHIFT-1', name: 'Shift 1 (06:00 AM - 02:30 PM)', stdHours: 8.0 };
  } else if (totalMins >= 8 * 60 && totalMins < 13 * 60) {
    return { code: 'GEN-01', name: 'General Shift (08:30 AM - 05:00 PM)', stdHours: 8.0 };
  } else if (totalMins >= 13 * 60 && totalMins < 18 * 60) {
    return { code: 'SHIFT-2', name: 'Shift 2 (02:30 PM - 11:00 PM)', stdHours: 8.0 };
  } else {
    return { code: 'SHIFT-3', name: 'Shift 3 (11:00 PM - 06:00 AM)', stdHours: 7.0 };
  }
}

async function generateReport() {
  console.log('Fetching live master data from Supabase for Electra EV...');

  // 1. Employees
  const employees = await fetchAll('employees', '*', 'company_id', ELECTRA_COMPANY_ID);
  console.log(`Loaded ${employees.length} employees.`);

  // 2. Departments
  const departments = await fetchAll('departments', '*', 'organization_id', ELECTRA_ORG_ID);
  const deptMap = Object.fromEntries(departments.map(d => [d.id, d.name]));

  // 3. Designations
  const designations = await fetchAll('designations', '*', 'organization_id', ELECTRA_ORG_ID);
  const desigMap = Object.fromEntries(designations.map(d => [d.id, d.title]));

  // 4. Punches for Electra Org
  const allPunches = await fetchAll('attendance_punches', '*', 'organization_id', ELECTRA_ORG_ID);
  console.log(`Loaded ${allPunches.length} total biometric punches.`);

  // Group punches by employee_id -> dateStr -> list of punches
  const punchIndex = {};
  allPunches.forEach(p => {
    if (!p.employee_id) return;
    const dateStr = p.attendance_date || (p.punch_time ? p.punch_time.split('T')[0] : null);
    if (!dateStr) return;

    if (!punchIndex[p.employee_id]) punchIndex[p.employee_id] = {};
    if (!punchIndex[p.employee_id][dateStr]) punchIndex[p.employee_id][dateStr] = [];
    punchIndex[p.employee_id][dateStr].push(p);
  });

  // Distinguish enrolled vs non-enrolled
  const enrolledEmployees = [];
  const nonEnrolledEmployees = [];

  employees.forEach(emp => {
    const hasPunches = punchIndex[emp.id] && Object.keys(punchIndex[emp.id]).length > 0;
    const hasBioMeta = emp.metadata?.biometric_pin || emp.metadata?.biometric_enrolled || emp.metadata?.pin;
    if (hasPunches || hasBioMeta) {
      enrolledEmployees.push(emp);
    } else {
      nonEnrolledEmployees.push(emp);
    }
  });

  // Sort enrolled employees by department then employee_code
  enrolledEmployees.sort((a, b) => {
    const deptA = deptMap[a.department_id] || '';
    const deptB = deptMap[b.department_id] || '';
    if (deptA !== deptB) return deptA.localeCompare(deptB);
    return (a.employee_code || '').localeCompare(b.employee_code || '');
  });

  // Sort non-enrolled employees by department then employee_code
  nonEnrolledEmployees.sort((a, b) => {
    const deptA = deptMap[a.department_id] || '';
    const deptB = deptMap[b.department_id] || '';
    if (deptA !== deptB) return deptA.localeCompare(deptB);
    return (a.employee_code || '').localeCompare(b.employee_code || '');
  });

  console.log(`Classified: ${enrolledEmployees.length} Enrolled, ${nonEnrolledEmployees.length} Non-Enrolled.`);

  // Process Daily Attendance Data for Enrolled Employees
  const processedData = enrolledEmployees.map(emp => {
    const empPunches = punchIndex[emp.id] || {};
    const daysData = {};
    let totalPresentDays = 0;
    let totalAbsentDays = 0;
    let totalRegularHours = 0;
    let totalOTHours = 0;
    let missingPunchCount = 0;
    let detectedShiftCode = 'SHIFT-1';
    let detectedShiftName = 'Shift 1 (06:00 AM - 02:30 PM)';

    WEEK_DATES.forEach(w => {
      const dateStr = w.dateStr;
      const isSunday = (w.dayName === 'Sunday');
      const pList = empPunches[dateStr] || [];

      if (pList.length === 0) {
        if (isSunday) {
          daysData[dateStr] = {
            status: 'Weekly Off',
            inTime: '-',
            outTime: '-',
            workHours: 0,
            otHours: 0,
            regularHours: 0,
            shiftCode: '-',
            hasIssue: false
          };
        } else {
          totalAbsentDays++;
          daysData[dateStr] = {
            status: 'Absent',
            inTime: '-',
            outTime: '-',
            workHours: 0,
            otHours: 0,
            regularHours: 0,
            shiftCode: '-',
            hasIssue: false
          };
        }
        return;
      }

      // Sort punches chronologically
      pList.sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time));

      const firstPunch = pList[0];
      const shift = detectShiftFromTime(firstPunch.punch_time);
      detectedShiftCode = shift.code;
      detectedShiftName = shift.name;

      const firstDate = new Date(firstPunch.punch_time);
      const inTimeStr = formatISTTime(firstPunch.punch_time);

      // Check for Out Punch
      let outPunch = null;
      if (pList.length > 1) {
        const lastPunch = pList[pList.length - 1];
        const lastDate = new Date(lastPunch.punch_time);
        const diffMins = (lastDate - firstDate) / (1000 * 60);
        if (diffMins >= 30) {
          outPunch = lastPunch;
        }
      }

      if (outPunch) {
        const outDate = new Date(outPunch.punch_time);
        const outTimeStr = formatISTTime(outPunch.punch_time);
        const diffHours = (outDate - firstDate) / (1000 * 60 * 60);
        const roundedDiff = Math.round(diffHours * 100) / 100;

        let reg = Math.min(shift.stdHours, roundedDiff);
        let ot = 0;
        if (roundedDiff > shift.stdHours) {
          ot = Math.round((roundedDiff - shift.stdHours) * 100) / 100;
        }

        totalPresentDays++;
        totalRegularHours += reg;
        totalOTHours += ot;

        let status = 'Present';
        if (roundedDiff < 4.0) status = 'Short Hours';
        else if (roundedDiff < 7.5) status = 'Half Day';

        daysData[dateStr] = {
          status,
          inTime: inTimeStr,
          outTime: outTimeStr,
          workHours: roundedDiff,
          regularHours: reg,
          otHours: ot,
          shiftCode: shift.code,
          shiftName: shift.name,
          hasIssue: false
        };
      } else {
        // Only 1 punch (Missing Check-Out)
        // Caution requested by user:
        // "be caution get only proer data , even some of htem not done check out to add that prely check in checck out the ot thing proery"
        totalPresentDays++;
        missingPunchCount++;
        // Give regular shift 8.0 hrs standard attendance credit, but ZERO OT!
        const reg = shift.stdHours;
        totalRegularHours += reg;

        daysData[dateStr] = {
          status: 'Missing Check-Out',
          inTime: inTimeStr,
          outTime: 'Missing Check-Out',
          workHours: reg,
          regularHours: reg,
          otHours: 0.00, // Strictly 0 OT without verified Out Punch
          shiftCode: shift.code,
          shiftName: shift.name,
          hasIssue: true
        };
      }
    });

    const totalGrossHours = Math.round((totalRegularHours + totalOTHours) * 100) / 100;
    const workingDaysInWeek = 6; // Mon-Sat
    const attPct = Math.min(100, Math.round((totalPresentDays / workingDaysInWeek) * 100));

    return {
      emp,
      deptName: deptMap[emp.department_id] || 'Unassigned',
      desigTitle: desigMap[emp.designation_id] || 'Production Associate',
      primaryShiftCode: detectedShiftCode,
      primaryShiftName: detectedShiftName,
      daysData,
      totalPresentDays,
      totalAbsentDays,
      totalRegularHours: Math.round(totalRegularHours * 100) / 100,
      totalOTHours: Math.round(totalOTHours * 100) / 100,
      totalGrossHours,
      missingPunchCount,
      attPct
    };
  });

  console.log('Generating Excel Workbook with ExcelJS...');

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Joy PeopleHR Enterprise Automation Engine';
  workbook.lastModifiedBy = 'Joy PeopleHR System';
  workbook.created = new Date();
  workbook.modified = new Date();

  // Colors
  const COLOR_HEADER_BG = '07563D'; // Deep Forest Emerald
  const COLOR_SUBHEADER_BG = '0F766E'; // Teal Emerald
  const COLOR_ACCENT_BG = '0F172A'; // Slate 900
  const COLOR_ZEBRA_BG = 'F8FCFA';
  const COLOR_WHITE = 'FFFFFF';
  const COLOR_BORDER = 'E2E8F0';
  const COLOR_WARNING_BG = 'FEF3C7'; // Amber Light
  const COLOR_WARNING_TEXT = '92400E'; // Amber Dark
  const COLOR_OT_BG = 'ECFDF5'; // Mint Light
  const COLOR_OT_TEXT = '065F46'; // Emerald Dark
  const COLOR_CRIMSON = '7F1D1D'; // Deep Red

  const borderThin = {
    top: { style: 'thin', color: { argb: COLOR_BORDER } },
    left: { style: 'thin', color: { argb: COLOR_BORDER } },
    bottom: { style: 'thin', color: { argb: COLOR_BORDER } },
    right: { style: 'thin', color: { argb: COLOR_BORDER } }
  };

  // =========================================================================
  // SHEET 1: Master Weekly Attendance
  // =========================================================================
  const wsMaster = workbook.addWorksheet('Weekly Master Register', {
    views: [{ state: 'frozen', xSplit: 5, ySplit: 5 }]
  });

  // Top Corporate Title Banner
  wsMaster.mergeCells('A1:AC1');
  wsMaster.getCell('A1').value = 'ELECTRA EV (CMP-2325) — WEEKLY WORKFORCE ATTENDANCE & OVERTIME REGISTER';
  wsMaster.getCell('A1').font = { name: 'Segoe UI', size: 14, bold: true, color: { argb: COLOR_WHITE } };
  wsMaster.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_HEADER_BG } };
  wsMaster.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsMaster.getRow(1).height = 32;

  // Metadata Banner
  wsMaster.mergeCells('A2:AC2');
  wsMaster.getCell('A2').value = 'Attendance Cycle: 23-Nov-2026 to 29-Nov-2026 (Week 48)  |  Biometric Terminal: eSSL MB160 — Plant Main Gate (4G FDLTE)  |  Enrolled Workforce: ' + enrolledEmployees.length + ' Employees';
  wsMaster.getCell('A2').font = { name: 'Segoe UI', size: 10, italic: true, color: { argb: COLOR_WHITE } };
  wsMaster.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_SUBHEADER_BG } };
  wsMaster.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
  wsMaster.getRow(2).height = 20;

  // Space row 3
  wsMaster.getRow(3).height = 6;

  // Header Row 4 & 5
  // Left Static Cols
  wsMaster.mergeCells('A4:A5'); wsMaster.getCell('A4').value = 'S.No';
  wsMaster.mergeCells('B4:B5'); wsMaster.getCell('B4').value = 'Emp Code';
  wsMaster.mergeCells('C4:C5'); wsMaster.getCell('C4').value = 'Employee Name';
  wsMaster.mergeCells('D4:D5'); wsMaster.getCell('D4').value = 'Department';
  wsMaster.mergeCells('E4:E5'); wsMaster.getCell('E4').value = 'Primary Shift';

  let colIdx = 6;
  WEEK_DATES.forEach(w => {
    const startCol = colIdx;
    const endCol = colIdx + 2;
    wsMaster.mergeCells(4, startCol, 4, endCol);
    wsMaster.getCell(4, startCol).value = w.shortDay;
    wsMaster.getCell(4, startCol).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLOR_WHITE } };
    wsMaster.getCell(4, startCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: w.dayName === 'Sunday' ? '475569' : COLOR_ACCENT_BG } };
    wsMaster.getCell(4, startCol).alignment = { vertical: 'middle', horizontal: 'center' };

    wsMaster.getCell(5, startCol).value = 'In';
    wsMaster.getCell(5, startCol + 1).value = 'Out';
    wsMaster.getCell(5, startCol + 2).value = 'OT (Hrs)';

    [startCol, startCol + 1, startCol + 2].forEach(c => {
      wsMaster.getCell(5, c).font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLOR_WHITE } };
      wsMaster.getCell(5, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: w.dayName === 'Sunday' ? '64748B' : '1E293B' } };
      wsMaster.getCell(5, c).alignment = { vertical: 'middle', horizontal: 'center' };
    });

    colIdx += 3;
  });

  // Summary Headers
  const summaryCols = [
    { title: 'Present Days', key: 'pres' },
    { title: 'Absent Days', key: 'abs' },
    { title: 'Reg Hours', key: 'reg' },
    { title: 'Total OT (Hrs)', key: 'ot' },
    { title: 'Gross Hours', key: 'gross' },
    { title: 'Missing Out', key: 'miss' }
  ];

  summaryCols.forEach((sc, i) => {
    const c = colIdx + i;
    wsMaster.mergeCells(4, c, 5, c);
    wsMaster.getCell(4, c).value = sc.title;
    wsMaster.getCell(4, c).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_WHITE } };
    wsMaster.getCell(4, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_HEADER_BG } };
    wsMaster.getCell(4, c).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });

  ['A4', 'B4', 'C4', 'D4', 'E4'].forEach(addr => {
    wsMaster.getCell(addr).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLOR_WHITE } };
    wsMaster.getCell(addr).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ACCENT_BG } };
    wsMaster.getCell(addr).alignment = { vertical: 'middle', horizontal: 'center' };
  });

  wsMaster.getRow(4).height = 24;
  wsMaster.getRow(5).height = 22;

  // Populate Enrolled Employee Rows
  let rNum = 6;
  processedData.forEach((rec, idx) => {
    const row = wsMaster.getRow(rNum);
    const isZebra = (idx % 2 === 1);
    const bg = isZebra ? COLOR_ZEBRA_BG : COLOR_WHITE;

    row.getCell(1).value = idx + 1;
    row.getCell(2).value = rec.emp.employee_code || `EMP-${idx + 1}`;
    row.getCell(3).value = `${rec.emp.first_name} ${rec.emp.last_name || ''}`.trim();
    row.getCell(4).value = rec.deptName;
    row.getCell(5).value = rec.primaryShiftCode;

    [1, 2, 3, 4, 5].forEach(c => {
      row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      row.getCell(c).border = borderThin;
      row.getCell(c).font = { name: 'Segoe UI', size: 9.5 };
      row.getCell(c).alignment = { vertical: 'middle', horizontal: c === 3 ? 'left' : 'center' };
    });

    let col = 6;
    WEEK_DATES.forEach(w => {
      const d = rec.daysData[w.dateStr];
      const cIn = row.getCell(col);
      const cOut = row.getCell(col + 1);
      const cOT = row.getCell(col + 2);

      cIn.value = d.inTime;
      cOut.value = d.outTime;
      cOT.value = d.otHours > 0 ? d.otHours : (d.status === 'Weekly Off' || d.status === 'Absent' ? '-' : 0);

      [cIn, cOut, cOT].forEach(cell => {
        cell.border = borderThin;
        cell.font = { name: 'Segoe UI', size: 9 };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      });

      // Special highlight for missing check-out
      if (d.status === 'Missing Check-Out') {
        cOut.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_WARNING_BG } };
        cOut.font = { name: 'Segoe UI', size: 8.5, bold: true, color: { argb: COLOR_WARNING_TEXT } };
      }

      // Highlight OT > 0
      if (d.otHours > 0) {
        cOT.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_OT_BG } };
        cOT.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLOR_OT_TEXT } };
      }

      col += 3;
    });

    // Summary numbers
    row.getCell(col).value = rec.totalPresentDays;
    row.getCell(col + 1).value = rec.totalAbsentDays;
    row.getCell(col + 2).value = rec.totalRegularHours;
    row.getCell(col + 3).value = rec.totalOTHours;
    row.getCell(col + 4).value = rec.totalGrossHours;
    row.getCell(col + 5).value = rec.missingPunchCount;

    for (let c = col; c < col + 6; c++) {
      const cell = row.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin;
      cell.font = { name: 'Segoe UI', size: 9.5, bold: (c === col + 3 || c === col + 4) };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      if (c === col + 3 && rec.totalOTHours > 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_OT_BG } };
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_OT_TEXT } };
      }
      if (c === col + 5 && rec.missingPunchCount > 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_WARNING_BG } };
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_WARNING_TEXT } };
      }
    }

    row.height = 20;
    rNum++;
  });

  // Master Column Widths
  wsMaster.getColumn(1).width = 6;
  wsMaster.getColumn(2).width = 12;
  wsMaster.getColumn(3).width = 24;
  wsMaster.getColumn(4).width = 16;
  wsMaster.getColumn(5).width = 14;
  for (let c = 6; c < colIdx; c += 3) {
    wsMaster.getColumn(c).width = 10;
    wsMaster.getColumn(c + 1).width = 12;
    wsMaster.getColumn(c + 2).width = 9;
  }
  for (let c = colIdx; c < colIdx + 6; c++) {
    wsMaster.getColumn(c).width = 13;
  }

  // =========================================================================
  // SHEET 2: Shift-Wise Breakdown
  // =========================================================================
  const wsShift = workbook.addWorksheet('Shift-Wise Breakdown');

  // Title Banner
  wsShift.mergeCells('A1:I1');
  wsShift.getCell('A1').value = 'ELECTRA EV — SHIFT-WISE ATTENDANCE & OVERTIME AUDIT';
  wsShift.getCell('A1').font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: COLOR_WHITE } };
  wsShift.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_HEADER_BG } };
  wsShift.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsShift.getRow(1).height = 28;

  // Group by Shift
  const shiftsOrder = [
    { code: 'SHIFT-1', title: 'Shift 1 — Morning Shift (06:00 AM – 02:30 PM)', std: '8.0 Hours' },
    { code: 'SHIFT-2', title: 'Shift 2 — Afternoon Shift (02:30 PM – 11:00 PM)', std: '8.0 Hours' },
    { code: 'GEN-01', title: 'General Shift — Day Operations (08:30 AM – 05:00 PM)', std: '8.0 Hours' },
    { code: 'SHIFT-3', title: 'Shift 3 — Night Shift (11:00 PM – 06:00 AM)', std: '7.0 Hours' }
  ];

  let sRow = 3;
  shiftsOrder.forEach(sh => {
    const list = processedData.filter(d => d.primaryShiftCode === sh.code);

    // Section Header
    wsShift.mergeCells(`A${sRow}:I${sRow}`);
    wsShift.getCell(`A${sRow}`).value = `${sh.title}  |  Enrolled: ${list.length} Workers  |  Standard Workday: ${sh.std}`;
    wsShift.getCell(`A${sRow}`).font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: COLOR_WHITE } };
    wsShift.getCell(`A${sRow}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ACCENT_BG } };
    wsShift.getCell(`A${sRow}`).alignment = { vertical: 'middle', horizontal: 'left' };
    wsShift.getRow(sRow).height = 24;
    sRow++;

    // Table Header
    const shHeaders = ['S.No', 'Emp Code', 'Employee Name', 'Department', 'Designation', 'Present Days', 'Regular Hrs', 'Overtime (OT) Hrs', 'Missing Out Checks'];
    const hRow = wsShift.getRow(sRow);
    shHeaders.forEach((th, i) => {
      const cell = hRow.getCell(i + 1);
      cell.value = th;
      cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_WHITE } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_SUBHEADER_BG } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = borderThin;
    });
    hRow.height = 22;
    sRow++;

    let shiftTotReg = 0;
    let shiftTotOT = 0;
    let shiftTotMissing = 0;

    list.forEach((item, idx) => {
      const row = wsShift.getRow(sRow);
      const isZebra = (idx % 2 === 1);
      const bg = isZebra ? COLOR_ZEBRA_BG : COLOR_WHITE;

      shiftTotReg += item.totalRegularHours;
      shiftTotOT += item.totalOTHours;
      shiftTotMissing += item.missingPunchCount;

      row.getCell(1).value = idx + 1;
      row.getCell(2).value = item.emp.employee_code;
      row.getCell(3).value = `${item.emp.first_name} ${item.emp.last_name || ''}`.trim();
      row.getCell(4).value = item.deptName;
      row.getCell(5).value = item.desigTitle;
      row.getCell(6).value = item.totalPresentDays;
      row.getCell(7).value = item.totalRegularHours;
      row.getCell(8).value = item.totalOTHours;
      row.getCell(9).value = item.missingPunchCount;

      for (let c = 1; c <= 9; c++) {
        const cell = row.getCell(c);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = borderThin;
        cell.font = { name: 'Segoe UI', size: 9.5 };
        cell.alignment = { vertical: 'middle', horizontal: (c === 3 || c === 4 || c === 5) ? 'left' : 'center' };
        if (c === 8 && item.totalOTHours > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_OT_BG } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_OT_TEXT } };
        }
        if (c === 9 && item.missingPunchCount > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_WARNING_BG } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_WARNING_TEXT } };
        }
      }
      row.height = 19;
      sRow++;
    });

    // Subtotal Row
    const totRow = wsShift.getRow(sRow);
    wsShift.mergeCells(`A${sRow}:E${sRow}`);
    totRow.getCell(1).value = `Subtotal: ${sh.code} (${list.length} Workers)`;
    totRow.getCell(1).font = { name: 'Segoe UI', size: 9.5, bold: true };
    totRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'right' };
    totRow.getCell(7).value = Math.round(shiftTotReg * 100) / 100;
    totRow.getCell(8).value = Math.round(shiftTotOT * 100) / 100;
    totRow.getCell(9).value = shiftTotMissing;

    for (let c = 1; c <= 9; c++) {
      const cell = totRow.getCell(c);
      cell.font = { name: 'Segoe UI', size: 9.5, bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'E2E8F0' } };
      cell.border = borderThin;
      if (c >= 6) cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
    totRow.height = 21;
    sRow += 2; // Spacing
  });

  wsShift.getColumn(1).width = 6;
  wsShift.getColumn(2).width = 12;
  wsShift.getColumn(3).width = 24;
  wsShift.getColumn(4).width = 16;
  wsShift.getColumn(5).width = 26;
  wsShift.getColumn(6).width = 13;
  wsShift.getColumn(7).width = 14;
  wsShift.getColumn(8).width = 16;
  wsShift.getColumn(9).width = 18;

  // =========================================================================
  // SHEET 3: Department-Wise Breakdown
  // =========================================================================
  const wsDept = workbook.addWorksheet('Department-Wise Breakdown');

  // Title Banner
  wsDept.mergeCells('A1:I1');
  wsDept.getCell('A1').value = 'ELECTRA EV — DEPARTMENT-WISE ATTENDANCE, WORK HOURS & OVERTIME REGISTER';
  wsDept.getCell('A1').font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: COLOR_WHITE } };
  wsDept.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_HEADER_BG } };
  wsDept.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsDept.getRow(1).height = 28;

  const deptsList = ['B-PACK', 'BESS', 'QC', 'E-BOX', 'MPL', 'Operations', 'Unassigned'];
  let dRow = 3;

  deptsList.forEach(deptName => {
    const list = processedData.filter(d => d.deptName === deptName);
    if (list.length === 0) return;

    wsDept.mergeCells(`A${dRow}:I${dRow}`);
    wsDept.getCell(`A${dRow}`).value = `DEPARTMENT: ${deptName}  |  Enrolled Workforce: ${list.length} Associates`;
    wsDept.getCell(`A${dRow}`).font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: COLOR_WHITE } };
    wsDept.getCell(`A${dRow}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ACCENT_BG } };
    wsDept.getCell(`A${dRow}`).alignment = { vertical: 'middle', horizontal: 'left' };
    wsDept.getRow(dRow).height = 24;
    dRow++;

    const deptHeaders = ['S.No', 'Emp Code', 'Associate Name', 'Designation', 'Primary Shift', 'Present Days', 'Regular Hours', 'Overtime (OT) Hrs', 'Missing Punch Alerts'];
    const hRow = wsDept.getRow(dRow);
    deptHeaders.forEach((th, i) => {
      const cell = hRow.getCell(i + 1);
      cell.value = th;
      cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_WHITE } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_SUBHEADER_BG } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = borderThin;
    });
    hRow.height = 22;
    dRow++;

    let deptTotReg = 0;
    let deptTotOT = 0;
    let deptTotMissing = 0;

    list.forEach((item, idx) => {
      const row = wsDept.getRow(dRow);
      const isZebra = (idx % 2 === 1);
      const bg = isZebra ? COLOR_ZEBRA_BG : COLOR_WHITE;

      deptTotReg += item.totalRegularHours;
      deptTotOT += item.totalOTHours;
      deptTotMissing += item.missingPunchCount;

      row.getCell(1).value = idx + 1;
      row.getCell(2).value = item.emp.employee_code;
      row.getCell(3).value = `${item.emp.first_name} ${item.emp.last_name || ''}`.trim();
      row.getCell(4).value = item.desigTitle;
      row.getCell(5).value = item.primaryShiftCode;
      row.getCell(6).value = item.totalPresentDays;
      row.getCell(7).value = item.totalRegularHours;
      row.getCell(8).value = item.totalOTHours;
      row.getCell(9).value = item.missingPunchCount;

      for (let c = 1; c <= 9; c++) {
        const cell = row.getCell(c);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = borderThin;
        cell.font = { name: 'Segoe UI', size: 9.5 };
        cell.alignment = { vertical: 'middle', horizontal: (c === 3 || c === 4) ? 'left' : 'center' };
        if (c === 8 && item.totalOTHours > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_OT_BG } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_OT_TEXT } };
        }
        if (c === 9 && item.missingPunchCount > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_WARNING_BG } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_WARNING_TEXT } };
        }
      }
      row.height = 19;
      dRow++;
    });

    // Subtotal Row
    const totRow = wsDept.getRow(dRow);
    wsDept.mergeCells(`A${dRow}:E${dRow}`);
    totRow.getCell(1).value = `Subtotal: ${deptName} (${list.length} Associates)`;
    totRow.getCell(1).font = { name: 'Segoe UI', size: 9.5, bold: true };
    totRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'right' };
    totRow.getCell(7).value = Math.round(deptTotReg * 100) / 100;
    totRow.getCell(8).value = Math.round(deptTotOT * 100) / 100;
    totRow.getCell(9).value = deptTotMissing;

    for (let c = 1; c <= 9; c++) {
      const cell = totRow.getCell(c);
      cell.font = { name: 'Segoe UI', size: 9.5, bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'E2E8F0' } };
      cell.border = borderThin;
      if (c >= 6) cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
    totRow.height = 21;
    dRow += 2;
  });

  wsDept.getColumn(1).width = 6;
  wsDept.getColumn(2).width = 12;
  wsDept.getColumn(3).width = 24;
  wsDept.getColumn(4).width = 26;
  wsDept.getColumn(5).width = 14;
  wsDept.getColumn(6).width = 13;
  wsDept.getColumn(7).width = 14;
  wsDept.getColumn(8).width = 16;
  wsDept.getColumn(9).width = 18;

  // =========================================================================
  // SHEET 4: Daily Punch & OT Audit Log
  // =========================================================================
  const wsDaily = workbook.addWorksheet('Daily Punch & OT Audit');

  wsDaily.mergeCells('A1:L1');
  wsDaily.getCell('A1').value = 'ELECTRA EV — DAILY BIOMETRIC PUNCH & OVERTIME AUDIT REGISTER (DAY-BY-DAY)';
  wsDaily.getCell('A1').font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: COLOR_WHITE } };
  wsDaily.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_HEADER_BG } };
  wsDaily.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsDaily.getRow(1).height = 28;

  const dailyHeaders = ['Date', 'Day', 'Emp Code', 'Employee Name', 'Department', 'Shift Code', 'In Time (IST)', 'Out Time (IST)', 'Work Hours', 'Std Hours', 'OT (Hours)', 'Audit Status / Caution Remarks'];
  const dHRow = wsDaily.getRow(2);
  dailyHeaders.forEach((th, i) => {
    const cell = dHRow.getCell(i + 1);
    cell.value = th;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ACCENT_BG } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = borderThin;
  });
  dHRow.height = 24;

  let dailyRNum = 3;
  WEEK_DATES.forEach(w => {
    processedData.forEach(item => {
      const d = item.daysData[w.dateStr];
      if (d.status === 'Absent' || d.status === 'Weekly Off') return; // Only log days where activity occurred

      const row = wsDaily.getRow(dailyRNum);
      const isMissingOut = (d.status === 'Missing Check-Out');

      row.getCell(1).value = w.dateStr;
      row.getCell(2).value = w.dayName;
      row.getCell(3).value = item.emp.employee_code;
      row.getCell(4).value = `${item.emp.first_name} ${item.emp.last_name || ''}`.trim();
      row.getCell(5).value = item.deptName;
      row.getCell(6).value = d.shiftCode;
      row.getCell(7).value = d.inTime;
      row.getCell(8).value = d.outTime;
      row.getCell(9).value = d.workHours;
      row.getCell(10).value = 8.0;
      row.getCell(11).value = d.otHours;

      let remarks = 'Complete Check-In & Check-Out Verified';
      if (isMissingOut) {
        remarks = 'CAUTION: Single Check-In punch detected (No Out Tap) -> Standard shift allocated, 0 OT applied.';
      } else if (d.otHours > 0) {
        remarks = `VERIFIED OVERTIME: ${d.otHours} hrs recorded exceeding shift standard.`;
      }

      row.getCell(12).value = remarks;

      for (let c = 1; c <= 12; c++) {
        const cell = row.getCell(c);
        cell.border = borderThin;
        cell.font = { name: 'Segoe UI', size: 9 };
        cell.alignment = { vertical: 'middle', horizontal: (c === 4 || c === 5 || c === 12) ? 'left' : 'center' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_WHITE } };

        if (isMissingOut && (c === 8 || c === 12)) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_WARNING_BG } };
          cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLOR_WARNING_TEXT } };
        }
        if (d.otHours > 0 && (c === 11 || c === 12)) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_OT_BG } };
          cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLOR_OT_TEXT } };
        }
      }

      row.height = 19;
      dailyRNum++;
    });
  });

  wsDaily.getColumn(1).width = 12;
  wsDaily.getColumn(2).width = 12;
  wsDaily.getColumn(3).width = 12;
  wsDaily.getColumn(4).width = 24;
  wsDaily.getColumn(5).width = 16;
  wsDaily.getColumn(6).width = 12;
  wsDaily.getColumn(7).width = 13;
  wsDaily.getColumn(8).width = 17;
  wsDaily.getColumn(9).width = 12;
  wsDaily.getColumn(10).width = 11;
  wsDaily.getColumn(11).width = 12;
  wsDaily.getColumn(12).width = 52;

  // =========================================================================
  // SHEET 5: Non-Enrolled Users (Action Required)
  // =========================================================================
  const wsNonEnrolled = workbook.addWorksheet('Non-Enrolled Users');

  wsNonEnrolled.mergeCells('A1:J1');
  wsNonEnrolled.getCell('A1').value = 'ELECTRA EV — NON-ENROLLED WORKFORCE AUDIT (ACTION REQUIRED)';
  wsNonEnrolled.getCell('A1').font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: COLOR_WHITE } };
  wsNonEnrolled.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_CRIMSON } };
  wsNonEnrolled.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsNonEnrolled.getRow(1).height = 28;

  wsNonEnrolled.mergeCells('A2:J2');
  wsNonEnrolled.getCell('A2').value = `Total Non-Enrolled Employees: ${nonEnrolledEmployees.length} Associates  |  Zero Biometric Punches Detected on Plant Gate Device  |  Action: Immediate Face/Fingerprint Capture Required`;
  wsNonEnrolled.getCell('A2').font = { name: 'Segoe UI', size: 10, italic: true, color: { argb: COLOR_WHITE } };
  wsNonEnrolled.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '991B1B' } };
  wsNonEnrolled.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
  wsNonEnrolled.getRow(2).height = 20;

  const nonHeaders = ['S.No', 'Emp Code', 'Full Name', 'Department', 'Designation', 'Contact Phone', 'Date of Joining', 'Employment Type', 'Hardware Status', 'Required Remediation'];
  const nHRow = wsNonEnrolled.getRow(4);
  nonHeaders.forEach((th, i) => {
    const cell = nHRow.getCell(i + 1);
    cell.value = th;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLOR_WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ACCENT_BG } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = borderThin;
  });
  nHRow.height = 24;

  let nRow = 5;
  nonEnrolledEmployees.forEach((emp, idx) => {
    const row = wsNonEnrolled.getRow(nRow);
    const isZebra = (idx % 2 === 1);
    const bg = isZebra ? 'FFF1F2' : COLOR_WHITE;

    row.getCell(1).value = idx + 1;
    row.getCell(2).value = emp.employee_code || `EMP-${idx + 1}`;
    row.getCell(3).value = `${emp.first_name} ${emp.last_name || ''}`.trim();
    row.getCell(4).value = deptMap[emp.department_id] || 'Unassigned';
    row.getCell(5).value = desigMap[emp.designation_id] || 'Production Associate';
    row.getCell(6).value = emp.phone || '-';
    row.getCell(7).value = emp.doj || '-';
    row.getCell(8).value = emp.employment_type || 'CONTRACT';
    row.getCell(9).value = 'NOT ENROLLED ON HARDWARE';
    row.getCell(10).value = 'Capture Face / Fingerprint Template on eSSL MB160 Gate Machine';

    for (let c = 1; c <= 10; c++) {
      const cell = row.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin;
      cell.font = { name: 'Segoe UI', size: 9.5 };
      cell.alignment = { vertical: 'middle', horizontal: (c === 3 || c === 4 || c === 5 || c === 10) ? 'left' : 'center' };
      if (c === 9) {
        cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: '991B1B' } };
      }
    }

    row.height = 20;
    nRow++;
  });

  wsNonEnrolled.getColumn(1).width = 6;
  wsNonEnrolled.getColumn(2).width = 12;
  wsNonEnrolled.getColumn(3).width = 24;
  wsNonEnrolled.getColumn(4).width = 16;
  wsNonEnrolled.getColumn(5).width = 24;
  wsNonEnrolled.getColumn(6).width = 14;
  wsNonEnrolled.getColumn(7).width = 14;
  wsNonEnrolled.getColumn(8).width = 15;
  wsNonEnrolled.getColumn(9).width = 24;
  wsNonEnrolled.getColumn(10).width = 44;

  // Save Workbook
  const outputPath = path.join(process.cwd(), 'Electra_EV_Weekly_Attendance_and_Overtime_Register.xlsx');
  await workbook.xlsx.writeFile(outputPath);
  console.log(`\n======================================================`);
  console.log(`✓ EXCEL WORKBOOK GENERATED SUCCESSFULLY!`);
  console.log(`Output: ${outputPath}`);
  console.log(`======================================================\n`);
}

generateReport().catch(console.error);
