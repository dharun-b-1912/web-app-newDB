// Strict org-isolation config for Jawin Technocrafts Weekly Wages Report
// Only visible & active inside Jawin Technocrafts — zero impact on any other tenant.

export const JAWIN_ORG_ID = 'c2946ee3-a16b-4691-8192-4f5a56ca5005';
export const JAWIN_COMPANY_NAME = 'JAWIN TECHNOCRAFTS';

export function isJawinWeeklyWagesEnabled(organizationId?: string | null): boolean {
  if (!organizationId) return false;
  return organizationId.trim().toLowerCase() === JAWIN_ORG_ID;
}

export interface JawinDefaultWeeklyStaff {
  code: string;
  name: string;
  department: string;
  bioPin: string;
  monthlyBase: number;
  perShiftRate: number;
}

export const JAWIN_DEFAULT_WEEKLY_STAFF: JawinDefaultWeeklyStaff[] = [
  {
    code: 'JTC-024',
    name: 'S. RAMESH KANNAN',
    department: 'Production & Manufacturing',
    bioPin: '26330',
    monthlyBase: 23400,
    perShiftRate: 900,
  },
  {
    code: 'JTC-015',
    name: 'P. RAJENDRAN',
    department: 'TURNING',
    bioPin: '26333',
    monthlyBase: 26000,
    perShiftRate: 1000,
  },
  {
    code: 'JTC-021',
    name: 'K. NAGARAJAN',
    department: 'WINDING',
    bioPin: '26316',
    monthlyBase: 26000,
    perShiftRate: 1000,
  },
  {
    code: 'JTC-039',
    name: 'SURESH .P',
    department: 'CNC',
    bioPin: '147',
    monthlyBase: 20800,
    perShiftRate: 800,
  },
];

export const JAWIN_WEEKLY_POLICY = {
  standardSpanHours: 9.0,      // 9h shift span (incl. break) before OT begins
  otFloorStepHours: 0.5,       // OT floored to nearest 0.5 hr
  otDivisorHours: 8.0,         // Per-hr OT rate = perShiftRate / 8
  doubleShiftMaxGapHours: 1.5, // Day OUT -> <1.5h gap -> Night IN = Double Shift
  dedupMinutes: 2,             // Deduplicate bounce punches within 2 min
  shiftMinHours: 3.0,          // Minimum duration for a valid shift pair
  shiftMaxHours: 15.5,         // Maximum duration for a single continuous shift pair
};

export interface JawinCyclePreset {
  id: string;
  label: string;
  startDate: string; // YYYY-MM-DD (Saturday)
  endDate: string;   // YYYY-MM-DD (Friday)
}

export function getJawinCyclePresets(referenceDate = new Date()): JawinCyclePreset[] {
  // Compute most recent Saturday <= referenceDate (in IST)
  const istMs = referenceDate.getTime() + 5.5 * 3600000;
  const ist = new Date(istMs);
  const dow = ist.getUTCDay(); // 0=Sun..6=Sat
  const daysSinceSat = (dow + 1) % 7;
  const curSat = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - daysSinceSat));

  const fmtDate = (d: Date) => d.toISOString().slice(0, 10);
  const fmtShort = (d: Date) =>
    d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });

  const makeCycle = (offsetWeeks: number, suffix: string): JawinCyclePreset => {
    const s = new Date(curSat.getTime() + offsetWeeks * 7 * 86400000);
    const e = new Date(s.getTime() + 6 * 86400000);
    return {
      id: `${fmtDate(s)}_${fmtDate(e)}`,
      label: `${fmtShort(s)} – ${fmtShort(e)} ${suffix}`.trim(),
      startDate: fmtDate(s),
      endDate: fmtDate(e),
    };
  };

  return [
    makeCycle(0, '(Current)'),
    makeCycle(-1, '(Last Week)'),
    makeCycle(-2, '(2 Wks Ago)'),
    { id: '2026-12-19_2026-12-25', label: '19 Dec – 25 Dec 2026', startDate: '2026-12-19', endDate: '2026-12-25' },
    { id: '2026-12-12_2026-12-18', label: '12 Dec – 18 Dec 2026', startDate: '2026-12-12', endDate: '2026-12-18' },
  ].filter((c, i, arr) => arr.findIndex(x => x.id === c.id) === i);
}
