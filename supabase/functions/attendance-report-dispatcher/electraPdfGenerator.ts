// supabase/functions/attendance-report-dispatcher/electraPdfGenerator.ts
// ============================================================================
// Electra EV Dedicated Vector PDF Report Generator (Landscape A4 - 297x210mm)
// Matches Electra EV 5-Sheet Excel Structure:
//   Page 1:   1. Overview & Hierarchy (Dept Summary + Recipients + Shift Rules)
//   Page 2:   2. Date & Day Summary (9 Dept Headcounts + Sunday Highlights)
//   Page 3+:  3. Attendance Matrix (Weekly 7-day / Monthly 2-part 15-day blocks)
//             or Daily 4. Daily In/Out Log grouped by Department
// ============================================================================

import { jsPDF } from "https://esm.sh/jspdf@2.5.1";
import {
  AttendanceReportRow,
  AttendanceExportOptions,
  ClassifiedPunchEvent,
  EmployeePeriodSummary,
  computeEmployeeOvertime,
  computeSha256Hex,
  formatTo12HourTime,
  generateMisReportFilename,
} from "./reportHelpers.ts";

const DEPT_ORDER = [
  "BESS",
  "B-PACK",
  "MPL",
  "Stores",
  "QC",
  "E-BOX",
  "House Keeping",
  "Maintenance",
  "IT",
  "EHS",
];

const DEPT_SUMMARY_COLS = [
  { key: "BESS", label: "BESS", w: 17 },
  { key: "B-PACK", label: "B-PACK", w: 18 },
  { key: "MPL", label: "MPL", w: 17 },
  { key: "QC", label: "QC", w: 15 },
  { key: "E-BOX", label: "E-BOX", w: 18 },
  { key: "House Keeping", label: "HK", w: 16 },
  { key: "Maintenance", label: "Maint", w: 18 },
  { key: "IT", label: "IT", w: 15 },
  { key: "EHS", label: "EHS", w: 15 },
];

const DEPT_RECIPIENTS: Record<string, string> = {
  "BESS": "BESS Lead, Bavithra@electraev.com",
  "B-PACK": "B-PACK Lead, Bavithra@electraev.com",
  "MPL": "MPL (Stores) Lead, Bavithra@electraev.com",
  "Stores": "MPL (Stores) Lead, Bavithra@electraev.com",
  "QC": "Bavithra@electraev.com, Meganathan@electraev.com",
  "E-BOX": "E-BOX Lead, Bavithra@electraev.com",
  "House Keeping": "Bavithra@electraev.com, Meganathan@electraev.com",
  "Maintenance": "Bavithra@electraev.com, Meganathan@electraev.com",
  "IT": "Bavithra@electraev.com, Meganathan@electraev.com",
  "EHS": "Bavithra@electraev.com, Meganathan@electraev.com",
};

