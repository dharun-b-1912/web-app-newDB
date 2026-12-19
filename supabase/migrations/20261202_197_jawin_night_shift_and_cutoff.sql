-- ============================================================================
-- Migration 197: Create Jawin Technocrafts Night Shift (09:00 PM - 06:00 AM)
--                with proper overnight attendance_date_cutoff (09:00:00)
-- ============================================================================

INSERT INTO public.shifts (
  organization_id,
  code,
  name,
  start_time,
  end_time,
  is_overnight,
  attendance_date_cutoff,
  grace_entry_minutes,
  grace_exit_minutes,
  min_half_day_hours,
  min_full_day_hours,
  is_active
) VALUES (
  'c2946ee3-a16b-4691-8192-4f5a56ca5005',
  'NGT-01',
  'Night Shift (09:00 PM - 06:00 AM)',
  '21:00:00',
  '06:00:00',
  true,
  '09:00:00',
  15,
  15,
  4.00,
  8.00,
  true
)
ON CONFLICT (organization_id, code) DO UPDATE SET
  name = EXCLUDED.name,
  start_time = EXCLUDED.start_time,
  end_time = EXCLUDED.end_time,
  is_overnight = true,
  attendance_date_cutoff = '09:00:00',
  grace_entry_minutes = 15,
  grace_exit_minutes = 15,
  min_half_day_hours = 4.00,
  min_full_day_hours = 8.00,
  is_active = true,
  updated_at = now();

UPDATE public.shifts
SET
  name = 'General Shift (09:00 AM - 06:00 PM)',
  start_time = '09:00:00',
  end_time = '18:00:00',
  is_overnight = false,
  attendance_date_cutoff = '06:00:00',
  is_active = true,
  updated_at = now()
WHERE organization_id = 'c2946ee3-a16b-4691-8192-4f5a56ca5005'
  AND code = 'GEN-01';
