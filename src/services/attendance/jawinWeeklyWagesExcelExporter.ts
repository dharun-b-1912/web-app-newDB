// Exact 4-sheet ExcelJS exporter for Jawin Technocrafts Weekly Wages Report
// Matches the executive color-coded layout, 12-hr AM/PM format, same-date double-shift rows, and ₹ formulas.

import ExcelJS from 'exceljs';
import type { JawinWeeklyWagesReportResult } from './jawinWeeklyWagesEngine';
import { JAWIN_COMPANY_NAME } from '../../features/attendance/utils/jawinWeeklyWagesConfig';

const C = {
  NAVY: 'FF0F2D4A',
  TEAL: 'FF0D5C63',
  HDR: 'FF1E3A5F',
  SLATE: 'FF334155',
  WHITE: 'FFFFFFFF',
  ZEBRA: 'FFF8FAFC',
  TOT: 'FFE2E8F0',
  BORDER: 'FFCBD5E1',
  DAY_BG: 'FFECFDF5', DAY_FG: 'FF065F46',
  NGT_BG: 'FFEFF6FF', NGT_FG: 'FF1E40AF',
  DBL_BG: 'FFF3E8FF', DBL_FG: 'FF6B21A8',
  SUN_BG: 'FFFEF3C7', SUN_FG: 'FF92400E',
  ABS_BG: 'FFFEE2E2', ABS_FG: 'FF991B1B',
  WO_BG: 'FFF1F5F9',  WO_FG: 'FF475569',
  EDIT_BG: 'FFFFFBEB', EDIT_FG: 'FF78350F',
  PAY_BG: 'FFDCFCE7', PAY_FG: 'FF14532D',
  DARK_TXT: 'FF0F172A',
};

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: C.BORDER } },
  left: { style: 'thin', color: { argb: C.BORDER } },
  bottom: { style: 'thin', color: { argb: C.BORDER } },
  right: { style: 'thin', color: { argb: C.BORDER } },
};
const headerBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: C.NAVY } },
  left: { style: 'thin', color: { argb: C.BORDER } },
  bottom: { style: 'medium', color: { argb: C.NAVY } },
  right: { style: 'thin', color: { argb: C.BORDER } },
};
const totalBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: C.NAVY } },
  left: { style: 'thin', color: { argb: C.BORDER } },
  bottom: { style: 'double', color: { argb: C.NAVY } },
  right: { style: 'thin', color: { argb: C.BORDER } },
};
const dblLeftBorder: Partial<ExcelJS.Borders> = {
  ...thinBorder,
  left: { style: 'medium', color: { argb: C.DBL_FG } },
};

const fill = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

function fmtShortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/ /g, '-');
}

function addBanner(ws: ExcelJS.Worksheet, ncols: number, title: string, subtitle: string) {
  ws.mergeCells(1, 1, 1, ncols);
  const c1 = ws.getCell(1, 1);
  c1.value = title;
  c1.font = { name: 'Calibri', size: 14, bold: true, color: { argb: C.WHITE } };
  c1.fill = fill(C.NAVY);
  c1.alignment = { horizontal: 'left', vertical: 'center' };
  ws.getRow(1).height = 32;

  ws.mergeCells(2, 1, 2, ncols);
  const c2 = ws.getCell(2, 1);
  c2.value = subtitle;
  c2.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FFE2E8F0' } };
  c2.fill = fill(C.TEAL);
  c2.alignment = { horizontal: 'left', vertical: 'center' };
  ws.getRow(2).height = 20;
  ws.getRow(3).height = 8;
}