function sortDeptNames(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const ia = DEPT_ORDER.findIndex((d) => d.toLowerCase() === a.toLowerCase());
    const ib = DEPT_ORDER.findIndex((d) => d.toLowerCase() === b.toLowerCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
}

function getDeptName(r: AttendanceReportRow): string {
  return String(r.emp?.departments?.name || r.emp?.department || "Unassigned").trim() || "Unassigned";
}

function getEmpName(emp: any): string {
  return String(emp?.display_name || `${emp?.first_name || ""} ${emp?.last_name || ""}`.trim() || "Employee").trim();
}

function getShiftCode(r?: AttendanceReportRow | null, fallback?: string): string {
  const s = String(r?.shift?.code || r?.shift?.shift_code || "").trim();
  if (s) return s;
  const n = String(r?.shift?.name || fallback || "").trim();
  if (!n || /general corpor/i.test(n)) return "GEN-01";
  return n;
}

function getStatusCode(rec: any): "P" | "L" | "HD" | "A" | "LV" | "-" {
  if (!rec) return "-";
  const raw = String(rec.status || "").trim().toUpperCase();
  const lateMins = Number(rec.late_minutes || rec.late_entry_minutes || 0);
  if (raw === "ON_LEAVE" || raw === "ON LEAVE" || raw === "LEAVE" || raw === "WEEKLY_OFF" || raw === "WEEK_OFF" || raw === "WO" || raw === "HOLIDAY" || raw === "COMP_OFF" || raw === "COMP-OFF" || raw === "CO") return "LV";
  if (raw === "HALF_DAY" || raw === "HALF DAY" || raw === "HD") return "HD";
  if (raw === "LATE" || raw === "LATE (WORKING)" || (lateMins > 0 && (raw === "PRESENT" || !!rec.first_check_in))) return "L";
  if (raw === "PRESENT" || raw === "CHECKED OUT" || raw === "WORKING" || !!rec.first_check_in) return "P";
  if (raw === "ABSENT") return "A";
  return "-";
}

function minsToDec(mins?: number | null): string {
  const m = Number(mins || 0);
  return (m > 0 ? m / 60 : 0).toFixed(2);
}

function fmtShortDate(isoDate: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [, m, d] = isoDate.split("-").map(Number);
  return `${String(d).padStart(2, "0")}-${months[(m || 1) - 1]}`;
}

function fmtDayShort(isoDate: string): string {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dt = new Date(`${isoDate}T00:00:00Z`);
  return days[dt.getUTCDay()] || "";
}

function isSundayDate(isoDate: string): boolean {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  return dt.getUTCDay() === 0;
}

function trunc(text: string, maxChars: number): string {
  const s = String(text || "");
  return s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s;
}

function drawStatusCell(
  doc: jsPDF,
  st: string,
  x: number,
  y: number,
  w: number,
  h: number,
  fontSize = 6.5
) {
  if (st === "-") {
    doc.setTextColor(148, 163, 184);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(fontSize);
    doc.text("-", x + w / 2, y + h / 2 + 1.1, { align: "center" });
    return;
  }
  let fill: [number, number, number] = [241, 245, 249];
  let fg: [number, number, number] = [100, 116, 139];
  if (st === "P") {
    fill = [220, 252, 231];
    fg = [22, 101, 52];
  } else if (st === "L" || st === "HD") {
    fill = [254, 243, 199];
    fg = [146, 64, 14];
  } else if (st === "A") {
    fill = [254, 226, 226];
    fg = [153, 27, 27];
  }
  doc.setFillColor(...fill);
  doc.rect(x + 0.3, y + 0.3, w - 0.6, h - 0.6, "F");
  doc.setTextColor(...fg);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(fontSize);
  doc.text(st, x + w / 2, y + h / 2 + 1.1, { align: "center" });
}

export async function generateElectraPdfDocument(
  rows: AttendanceReportRow[],
  _punches: ClassifiedPunchEvent[] = [],
  options: AttendanceExportOptions
): Promise<{ filename: string; buffer: Uint8Array; base64: string; sha256Checksum: string }> {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = 297;
  const pageHeight = 210;
  const margin = 8;
  const contentWidth = pageWidth - margin * 2; // 281mm

  const dateStr = options.reportDate || new Date().toISOString().split("T")[0];
  const reportType = options.reportType || "EVENING_FINAL";
  const isWeekly = reportType === "WEEKLY";
  const isMonthly = reportType === "MONTHLY";
  const isPeriod = isWeekly || isMonthly;
  const isMorning = reportType === "MORNING_CHECKIN";
  const ed = options.electraData;

  const baseFilename = generateMisReportFilename({
    companyName: options.companyName || "Electra EV",
    reportType,
    reportDate: dateStr,
  });
  const filename = options.shiftCode
    ? baseFilename.replace(/\.pdf$/i, `_${options.shiftCode}_${options.shiftPhase || "CHECK_IN"}.pdf`)
    : baseFilename;

  const cycleLabel = ed?.billingCycleLabel || options.payrollCycle?.periodName || dateStr;
  const shiftPhaseLabel = options.shiftPhase === "CHECK_OUT" ? "CHECK-OUT" : "CHECK-IN";
  const modeBadge = options.shiftCode
    ? `${options.shiftCode} ${options.shiftPhase === "CHECK_OUT" ? "OUT" : "IN"}`
    : isMonthly
      ? "MONTHLY MIS"
      : isWeekly
        ? "WEEKLY MIS"
        : isMorning
          ? "MORNING SNAPSHOT"
          : "DAILY MIS";

  const periodTitle = options.shiftCode
    ? `SHIFT-WISE ${shiftPhaseLabel} MIS — ${options.shiftCode}${options.shiftName && options.shiftName !== options.shiftCode ? ` (${options.shiftName})` : ""} (${dateStr})`
    : isMonthly
      ? `MONTHLY ATTENDANCE & OT REPORT (${cycleLabel})`
      : isWeekly
        ? `WEEKLY ATTENDANCE & OT REPORT (7 DAYS ENDING ${dateStr})`
        : isMorning
          ? `DAILY MORNING CHECK-IN SNAPSHOT (${dateStr})`
          : `DAILY ATTENDANCE, IN/OUT & OT REPORT (${dateStr})`;

  // Group rows and period ledger by department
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
    const d = String(item.department || "Unassigned").trim() || "Unassigned";
    if (!deptPeriodMap.has(d)) deptPeriodMap.set(d, []);
    deptPeriodMap.get(d)!.push(item);
  }

  const allDeptNames = sortDeptNames(
    Array.from(new Set([...deptDailyMap.keys(), ...deptPeriodMap.keys()]))
  );

  const drawPageBanner = (title: string, subtitle: string) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 17, "F");
    doc.setFillColor(16, 185, 129);
    doc.rect(0, 17, pageWidth, 1.2, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("ELECTRA EV — WORKFORCE ATTENDANCE MIS", margin, 7.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225);
    doc.text(`${title}  ·  ${subtitle}`, margin, 13.5);

    // Right badge
    doc.setFillColor(30, 41, 59);
    doc.roundedRect(pageWidth - margin - 44, 3.5, 44, 9.5, 1.5, 1.5, "F");
    doc.setTextColor(52, 211, 153);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text(modeBadge, pageWidth - margin - 22, 9.5, { align: "center" });
  };

  // ============================================================================
  // PAGE 1: 1. OVERVIEW & HIERARCHY
  // ============================================================================
  drawPageBanner(periodTitle, `Generated: ${dateStr} ${options.cutoffTime || ""}`);
  let y = 22;

  // Compute Dept Totals
  let totActive = 0;
  let totLeft = 0;
  let totPresent = 0;
  let totAbsent = 0;
  let totLeave = 0;
  let totLate = 0;
  let totOtMins = 0;

  const deptRows = allDeptNames.map((dept) => {
    const dDaily = deptDailyMap.get(dept) || [];
    const dPeriod = deptPeriodMap.get(dept) || [];
    const active = isPeriod ? (dPeriod.length || dDaily.length) : dDaily.length;
    const left = ed?.leftCountByDept?.[dept] || 0;

    let present = 0;
    let absent = 0;
    let leave = 0;
    let late = 0;
    let otMins = 0;

    if (isPeriod && dPeriod.length > 0) {
      for (const p of dPeriod) {
        present += Number(p.presentDays || 0);
        absent += Number(p.absentDays || 0);
        leave += Number((p as any).leaveDays || 0);
        late += Number(p.lateDays || 0);
        otMins += Number(p.totalOtMinutes || 0);
      }
    } else {
      for (const r of dDaily) {
        const st = getStatusCode(r.record);
        if (st === "P" || st === "L" || st === "HD") present++;
        else if (st === "LV") leave++;
        else if (st === "A" || st === "-") absent++;
        if (st === "L") late++;
        otMins += Number(r.record?.overtime_minutes || 0);
      }
    }

    totActive += active;
    totLeft += left;
    totPresent += present;
    totAbsent += absent;
    totLeave += leave;
    totLate += late;
    totOtMins += otMins;

    return {
      dept,
      active,
      left,
      present,
      absent,
      leave,
      late,
      otHrs: (otMins / 60).toFixed(1),
      recipients: DEPT_RECIPIENTS[dept] || "Bavithra@electraev.com, Meganathan@electraev.com",
    };
  });

  // Top 5 KPI Cards across 281mm
  const kpis = [
    { label: "ACTIVE STAFF", val: String(totActive), bg: [248, 250, 252], fg: [15, 23, 42] },
    { label: "LEFT / INACTIVE", val: String(totLeft), bg: [248, 250, 252], fg: [100, 116, 139] },
    { label: isPeriod ? "TOTAL PRESENT DAYS" : "PRESENT TODAY", val: String(totPresent), bg: [240, 253, 244], fg: [22, 101, 52] },
    { label: "LATE MARKS", val: String(totLate), bg: [255, 251, 235], fg: [146, 64, 14] },
    { label: "TOTAL OT (HRS)", val: `${(totOtMins / 60).toFixed(1)}h`, bg: [239, 246, 255], fg: [30, 64, 175] },
  ];
  const cardGap = 3.5;
  const cardW = (contentWidth - cardGap * 4) / 5;
  kpis.forEach((k, idx) => {
    const cx = margin + idx * (cardW + cardGap);
    doc.setFillColor(...(k.bg as [number, number, number]));
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(cx, y, cardW, 15, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, cx + 3, y + 5);
    doc.setFontSize(12);
    doc.setTextColor(...(k.fg as [number, number, number]));
    doc.text(k.val, cx + 3, y + 12);
  });
  y += 19;

  // Section A: Department Summary Table
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text("SECTION A — DEPARTMENT SUMMARY & RECIPIENTS", margin, y);
  y += 3;

  const secACols = [
    { label: "Department", w: 40, align: "left" as const },
    { label: "Active", w: 16, align: "center" as const },
    { label: "Left", w: 14, align: "center" as const },
    { label: "Present", w: 20, align: "center" as const },
    { label: "Absent", w: 20, align: "center" as const },
    { label: "Leave/WO", w: 20, align: "center" as const },
    { label: "Late", w: 18, align: "center" as const },
    { label: "OT (Hrs)", w: 20, align: "center" as const },
    { label: "Report Recipients", w: 113, align: "left" as const },
  ]; // sum = 281mm

  doc.setFillColor(30, 41, 59);
  doc.rect(margin, y, contentWidth, 6.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  let x = margin;
  for (const c of secACols) {
    const tx = c.align === "center" ? x + c.w / 2 : x + 2;
    doc.text(c.label, tx, y + 4.4, { align: c.align === "center" ? "center" : "left" });
    x += c.w;
  }
  y += 6.5;

  deptRows.forEach((dr, idx) => {
    doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 6, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(15, 23, 42);

    const vals = [
      dr.dept,
      String(dr.active),
      String(dr.left),
      String(dr.present),
      String(dr.absent),
      String(dr.leave),
      String(dr.late),
      dr.otHrs,
      trunc(dr.recipients, 68),
    ];
    x = margin;
    secACols.forEach((c, ci) => {
      if (ci === 0) doc.setFont("helvetica", "bold");
      else doc.setFont("helvetica", "normal");
      const tx = c.align === "center" ? x + c.w / 2 : x + 2;
      doc.text(vals[ci], tx, y + 4.1, { align: c.align === "center" ? "center" : "left" });
      x += c.w;
    });
    y += 6;
  });

  // Total row
  doc.setFillColor(226, 232, 240);
  doc.rect(margin, y, contentWidth, 6.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  doc.setTextColor(15, 23, 42);
  const totVals = [
    "TOTAL",
    String(totActive),
    String(totLeft),
    String(totPresent),
    String(totAbsent),
    String(totLeave),
    String(totLate),
    (totOtMins / 60).toFixed(1),
    "All HR & Department Heads",
  ];
  x = margin;
  secACols.forEach((c, ci) => {
    const tx = c.align === "center" ? x + c.w / 2 : x + 2;
    doc.text(totVals[ci], tx, y + 4.5, { align: c.align === "center" ? "center" : "left" });
    x += c.w;
  });
  y += 11;

  // Section B: Report Hierarchy & Shift Schedule (2 side-by-side panels)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text("SECTION B — REPORT HIERARCHY & SHIFT SCHEDULE", margin, y);
  y += 3;

  const panelW = 138;
  const panelH = 38;
  // Left Panel: Hierarchy
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, panelW, panelH, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text("Report Distribution Hierarchy", margin + 3, y + 5.5);

  const hierarchyLines = [
    "• HR & Plant Admin: Bavithra@electraev.com, Meganathan@electraev.com",
    "• Joy PeopleHR Ops: agilan@joycorporatesolutions.com",
    "• Dept Leads: B-PACK, E-BOX, MPL (Stores), BESS",
    `• Active Billing Cycle: ${cycleLabel} (21st to 20th)`,
    "• Status Legend: P = Present | L = Late | HD = Half Day | A = Absent | - = Off/No Record",
  ];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.1);
  doc.setTextColor(51, 65, 85);
  hierarchyLines.forEach((line, i) => {
    doc.text(line, margin + 3, y + 11.5 + i * 5.2);
  });

  // Right Panel: Shift Schedule
  const rx = margin + panelW + 5;
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(rx, y, panelW, panelH, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text("Configured Shift Schedule & MIS Triggers (IST)", rx + 3, y + 5.5);

  const shiftLines = [
    "• SHIFT-1: 06:00 AM – 02:30 PM   (In MIS 06:30 AM · Out MIS 03:00 PM)",
    "• GEN-01:  08:30 AM – 05:00 PM   (In MIS 09:00 AM · Out MIS 05:30 PM)",
    "• SHIFT-2: 02:30 PM – 11:00 PM   (In MIS 03:00 PM · Out MIS 11:30 PM)",
    "• SHIFT-3: 11:00 PM – 06:00 AM   (Overnight · In 11:30 PM · Out 06:30 AM)",
    "• OT Rule: Smart Adaptive Shift + Excess Minutes > Shift End = OT",
  ];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.1);
  doc.setTextColor(51, 65, 85);
  shiftLines.forEach((line, i) => {
    doc.text(line, rx + 3, y + 11.5 + i * 5.2);
  });

  // ============================================================================
  // PAGE 2: 2. DATE & DAY SUMMARY (Weekly & Monthly)
  // ============================================================================
  const dateSummary = ed?.dateDaySummary || [];
  if (isPeriod && dateSummary.length > 0) {
    doc.addPage();
    drawPageBanner("2. DATE & DAY SUMMARY (DEPARTMENT HEADCOUNT)", cycleLabel);
    y = 22;

    const baseCols = [
      { label: "Date", w: 22, align: "left" as const },
      { label: "Day", w: 13, align: "center" as const },
      { label: "Present", w: 17, align: "center" as const },
      { label: "Absent", w: 17, align: "center" as const },
      { label: "Punches", w: 18, align: "center" as const },
      { label: "OT (Hrs)", w: 17, align: "center" as const },
    ]; // sum = 104mm; DEPT_SUMMARY_COLS = 149mm; + Other (28mm) = 281mm
    const otherColW = contentWidth - 104 - DEPT_SUMMARY_COLS.reduce((a, c) => a + c.w, 0);

    const drawDateSummaryHeader = (curY: number) => {
      doc.setFillColor(30, 41, 59);
      doc.rect(margin, curY, contentWidth, 6.5, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      let cx = margin;
      for (const c of baseCols) {
        doc.text(c.label, c.align === "center" ? cx + c.w / 2 : cx + 2, curY + 4.4, {
          align: c.align === "center" ? "center" : "left",
        });
        cx += c.w;
      }
      for (const dc of DEPT_SUMMARY_COLS) {
        doc.text(dc.label, cx + dc.w / 2, curY + 4.4, { align: "center" });
        cx += dc.w;
      }
      doc.text("Other", cx + otherColW / 2, curY + 4.4, { align: "center" });
      return curY + 6.5;
    };

    y = drawDateSummaryHeader(y);

    let sumPres = 0;
    let sumAbs = 0;
    let sumPunches = 0;
    let sumOt = 0;
    const sumDept: Record<string, number> = {};
    let sumOther = 0;

    dateSummary.forEach((ds, idx) => {
      if (y > pageHeight - 18) {
        doc.addPage();
        drawPageBanner("2. DATE & DAY SUMMARY (CONT.)", cycleLabel);
        y = drawDateSummaryHeader(22);
      }

      if (ds.isSunday) {
        doc.setFillColor(254, 243, 199); // Sunday highlight #FEF3C7
      } else {
        doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
      }
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentWidth, 5.4, "FD");

      doc.setFont("helvetica", ds.isSunday ? "bold" : "normal");
      doc.setFontSize(6.9);
      if (ds.isSunday) doc.setTextColor(146, 64, 14);
      else doc.setTextColor(15, 23, 42);

      let cx = margin;
      const baseVals = [
        fmtShortDate(ds.date),
        ds.dayName,
        String(ds.present),
        String(ds.absent),
        String(ds.punches),
        ds.otHours.toFixed(1),
      ];
      baseCols.forEach((c, bi) => {
        doc.text(baseVals[bi], c.align === "center" ? cx + c.w / 2 : cx + 2, y + 3.8, {
          align: c.align === "center" ? "center" : "left",
        });
        cx += c.w;
      });

      let accounted = 0;
      for (const dc of DEPT_SUMMARY_COLS) {
        const cnt = ds.deptPresent?.[dc.key] || 0;
        accounted += cnt;
        sumDept[dc.key] = (sumDept[dc.key] || 0) + cnt;
        doc.text(String(cnt), cx + dc.w / 2, y + 3.8, { align: "center" });
        cx += dc.w;
      }
      const otherCnt = Math.max(0, ds.present - accounted);
      sumOther += otherCnt;
      doc.text(String(otherCnt), cx + otherColW / 2, y + 3.8, { align: "center" });

      sumPres += ds.present;
      sumAbs += ds.absent;
      sumPunches += ds.punches;
      sumOt += ds.otHours;
      y += 5.4;
    });

    // Total Row
    doc.setFillColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.1);
    doc.setTextColor(15, 23, 42);
    let cx = margin;
    const totBase = ["TOTAL", `${dateSummary.length}d`, String(sumPres), String(sumAbs), String(sumPunches), sumOt.toFixed(1)];
    baseCols.forEach((c, bi) => {
      doc.text(totBase[bi], c.align === "center" ? cx + c.w / 2 : cx + 2, y + 4.1, {
        align: c.align === "center" ? "center" : "left",
      });
      cx += c.w;
    });
    for (const dc of DEPT_SUMMARY_COLS) {
      doc.text(String(sumDept[dc.key] || 0), cx + dc.w / 2, y + 4.1, { align: "center" });
      cx += dc.w;
    }
    doc.text(String(sumOther), cx + otherColW / 2, y + 4.1, { align: "center" });
  }

  // ============================================================================
  // PAGES 3+: 3. ATTENDANCE MATRIX (WEEKLY / MONTHLY) OR 4. DAILY LOG (DAILY)
  // ============================================================================
  if (isPeriod) {
    const allDates = ed?.matrixDates || [];
    const matrixByEmp = ed?.matrixByEmp || {};

    // Split dates into chunks of max 15 days for clean Monthly readability, or 1 chunk of 7 for Weekly
    const dateChunks: string[][] = [];
    if (allDates.length <= 15) {
      dateChunks.push(allDates);
    } else {
      for (let i = 0; i < allDates.length; i += 15) {
        dateChunks.push(allDates.slice(i, i + 15));
      }
    }

    for (const dept of allDeptNames) {
      const emps = deptPeriodMap.get(dept) || [];
      if (emps.length === 0) continue;

      for (let cIdx = 0; cIdx < dateChunks.length; cIdx++) {
        const chunk = dateChunks[cIdx];
        const isLastChunk = cIdx === dateChunks.length - 1;
        const partLabel = dateChunks.length > 1
          ? `Part ${cIdx + 1}/${dateChunks.length} (${fmtShortDate(chunk[0])} – ${fmtShortDate(chunk[chunk.length - 1])})`
          : `${fmtShortDate(chunk[0])} – ${fmtShortDate(chunk[chunk.length - 1])}`;

        doc.addPage();
        drawPageBanner(`3. ATTENDANCE MATRIX — ${dept.toUpperCase()}`, `${partLabel} · ${emps.length} Staff`);
        y = 21;

        const infoColsW = 86; // S.No(10) + EmpID(20) + Name(44) + Shift(12)
        const totalsW = isLastChunk ? 36 : 0; // P(9) + A(9) + L(9) + OT(9)
        const availDateW = contentWidth - infoColsW - totalsW;
        const dColW = chunk.length > 0 ? availDateW / chunk.length : 12;

        const drawMatrixHeader = (curY: number) => {
          doc.setFillColor(30, 41, 59);
          doc.rect(margin, curY, contentWidth, 9, "F");
          doc.setTextColor(255, 255, 255);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(6.6);

          doc.text("#", margin + 5, curY + 5.6, { align: "center" });
          doc.text("Emp ID", margin + 12, curY + 5.6);
          doc.text("Employee Name", margin + 32, curY + 5.6);
          doc.text("Shift", margin + 80, curY + 5.6, { align: "center" });

          let mx = margin + infoColsW;
          for (const dStr of chunk) {
            const sun = isSundayDate(dStr);
            if (sun) {
              doc.setFillColor(146, 64, 14);
              doc.rect(mx, curY, dColW, 9, "F");
            }
            doc.setTextColor(255, 255, 255);
            doc.setFontSize(5.8);
            doc.text(fmtShortDate(dStr), mx + dColW / 2, curY + 3.8, { align: "center" });
            doc.setFontSize(5.4);
            doc.setTextColor(203, 213, 225);
            doc.text(fmtDayShort(dStr), mx + dColW / 2, curY + 7.5, { align: "center" });
            mx += dColW;
          }

          if (isLastChunk) {
            doc.setTextColor(255, 255, 255);
            doc.setFontSize(6.6);
            doc.text("P", mx + 4.5, curY + 5.6, { align: "center" });
            doc.text("A", mx + 13.5, curY + 5.6, { align: "center" });
            doc.text("L", mx + 22.5, curY + 5.6, { align: "center" });
            doc.text("OT", mx + 31.5, curY + 5.6, { align: "center" });
          }
          return curY + 9;
        };

        y = drawMatrixHeader(y);

        emps.forEach((emp, eIdx) => {
          if (y > pageHeight - 15) {
            doc.addPage();
            drawPageBanner(`3. ATTENDANCE MATRIX — ${dept.toUpperCase()} (CONT.)`, partLabel);
            y = drawMatrixHeader(21);
          }

          doc.setFillColor(eIdx % 2 === 0 ? 255 : 248, eIdx % 2 === 0 ? 255 : 250, eIdx % 2 === 0 ? 255 : 252);
          doc.setDrawColor(226, 232, 240);
          doc.rect(margin, y, contentWidth, 5.4, "FD");

          doc.setFont("helvetica", "normal");
          doc.setFontSize(6.5);
          doc.setTextColor(15, 23, 42);
          doc.text(String(eIdx + 1), margin + 5, y + 3.8, { align: "center" });
          doc.text(trunc(emp.employeeCode || "-", 12), margin + 12, y + 3.8);
          doc.setFont("helvetica", "bold");
          doc.text(trunc(emp.employeeName, 25), margin + 32, y + 3.8);
          doc.setFont("helvetica", "normal");
          const dr = rowByEmpId.get(emp.employeeId);
          doc.text(trunc(getShiftCode(dr, emp.shift), 8), margin + 80, y + 3.8, { align: "center" });

          const empDates = matrixByEmp[emp.employeeId] || {};
          let mx = margin + infoColsW;
          for (const dStr of chunk) {
            const st = empDates[dStr] || "-";
            drawStatusCell(doc, st, mx, y, dColW, 5.4, 6);
            mx += dColW;
          }

          if (isLastChunk) {
            doc.setFont("helvetica", "bold");
            doc.setFontSize(6.5);
            doc.setTextColor(22, 101, 52);
            doc.text(String(emp.presentDays || 0), mx + 4.5, y + 3.8, { align: "center" });
            doc.setTextColor(153, 27, 27);
            doc.text(String(emp.absentDays || 0), mx + 13.5, y + 3.8, { align: "center" });
            doc.setTextColor(146, 64, 14);
            doc.text(String(emp.lateDays || 0), mx + 22.5, y + 3.8, { align: "center" });
            doc.setTextColor(30, 64, 175);
            doc.text(minsToDec(emp.totalOtMinutes), mx + 31.5, y + 3.8, { align: "center" });
          }

          y += 5.4;
        });
      }
    }
  } else {
    // DAILY MODE: 4. DAILY IN/OUT LOG GROUPED BY DEPARTMENT
    const dailyCols = [
      { label: "S.No", w: 10, align: "center" as const },
      { label: "Emp ID", w: 24, align: "left" as const },
      { label: "Employee Name", w: 58, align: "left" as const },
      { label: "Department", w: 34, align: "left" as const },
      { label: "Shift", w: 24, align: "center" as const },
      { label: "Status", w: 18, align: "center" as const },
      { label: "In Time (IST)", w: 29, align: "center" as const },
      { label: "Out Time (IST)", w: 29, align: "center" as const },
      { label: "Worked (Hrs)", w: 27, align: "center" as const },
      { label: "OT (Hrs)", w: 28, align: "center" as const },
    ]; // sum = 281mm

    for (const dept of allDeptNames) {
      const dRows = deptDailyMap.get(dept) || [];
      if (dRows.length === 0) continue;

      doc.addPage();
      const dPres = dRows.filter((r) => ["P", "L", "HD"].includes(getStatusCode(r.record))).length;
      const dLate = dRows.filter((r) => getStatusCode(r.record) === "L").length;
      const dAbs = dRows.length - dPres;
      drawPageBanner(
        `4. DAILY IN/OUT LOG — ${dept.toUpperCase()}`,
        `Total: ${dRows.length} · Present: ${dPres} · Late: ${dLate} · Absent: ${dAbs}`
      );
      y = 21;

      const drawDailyHeader = (curY: number) => {
        doc.setFillColor(30, 41, 59);
        doc.rect(margin, curY, contentWidth, 6.5, "F");
        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.1);
        let dx = margin;
        for (const c of dailyCols) {
          doc.text(c.label, c.align === "center" ? dx + c.w / 2 : dx + 2, curY + 4.4, {
            align: c.align === "center" ? "center" : "left",
          });
          dx += c.w;
        }
        return curY + 6.5;
      };

      y = drawDailyHeader(y);

      dRows.forEach((r, idx) => {
        if (y > pageHeight - 15) {
          doc.addPage();
          drawPageBanner(`4. DAILY IN/OUT LOG — ${dept.toUpperCase()} (CONT.)`, dateStr);
          y = drawDailyHeader(21);
        }

        doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
        doc.setDrawColor(226, 232, 240);
        doc.rect(margin, y, contentWidth, 5.6, "FD");

        const st = getStatusCode(r.record);
        const otCalc = computeEmployeeOvertime(r.record, r.shift);
        const inTime = r.record?.first_check_in ? formatTo12HourTime(r.record.first_check_in) : "-";
        const outTime = r.record?.last_check_out ? formatTo12HourTime(r.record.last_check_out) : "-";
        const worked = minsToDec(otCalc.workedMinutes);
        const otHrs = minsToDec(otCalc.otMinutes);

        const vals = [
          String(idx + 1),
          trunc(r.emp?.employee_code || "-", 14),
          trunc(getEmpName(r.emp), 32),
          trunc(dept, 20),
          trunc(getShiftCode(r), 12),
          st,
          inTime,
          outTime,
          worked,
          otHrs,
        ];

        let dx = margin;
        dailyCols.forEach((c, ci) => {
          if (ci === 5) {
            drawStatusCell(doc, st, dx, y, c.w, 5.6, 6.8);
          } else {
            doc.setFont("helvetica", ci === 2 ? "bold" : "normal");
            doc.setFontSize(6.9);
            doc.setTextColor(15, 23, 42);
            doc.text(vals[ci], c.align === "center" ? dx + c.w / 2 : dx + 2, y + 3.9, {
              align: c.align === "center" ? "center" : "left",
            });
          }
          dx += c.w;
        });

        y += 5.6;
      });
    }
  }

  // Footers on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 9, pageWidth - margin, pageHeight - 9);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Electra EV · Joy PeopleHR Time Engine · Billing Cycle: ${cycleLabel}`,
      margin,
      pageHeight - 4.5
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 4.5, { align: "right" });
  }

  const arrayBuffer = doc.output("arraybuffer");
  const buffer = new Uint8Array(arrayBuffer);
  const chunks: string[] = [];
  for (let i = 0; i < buffer.byteLength; i += 8192) {
    chunks.push(String.fromCharCode(...buffer.subarray(i, i + 8192)));
  }
  const base64 = btoa(chunks.join(""));
  const sha256Checksum = await computeSha256Hex(buffer);

  return { filename, buffer, base64, sha256Checksum };
}
