// Chronological Day / Night / Double-Shift / Sunday Special OT engine for Jawin Technocrafts
// Read-only live calculation — never mutates existing attendance records.

import { supabase } from '../../lib/supabase';
import {
  JAWIN_ORG_ID,
  JAWIN_DEFAULT_WEEKLY_STAFF,
  JAWIN_WEEKLY_POLICY,
} from '../../features/attendance/utils/jawinWeeklyWagesConfig';

export type JawinShiftCategory = 'DAY' | 'NIGHT' | 'DOUBLE' | 'SUNDAY' | 'REST' | 'WO' | 'ABSENT';

export interface JawinRosterEmployee {
  id: string;
  code: string;
  name: string;
  department: string;
  bioPin: string;
  monthlyBase: number;
  perShiftRate: number;
}

export interface JawinShiftRow {
  rowKey: string;
  date: string;           // YYYY-MM-DD (anchored to Check-IN date)
  dayName: string;        // Saturday, Sunday, ...
  shiftLabel: string;     // 12-hr display label
  category: JawinShiftCategory;
  checkInTime: string;    // "08:55 AM" or ""
  checkOutTime: string;   // "09:07 PM" or ""
  checkIn24: string;      // "08:55" for editable <input type="time">
  checkOut24: string;     // "21:07" for editable <input type="time">
  durationMinutes: number;
  durationText: string;   // "12h 12m" or "—"
  otHours: number;
  dayCount: number;
  nightCount: number;
  doubleCount: number;
  sundayCount: number;
  statusBadge: string;
  remarks: string;
  flagged: boolean;
}

export interface JawinEmployeeReport {
  employee: JawinRosterEmployee;
  rows: JawinShiftRow[];
  dayShifts: number;
  nightShifts: number;
  doubleShifts: number;
  sundayShifts: number;
  totalShifts: number;
  totalOtHours: number;
  otRatePerHour: number;
  dayWages: number;
  nightWages: number;
  doubleWages: number;
  sundayWages: number;
  otWages: number;
  netPay: number;
  flagNotes: string[];
}

export interface JawinWeeklyWagesReportResult {
  organizationId: string;
  startDate: string;
  endDate: string;
  generatedAt: string;
  savedAt?: string | null;
  savedToDb?: boolean;
  employees: JawinEmployeeReport[];
  totals: {
    dayShifts: number;
    nightShifts: number;
    doubleShifts: number;
    sundayShifts: number;
    totalShifts: number;
    totalOtHours: number;
    dayWages: number;
    nightWages: number;
    doubleWages: number;
    sundayWages: number;
    otWages: number;
    netPay: number;
    flaggedCount: number;
  };
}

const IST_OFFSET_MS = 5.5 * 3600000;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function toIstParts(ms: number) {
  const d = new Date(ms + IST_OFFSET_MS);
  const dateStr = d.toISOString().slice(0, 10);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const hh24 = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  const hh12 = `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ap}`;
  return { dateStr, h, m, hh24, hh12, dow: d.getUTCDay() };
}

