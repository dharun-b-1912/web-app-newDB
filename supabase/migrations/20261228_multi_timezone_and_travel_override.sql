-- ============================================================================
-- Multi-Timezone & Temporary Travel Region Support (UAE / Global Field Offices)
-- Safe, additive migration — does not alter existing timestamps (always UTC).
-- ============================================================================

ALTER TABLE public.work_locations
  ADD COLUMN IF NOT EXISTS timezone text DEFAULT 'Asia/Kolkata';

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS timezone_override text,
  ADD COLUMN IF NOT EXISTS timezone_override_until date;

ALTER TABLE public.attendance_punches
  ADD COLUMN IF NOT EXISTS punch_timezone text,
  ADD COLUMN IF NOT EXISTS device_timezone text;

COMMENT ON COLUMN public.work_locations.timezone IS
  'IANA timezone for branch/field office (e.g., Asia/Dubai, Asia/Kolkata, Europe/London).';
COMMENT ON COLUMN public.employees.timezone_override IS
  'Optional temporary IANA timezone override for traveling/remote staff (e.g., Asia/Dubai).';
COMMENT ON COLUMN public.employees.timezone_override_until IS
  'Optional inclusive expiry date for timezone_override.';
COMMENT ON COLUMN public.attendance_punches.punch_timezone IS
  'Resolved active IANA timezone applied when evaluating this punch.';
COMMENT ON COLUMN public.attendance_punches.device_timezone IS
  'Device-reported timezone label/offset at punch time for audit transparency.';
