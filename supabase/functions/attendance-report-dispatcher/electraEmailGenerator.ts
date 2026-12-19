// supabase/functions/attendance-report-dispatcher/electraEmailGenerator.ts
// ============================================================================
// Electra EV Dedicated Attendance & OT Email Report Builder
// Matches Electra EV Workbook Structure: Overview, Dept Summary, Shift Breakdown,
// Date/Day Summary (Weekly/Monthly), and Separate Department-Wise In/Out/Net/OT Tables.
// ============================================================================

import {
  AttendanceReportRow,
  EmployeePeriodSummary,
  computeEmployeeOvertime,
  formatTo12HourTime,
} from "./reportHelpers.ts";

export interface ElectraEmailParams {
  company: string;
  reportType: 'MORNING_CHECKIN' | 'EVENING_FINAL' | 'FULL_CONSOLIDATED' | 'DAILY' | 'WEEKLY' | 'MONTHLY';
  reportDate: string;
  cutoffTime?: string;
  rows: AttendanceReportRow[];
  customMessage?: string;
  weeklyTrend?: Array<{
    date: string;
    dayName: string;
    total: number;
    present: number;
    absent: number;
    late: number;
    turnoutPct: number;
    otHours: number;
  }>;
  weeklyEmployeeLedger?: EmployeePeriodSummary[];
  monthlyEmployeeLedger?: EmployeePeriodSummary[];
  monthlyMetrics?: {
    attendancePct: number;
    absenteeismPct: number;
    scheduledDays: number;
    presentDays: number;
    absentDays: number;
    totalLateArrivals: number;
  };
  payrollCycle?: {
    name?: string;
    periodName?: string;
    startDate: string;
    endDate: string;
  };
}

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function minsToDecHours(mins?: number | null): string {
  const m = Number(mins || 0);
  return (m > 0 ? m / 60 : 0).toFixed(2);
}

function minsToHm(mins?: number | null): string {
  const m = Math.round(Number(mins || 0));
  if (m <= 0) return '0.00';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${(m / 60).toFixed(2)} (${h}h ${rem}m)`;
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

function statusPill(code: string): string {
  if (code === 'P') return `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#DCFCE7;color:#166534;font-weight:700;font-size:11px;">P</span>`;
  if (code === 'L' || code === 'HD') return `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#FEF3C7;color:#92400E;font-weight:700;font-size:11px;">${code}</span>`;
  if (code === 'A') return `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#FEE2E2;color:#991B1B;font-weight:700;font-size:11px;">A</span>`;
  return `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#F1F5F9;color:#64748B;font-weight:600;font-size:11px;">-</span>`;
}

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

