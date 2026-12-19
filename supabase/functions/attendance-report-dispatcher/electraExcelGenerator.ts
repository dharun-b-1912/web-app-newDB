// supabase/functions/attendance-report-dispatcher/electraExcelGenerator.ts
// ============================================================================
// Electra EV Dedicated Multi-Sheet Excel Workbook Generator
// Exact Electra EV Format:
//   1_Overview, 2_Date_Day_Summary, 3_Attendance_Matrix,
//   4_Daily_In_Out_Log, 5_Raw_Punches, and Dept_<Department> sheets.
// ============================================================================

import ExcelJS from "https://esm.sh/exceljs@4.4.0";
import {
  AttendanceReportRow,
  AttendanceExportOptions,
  ClassifiedPunchEvent,
  EmployeePeriodSummary,
  computeEmployeeOvertime,
  formatTo12HourTime,
  generateMisReportFilename,
} from "./reportHelpers.ts";

const DEPT_ORDER = ['BESS', 'B-PACK', 'MPL', 'Stores', 'QC', 'E-BOX', 'House Keeping', 'Maintenance', 'IT', 'EHS'];

function sortDeptNames(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const ia = DEPT_ORDER.findIndex(d => d.toLowerCase() === a.toLowerCase());
    const ib = DEPT_ORDER.findIndex(d => d.toLowerCase() === b.toLowerCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
}

function getDeptName(r: AttendanceReportRow): string {
  return String(r.emp?.departments?.name || r.emp?.department || 'Unassigned').trim() || 'Unassigned';
}

function getEmpName(emp: any): string {
  return String(emp?.display_name || `${emp?.first_name || ''} ${emp?.last_name || ''}`.trim() || 'Employee').trim();
}

function getShiftCode(r?: AttendanceReportRow | null, fallback?: string): string {
  const s = String(r?.shift?.code || r?.shift?.shift_code || '').trim();
  if (s) return s;
  const n = String(r?.shift?.name || fallback || '').trim();
  if (!n || /general corpor/i.test(n)) return 'GEN-01';
  return n;
}

function getStatusCode(rec: any): 'P' | 'L' | 'HD' | 'A' | '-' {
  if (!rec) return '-';
  const raw = String(rec.status || '').toUpperCase();
  const lateMins = Number(rec.late_minutes || rec.late_entry_minutes || 0);
  if (raw === 'HALF_DAY' || raw === 'HALF DAY') return 'HD';
  if (raw === 'LATE' || (lateMins > 0 && (raw === 'PRESENT' || !!rec.first_check_in))) return 'L';
  if (raw === 'PRESENT' || raw === 'CHECKED OUT' || raw === 'WORKING' || !!rec.first_check_in) return 'P';
  if (raw === 'ABSENT') return 'A';
  return '-';
}

function minsToDecNum(mins?: number | null): number {
  const m = Number(mins || 0);
  return Number((m > 0 ? m / 60 : 0).toFixed(2));
}

function safeSheetName(raw: string): string {
  return raw.replace(/[\\/*?:[\]]/g, '_').replace(/\s+/g, '_').slice(0, 31);
}

function styleHeaderRow(row: ExcelJS.Row, bgHex = 'FF1E293B') {
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHex } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.alignment = { vertical: 'middle', horizontal: cell.alignment?.horizontal || 'left' };
  });
  row.height = 22;
}

function styleStatusCell(cell: ExcelJS.Cell, st: string) {
  if (st === 'P') {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
    cell.font = { bold: true, color: { argb: 'FF166534' }, size: 10 };
  } else if (st === 'L' || st === 'HD') {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    cell.font = { bold: true, color: { argb: 'FF92400E' }, size: 10 };
  } else if (st === 'A') {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
    cell.font = { bold: true, color: { argb: 'FF991B1B' }, size: 10 };
  } else {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.font = { color: { argb: 'FF64748B' }, size: 10 };
  }
}

export async function generateElectraExcelWorkbook(
  rows: AttendanceReportRow[],
  punches: ClassifiedPunchEvent[] = [],
  options: AttendanceExportOptions
): Promise<{ filename: string; buffer: Uint8Array; base64: string }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Joy PeopleHR Time Engine';
  wb.created = new Date();

  const dateStr = options.reportDate || new Date().toISOString().split('T')[0];
  const reportType = options.reportType || 'EVENING_FINAL';
  const isWeekly = reportType === 'WEEKLY';
  const isMonthly = reportType === 'MONTHLY';
  const isPeriod = isWeekly || isMonthly;
  const isMorning = reportType === 'MORNING_CHECKIN';

  const baseExcelFilename = generateMisReportFilename({
    companyName: options.companyName || 'Electra EV',
    reportType,
    reportDate: dateStr,
  }).replace(/\.pdf$/i, '.xlsx');
  const filename = options.shiftCode
    ? baseExcelFilename.replace(/\.xlsx$/i, `_${options.shiftCode}_${options.shiftPhase || 'CHECK_IN'}.xlsx`)
    : baseExcelFilename;

  const rowByEmpId = new Map<string, AttendanceReportRow>();
  const deptDailyMap = new Map<string, AttendanceReportRow[]>();
  for (const r of rows) {
    if (r.emp?.id) rowByEmpId.set(r.emp.id, r);
    const d = getDeptName(r);
    if (!deptDailyMap.has(d)) deptDailyMap.set(d, []);
    deptDailyMap.get(d)!.push(r);
  }

  const periodLedger: EmployeePeriodSummary[] = isWeekly
    ? (options.weeklyEmployeeLedger || [])
    : isMonthly
      ? (options.monthlyEmployeeLedger || [])
      : [];
  const deptPeriodMap = new Map<string, EmployeePeriodSummary[]>();
  for (const item of periodLedger) {
    const d = String(item.department || 'Unassigned').trim() || 'Unassigned';
    if (!deptPeriodMap.has(d)) deptPeriodMap.set(d, []);
    deptPeriodMap.get(d)!.push(item);
  }

  const allDeptNames = sortDeptNames(
    Array.from(new Set([...deptDailyMap.keys(), ...deptPeriodMap.keys()]))
  );

  // Compute dept summaries
  const deptSummaries = allDeptNames.map(dept => {
    if (isPeriod && deptPeriodMap.has(dept)) {
      const list = deptPeriodMap.get(dept)!;
      return {
        dept,
        staff: list.length,
        present: list.reduce((s, x) => s + (x.presentDays || 0), 0),
        halfDay: list.reduce((s, x) => s + (x.halfDays || 0), 0),
        absent: list.reduce((s, x) => s + (x.absentDays || 0), 0),
        late: list.reduce((s, x) => s + (x.lateDays || 0), 0),
        netMins: list.reduce((s, x) => s + (x.totalWorkMinutes || 0), 0),
        otMins: list.reduce((s, x) => s + (x.totalOtMinutes || 0), 0),
      };
    }
    const list = deptDailyMap.get(dept) || [];
    let present = 0, halfDay = 0, absent = 0, late = 0, netMins = 0, otMins = 0;
    for (const r of list) {
      const st = getStatusCode(r.record);
      if (st === 'P' || st === 'L') present++;
      else if (st === 'HD') { present++; halfDay++; }
      else if (st === 'A') absent++;
      if (st === 'L') late++;
      const net = Number(r.record?.net_payable_minutes ?? r.record?.total_work_minutes ?? r.record?.net_working_minutes ?? 0);
      netMins += net > 0 ? net : 0;
      otMins += computeEmployeeOvertime(r.record, r.shift, isMorning).overtimeMinutes;
    }
    return { dept, staff: list.length, present, halfDay, absent, late, netMins, otMins };
  });

  const totStaff = rows.length;
  const totPresent = deptSummaries.reduce((s, d) => s + d.present, 0);
  const totHalf = deptSummaries.reduce((s, d) => s + d.halfDay, 0);
  const totAbsent = deptSummaries.reduce((s, d) => s + d.absent, 0);
  const totLate = deptSummaries.reduce((s, d) => s + d.late, 0);
  const totNet = deptSummaries.reduce((s, d) => s + d.netMins, 0);
  const totOt = deptSummaries.reduce((s, d) => s + d.otMins, 0);

  // =========================================================================
  // SHEET 1: 1_Overview_&_Hierarchy
  // =========================================================================
  const ed = options.electraData;
  const cycleLabel = ed?.billingCycleLabel || options.payrollCycle?.periodName || dateStr;
  const DEPT_RECIPIENTS: Record<string, string> = {
    'BESS': 'BESS Lead, Bavithra@electraev.com',
    'B-PACK': 'B-PACK Lead, Bavithra@electraev.com',
    'MPL': 'MPL (Stores) Lead, Bavithra@electraev.com',
    'Stores': 'MPL (Stores) Lead, Bavithra@electraev.com',
    'QC': 'Bavithra@electraev.com, Meganathan@electraev.com',
    'E-BOX': 'E-BOX Lead, Bavithra@electraev.com',
    'House Keeping': 'Bavithra@electraev.com, Meganathan@electraev.com',
    'Maintenance': 'Bavithra@electraev.com, Meganathan@electraev.com',
    'IT': 'Bavithra@electraev.com, Meganathan@electraev.com',
    'EHS': 'Bavithra@electraev.com, Meganathan@electraev.com',
  };

  const wsOver = wb.addWorksheet('1_Overview_&_Hierarchy');
  const excelTitleSuffix = options.shiftCode ? ` — ${options.shiftCode} (${options.shiftPhase || 'CHECK_IN'})` : '';
  wsOver.addRow([`ELECTRA EV — ${reportType}${excelTitleSuffix} ATTENDANCE & OT REPORT (${cycleLabel})`]);
  wsOver.mergeCells('A1:I1');
  wsOver.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0F172A' } };
  const totLeft = Object.values(ed?.leftCountByDept || {}).reduce((a, b) => a + b, 0);
  wsOver.addRow([`Active Staff: ${totStaff} | Left Staff: ${totLeft} | Present: ${totPresent} | Half Day: ${totHalf} | Absent: ${totAbsent} | Late: ${totLate} | Net Worked: ${minsToDecNum(totNet)} Hrs | Total OT: ${minsToDecNum(totOt)} Hrs`]);
  wsOver.mergeCells('A2:I2');
  wsOver.addRow([]);
  wsOver.addRow(['A. DEPARTMENT-WISE SUMMARY & RECIPIENTS']);
  const hOver = wsOver.addRow(['Department', 'Active Staff', 'Left Staff', isPeriod ? 'Total Present Days' : 'Present', isPeriod ? 'Total Absent Days' : 'Absent', 'Late Marks', 'Net Worked (Hrs)', 'Total OT (Hrs)', 'Report Recipients']);
  styleHeaderRow(hOver);

  deptSummaries.forEach((d, idx) => {
    const leftC = ed?.leftCountByDept?.[d.dept] || 0;
    const recip = DEPT_RECIPIENTS[d.dept] || 'Bavithra@electraev.com, Meganathan@electraev.com';
    const r = wsOver.addRow([d.dept, d.staff, leftC, d.present, d.absent, d.late, minsToDecNum(d.netMins), minsToDecNum(d.otMins), recip]);
    if (idx % 2 === 1) r.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }; });
    r.getCell(7).numFmt = '0.00';
    r.getCell(8).numFmt = '0.00';
  });
  const totRow = wsOver.addRow(['TOTAL', totStaff, totLeft, totPresent, totAbsent, totLate, minsToDecNum(totNet), minsToDecNum(totOt), 'All HR & Dept Heads']);
  totRow.eachCell(c => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    c.font = { bold: true };
  });
  totRow.getCell(7).numFmt = '0.00';
  totRow.getCell(8).numFmt = '0.00';

  wsOver.addRow([]);
  wsOver.addRow(['B. REPORT HIERARCHY & SHIFT SCHEDULE']);
  const hShift = wsOver.addRow(['Shift Code', 'Shift Name', 'Start Time (IST)', 'End Time (IST)', 'Dispatches']);
  styleHeaderRow(hShift, 'FF334155');
  wsOver.addRow(['SHIFT-1', 'Shift 1 (Morning)', '06:00 AM', '02:30 PM', '06:30 AM / 03:00 PM']);
  wsOver.addRow(['GEN-01', 'General Shift', '08:30 AM', '05:00 PM', '09:00 AM / 05:30 PM']);
  wsOver.addRow(['SHIFT-2', 'Shift 2 (Afternoon)', '02:30 PM', '11:00 PM', '03:00 PM / 11:30 PM']);
  wsOver.addRow(['SHIFT-3', 'Shift 3 (Night)', '11:00 PM', '06:00 AM', '11:30 PM / 06:30 AM']);
  wsOver.columns = [{ width: 22 }, { width: 15 }, { width: 13 }, { width: 18 }, { width: 18 }, { width: 13 }, { width: 17 }, { width: 15 }, { width: 42 }];

  // =========================================================================
  // SHEET 2: 2_Date_Day_Summary
  // =========================================================================
  const wsDate = wb.addWorksheet('2_Date_Day_Summary');
  wsDate.addRow([`ELECTRA EV — DATE & DAY SUMMARY (${cycleLabel})`]);
  wsDate.mergeCells('A1:O1');
  wsDate.getCell('A1').font = { bold: true, size: 12 };
  wsDate.addRow([]);
  const deptCols2 = ['BESS', 'B-PACK', 'MPL', 'QC', 'E-BOX', 'House Keeping', 'Maintenance', 'IT', 'EHS'];
  const hDate = wsDate.addRow(['Date', 'Day', 'Present', 'Absent', 'Punches', 'OT (Hrs)', ...deptCols2]);
  styleHeaderRow(hDate);
  if (ed?.dateDaySummary && ed.dateDaySummary.length > 0) {
    for (const t of ed.dateDaySummary) {
      const deptVals = deptCols2.map(dk => t.deptPresent?.[dk] || 0);
      const r = wsDate.addRow([t.date, t.dayName, t.present, t.absent, t.punches, Number((t.otHours || 0).toFixed(2)), ...deptVals]);
      r.getCell(6).numFmt = '0.00';
      if (t.isSunday) {
        r.eachCell(c => {
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
          c.font = { bold: true, color: { argb: 'FF92400E' } };
        });
      }
    }
  } else if (options.weeklyTrend && options.weeklyTrend.length > 0) {
    for (const t of options.weeklyTrend) {
      const r = wsDate.addRow([t.date, t.dayName, t.present, t.absent, 0, Number((t.otHours || 0).toFixed(2))]);
      r.getCell(6).numFmt = '0.00';
    }
  } else {
    const dayName = new Date(`${dateStr}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    const r = wsDate.addRow([dateStr, dayName, totPresent, totAbsent, punches.length, minsToDecNum(totOt)]);
    r.getCell(6).numFmt = '0.00';
  }
  wsDate.columns = [{ width: 14 }, { width: 10 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 12 }, ...deptCols2.map(() => ({ width: 12 }))];

  // =========================================================================
  // SHEET 3: 3_Attendance_Matrix
  // =========================================================================
  const wsMat = wb.addWorksheet('3_Attendance_Matrix', { views: [{ state: 'frozen', xSplit: 4, ySplit: 3 }] });
  wsMat.addRow([`ELECTRA EV — ATTENDANCE MATRIX (${cycleLabel})`]);
  wsMat.mergeCells('A1:K1');
  wsMat.getCell('A1').font = { bold: true, size: 12 };
  wsMat.addRow([]);
  const matrixDates = ed?.matrixDates || [];
  const matrixByEmp = ed?.matrixByEmp || {};
  const hMat = wsMat.addRow(['S.No', 'Emp ID', 'Employee Name', 'Department', 'Status', ...matrixDates, 'Present Days', 'Absent Days', 'Late Days', 'OT (Hrs)']);
  styleHeaderRow(hMat);

  let matSno = 1;
  for (const dept of allDeptNames) {
    if (isPeriod && deptPeriodMap.has(dept)) {
      const list = deptPeriodMap.get(dept)!.slice().sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
      for (const item of list) {
        const empDates = matrixByEmp[item.employeeId] || {};
        const dayVals = matrixDates.map(d => empDates[d] || '-');
        const row = wsMat.addRow([matSno++, item.employeeCode, item.employeeName, dept, 'ACTIVE', ...dayVals, item.presentDays, item.absentDays, item.lateDays, minsToDecNum(item.totalOtMinutes)]);
        dayVals.forEach((st, di) => styleStatusCell(row.getCell(6 + di), st));
        row.getCell(6 + matrixDates.length + 3).numFmt = '0.00';
      }
    } else {
      const list = (deptDailyMap.get(dept) || []).slice().sort((a, b) => String(a.emp?.employee_code || '').localeCompare(String(b.emp?.employee_code || '')));
      for (const r of list) {
        const st = getStatusCode(r.record);
        const ot = computeEmployeeOvertime(r.record, r.shift, isMorning);
        const dayVals = matrixDates.length > 0 ? matrixDates.map(() => st) : [];
        const row = wsMat.addRow([matSno++, r.emp?.employee_code || '', getEmpName(r.emp), dept, 'ACTIVE', ...dayVals, (st === 'P' || st === 'L' || st === 'HD') ? 1 : 0, st === 'A' ? 1 : 0, st === 'L' ? 1 : 0, minsToDecNum(ot.overtimeMinutes)]);
        dayVals.forEach((s, di) => styleStatusCell(row.getCell(6 + di), s));
        row.getCell(6 + matrixDates.length + 3).numFmt = '0.00';
      }
    }
  }
  wsMat.columns = [{ width: 7 }, { width: 14 }, { width: 26 }, { width: 16 }, { width: 10 }, ...matrixDates.map(() => ({ width: 11 })), { width: 13 }, { width: 12 }, { width: 11 }, { width: 12 }];

  // =========================================================================
  // SHEET 4: 4_Daily_In_Out_Log
  // =========================================================================
  const wsLog = wb.addWorksheet('4_Daily_In_Out_Log', { views: [{ state: 'frozen', ySplit: 3 }] });
  wsLog.addRow([`ELECTRA EV — DAILY IN / OUT, NET DURATION & OT LOG (${cycleLabel})`]);
  wsLog.mergeCells('A1:K1');
  wsLog.getCell('A1').font = { bold: true, size: 12 };
  wsLog.addRow([]);
  const hLog = wsLog.addRow(['S.No', 'Date', 'Emp ID', 'Employee Name', 'Department', 'Shift', 'Status', 'In Time (IST)', 'Out Time (IST)', 'Net Worked (Hrs)', 'OT (Hrs)']);
  styleHeaderRow(hLog);
  let logSno = 1;
  if (isPeriod && ed?.periodDailyLogs && ed.periodDailyLogs.length > 0) {
    for (const pl of ed.periodDailyLogs) {
      const row = wsLog.addRow([logSno++, pl.date, pl.empCode, pl.empName, pl.department, pl.shift, pl.status, pl.inTime, pl.outTime, Number(pl.workedHrs), Number(pl.otHrs)]);
      styleStatusCell(row.getCell(7), pl.status);
      row.getCell(10).numFmt = '0.00';
      row.getCell(11).numFmt = '0.00';
    }
  } else {
    for (const dept of allDeptNames) {
      const list = (deptDailyMap.get(dept) || []).slice().sort((a, b) => String(a.emp?.employee_code || '').localeCompare(String(b.emp?.employee_code || '')));
      for (const r of list) {
        const st = getStatusCode(r.record);
        const inT = r.record?.first_check_in ? formatTo12HourTime(r.record.first_check_in) : '-';
        const outT = r.record?.last_check_out ? formatTo12HourTime(r.record.last_check_out) : '-';
        const net = Number(r.record?.net_payable_minutes ?? r.record?.total_work_minutes ?? r.record?.net_working_minutes ?? 0);
        const ot = computeEmployeeOvertime(r.record, r.shift, isMorning);
        const row = wsLog.addRow([logSno++, dateStr, r.emp?.employee_code || '', getEmpName(r.emp), dept, getShiftCode(r), st, inT, outT, minsToDecNum(net), minsToDecNum(ot.overtimeMinutes)]);
        styleStatusCell(row.getCell(7), st);
        row.getCell(10).numFmt = '0.00';
        row.getCell(11).numFmt = '0.00';
      }
    }
  }
  wsLog.columns = [{ width: 7 }, { width: 13 }, { width: 14 }, { width: 26 }, { width: 16 }, { width: 12 }, { width: 9 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 12 }];

  // =========================================================================
  // SHEET 5: 5_Raw_Punches
  // =========================================================================
  const wsPunch = wb.addWorksheet('5_Raw_Punches', { views: [{ state: 'frozen', ySplit: 3 }] });
  wsPunch.addRow([`ELECTRA EV — BIOMETRIC PUNCH LOGS (${dateStr})`]);
  wsPunch.mergeCells('A1:F1');
  wsPunch.getCell('A1').font = { bold: true, size: 12 };
  wsPunch.addRow([]);
  const hPunch = wsPunch.addRow(['S.No', 'Time (IST)', 'Emp ID', 'Employee Name', 'Punch Type', 'Device']);
  styleHeaderRow(hPunch);
  punches.forEach((p, idx) => {
    const t = p.punch_time || p.timestamp || p.event_timestamp || '';
    wsPunch.addRow([idx + 1, t ? formatTo12HourTime(t) : '-', p.employee_code || '', p.employee_name || '', p.punch_direction || p.punch_type || 'BIOMETRIC', p.device_name || 'JNP2263200782']);
  });
  wsPunch.columns = [{ width: 7 }, { width: 16 }, { width: 14 }, { width: 26 }, { width: 16 }, { width: 24 }];

  // =========================================================================
  // SHEETS 6+: SEPARATE DEPARTMENT TABS (Dept_<Name>)
  // =========================================================================
  for (const dept of allDeptNames) {
    const sum = deptSummaries.find(d => d.dept === dept)!;
    const wsD = wb.addWorksheet(safeSheetName(`Dept_${dept}`), { views: [{ state: 'frozen', xSplit: 3, ySplit: 4 }] });
    wsD.addRow([`ELECTRA EV — ${dept.toUpperCase()} DEPARTMENT (${dateStr})`]);
    wsD.mergeCells('A1:J1');
    wsD.getCell('A1').font = { bold: true, size: 12 };
    wsD.addRow([`Staff: ${sum.staff} | Present: ${sum.present} | Half Day: ${sum.halfDay} | Absent: ${sum.absent} | Late: ${sum.late} | Net Worked: ${minsToDecNum(sum.netMins)} Hrs | Total OT: ${minsToDecNum(sum.otMins)} Hrs`]);
    wsD.mergeCells('A2:J2');
    wsD.addRow([]);

    if (isPeriod && deptPeriodMap.has(dept)) {
      const hD = wsD.addRow(['S.No', 'Emp ID', 'Employee Name', 'Shift', 'Present', 'Half Day', 'Absent', 'Late', 'Net Worked (Hrs)', 'Total OT (Hrs)']);
      styleHeaderRow(hD);
      const list = deptPeriodMap.get(dept)!.slice().sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
      list.forEach((item, idx) => {
        const linked = rowByEmpId.get(item.employeeId);
        const r = wsD.addRow([idx + 1, item.employeeCode, item.employeeName, getShiftCode(linked, item.shift), item.presentDays, item.halfDays, item.absentDays, item.lateDays, minsToDecNum(item.totalWorkMinutes), minsToDecNum(item.totalOtMinutes)]);
        r.getCell(9).numFmt = '0.00';
        r.getCell(10).numFmt = '0.00';
      });
      const tR = wsD.addRow(['', 'TOTAL', `${sum.staff} Staff`, '', sum.present, sum.halfDay, sum.absent, sum.late, minsToDecNum(sum.netMins), minsToDecNum(sum.otMins)]);
      tR.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; c.font = { bold: true }; });
      tR.getCell(9).numFmt = '0.00';
      tR.getCell(10).numFmt = '0.00';
      wsD.columns = [{ width: 7 }, { width: 14 }, { width: 26 }, { width: 12 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 9 }, { width: 17 }, { width: 15 }];
    } else {
      const hD = wsD.addRow(['S.No', 'Emp ID', 'Employee Name', 'Shift', 'Status', 'In Time (IST)', 'Out Time (IST)', 'Net Worked (Hrs)', 'OT (Hrs)']);
      styleHeaderRow(hD);
      const list = (deptDailyMap.get(dept) || []).slice().sort((a, b) => String(a.emp?.employee_code || '').localeCompare(String(b.emp?.employee_code || '')));
      list.forEach((r, idx) => {
        const st = getStatusCode(r.record);
        const inT = r.record?.first_check_in ? formatTo12HourTime(r.record.first_check_in) : '-';
        const outT = r.record?.last_check_out ? formatTo12HourTime(r.record.last_check_out) : '-';
        const net = Number(r.record?.net_payable_minutes ?? r.record?.total_work_minutes ?? r.record?.net_working_minutes ?? 0);
        const ot = computeEmployeeOvertime(r.record, r.shift, isMorning);
        const row = wsD.addRow([idx + 1, r.emp?.employee_code || '', getEmpName(r.emp), getShiftCode(r), st, inT, outT, minsToDecNum(net), minsToDecNum(ot.overtimeMinutes)]);
        styleStatusCell(row.getCell(5), st);
        row.getCell(8).numFmt = '0.00';
        row.getCell(9).numFmt = '0.00';
      });
      const tR = wsD.addRow(['', 'TOTAL', `${sum.staff} Staff`, '', `P:${sum.present}`, `HD:${sum.halfDay}`, `L:${sum.late}`, minsToDecNum(sum.netMins), minsToDecNum(sum.otMins)]);
      tR.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; c.font = { bold: true }; });
      tR.getCell(8).numFmt = '0.00';
      tR.getCell(9).numFmt = '0.00';
      wsD.columns = [{ width: 7 }, { width: 14 }, { width: 26 }, { width: 12 }, { width: 9 }, { width: 14 }, { width: 14 }, { width: 17 }, { width: 13 }];
    }
  }

  const outBuf = await wb.xlsx.writeBuffer();
  const buffer = new Uint8Array(outBuf as ArrayBuffer);
  const chunks: string[] = [];
  for (let i = 0; i < buffer.byteLength; i += 8192) {
    chunks.push(String.fromCharCode(...buffer.subarray(i, i + 8192)));
  }
  const base64 = btoa(chunks.join(''));
  return { filename, buffer, base64 };
}
