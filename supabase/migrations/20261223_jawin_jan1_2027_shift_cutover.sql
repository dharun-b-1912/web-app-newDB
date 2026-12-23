-- ============================================================================
-- Jawin Technocrafts Effective-Date Shift Policy Cutover
-- Through 2026-12-31 IST: 9h span, 60m break, 8.0h net payable
-- Starting 2027-01-01 00:00 IST (2026-12-31 18:30 UTC): 9h span, 30m break, 8.5h net payable
-- ============================================================================

-- 1. Ensure December 2026 remains at 8.0h payable (keeping NGT-01 11:00 AM cutoff)
UPDATE public.shifts
SET min_full_day_hours = 8.0,
    updated_at = NOW()
WHERE organization_id = 'c2946ee3-a16b-4691-8192-4f5a56ca5005'
  AND code IN ('GEN-01', 'NGT-01')
  AND NOW() < TIMESTAMPTZ '2026-12-31 18:30:00+00';

-- 2. Apply 8.5h payable immediately if run on or after 2027-01-01 00:00 IST
UPDATE public.shifts
SET min_full_day_hours = 8.5,
    updated_at = NOW()
WHERE organization_id = 'c2946ee3-a16b-4691-8192-4f5a56ca5005'
  AND code IN ('GEN-01', 'NGT-01')
  AND NOW() >= TIMESTAMPTZ '2026-12-31 18:30:00+00';

-- Note: Automated midnight cutover is also executed by
-- checkJawinJan2027ShiftCutover() in server_attendance_daemon.js
-- with Telegram confirmation once triggered at 2027-01-01 00:00 IST.