export function time24To12(t24: string): string {
  if (!t24 || !t24.includes(':')) return '—';
  const [hs, ms] = t24.split(':');
  const h = Number(hs);
  const m = Number(ms);
  if (Number.isNaN(h) || Number.isNaN(m)) return '—';
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ap}`;
}

export function computeSpanMinutes(in24: string, out24: string): number {
  if (!in24 || !out24 || !in24.includes(':') || !out24.includes(':')) return 0;
  const [ih, im] = in24.split(':').map(Number);
  const [oh, om] = out24.split(':').map(Number);
  if ([ih, im, oh, om].some(Number.isNaN)) return 0;
  let mins = oh * 60 + om - (ih * 60 + im);
  if (mins < 0) mins += 1440; // cross-midnight
  return mins;
}

export function formatDuration(mins: number): string {
  if (mins <= 0) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function computeOtHours(durationMinutes: number): number {
  if (durationMinutes <= 0) return 0;
  const hrs = durationMinutes / 60;
  const raw = hrs - JAWIN_WEEKLY_POLICY.standardSpanHours;
  if (raw <= 0) return 0;
  return Math.floor(raw / JAWIN_WEEKLY_POLICY.otFloorStepHours) * JAWIN_WEEKLY_POLICY.otFloorStepHours;
}

export function makeShiftLabel(cat: JawinShiftCategory, isDoublePrimary = false): string {
  switch (cat) {
    case 'DAY':
      return isDoublePrimary
        ? 'GEN-01 • Day Shift #1 (09:00 AM–06:00 PM)'
        : 'GEN-01 • Day Shift (09:00 AM–06:00 PM)';
    case 'NIGHT':
      return 'NGT-01 • Night Shift (09:00 PM–06:00 AM)';
    case 'DOUBLE':
      return 'DOUBLE • Night Shift #2 (Turnaround)';
    case 'SUNDAY':
      return 'SUN • Special OT (09:00 AM–06:00 PM)';
    case 'REST':
      return 'REST • Post-Night Recovery';
    case 'WO':
      return 'WEEKLY OFF';
    case 'ABSENT':
    default:
      return 'GEN-01 • Day Shift (09:00 AM–06:00 PM)';
  }
}

export function makeStatusBadge(cat: JawinShiftCategory, otHours: number): string {
  if (cat === 'DOUBLE') return otHours > 0 ? 'DOUBLE + OT' : 'DOUBLE SHIFT';
  if (cat === 'NIGHT') return otHours > 0 ? 'NIGHT + OT' : 'NIGHT SHIFT';
  if (cat === 'SUNDAY') return 'SUNDAY WORKED';
  if (cat === 'REST') return 'POST-NIGHT REST';
  if (cat === 'WO') return 'WEEKLY OFF';
  if (cat === 'ABSENT') return 'ABSENT';
  return otHours > 0 ? 'DAY + OT' : 'DAY SHIFT';
}

export function recalculateEmployeeReport(
  employee: JawinRosterEmployee,
  rows: JawinShiftRow[]
): JawinEmployeeReport {
  let dayShifts = 0, nightShifts = 0, doubleShifts = 0, sundayShifts = 0, totalOtHours = 0;
  const flagNotes: string[] = [];

  const updatedRows = rows.map(row => {
    const durMin = row.checkIn24 && row.checkOut24 ? computeSpanMinutes(row.checkIn24, row.checkOut24) : 0;
    const ot = durMin > 0 ? computeOtHours(durMin) : 0;
    const dCount = row.category === 'DAY' ? 1 : 0;
    const nCount = row.category === 'NIGHT' ? 1 : 0;
    const dblCount = row.category === 'DOUBLE' ? 1 : 0;
    const sCount = row.category === 'SUNDAY' ? 1 : 0;

    dayShifts += dCount;
    nightShifts += nCount;
    doubleShifts += dblCount;
    sundayShifts += sCount;
    totalOtHours += ot;

    if (row.flagged) flagNotes.push(`${row.date}: ${row.remarks}`);

    return {
      ...row,
      checkInTime: row.checkIn24 ? time24To12(row.checkIn24) : '',
      checkOutTime: row.checkOut24 ? time24To12(row.checkOut24) : '',
      durationMinutes: durMin,
      durationText: formatDuration(durMin),
      otHours: ot,
      dayCount: dCount,
      nightCount: nCount,
      doubleCount: dblCount,
      sundayCount: sCount,
      statusBadge: makeStatusBadge(row.category, ot),
    };
  });

  const rate = Number(employee.perShiftRate) || 0;
  const otRatePerHour = Math.round((rate / JAWIN_WEEKLY_POLICY.otDivisorHours) * 100) / 100;
  const dayWages = Math.round(rate * dayShifts);
  const nightWages = Math.round(rate * nightShifts);
  const doubleWages = Math.round(rate * doubleShifts);
  const sundayWages = Math.round(rate * sundayShifts);
  const otWages = Math.round(otRatePerHour * totalOtHours);
  const totalShifts = dayShifts + nightShifts + doubleShifts + sundayShifts;
  const netPay = dayWages + nightWages + doubleWages + sundayWages + otWages;

  return {
    employee,
    rows: updatedRows,
    dayShifts,
    nightShifts,
    doubleShifts,
    sundayShifts,
    totalShifts,
    totalOtHours: Math.round(totalOtHours * 10) / 10,
    otRatePerHour,
    dayWages,
    nightWages,
    doubleWages,
    sundayWages,
    otWages,
    netPay,
    flagNotes,
  };
}

export function buildReportTotals(employees: JawinEmployeeReport[]): JawinWeeklyWagesReportResult['totals'] {
  return employees.reduce(
    (acc, e) => ({
      dayShifts: acc.dayShifts + e.dayShifts,
      nightShifts: acc.nightShifts + e.nightShifts,
      doubleShifts: acc.doubleShifts + e.doubleShifts,
      sundayShifts: acc.sundayShifts + e.sundayShifts,
      totalShifts: acc.totalShifts + e.totalShifts,
      totalOtHours: Math.round((acc.totalOtHours + e.totalOtHours) * 10) / 10,
      dayWages: acc.dayWages + e.dayWages,
      nightWages: acc.nightWages + e.nightWages,
      doubleWages: acc.doubleWages + e.doubleWages,
      sundayWages: acc.sundayWages + e.sundayWages,
      otWages: acc.otWages + e.otWages,
      netPay: acc.netPay + e.netPay,
      flaggedCount: acc.flaggedCount + e.rows.filter(r => r.flagged).length,
    }),
    {
      dayShifts: 0, nightShifts: 0, doubleShifts: 0, sundayShifts: 0, totalShifts: 0,
      totalOtHours: 0, dayWages: 0, nightWages: 0, doubleWages: 0, sundayWages: 0,
      otWages: 0, netPay: 0, flaggedCount: 0,
    }
  );
}

function enumerateDates(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  const cur = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  while (cur <= end) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

export async function fetchJawinRosterEmployees(): Promise<JawinRosterEmployee[]> {
  const [empsRes, mapsRes, deptsRes] = await Promise.all([
    supabase
      .from('employees')
      .select('id, employee_code, display_name, first_name, last_name, department_id, employment_status')
      .eq('organization_id', JAWIN_ORG_ID)
      .order('employee_code'),
    supabase
      .from('biometric_employee_mappings')
      .select('employee_id, biometric_user_id, biometric_user_code')
      .eq('organization_id', JAWIN_ORG_ID),
    supabase.from('departments').select('id, name').eq('organization_id', JAWIN_ORG_ID),
  ]);

  const pinByEmp = new Map<string, string>();
  for (const m of mapsRes.data || []) {
    const p = String(m.biometric_user_id || m.biometric_user_code || '').trim();
    if (p) pinByEmp.set(m.employee_id, p);
  }
  const deptById = new Map<string, string>();
  for (const d of deptsRes.data || []) deptById.set(d.id, d.name);

  const defaultsByCode = new Map(JAWIN_DEFAULT_WEEKLY_STAFF.map(d => [d.code, d]));
  return (empsRes.data || []).map(e => {
    const def = defaultsByCode.get(e.employee_code);
    return {
      id: e.id,
      code: e.employee_code,
      name: e.display_name || `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.employee_code,
      department: def?.department || deptById.get(e.department_id) || 'General',
      bioPin: pinByEmp.get(e.id) || def?.bioPin || 'UNMAPPED',
      monthlyBase: def?.monthlyBase || 20800,
      perShiftRate: def?.perShiftRate || 800,
    };
  });
}

