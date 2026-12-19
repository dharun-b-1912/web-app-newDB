// src/services/attendance/jawinStaffRules.ts
// ============================================================================
// Jawin Technocrafts — Staff Shift, Grace, Break, OT, Sunday & CL Rules
// ============================================================================

export const JAWIN_ORG_ID = 'c2946ee3-a16b-4691-8192-4f5a56ca5005';
export const JAWIN_TOTAL_DURATION_HOURS = 9; // 9h total shift
export const JAWIN_BREAK_MINUTES = 60;       // 1h break -> 8h net working
export const JAWIN_MONTHLY_CL_QUOTA = 2;     // 2 CL per month (24/year)
export const JAWIN_MIN_SUNDAY_EXTRA_HOURS = 4; // Non-OT staff need >= 4h on Sunday for +1d extra pay
export const JAWIN_DOUBLE_SHIFT_MIN_MINUTES = 1080; // >= 18h continuous work = Double Shift (2 payable days)

export interface JawinSundayTiming {
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  durationHours: number;
}

export interface JawinStaffRule {
  employeeCode: string;
  name: string;
  shiftStart: string;     // HH:mm
  graceTime: string;      // HH:mm
  graceMinutes: number;   // 30 or 5
  netWorkHours: number;   // 8h net (9h gross - 1h break)
  otEligible: boolean;
  probation?: boolean;
  sundaySchedule: JawinSundayTiming | 'AS_PER_SHIFT';
}

const SENIOR_SUNDAY_TIMING: JawinSundayTiming = {
  startTime: '10:00',
  endTime: '17:00',
  durationHours: 7,
};