export async function exportJawinWeeklyWagesExcel(report: JawinWeeklyWagesReportResult): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'JOY PeopleHR';
  wb.created = new Date();

  const periodLabel = `${fmtShortDate(report.startDate)} – ${fmtShortDate(report.endDate)}`;
  const ws1 = wb.addWorksheet('1_Weekly_Wages_Summary', { views: [{ showGridLines: true, state: 'frozen', xSplit: 2, ySplit: 5 }] });
  const ws2 = wb.addWorksheet('2_Daily_Attendance', { views: [{ showGridLines: true, state: 'frozen', xSplit: 0, ySplit: 6 }] });
  const ws3 = wb.addWorksheet('3_Weekly_Payslips_Printable', { views: [{ showGridLines: true }] });
  const ws4 = wb.addWorksheet('4_Shift_Notes_and_Checks', { views: [{ showGridLines: true }] });

  // ── SHEET 2: DAILY ATTENDANCE (BUILD FIRST FOR SUBTOTAL LINKS) ─────────────
  addBanner(
    ws2, 13,
    `${JAWIN_COMPANY_NAME}  •  DAILY ATTENDANCE & SHIFT LOG  (${periodLabel})`,
    'All Times in 12-Hr AM/PM (IST)  |  Day, Night, Double Shift & Sunday Separated  |  Same-Date Double Shift = 2 Rows  |  OT: Above 9h Span (Floored 0.5h)'
  );

  const legend: [number, number, string, string, string][] = [
    [1, 2, '■ DAY SHIFT (GEN-01)', C.DAY_BG, C.DAY_FG],
    [3, 3, '■ NIGHT SHIFT (NGT-01)', C.NGT_BG, C.NGT_FG],
    [4, 5, '■ DOUBLE SHIFT (Same Date)', C.DBL_BG, C.DBL_FG],
    [6, 7, '■ SUNDAY WORKED', C.SUN_BG, C.SUN_FG],
    [8, 9, '■ ABSENT', C.ABS_BG, C.ABS_FG],
    [10, 11, '■ WEEK OFF / REST', C.WO_BG, C.WO_FG],
    [12, 13, '■ YELLOW = Editable', C.EDIT_BG, C.EDIT_FG],
  ];
  legend.forEach(([cs, ce, lbl, bg, fg]) => {
    if (ce > cs) ws2.mergeCells(4, cs, 4, ce);
    const c = ws2.getCell(4, cs);
    c.value = lbl;
    c.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: fg } };
    c.fill = fill(bg);
    c.alignment = { horizontal: 'center', vertical: 'center' };
    for (let cc = cs; cc <= ce; cc++) ws2.getCell(4, cc).border = thinBorder;
  });
  ws2.getRow(4).height = 20;
  ws2.getRow(5).height = 6;

  const h2 = [
    'Date', 'Day', 'Shift & Timing (12-Hr Format)', 'Check-In\n(12h IST)', 'Check-Out\n(12h IST)', 'Duration',
    'Day\nShift', 'Night\nShift', 'Double\nShift', 'Sunday\nWork', 'OT\n(Hrs)', 'Status Badge', 'Remarks / Verification',
  ];
  h2.forEach((t, i) => {
    const c = ws2.getCell(6, i + 1);
    c.value = t;
    c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: C.WHITE } };
    c.fill = fill(C.NAVY);
    c.alignment = { horizontal: 'center', vertical: 'center', wrapText: true };
    c.border = headerBorder;
  });
  ws2.getRow(6).height = 28;

  const subRowById: Record<string, number> = {};
  const rangeById: Record<string, [number, number]> = {};
  let r = 7;

  for (const er of report.employees) {
    const e = er.employee;
    ws2.mergeCells(r, 1, r, 13);
    const hdr = ws2.getCell(r, 1);
    hdr.value = `  ${e.code}   |   ${e.name}   |   Dept: ${e.department}   |   Bio PIN: ${e.bioPin}   |   Rate: ₹${e.perShiftRate.toLocaleString('en-IN')} / Shift`;
    hdr.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: C.WHITE } };
    hdr.fill = fill(C.HDR);
    hdr.alignment = { horizontal: 'left', vertical: 'center' };
    for (let cc = 1; cc <= 13; cc++) ws2.getCell(r, cc).border = headerBorder;
    ws2.getRow(r).height = 23;
    r++;
    const startR = r;

    for (const row of er.rows) {
      ws2.getCell(r, 1).value = fmtShortDate(row.date);
      ws2.getCell(r, 2).value = row.dayName;
      ws2.getCell(r, 3).value = row.shiftLabel;
      ws2.getCell(r, 4).value = row.checkInTime || '—';
      ws2.getCell(r, 5).value = row.checkOutTime || '—';
      ws2.getCell(r, 6).value = row.durationText;
      ws2.getCell(r, 7).value = row.dayCount;
      ws2.getCell(r, 8).value = row.nightCount;
      ws2.getCell(r, 9).value = row.doubleCount;
      ws2.getCell(r, 10).value = row.sundayCount;
      const otC = ws2.getCell(r, 11);
      otC.value = row.otHours;
      otC.numFmt = '0.0';
      ws2.getCell(r, 12).value = row.statusBadge;
      ws2.getCell(r, 13).value = row.remarks;

      const [rBg, bBg, bFg] =
        row.category === 'DOUBLE' ? [C.DBL_BG, C.DBL_BG, C.DBL_FG] :
        row.category === 'NIGHT'  ? [C.NGT_BG, C.NGT_BG, C.NGT_FG] :
        row.category === 'SUNDAY' ? [C.SUN_BG, C.SUN_BG, C.SUN_FG] :
        row.category === 'ABSENT' ? [C.ABS_BG, C.ABS_BG, C.ABS_FG] :
        row.category === 'WO' || row.category === 'REST' ? [C.WO_BG, C.WO_BG, C.WO_FG] :
        [r % 2 === 0 ? C.WHITE : C.ZEBRA, C.DAY_BG, C.DAY_FG];

      for (let cc = 1; cc <= 13; cc++) {
        const cell = ws2.getCell(r, cc);
        cell.border = row.category === 'DOUBLE' && cc === 1 ? dblLeftBorder : thinBorder;
        const isBold = cc === 12 || (row.category === 'DOUBLE' && (cc === 1 || cc === 9)) || (cc >= 7 && cc <= 10 && cell.value === 1);
        cell.font = {
          name: 'Calibri',
          size: 9,
          bold: isBold,
          color: { argb: cc === 12 ? bFg : cc === 4 || cc === 5 ? C.EDIT_FG : C.DARK_TXT },
        };
        cell.alignment = {
          horizontal: cc === 3 || cc === 13 ? 'left' : 'center',
          vertical: 'center',
          wrapText: cc === 3 || cc === 13,
        };
        cell.fill = fill(cc === 4 || cc === 5 ? C.EDIT_BG : cc === 12 ? bBg : rBg);
      }
      ws2.getRow(r).height = row.category === 'DOUBLE' ? 23 : 20;
      r++;
    }

    const endR = r - 1;
    rangeById[e.id] = [startR, endR];
    ws2.mergeCells(r, 1, r, 6);
    ws2.getCell(r, 1).value = `  SUBTOTAL  —  ${e.code}  (${e.name})`;
    ws2.getCell(r, 7).value = { formula: `SUM(G${startR}:G${endR})`, result: er.dayShifts };
    ws2.getCell(r, 8).value = { formula: `SUM(H${startR}:H${endR})`, result: er.nightShifts };
    ws2.getCell(r, 9).value = { formula: `SUM(I${startR}:I${endR})`, result: er.doubleShifts };
    ws2.getCell(r, 10).value = { formula: `SUM(J${startR}:J${endR})`, result: er.sundayShifts };
    const sOt = ws2.getCell(r, 11);
    sOt.value = { formula: `SUM(K${startR}:K${endR})`, result: er.totalOtHours };
    sOt.numFmt = '0.0';
    ws2.getCell(r, 12).value = `${er.totalShifts} Payable Shifts`;
    ws2.getCell(r, 13).value = 'Formula-linked to Summary & Printable Payslips';
    for (let cc = 1; cc <= 13; cc++) {
      const c = ws2.getCell(r, cc);
      c.fill = fill(C.TOT);
      c.border = totalBorder;
      c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: cc === 9 && er.doubleShifts > 0 ? C.DBL_FG : C.NAVY } };
      c.alignment = { horizontal: cc >= 7 && cc <= 12 ? 'center' : 'left', vertical: 'center' };
    }
    subRowById[e.id] = r;
    ws2.getRow(r).height = 23;
    r++;
    ws2.getRow(r).height = 10;
    r++;
  }
  [14, 12, 38, 13, 13, 11, 8, 8, 8, 8, 8, 18, 46].forEach((w, i) => (ws2.getColumn(i + 1).width = w));
  ws2.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // ── SHEET 1: SUMMARY ───────────────────────────────────────────────────────
  addBanner(
    ws1, 19,
    `${JAWIN_COMPANY_NAME}  •  WEEKLY WAGES SUMMARY  (${periodLabel})`,
    'Dedicated Breakdown: Day, Night, Double Shift & Sunday Worked  |  OT: 1× Hourly (Rate/8)  |  100% Formula-Linked to Sheet 2'
  );

  const groups: [number, number, string, string][] = [
    [1, 4, 'EMPLOYEE DETAILS', C.SLATE],
    [5, 7, 'WAGE RATES (₹)', C.HDR],
    [8, 13, 'SHIFT COUNTS & OT', C.TEAL],
    [14, 18, 'EARNINGS BREAKDOWN (₹)', 'FF166534'],
    [19, 19, 'NET PAY', C.NAVY],
  ];
  groups.forEach(([cs, ce, lbl, bg]) => {
    if (ce > cs) ws1.mergeCells(4, cs, 4, ce);
    const c = ws1.getCell(4, cs);
    c.value = lbl;
    c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: C.WHITE } };
    c.fill = fill(bg);
    c.alignment = { horizontal: 'center', vertical: 'center' };
    for (let cc = cs; cc <= ce; cc++) ws1.getCell(4, cc).border = thinBorder;
  });
  ws1.getRow(4).height = 20;

  const h1 = [
    'Emp ID', 'Employee Name', 'Department', 'Bio\nPIN',
    'Monthly\nBase (₹)', 'Per-Shift\nRate (₹)', 'OT Rate\n(₹/Hr)',
    'Day\nShifts', 'Night\nShifts', 'Double\nShifts', 'Sunday\nWorked', 'Total\nShifts', 'Total OT\n(Hrs)',
    'Day Wages\n(₹)', 'Night Wages\n(₹)', 'Double Wages\n(₹)', 'Sunday Wages\n(₹)', 'OT Wages\n(₹)',
    'Net Weekly\nPay (₹)',
  ];
  h1.forEach((t, i) => {
    const c = ws1.getCell(5, i + 1);
    c.value = t;
    c.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: C.WHITE } };
    c.fill = fill(C.NAVY);
    c.alignment = { horizontal: 'center', vertical: 'center', wrapText: true };
    c.border = headerBorder;
  });
  ws1.getRow(5).height = 30;

  report.employees.forEach((er, idx) => {
    const rr = 6 + idx;
    const sr = subRowById[er.employee.id];
    ws1.getCell(rr, 1).value = er.employee.code;
    ws1.getCell(rr, 2).value = er.employee.name;
    ws1.getCell(rr, 3).value = er.employee.department;
    ws1.getCell(rr, 4).value = er.employee.bioPin;
    ws1.getCell(rr, 5).value = er.employee.monthlyBase;
    ws1.getCell(rr, 6).value = er.employee.perShiftRate;
    ws1.getCell(rr, 7).value = { formula: `ROUND(F${rr}/8,2)`, result: er.otRatePerHour };
    ws1.getCell(rr, 8).value = { formula: `'2_Daily_Attendance'!G${sr}`, result: er.dayShifts };
    ws1.getCell(rr, 9).value = { formula: `'2_Daily_Attendance'!H${sr}`, result: er.nightShifts };
    ws1.getCell(rr, 10).value = { formula: `'2_Daily_Attendance'!I${sr}`, result: er.doubleShifts };
    ws1.getCell(rr, 11).value = { formula: `'2_Daily_Attendance'!J${sr}`, result: er.sundayShifts };
    ws1.getCell(rr, 12).value = { formula: `SUM(H${rr}:K${rr})`, result: er.totalShifts };
    ws1.getCell(rr, 13).value = { formula: `'2_Daily_Attendance'!K${sr}`, result: er.totalOtHours };
    ws1.getCell(rr, 14).value = { formula: `ROUND(F${rr}*H${rr},0)`, result: er.dayWages };
    ws1.getCell(rr, 15).value = { formula: `ROUND(F${rr}*I${rr},0)`, result: er.nightWages };
    ws1.getCell(rr, 16).value = { formula: `ROUND(F${rr}*J${rr},0)`, result: er.doubleWages };
    ws1.getCell(rr, 17).value = { formula: `ROUND(F${rr}*K${rr},0)`, result: er.sundayWages };
    ws1.getCell(rr, 18).value = { formula: `ROUND(G${rr}*M${rr},0)`, result: er.otWages };
    ws1.getCell(rr, 19).value = { formula: `SUM(N${rr}:R${rr})`, result: er.netPay };

    for (let cc = 1; cc <= 19; cc++) {
      const cell = ws1.getCell(rr, cc);
      cell.border = thinBorder;
      cell.font = { name: 'Calibri', size: 9.5, bold: [1, 2, 10, 12, 19].includes(cc), color: { argb: C.DARK_TXT } };
      cell.alignment = { horizontal: [1, 4, 8, 9, 10, 11, 12, 13].includes(cc) ? 'center' : cc >= 5 ? 'right' : 'left', vertical: 'center' };
      if ([5, 6, 14, 15, 16, 17, 18, 19].includes(cc)) cell.numFmt = '₹#,##0';
      if (cc === 7) cell.numFmt = '₹#,##0.00';
      if (cc === 13) cell.numFmt = '0.0';
      if (cc === 6) { cell.fill = fill(C.EDIT_BG); cell.font = { ...cell.font, color: { argb: C.EDIT_FG } }; }
      else if (cc === 9) { cell.fill = fill(C.NGT_BG); cell.font = { ...cell.font, color: { argb: C.NGT_FG } }; }
      else if (cc === 10) { cell.fill = fill(C.DBL_BG); cell.font = { ...cell.font, color: { argb: C.DBL_FG } }; }
      else if (cc === 11) { cell.fill = fill(C.SUN_BG); cell.font = { ...cell.font, color: { argb: C.SUN_FG } }; }
      else if (cc === 19) { cell.fill = fill(C.PAY_BG); cell.font = { ...cell.font, size: 10, color: { argb: C.PAY_FG } }; }
      else if (rr % 2 === 1) cell.fill = fill(C.ZEBRA);
    }
    ws1.getRow(rr).height = 24;
  });

  const lastEmpR = 5 + report.employees.length;
  const tr = lastEmpR + 1;
  ws1.mergeCells(tr, 1, tr, 4);
  ws1.getCell(tr, 1).value = `  GRAND TOTAL  —  ${report.employees.length} STAFF`;
  [5, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].forEach(cc => {
    const colL = ws1.getColumn(cc).letter;
    const cell = ws1.getCell(tr, cc);
    cell.value = { formula: `SUM(${colL}6:${colL}${lastEmpR})` };
    cell.numFmt = cc === 13 ? '0.0' : cc >= 14 || cc === 5 ? '₹#,##0' : '0';
  });
  for (let cc = 1; cc <= 19; cc++) {
    const c = ws1.getCell(tr, cc);
    c.fill = fill(cc === 19 ? C.PAY_BG : C.TOT);
    c.border = totalBorder;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: cc === 19 ? C.PAY_FG : C.NAVY } };
    c.alignment = { horizontal: cc >= 8 && cc <= 13 ? 'center' : cc >= 5 ? 'right' : 'left', vertical: 'center' };
  }
  ws1.getRow(tr).height = 26;

  // KPI cards
  const kr = tr + 2;
  const cards: [number, number, string, string, string, string, string][] = [
    [1, 4, 'TOTAL PAYABLE SHIFTS', `L${tr}`, '0', C.NGT_BG, C.NGT_FG],
    [5, 8, 'DOUBLE SHIFTS', `J${tr}`, '0', C.DBL_BG, C.DBL_FG],
    [9, 11, 'SUNDAY SHIFTS', `K${tr}`, '0', C.SUN_BG, C.SUN_FG],
    [12, 15, 'TOTAL OVERTIME HRS', `M${tr}`, '0.0"h"', C.EDIT_BG, C.EDIT_FG],
    [16, 19, 'TOTAL NET PAY', `S${tr}`, '₹#,##0', C.PAY_BG, C.PAY_FG],
  ];
  cards.forEach(([cs, ce, lbl, ref, fmt, bg, fg]) => {
    ws1.mergeCells(kr, cs, kr, ce);
    ws1.mergeCells(kr + 1, cs, kr + 1, ce);
    const l = ws1.getCell(kr, cs);
    l.value = lbl; l.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: fg } }; l.fill = fill(bg); l.alignment = { horizontal: 'center', vertical: 'bottom' };
    const v = ws1.getCell(kr + 1, cs);
    v.value = { formula: `=${ref}` }; v.numFmt = fmt; v.font = { name: 'Calibri', size: 17, bold: true, color: { argb: fg } }; v.fill = fill(bg); v.alignment = { horizontal: 'center', vertical: 'center' };
    for (let rr = kr; rr <= kr + 1; rr++) for (let cc = cs; cc <= ce; cc++) ws1.getCell(rr, cc).border = thinBorder;
  });
  ws1.getRow(kr).height = 17;
  ws1.getRow(kr + 1).height = 28;
  [11, 22, 26, 8, 13, 12, 11, 8, 8, 9, 9, 9, 9, 13, 13, 13, 13, 12, 14].forEach((w, i) => (ws1.getColumn(i + 1).width = w));
  ws1.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 };

  // ── SHEET 3: PRINTABLE PAYSLIPS ────────────────────────────────────────────
  let r3 = 1;
  report.employees.forEach((er, idx) => {
    const e = er.employee;
    const sumR = 6 + idx;
    const [sStart, sEnd] = rangeById[e.id];

    ws3.mergeCells(r3, 1, r3, 6);
    const t = ws3.getCell(r3, 1);
    t.value = `${JAWIN_COMPANY_NAME}  •  WEEKLY WAGES PAYSLIP`;
    t.font = { name: 'Calibri', size: 12.5, bold: true, color: { argb: C.WHITE } }; t.fill = fill(C.NAVY); t.alignment = { horizontal: 'left', vertical: 'center' };
    ws3.getRow(r3).height = 25; r3++;

    ws3.mergeCells(r3, 1, r3, 6);
    const s = ws3.getCell(r3, 1);
    s.value = `Pay Period: ${periodLabel}   |   12-Hr AM/PM Format   |   Double-Shift & Live Biometric Verified`;
    s.font = { name: 'Calibri', size: 8.5, italic: true, color: { argb: 'FFE2E8F0' } }; s.fill = fill(C.TEAL); s.alignment = { horizontal: 'left', vertical: 'center' };
    ws3.getRow(r3).height = 18; r3 += 2;

    const info: [string, string | number, string, string | number, string, string | number][] = [
      ['Employee ID', e.code, 'Department', e.department, 'Bio PIN', e.bioPin],
      ['Employee Name', e.name, 'Per-Shift Rate', e.perShiftRate, 'OT Rate / Hr', er.otRatePerHour],
    ];
    info.forEach((tup, ii) => {
      tup.forEach((v, ci) => {
        const cell = ws3.getCell(r3, ci + 1);
        cell.value = v; cell.border = thinBorder;
        if (ci === 0 || ci === 2 || ci === 4) { cell.fill = fill(C.TOT); cell.font = { name: 'Calibri', size: 9, bold: true }; }
        else cell.font = { name: 'Calibri', size: 9, bold: ci === 1 };
        if (ii === 1 && (ci === 3 || ci === 5)) cell.numFmt = '₹#,##0.00';
        cell.alignment = { horizontal: ci === 0 || ci === 2 || ci === 4 || ci === 5 ? 'center' : 'left', vertical: 'center' };
      });
      ws3.getRow(r3).height = 19; r3++;
    });
    r3++;

    ['Date', 'Day', 'Check-In (12h)', 'Check-Out (12h)', 'Duration & Shift Status', 'OT (Hrs)'].forEach((lbl, ci) => {
      const c = ws3.getCell(r3, ci + 1);
      c.value = lbl; c.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: C.WHITE } }; c.fill = fill(C.HDR); c.border = headerBorder; c.alignment = { horizontal: 'center', vertical: 'center' };
    });
    ws3.getRow(r3).height = 20; r3++;

    er.rows.forEach((row, ri) => {
      const isDbl = row.category === 'DOUBLE';
      ws3.getCell(r3, 1).value = { formula: `'2_Daily_Attendance'!A${sStart + ri}`, result: fmtShortDate(row.date) };
      ws3.getCell(r3, 2).value = row.dayName;
      ws3.getCell(r3, 3).value = row.checkInTime || '—';
      ws3.getCell(r3, 4).value = row.checkOutTime || '—';
      ws3.getCell(r3, 5).value = `${row.durationText}  (${row.statusBadge})`;
      const otC = ws3.getCell(r3, 6); otC.value = row.otHours; otC.numFmt = '0.0';
      for (let cc = 1; cc <= 6; cc++) {
        const cell = ws3.getCell(r3, cc);
        cell.border = isDbl && cc === 1 ? dblLeftBorder : thinBorder;
        cell.font = { name: 'Calibri', size: 8.5, bold: isDbl, color: { argb: isDbl ? C.DBL_FG : C.DARK_TXT } };
        cell.fill = fill(isDbl ? C.DBL_BG : ri % 2 === 1 ? C.ZEBRA : C.WHITE);
        cell.alignment = { horizontal: cc === 5 ? 'left' : 'center', vertical: 'center' };
      }
      ws3.getRow(r3).height = 18; r3++;
    });
    r3++;

    ['Earnings Component', 'Units', 'Rate (₹)', 'Amount (₹)', 'Deductions', 'Amount (₹)'].forEach((lbl, ci) => {
      const c = ws3.getCell(r3, ci + 1);
      c.value = lbl; c.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: C.WHITE } }; c.fill = fill(C.NAVY); c.border = headerBorder; c.alignment = { horizontal: 'center', vertical: 'center' };
    });
    ws3.getRow(r3).height = 19; r3++;

    const eRows: [string, number, string, number, number, string, number | string][] = [
      ['Day Shifts (GEN-01)', er.dayShifts, `H${sumR}`, e.perShiftRate, er.dayWages, 'PF / ESI / Advance', 0],
      ['Night Shifts (NGT-01)', er.nightShifts, `I${sumR}`, e.perShiftRate, er.nightWages, 'LOP / Penalty', 0],
      ['Double Shifts (1×)', er.doubleShifts, `J${sumR}`, e.perShiftRate, er.doubleWages, 'Other Deductions', 0],
      ['Sunday Worked (1×)', er.sundayShifts, `K${sumR}`, e.perShiftRate, er.sundayWages, '', ''],
      ['Overtime Pay (1×)', er.totalOtHours, `M${sumR}`, er.otRatePerHour, er.otWages, '', ''],
    ];
    eRows.forEach(([lbl, units, ref, rate, amt, ded, dAmt], ei) => {
      ws3.getCell(r3, 1).value = lbl;
      const u = ws3.getCell(r3, 2); u.value = { formula: `'1_Weekly_Wages_Summary'!${ref}`, result: units }; u.numFmt = ei === 4 ? '0.0' : '0';
      const rt = ws3.getCell(r3, 3); rt.value = rate; rt.numFmt = '₹#,##0.00';
      const am = ws3.getCell(r3, 4); am.value = amt; am.numFmt = '₹#,##0';
      ws3.getCell(r3, 5).value = ded;
      const da = ws3.getCell(r3, 6); da.value = dAmt; if (typeof dAmt === 'number') da.numFmt = '₹#,##0';
      for (let cc = 1; cc <= 6; cc++) {
        const cell = ws3.getCell(r3, cc);
        cell.border = thinBorder;
        cell.font = { name: 'Calibri', size: 8.5, bold: cc === 1 };
        if (ei === 2) cell.fill = fill(C.DBL_BG);
        cell.alignment = { horizontal: cc === 1 || cc === 5 ? 'left' : cc === 3 || cc === 4 || cc === 6 ? 'right' : 'center', vertical: 'center' };
      }
      ws3.getRow(r3).height = 18; r3++;
    });

    ws3.mergeCells(r3, 1, r3, 3);
    ws3.getCell(r3, 1).value = 'NET WEEKLY PAYABLE (IN HAND)';
    const np = ws3.getCell(r3, 4); np.value = { formula: `'1_Weekly_Wages_Summary'!S${sumR}`, result: er.netPay }; np.numFmt = '₹#,##0';
    ws3.getCell(r3, 5).value = 'Payment Mode'; ws3.getCell(r3, 6).value = 'Weekly Wages';
    for (let cc = 1; cc <= 6; cc++) {
      const cell = ws3.getCell(r3, cc);
      cell.fill = fill(C.PAY_BG); cell.border = totalBorder; cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: C.PAY_FG } };
      cell.alignment = { horizontal: cc === 4 ? 'right' : 'center', vertical: 'center' };
    }
    ws3.getRow(r3).height = 22; r3 += 2;
    ws3.mergeCells(r3, 1, r3, 3); ws3.mergeCells(r3, 4, r3, 6);
    ws3.getCell(r3, 1).value = 'Prepared By (HR): _________________________';
    ws3.getCell(r3, 4).value = 'Approved By: _________________________';
    ws3.getRow(r3).height = 20; r3 += 3;
    void sEnd;
  });
  [18, 13, 16, 16, 28, 14].forEach((w, i) => (ws3.getColumn(i + 1).width = w));
  ws3.pageSetup = { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // ── SHEET 4: NOTES & HR CHECKLIST ──────────────────────────────────────────
  addBanner(
    ws4, 4,
    `${JAWIN_COMPANY_NAME}  •  HR VERIFICATION FLAGS & CHECKLIST  (${periodLabel})`,
    'Automatically generated from live biometric punch patterns — verify highlighted items before releasing payout'
  );
  ['Employee', 'Date', 'Status / Shift', 'Review Note / HR Action'].forEach((lbl, ci) => {
    const c = ws4.getCell(4, ci + 1);
    c.value = lbl; c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: C.WHITE } }; c.fill = fill(C.NAVY); c.border = headerBorder; c.alignment = { horizontal: 'center', vertical: 'center' };
  });
  ws4.getRow(4).height = 24;

  let r4 = 5;
  for (const er of report.employees) {
    for (const row of er.rows) {
      if (row.flagged || row.category === 'DOUBLE' || row.category === 'SUNDAY') {
        ws4.getCell(r4, 1).value = `${er.employee.code} — ${er.employee.name}`;
        ws4.getCell(r4, 2).value = fmtShortDate(row.date);
        ws4.getCell(r4, 3).value = row.statusBadge;
        ws4.getCell(r4, 4).value = row.remarks;
        for (let cc = 1; cc <= 4; cc++) {
          const cell = ws4.getCell(r4, cc);
          cell.border = thinBorder;
          cell.font = { name: 'Calibri', size: 9, bold: cc === 1 || cc === 3 };
          if (row.category === 'DOUBLE' && cc === 3) { cell.fill = fill(C.DBL_BG); cell.font = { ...cell.font, color: { argb: C.DBL_FG } }; }
          else if (row.flagged && cc === 3) { cell.fill = fill(C.ABS_BG); cell.font = { ...cell.font, color: { argb: C.ABS_FG } }; }
          else if (row.category === 'SUNDAY' && cc === 3) { cell.fill = fill(C.SUN_BG); cell.font = { ...cell.font, color: { argb: C.SUN_FG } }; }
          cell.alignment = { horizontal: cc === 2 || cc === 3 ? 'center' : 'left', vertical: 'center', wrapText: true };
        }
        ws4.getRow(r4).height = 24; r4++;
      }
    }
  }
  if (r4 === 5) {
    ws4.mergeCells(5, 1, 5, 4);
    const c = ws4.getCell(5, 1);
    c.value = 'No flagged anomalies or double shifts found in this period — all punches are clean.';
    c.alignment = { horizontal: 'center', vertical: 'center' };
    c.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: C.DAY_FG } };
    c.fill = fill(C.DAY_BG);
    ws4.getRow(5).height = 26;
  }
  [28, 15, 20, 56].forEach((w, i) => (ws4.getColumn(i + 1).width = w));
  ws4.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 };

  // Browser download trigger
  const buffer = await wb.xlsx.writeBuffer();
  const fileName = `Jawin_Technocrafts_Weekly_Wages_${report.startDate}_to_${report.endDate}.xlsx`;
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return fileName;
}