export async function generateJawinWeeklyWagesReport(params: {
  startDate: string;
  endDate: string;
  roster: JawinRosterEmployee[];
}): Promise<JawinWeeklyWagesReportResult> {
  const { startDate, endDate, roster } = params;
  const empIds = roster.map(r => r.id);
  const dates = enumerateDates(startDate, endDate);

  // Pull raw punches with wide UTC buffer so cross-midnight OUT on morning after endDate is included
  const startBuf = new Date(new Date(`${startDate}T00:00:00+05:30`).getTime() - 16 * 3600000).toISOString();
  const endBuf = new Date(new Date(`${endDate}T23:59:59+05:30`).getTime() + 14 * 3600000).toISOString();

  // Fetch saved HR overrides (non-fatal if table migration not yet applied)
  const savedMap = new Map<string, { per_shift_rate: number; manual_rows: JawinShiftRow[] | null; updated_at: string }>();
  let latestSavedAt: string | null = null;
  try {
    const { data: savedRows, error: sErr } = empIds.length
      ? await supabase
          .from('jawin_weekly_wages_overrides')
          .select('employee_id, per_shift_rate, manual_rows, updated_at')
          .eq('organization_id', JAWIN_ORG_ID)
          .eq('cycle_start', startDate)
          .eq('cycle_end', endDate)
          .in('employee_id', empIds)
      : { data: [], error: null };
    if (!sErr && savedRows) {
      for (const s of savedRows) {
        savedMap.set(s.employee_id, {
          per_shift_rate: Number(s.per_shift_rate) || 0,
          manual_rows: Array.isArray(s.manual_rows) ? s.manual_rows : null,
          updated_at: s.updated_at,
        });
        if (!latestSavedAt || s.updated_at > latestSavedAt) latestSavedAt = s.updated_at;
      }
    }
  } catch {
    // Graceful fallback before SQL migration is run
  }

  const { data: rawPunches, error } = empIds.length
    ? await supabase
        .from('attendance_punches')
        .select('employee_id, punch_time, punch_type, punch_source')
        .eq('organization_id', JAWIN_ORG_ID)
        .in('employee_id', empIds)
        .gte('punch_time', startBuf)
        .lte('punch_time', endBuf)
        .order('punch_time', { ascending: true })
    : { data: [], error: null };

  if (error) throw new Error(`Failed to fetch biometric punches: ${error.message}`);

  const punchesByEmp = new Map<string, { ms: number; type: string; src: string }[]>();
  for (const p of rawPunches || []) {
    const ms = new Date(p.punch_time).getTime();
    if (!punchesByEmp.has(p.employee_id)) punchesByEmp.set(p.employee_id, []);
    punchesByEmp.get(p.employee_id)!.push({
      ms,
      type: String(p.punch_type || '').toUpperCase(),
      src: String(p.punch_source || '').toUpperCase(),
    });
  }

  const employeeReports: JawinEmployeeReport[] = roster.map(emp => {
    const raw = (punchesByEmp.get(emp.id) || []).sort((a, b) => a.ms - b.ms);

    // Deduplicate bounce punches < 2 min apart
    const dedup: { ms: number; type: string; src: string }[] = [];
    for (const p of raw) {
      if (!dedup.length || p.ms - dedup[dedup.length - 1].ms >= JAWIN_WEEKLY_POLICY.dedupMinutes * 60000) {
        dedup.push(p);
      }
    }

    // Chronological shift-pairer (handles Day, Night, and Day->Night <1.5h Double-Shift turnarounds!)
    interface ShiftPair {
      inMs: number;
      outMs: number | null;
      cat: JawinShiftCategory;
      isDoubleTurnaround: boolean;
      dateStr: string;
      flagged: boolean;
      remarks: string;
    }

    const pairs: ShiftPair[] = [];
    let i = 0;
    while (i < dedup.length) {
      const tIn = dedup[i];
      const inParts = toIstParts(tIn.ms);

      // Skip lone early-morning punch that belongs to previous cycle's night shift (before startDate)
      if (inParts.dateStr < startDate && inParts.h < 18) {
        i++;
        continue;
      }

      if (i + 1 < dedup.length) {
        const tOut = dedup[i + 1];
        const outParts = toIstParts(tOut.ms);
        const durH = (tOut.ms - tIn.ms) / 3600000;
        const crossesMidnight = outParts.dateStr > inParts.dateStr;

        // Prevent pairing a Day CHECK_OUT (e.g. 18:30) with next morning's Day CHECK_IN (e.g. 09:26) as a fake night shift!
        const isValidNightPair =
          crossesMidnight &&
          inParts.h >= 19 &&
          outParts.h <= 11 &&
          tIn.type !== 'CHECK_OUT' &&
          tOut.type !== 'CHECK_IN';

        if (
          durH >= JAWIN_WEEKLY_POLICY.shiftMinHours &&
          durH <= JAWIN_WEEKLY_POLICY.shiftMaxHours &&
          (!crossesMidnight || isValidNightPair)
        ) {
          let isDoubleTurnaround = false;
          const prev = pairs[pairs.length - 1];
          if (prev && prev.outMs !== null) {
            const turnH = (tIn.ms - prev.outMs) / 3600000;
            if (turnH >= 0.05 && turnH <= JAWIN_WEEKLY_POLICY.doubleShiftMaxGapHours) {
              isDoubleTurnaround = true;
            }
          }

          let cat: JawinShiftCategory = 'DAY';
          let remarks = 'Verified (live biometric punch)';
          let flagged = false;

          if (crossesMidnight && isDoubleTurnaround) {
            cat = 'DOUBLE';
            remarks = `SAME DATE DOUBLE SHIFT → ended ${outParts.dateStr} ${outParts.hh12}`;
          } else if (crossesMidnight) {
            cat = 'NIGHT';
            remarks = `Cross-midnight → ended ${outParts.dateStr} ${outParts.hh12}`;
          } else if (inParts.dow === 0) {
            cat = 'SUNDAY';
            remarks = 'Sunday Special OT (+1 shift)';
          } else if (durH < 5.0) {
            flagged = true;
            remarks = `Short shift (${formatDuration(Math.round(durH * 60))}) — verify 0.5 vs 1.0 shift`;
          } else if (inParts.h < 7) {
            flagged = true;
            remarks = `Early check-in (${inParts.hh12}) — verify with floor supervisor`;
          }

          pairs.push({ inMs: tIn.ms, outMs: tOut.ms, cat, isDoubleTurnaround, dateStr: inParts.dateStr, flagged, remarks });
          i += 2;
          continue;
        }
      }

      // Single / unmatched punch inside period
      if (inParts.dateStr >= startDate && inParts.dateStr <= endDate) {
        pairs.push({
          inMs: tIn.ms,
          outMs: null,
          cat: inParts.dow === 0 ? 'SUNDAY' : 'DAY',
          isDoubleTurnaround: false,
          dateStr: inParts.dateStr,
          flagged: true,
          remarks: `Single punch (${inParts.hh12}) — verify missing Check-In/Out`,
        });
      }
      i++;
    }

    // Group valid cycle pairs by anchored date
    const pairsByDate = new Map<string, ShiftPair[]>();
    const postNightDates = new Set<string>();
    for (const p of pairs) {
      if (p.dateStr < startDate || p.dateStr > endDate) continue;
      if (!pairsByDate.has(p.dateStr)) pairsByDate.set(p.dateStr, []);
      pairsByDate.get(p.dateStr)!.push(p);
      if (p.cat === 'NIGHT' && p.outMs) {
        const outD = toIstParts(p.outMs).dateStr;
        if (outD > p.dateStr) postNightDates.add(outD);
      }
    }

    const rows: JawinShiftRow[] = [];
    for (const ds of dates) {
      const dow = new Date(`${ds}T00:00:00Z`).getUTCDay();
      const dayName = DAY_NAMES[dow];
      const dayPairs = pairsByDate.get(ds) || [];

      if (dayPairs.length === 0) {
        const cat: JawinShiftCategory = postNightDates.has(ds) ? 'REST' : dow === 0 ? 'WO' : 'ABSENT';
        rows.push({
          rowKey: `${emp.id}_${ds}_0`,
          date: ds,
          dayName,
          shiftLabel: makeShiftLabel(cat),
          category: cat,
          checkInTime: '',
          checkOutTime: '',
          checkIn24: '',
          checkOut24: '',
          durationMinutes: 0,
          durationText: '—',
          otHours: 0,
          dayCount: 0,
          nightCount: 0,
          doubleCount: 0,
          sundayCount: 0,
          statusBadge: makeStatusBadge(cat, 0),
          remarks:
            cat === 'REST'
              ? 'Completed previous night shift; no new shift started'
              : cat === 'WO'
              ? 'Sunday — No punch'
              : 'No biometric punch recorded',
          flagged: false,
        });
      } else {
        const hasDouble = dayPairs.some(x => x.cat === 'DOUBLE');
        dayPairs.forEach((p, idx) => {
          const inP = toIstParts(p.inMs);
          const outP = p.outMs ? toIstParts(p.outMs) : null;
          rows.push({
            rowKey: `${emp.id}_${ds}_${idx}`,
            date: ds,
            dayName,
            shiftLabel: makeShiftLabel(p.cat, hasDouble && p.cat === 'DAY'),
            category: p.cat,
            checkInTime: inP.hh12,
            checkOutTime: outP ? outP.hh12 : '',
            checkIn24: inP.hh24,
            checkOut24: outP ? outP.hh24 : '',
            durationMinutes: 0,
            durationText: '—',
            otHours: 0,
            dayCount: 0,
            nightCount: 0,
            doubleCount: 0,
            sundayCount: 0,
            statusBadge: '',
            remarks: p.remarks,
            flagged: p.flagged,
          });
        });
      }
    }

    const saved = savedMap.get(emp.id);
    if (saved) {
      const mergedEmp = {
        ...emp,
        perShiftRate: saved.per_shift_rate > 0 ? saved.per_shift_rate : emp.perShiftRate,
      };
      const mergedRows = saved.manual_rows && saved.manual_rows.length > 0 ? saved.manual_rows : rows;
      return recalculateEmployeeReport(mergedEmp, mergedRows);
    }

    return recalculateEmployeeReport(emp, rows);
  });

  return {
    organizationId: JAWIN_ORG_ID,
    startDate,
    endDate,
    generatedAt: new Date().toISOString(),
    savedAt: latestSavedAt,
    savedToDb: savedMap.size > 0,
    employees: employeeReports,
    totals: buildReportTotals(employeeReports),
  };
}