export const JAWIN_STAFF_RULES: Record<string, JawinStaffRule> = {
  'JTC-001': {
    employeeCode: 'JTC-001',
    name: 'SARAVANAKUMAR.R',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
  'JTC-002': {
    employeeCode: 'JTC-002',
    name: 'M.JEEVA',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
  'JTC-003': {
    employeeCode: 'JTC-003',
    name: 'P.THANUSH KODI',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
  'JTC-004': {
    employeeCode: 'JTC-004',
    name: 'JEYASURIYA P',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
  'JTC-005': {
    employeeCode: 'JTC-005',
    name: 'G.SRIRAM',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
  'JTC-006': {
    employeeCode: 'JTC-006',
    name: 'S.RANJITHA',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
  'JTC-007': {
    employeeCode: 'JTC-007',
    name: 'C.GOWTHAM',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
  'JTC-008': {
    employeeCode: 'JTC-008',
    name: 'M.KANAGARAJU',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
  'JTC-009': {
    employeeCode: 'JTC-009',
    name: 'SUNIL BERDINENT G',
    shiftStart: '09:00',
    graceTime: '09:05',
    graceMinutes: 5,
    netWorkHours: 8,
    otEligible: false,
    sundaySchedule: 'AS_PER_SHIFT',
  },
  'JTC-010': {
    employeeCode: 'JTC-010',
    name: 'S.KIRUBAKARAN',
    shiftStart: '10:00',
    graceTime: '10:05',
    graceMinutes: 5,
    netWorkHours: 8,
    otEligible: true,
    sundaySchedule: 'AS_PER_SHIFT',
  },
  'JTC-011': {
    employeeCode: 'JTC-011',
    name: 'C.PRAVEEN',
    shiftStart: '11:00',
    graceTime: '11:05',
    graceMinutes: 5,
    netWorkHours: 8,
    otEligible: true,
    sundaySchedule: 'AS_PER_SHIFT',
  },
  'JTC-012': {
    employeeCode: 'JTC-012',
    name: 'K.DHANUSH KUMAR',
    shiftStart: '12:00',
    graceTime: '12:05',
    graceMinutes: 5,
    netWorkHours: 8,
    otEligible: true,
    sundaySchedule: 'AS_PER_SHIFT',
  },
  'JTC-013': {
    employeeCode: 'JTC-013',
    name: 'M.ARAVINDH',
    shiftStart: '13:00',
    graceTime: '13:05',
    graceMinutes: 5,
    netWorkHours: 8,
    otEligible: true,
    sundaySchedule: 'AS_PER_SHIFT',
  },
  'JTC-052': {
    employeeCode: 'JTC-052',
    name: 'SELVAM C',
    shiftStart: '09:00',
    graceTime: '09:30',
    graceMinutes: 30,
    netWorkHours: 8,
    otEligible: false,
    probation: true,
    sundaySchedule: SENIOR_SUNDAY_TIMING,
  },
};

/**
 * Lookup Jawin staff rule by employee code (case-insensitive).
 */
export function getJawinStaffRule(employeeCode?: string | null): JawinStaffRule | null {
  if (!employeeCode) return null;
  return JAWIN_STAFF_RULES[String(employeeCode).trim().toUpperCase()] || null;
}

/**
 * Determine if an employee is OT-eligible under Jawin staff rules.
 * Staff JTC-001..JTC-009 are OT-exempt; JTC-010..JTC-013 (and floor workers) are OT-eligible.
 */
export function isJawinEmployeeOtEligible(employeeCode?: string | null): boolean {
  const rule = getJawinStaffRule(employeeCode);
  return rule ? rule.otEligible : true;
}

/**
 * Resolve expected shift window & grace minutes for a Jawin staff member on a given date.
 */
export function resolveJawinStaffTimingForDate(
  employeeCode: string | null | undefined,
  attendanceDate: string
): { startTime: string; graceMinutes: number; netWorkHours: number; breakMinutes: number; isSundayOverride: boolean } | null {
  const rule = getJawinStaffRule(employeeCode);
  if (!rule) return null;

  const dt = new Date(`${attendanceDate}T00:00:00`);
  const isSunday = !isNaN(dt.getTime()) && dt.getDay() === 0;

  if (isSunday && rule.sundaySchedule !== 'AS_PER_SHIFT') {
    return {
      startTime: rule.sundaySchedule.startTime,
      graceMinutes: rule.graceMinutes,
      netWorkHours: rule.sundaySchedule.durationHours,
      breakMinutes: 0,
      isSundayOverride: true,
    };
  }

  return {
    startTime: rule.shiftStart,
    graceMinutes: rule.graceMinutes,
    netWorkHours: rule.netWorkHours,
    breakMinutes: JAWIN_BREAK_MINUTES,
    isSundayOverride: false,
  };
}

/**
 * Reconcile short-hour working days (e.g. 5h, 6h, 7h) against extra/OT hours
 * worked on other days of the month so short days are rounded to full days
 * instead of triggering Half-Day LOP, and net OT is reduced by the shortfall.
 */
export function reconcileJawinShortHoursWithOt(params: {
  dailyRecords: Array<{ isWorkingDay: boolean; isPresent: boolean; workedGrossMinutes: number; otMinutes: number }>;
  requiredGrossMinutes?: number; // Default 540 (9h gross = 8h net + 1h break)
}): {
  totalShortfallMinutes: number;
  totalExtraOtMinutes: number;
  offsetMinutesUsed: number;
  uncoveredShortfallMinutes: number;
  netPayableOtMinutes: number;
  roundedFullDaysRecovered: number;
} {
  const targetMins = params.requiredGrossMinutes ?? JAWIN_TOTAL_DURATION_HOURS * 60;
  let totalShortfallMinutes = 0;
  let totalExtraOtMinutes = 0;
  let shortDaysCount = 0;

  for (const rec of params.dailyRecords) {
    if (!rec.isWorkingDay || !rec.isPresent) continue;
    if (rec.workedGrossMinutes > 0 && rec.workedGrossMinutes < targetMins) {
      totalShortfallMinutes += targetMins - rec.workedGrossMinutes;
      shortDaysCount++;
    }
    if (rec.otMinutes > 0) {
      totalExtraOtMinutes += rec.otMinutes;
    }
  }

  const offsetMinutesUsed = Math.min(totalShortfallMinutes, totalExtraOtMinutes);
  const uncoveredShortfallMinutes = Math.max(0, totalShortfallMinutes - offsetMinutesUsed);
  const netPayableOtMinutes = Math.max(0, totalExtraOtMinutes - offsetMinutesUsed);

  return {
    totalShortfallMinutes,
    totalExtraOtMinutes,
    offsetMinutesUsed,
    uncoveredShortfallMinutes,
    netPayableOtMinutes,
    roundedFullDaysRecovered: uncoveredShortfallMinutes === 0 ? shortDaysCount : 0,
  };
}