export function buildElectraEvHtmlEmail(params: ElectraEmailParams): string {
  const isWeekly = params.reportType === 'WEEKLY';
  const isMonthly = params.reportType === 'MONTHLY';
  const isPeriod = isWeekly || isMonthly;
  const isMorning = params.reportType === 'MORNING_CHECKIN';
  const rows = params.rows || [];

  const periodLabel = isWeekly
    ? 'WEEKLY ATTENDANCE & OT REPORT (7 DAYS)'
    : isMonthly
      ? `MONTHLY ATTENDANCE & OT REPORT (${params.payrollCycle?.periodName || params.payrollCycle?.name || params.reportDate.slice(0, 7)})`
      : isMorning
        ? 'DAILY MORNING CHECK-IN SNAPSHOT'
        : 'DAILY ATTENDANCE, IN/OUT, NET DURATION & OT REPORT';

  // Group daily rows by department
  const rowByEmpId = new Map<string, AttendanceReportRow>();
  const deptDailyMap = new Map<string, AttendanceReportRow[]>();
  for (const r of rows) {
    if (r.emp?.id) rowByEmpId.set(r.emp.id, r);
    const d = getDeptName(r);
    if (!deptDailyMap.has(d)) deptDailyMap.set(d, []);
    deptDailyMap.get(d)!.push(r);
  }

  // Group period ledger by department (for Weekly / Monthly)
  const periodLedger: EmployeePeriodSummary[] = isWeekly
    ? (params.weeklyEmployeeLedger || [])
    : isMonthly
      ? (params.monthlyEmployeeLedger || [])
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

  // Compute totals
  let totalStaff = rows.length;
  let totalPresent = 0;
  let totalAbsent = 0;
  let totalLate = 0;
  let totalNetMins = 0;
  let totalOtMins = 0;

  const deptSummaryRows: Array<{
    dept: string;
    staff: number;
    present: number;
    halfDay: number;
    absent: number;
    late: number;
    netMins: number;
    otMins: number;
  }> = [];

  for (const dept of allDeptNames) {
    if (isPeriod && deptPeriodMap.has(dept)) {
      const list = deptPeriodMap.get(dept)!;
      const staff = list.length;
      const present = list.reduce((s, x) => s + (x.presentDays || 0), 0);
      const halfDay = list.reduce((s, x) => s + (x.halfDays || 0), 0);
      const absent = list.reduce((s, x) => s + (x.absentDays || 0), 0);
      const late = list.reduce((s, x) => s + (x.lateDays || 0), 0);
      const netMins = list.reduce((s, x) => s + (x.totalWorkMinutes || 0), 0);
      const otMins = list.reduce((s, x) => s + (x.totalOtMinutes || 0), 0);
      deptSummaryRows.push({ dept, staff, present, halfDay, absent, late, netMins, otMins });
      totalPresent += present;
      totalAbsent += absent;
      totalLate += late;
      totalNetMins += netMins;
      totalOtMins += otMins;
    } else {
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
        const ot = computeEmployeeOvertime(r.record, r.shift, isMorning);
        otMins += ot.overtimeMinutes;
      }
      deptSummaryRows.push({ dept, staff: list.length, present, halfDay, absent, late, netMins, otMins });
      totalPresent += present;
      totalAbsent += absent;
      totalLate += late;
      totalNetMins += netMins;
      totalOtMins += otMins;
    }
  }

  // Shift breakdown
  const shiftCounts = new Map<string, number>();
  for (const r of rows) {
    if (getStatusCode(r.record) === '-' || getStatusCode(r.record) === 'A') continue;
    const sc = String(r.shift?.code || r.shift?.shift_code || r.shift?.name || 'GEN-01').trim();
    shiftCounts.set(sc, (shiftCounts.get(sc) || 0) + 1);
  }

  const deptSummaryHtml = deptSummaryRows.map((d, idx) => `
    <tr style="background:${idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">
      <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-weight:700;color:#0F172A;">${esc(d.dept)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;text-align:center;">${d.staff}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;text-align:center;color:#166534;font-weight:700;">${d.present}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;text-align:center;color:#991B1B;">${d.absent}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;text-align:center;color:#92400E;">${d.late}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:monospace;">${minsToDecHours(d.netMins)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:monospace;font-weight:700;color:#0369A1;">${minsToDecHours(d.otMins)}</td>
    </tr>
  `).join('');

  const weeklyTrendHtml = (isPeriod && params.weeklyTrend && params.weeklyTrend.length > 0) ? `
    <div style="margin-top:20px;">
      <div style="font-size:13px;font-weight:800;color:#1E293B;margin-bottom:8px;letter-spacing:0.3px;">B. DATE &amp; DAY-WISE ATTENDANCE SUMMARY</div>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:12px;border:1px solid #CBD5E1;">
        <thead>
          <tr style="background:#334155;color:#FFFFFF;">
            <th style="padding:8px 10px;text-align:left;">Date</th>
            <th style="padding:8px 10px;text-align:left;">Day</th>
            <th style="padding:8px 10px;text-align:center;">Present</th>
            <th style="padding:8px 10px;text-align:center;">Absent</th>
            <th style="padding:8px 10px;text-align:center;">Late</th>
            <th style="padding:8px 10px;text-align:center;">Turnout %</th>
            <th style="padding:8px 10px;text-align:right;">OT (Hrs)</th>
          </tr>
        </thead>
        <tbody>
          ${params.weeklyTrend.map((t, i) => `
            <tr style="background:${i % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">
              <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-weight:600;">${esc(t.date)}</td>
              <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;">${esc(t.dayName)}</td>
              <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;text-align:center;color:#166534;font-weight:700;">${t.present}</td>
              <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;text-align:center;color:#991B1B;">${t.absent}</td>
              <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;text-align:center;color:#92400E;">${t.late}</td>
              <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;text-align:center;">${t.turnoutPct}%</td>
              <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:monospace;">${Number(t.otHours || 0).toFixed(2)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  ` : '';

  // Separate Department-Wise Detailed Sections
  const deptSectionsHtml = allDeptNames.map((dept) => {
    const summary = deptSummaryRows.find(d => d.dept === dept)!;
    if (isPeriod && deptPeriodMap.has(dept)) {
      const list = deptPeriodMap.get(dept)!.slice().sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
      return `
        <div style="margin-top:24px;border:1px solid #CBD5E1;border-radius:6px;overflow:hidden;">
          <div style="background:#1E293B;color:#FFFFFF;padding:10px 14px;">
            <div style="font-size:13px;font-weight:800;letter-spacing:0.3px;">DEPARTMENT: ${esc(dept.toUpperCase())}</div>
            <div style="font-size:11px;color:#CBD5E1;margin-top:2px;">Staff: ${summary.staff} | Present Days: ${summary.present} | Late: ${summary.late} | Net Worked: ${minsToDecHours(summary.netMins)} Hrs | Total OT: ${minsToDecHours(summary.otMins)} Hrs</div>
          </div>
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:11.5px;">
            <thead>
              <tr style="background:#334155;color:#FFFFFF;">
                <th style="padding:7px 8px;text-align:center;">S.No</th>
                <th style="padding:7px 8px;text-align:left;">Emp ID</th>
                <th style="padding:7px 8px;text-align:left;">Employee Name</th>
                <th style="padding:7px 8px;text-align:left;">Shift</th>
                <th style="padding:7px 8px;text-align:center;">Present</th>
                <th style="padding:7px 8px;text-align:center;">Half Day</th>
                <th style="padding:7px 8px;text-align:center;">Absent</th>
                <th style="padding:7px 8px;text-align:center;">Late</th>
                <th style="padding:7px 8px;text-align:right;">Net Worked (Hrs)</th>
                <th style="padding:7px 8px;text-align:right;">Total OT (Hrs)</th>
              </tr>
            </thead>
            <tbody>
              ${list.map((item, idx) => `
                <tr style="background:${idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;color:#64748B;">${idx + 1}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;font-weight:700;color:#0F172A;">${esc(item.employeeCode)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;color:#0F172A;">${esc(item.employeeName)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;color:#475569;">${esc(getShiftCode(rowByEmpId.get(item.employeeId), item.shift))}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;color:#166534;font-weight:700;">${item.presentDays}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;color:#92400E;">${item.halfDays}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;color:#991B1B;">${item.absentDays}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;color:#92400E;">${item.lateDays}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:monospace;">${minsToDecHours(item.totalWorkMinutes)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:monospace;font-weight:700;color:#0369A1;">${minsToDecHours(item.totalOtMinutes)}</td>
                </tr>
              `).join('')}
              <tr style="background:#E2E8F0;font-weight:800;">
                <td colspan="4" style="padding:7px 8px;">DEPARTMENT TOTAL (${summary.staff} Staff)</td>
                <td style="padding:7px 8px;text-align:center;">${summary.present}</td>
                <td style="padding:7px 8px;text-align:center;">${summary.halfDay}</td>
                <td style="padding:7px 8px;text-align:center;">${summary.absent}</td>
                <td style="padding:7px 8px;text-align:center;">${summary.late}</td>
                <td style="padding:7px 8px;text-align:right;font-family:monospace;">${minsToDecHours(summary.netMins)}</td>
                <td style="padding:7px 8px;text-align:right;font-family:monospace;">${minsToDecHours(summary.otMins)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      `;
    }

    const list = (deptDailyMap.get(dept) || []).slice().sort((a, b) =>
      String(a.emp?.employee_code || '').localeCompare(String(b.emp?.employee_code || ''))
    );

    return `
      <div style="margin-top:24px;border:1px solid #CBD5E1;border-radius:6px;overflow:hidden;">
        <div style="background:#1E293B;color:#FFFFFF;padding:10px 14px;">
          <div style="font-size:13px;font-weight:800;letter-spacing:0.3px;">DEPARTMENT: ${esc(dept.toUpperCase())}</div>
          <div style="font-size:11px;color:#CBD5E1;margin-top:2px;">Active: ${summary.staff} | Present: ${summary.present} | Late: ${summary.late} | Net Worked: ${minsToDecHours(summary.netMins)} Hrs | Total OT: ${minsToDecHours(summary.otMins)} Hrs</div>
        </div>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:11.5px;">
          <thead>
            <tr style="background:#334155;color:#FFFFFF;">
              <th style="padding:7px 8px;text-align:center;">S.No</th>
              <th style="padding:7px 8px;text-align:left;">Emp ID</th>
              <th style="padding:7px 8px;text-align:left;">Employee Name</th>
              <th style="padding:7px 8px;text-align:left;">Shift</th>
              <th style="padding:7px 8px;text-align:center;">Status</th>
              <th style="padding:7px 8px;text-align:center;">In Time (IST)</th>
              <th style="padding:7px 8px;text-align:center;">Out Time (IST)</th>
              <th style="padding:7px 8px;text-align:right;">Net Worked</th>
              <th style="padding:7px 8px;text-align:right;">OT (Hrs)</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((r, idx) => {
              const st = getStatusCode(r.record);
              const inTime = r.record?.first_check_in ? formatTo12HourTime(r.record.first_check_in) : '-';
              const outTime = r.record?.last_check_out ? formatTo12HourTime(r.record.last_check_out) : '-';
              const netMins = Number(r.record?.net_payable_minutes ?? r.record?.total_work_minutes ?? r.record?.net_working_minutes ?? 0);
              const ot = computeEmployeeOvertime(r.record, r.shift, isMorning);
              const shiftLabel = r.shift?.code || r.shift?.shift_code || r.shift?.name || '-';
              return `
                <tr style="background:${idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;color:#64748B;">${idx + 1}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;font-weight:700;color:#0F172A;">${esc(r.emp?.employee_code)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;color:#0F172A;">${esc(getEmpName(r.emp))}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;color:#475569;">${esc(shiftLabel)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;">${statusPill(st)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;font-family:monospace;">${esc(inTime)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:center;font-family:monospace;">${esc(outTime)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:monospace;">${minsToHm(netMins)}</td>
                  <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:monospace;font-weight:700;color:#0369A1;">${minsToDecHours(ot.overtimeMinutes)}</td>
                </tr>
              `;
            }).join('')}
            <tr style="background:#E2E8F0;font-weight:800;">
              <td colspan="4" style="padding:7px 8px;">DEPARTMENT TOTAL (${summary.staff} Staff)</td>
              <td style="padding:7px 8px;text-align:center;">P:${summary.present}</td>
              <td colspan="2" style="padding:7px 8px;text-align:center;">Late: ${summary.late}</td>
              <td style="padding:7px 8px;text-align:right;font-family:monospace;">${minsToDecHours(summary.netMins)} Hrs</td>
              <td style="padding:7px 8px;text-align:right;font-family:monospace;">${minsToDecHours(summary.otMins)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }).join('');

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:'Segoe UI',Arial,sans-serif;color:#0F172A;">
  <div style="max-width:980px;margin:20px auto;background:#FFFFFF;border:1px solid #CBD5E1;border-radius:8px;overflow:hidden;">
    <div style="background:#1E293B;color:#FFFFFF;padding:18px 22px;">
      <div style="font-size:18px;font-weight:800;letter-spacing:0.4px;">ELECTRA EV — ${esc(periodLabel)}</div>
      <div style="font-size:12px;color:#CBD5E1;margin-top:4px;">Date: ${esc(params.reportDate)} | Cut-Off: ${esc(params.cutoffTime || 'Live IST')} | Active Staff: ${totalStaff} | Present: ${totalPresent} | Late: ${totalLate} | Net Worked: ${minsToDecHours(totalNetMins)} Hrs | Total OT: ${minsToDecHours(totalOtMins)} Hrs</div>
      <div style="font-size:11px;color:#94A3B8;margin-top:4px;">Shifts: SHIFT-1 (06:00 AM–02:30 PM) · GEN-01 (08:30 AM–05:00 PM) · SHIFT-2 (02:30 PM–11:00 PM) · SHIFT-3 (11:00 PM–06:00 AM)</div>
    </div>

    <div style="padding:18px 22px;">
      <table width="100%" cellpadding="0" cellspacing="8" style="margin-bottom:16px;">
        <tr>
          <td style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;padding:10px;text-align:center;">
            <div style="font-size:10px;color:#64748B;font-weight:700;">ACTIVE STAFF</div>
            <div style="font-size:20px;font-weight:800;color:#0F172A;">${totalStaff}</div>
          </td>
          <td style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:6px;padding:10px;text-align:center;">
            <div style="font-size:10px;color:#166534;font-weight:700;">${isPeriod ? 'PRESENT DAYS' : 'PRESENT'}</div>
            <div style="font-size:20px;font-weight:800;color:#166534;">${totalPresent}</div>
          </td>
          <td style="background:#FEF3C7;border:1px solid #FDE68A;border-radius:6px;padding:10px;text-align:center;">
            <div style="font-size:10px;color:#92400E;font-weight:700;">LATE MARKS</div>
            <div style="font-size:20px;font-weight:800;color:#92400E;">${totalLate}</div>
          </td>
          <td style="background:#F0F9FF;border:1px solid #BAE6FD;border-radius:6px;padding:10px;text-align:center;">
            <div style="font-size:10px;color:#0369A1;font-weight:700;">NET WORKED (HRS)</div>
            <div style="font-size:20px;font-weight:800;color:#0369A1;">${minsToDecHours(totalNetMins)}</div>
          </td>
          <td style="background:#EFF6FF;border:1px solid #BFDBFE;border-radius:6px;padding:10px;text-align:center;">
            <div style="font-size:10px;color:#1D4ED8;font-weight:700;">TOTAL OT (HRS)</div>
            <div style="font-size:20px;font-weight:800;color:#1D4ED8;">${minsToDecHours(totalOtMins)}</div>
          </td>
        </tr>
      </table>

      <div style="font-size:13px;font-weight:800;color:#1E293B;margin-bottom:8px;letter-spacing:0.3px;">A. DEPARTMENT-WISE SUMMARY (ALL ${allDeptNames.length} DEPARTMENTS)</div>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:12px;border:1px solid #CBD5E1;">
        <thead>
          <tr style="background:#1E293B;color:#FFFFFF;">
            <th style="padding:8px 10px;text-align:left;">Department</th>
            <th style="padding:8px 10px;text-align:center;">Active Staff</th>
            <th style="padding:8px 10px;text-align:center;">${isPeriod ? 'Present Days' : 'Present'}</th>
            <th style="padding:8px 10px;text-align:center;">${isPeriod ? 'Absent Days' : 'Absent'}</th>
            <th style="padding:8px 10px;text-align:center;">Late Marks</th>
            <th style="padding:8px 10px;text-align:right;">Net Worked (Hrs)</th>
            <th style="padding:8px 10px;text-align:right;">Total OT (Hrs)</th>
          </tr>
        </thead>
        <tbody>
          ${deptSummaryHtml}
          <tr style="background:#E2E8F0;font-weight:800;">
            <td style="padding:8px 10px;">TOTAL</td>
            <td style="padding:8px 10px;text-align:center;">${totalStaff}</td>
            <td style="padding:8px 10px;text-align:center;color:#166534;">${totalPresent}</td>
            <td style="padding:8px 10px;text-align:center;color:#991B1B;">${totalAbsent}</td>
            <td style="padding:8px 10px;text-align:center;color:#92400E;">${totalLate}</td>
            <td style="padding:8px 10px;text-align:right;font-family:monospace;">${minsToDecHours(totalNetMins)}</td>
            <td style="padding:8px 10px;text-align:right;font-family:monospace;color:#0369A1;">${minsToDecHours(totalOtMins)}</td>
          </tr>
        </tbody>
      </table>

      ${weeklyTrendHtml}

      <div style="margin-top:16px;padding:8px 12px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;font-size:11px;color:#475569;">
        <strong>Legend:</strong> P = Present | L = Late | HD = Half Day | A = Absent | - = No Punch &nbsp;&bull;&nbsp;
        <strong>Active Shift Breakdown:</strong> ${Array.from(shiftCounts.entries()).map(([k, v]) => `${esc(k)}: ${v}`).join(' &middot; ') || 'No active punches yet'}
      </div>

      ${deptSectionsHtml}

      <div style="margin-top:22px;padding-top:12px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;">
        Generated by Joy PeopleHR Time Engine for <strong>Electra EV</strong>. Complete PDF &amp; Excel attachments are included with this email.
      </div>
    </div>
  </div>
</body>
</html>`;
}