export async function saveJawinWeeklyWagesCycle(
  report: JawinWeeklyWagesReportResult
): Promise<{ savedAt: string; count: number }> {
  const { data: userRes } = await supabase.auth.getUser();
  const userId = userRes?.user?.id || null;
  const nowIso = new Date().toISOString();

  const payload = report.employees.map(er => ({
    organization_id: JAWIN_ORG_ID,
    cycle_start: report.startDate,
    cycle_end: report.endDate,
    employee_id: er.employee.id,
    per_shift_rate: er.employee.perShiftRate,
    manual_rows: er.rows,
    updated_by: userId,
    updated_at: nowIso,
  }));

  const { error } = await supabase
    .from('jawin_weekly_wages_overrides')
    .upsert(payload, { onConflict: 'organization_id,cycle_start,cycle_end,employee_id' });

  if (error) {
    throw new Error(
      error.message.includes('does not exist') || error.code === 'PGRST205'
        ? 'Please run migration 20261229_jawin_weekly_wages_overrides.sql in Supabase SQL Editor first.'
        : error.message
    );
  }
  return { savedAt: nowIso, count: payload.length };
}

export async function resetJawinWeeklyWagesCycle(
  startDate: string,
  endDate: string,
  empIds: string[]
): Promise<void> {
  if (!empIds.length) return;
  const { error } = await supabase
    .from('jawin_weekly_wages_overrides')
    .delete()
    .eq('organization_id', JAWIN_ORG_ID)
    .eq('cycle_start', startDate)
    .eq('cycle_end', endDate)
    .in('employee_id', empIds);
  if (error) throw new Error(error.message);
}
