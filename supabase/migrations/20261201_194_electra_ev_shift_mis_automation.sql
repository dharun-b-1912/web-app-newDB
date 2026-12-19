-- ============================================================================
-- Migration 194: Electra EV Shift-Wise MIS Automation + Bavithra Recipient
-- ============================================================================

-- 1. Add shift_schedules & shift_run_log columns to attendance_report_schedules
ALTER TABLE public.attendance_report_schedules
  ADD COLUMN IF NOT EXISTS shift_schedules JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS shift_run_log JSONB DEFAULT '{}'::jsonb;

-- 2. Register Bavithra (Electra EV Representative) in mis_report_recipients (idempotent)
DO $$
DECLARE
  v_org_id UUID := 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
  v_rec_id UUID;
BEGIN
  SELECT id INTO v_rec_id
  FROM public.mis_report_recipients
  WHERE organization_id = v_org_id
    AND (lower(email) = 'bavithra@electraev.com' OR phone IN ('9842292434', '919842292434'))
  LIMIT 1;

  IF v_rec_id IS NULL THEN
    INSERT INTO public.mis_report_recipients (
      organization_id,
      name,
      designation,
      role_type,
      email,
      phone,
      delivery_channels,
      permitted_report_types,
      workforce_scope,
      scheduled_morning,
      scheduled_evening,
      scheduled_weekly,
      scheduled_monthly,
      allow_bot_self_service,
      is_active,
      is_verified,
      verified_at
    ) VALUES (
      v_org_id,
      'Bavithra',
      'HR / Management Representative',
      'EXECUTIVE',
      'Bavithra@electraev.com',
      '919842292434',
      ARRAY['EMAIL', 'WHATSAPP']::text[],
      ARRAY['MORNING_CHECKIN', 'EVENING_FINAL', 'DAILY', 'WEEKLY', 'MONTHLY', 'BIOMETRIC_AUDIT']::text[],
      'ORGANIZATION',
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      now()
    );
  ELSE
    UPDATE public.mis_report_recipients
    SET
      name = 'Bavithra',
      email = 'Bavithra@electraev.com',
      phone = '919842292434',
      delivery_channels = ARRAY['EMAIL', 'WHATSAPP']::text[],
      permitted_report_types = ARRAY['MORNING_CHECKIN', 'EVENING_FINAL', 'DAILY', 'WEEKLY', 'MONTHLY', 'BIOMETRIC_AUDIT']::text[],
      workforce_scope = 'ORGANIZATION',
      scheduled_morning = true,
      scheduled_evening = true,
      scheduled_weekly = true,
      scheduled_monthly = true,
      allow_bot_self_service = true,
      is_active = true,
      is_verified = true,
      verified_at = COALESCE(verified_at, now()),
      updated_at = now()
    WHERE id = v_rec_id;
  END IF;
END $$;

-- 3. Configure Electra EV shift-wise MIS schedules (SHIFT-1, GEN-01, SHIFT-2, SHIFT-3)
--    and include Bavithra@electraev.com + 919842292434 on attendance_report_schedules
DO $$
DECLARE
  v_org_id UUID := 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
  v_rules JSONB := '[
    {
      "id": "03af7148-163b-4263-b080-df44cd9f564d",
      "shiftCode": "SHIFT-1",
      "shiftName": "Shift 1 (06:00 AM - 02:30 PM)",
      "shiftStart": "06:00",
      "shiftEnd": "14:30",
      "isOvernight": false,
      "checkInEnabled": true,
      "checkInOffsetMinutes": 30,
      "checkInDispatchTime": "06:30",
      "checkOutEnabled": true,
      "checkOutOffsetMinutes": 30,
      "checkOutDispatchTime": "15:00",
      "departmentFilter": "ALL",
      "includeDepartmentBreakdown": true
    },
    {
      "id": "659ba299-eb9b-432b-ab42-e456fd630be0",
      "shiftCode": "GEN-01",
      "shiftName": "General Shift (08:30 AM - 05:00 PM)",
      "shiftStart": "08:30",
      "shiftEnd": "17:00",
      "isOvernight": false,
      "checkInEnabled": true,
      "checkInOffsetMinutes": 30,
      "checkInDispatchTime": "09:00",
      "checkOutEnabled": true,
      "checkOutOffsetMinutes": 30,
      "checkOutDispatchTime": "17:30",
      "departmentFilter": "ALL",
      "includeDepartmentBreakdown": true
    },
    {
      "id": "98c0f403-5523-4e52-b044-c55b1f112c21",
      "shiftCode": "SHIFT-2",
      "shiftName": "Shift 2 (02:30 PM - 11:00 PM)",
      "shiftStart": "14:30",
      "shiftEnd": "23:00",
      "isOvernight": false,
      "checkInEnabled": true,
      "checkInOffsetMinutes": 30,
      "checkInDispatchTime": "15:00",
      "checkOutEnabled": true,
      "checkOutOffsetMinutes": 30,
      "checkOutDispatchTime": "23:30",
      "departmentFilter": "ALL",
      "includeDepartmentBreakdown": true
    },
    {
      "id": "b6775e9f-31da-4df1-a423-1af07e0965c5",
      "shiftCode": "SHIFT-3",
      "shiftName": "Shift 3 (11:00 PM - 06:00 AM)",
      "shiftStart": "23:00",
      "shiftEnd": "06:00",
      "isOvernight": true,
      "checkInEnabled": true,
      "checkInOffsetMinutes": 30,
      "checkInDispatchTime": "23:30",
      "checkOutEnabled": true,
      "checkOutOffsetMinutes": 30,
      "checkOutDispatchTime": "06:30",
      "departmentFilter": "ALL",
      "includeDepartmentBreakdown": true
    }
  ]'::jsonb;
  v_ui_config JSONB;
BEGIN
  v_ui_config := jsonb_build_object(
    'enabled', true,
    'organizationId', v_org_id,
    'rules', v_rules,
    'updatedAt', now()
  );

  UPDATE public.attendance_report_schedules
  SET
    enabled = true,
    recipients = (
      SELECT COALESCE(jsonb_agg(DISTINCT e), '[]'::jsonb)
      FROM (
        SELECT jsonb_array_elements_text(COALESCE(recipients, '[]'::jsonb)) AS e
        UNION
        SELECT 'Bavithra@electraev.com'::text AS e
      ) sub
      WHERE e IS NOT NULL AND trim(e) <> ''
    ),
    whatsapp_recipients = (
      SELECT COALESCE(jsonb_agg(DISTINCT p), '[]'::jsonb)
      FROM (
        SELECT jsonb_array_elements_text(COALESCE(whatsapp_recipients, '[]'::jsonb)) AS p
        UNION
        SELECT '919842292434'::text AS p
      ) sub
      WHERE p IS NOT NULL AND trim(p) <> ''
    ),
    shift_schedules = v_rules,
    custom_note = 'Daily workforce attendance audit & shift-wise MIS automation (SHIFT-1, GEN-01, SHIFT-2, SHIFT-3).' || E'\n__SHIFT_RULES__:' || v_ui_config::text,
    updated_at = now()
  WHERE organization_id = v_org_id;
END $$;

-- 4. Create shift-timing-based pg_cron dispatcher function
CREATE OR REPLACE FUNCTION public.fn_dispatch_shift_attendance_reports()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_ist_now TIMESTAMP;
  v_today DATE;
  v_now_mins INT;
  v_sched RECORD;
  v_rule JSONB;
  v_shift_code TEXT;
  v_shift_name TEXT;
  v_dept TEXT;
  v_target_time TEXT;
  v_target_mins INT;
  v_diff INT;
  v_run_key TEXT;
  v_run_log JSONB;
  v_dispatched INT := 0;
BEGIN
  v_ist_now := (now() AT TIME ZONE 'Asia/Kolkata');
  v_today := v_ist_now::date;
  v_now_mins := EXTRACT(HOUR FROM v_ist_now)::int * 60 + EXTRACT(MINUTE FROM v_ist_now)::int;

  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RETURN jsonb_build_object('success', false, 'error', 'pg_net extension missing');
  END IF;

  FOR v_sched IN
    SELECT *
    FROM public.attendance_report_schedules
    WHERE enabled = true
      AND jsonb_typeof(shift_schedules) = 'array'
      AND jsonb_array_length(shift_schedules) > 0
  LOOP
    v_run_log := COALESCE(v_sched.shift_run_log, '{}'::jsonb);

    FOR v_rule IN SELECT value FROM jsonb_array_elements(v_sched.shift_schedules) LOOP
      v_shift_code := COALESCE(v_rule ->> 'shiftCode', '');
      v_shift_name := COALESCE(v_rule ->> 'shiftName', v_shift_code);
      v_dept := COALESCE(v_rule ->> 'departmentFilter', 'ALL');

      IF v_shift_code = '' THEN
        CONTINUE;
      END IF;

      -- Phase A: Check-In Turnout Dispatch
      IF COALESCE((v_rule ->> 'checkInEnabled')::boolean, false) THEN
        v_target_time := COALESCE(v_rule ->> 'checkInDispatchTime', '');
        IF v_target_time ~ '^\d{1,2}:\d{2}$' THEN
          v_target_mins := split_part(v_target_time, ':', 1)::int * 60 + split_part(v_target_time, ':', 2)::int;
          v_diff := v_now_mins - v_target_mins;
          v_run_key := v_shift_code || '_CHECK_IN';

          IF v_diff >= 0 AND v_diff < 10 AND COALESCE(v_run_log ->> v_run_key, '') <> v_today::text THEN
            v_run_log := jsonb_set(v_run_log, ARRAY[v_run_key], to_jsonb(v_today::text), true);
            UPDATE public.attendance_report_schedules
            SET shift_run_log = v_run_log, updated_at = now()
            WHERE id = v_sched.id;

            PERFORM net.http_post(
              url := 'https://ysiajemrqakfngasehhi.supabase.co/functions/v1/attendance-report-dispatcher',
              headers := jsonb_build_object('Content-Type', 'application/json'),
              body := jsonb_build_object(
                'organization_id', v_sched.organization_id,
                'slot', 'MORNING',
                'shift_code', v_shift_code,
                'shift_name', v_shift_name,
                'shift_phase', 'CHECK_IN',
                'department', v_dept,
                'mode', 'AUTOMATED_SCHEDULE',
                'date', to_char(v_today, 'YYYY-MM-DD')
              )
            );
            v_dispatched := v_dispatched + 1;
          END IF;
        END IF;
      END IF;

      -- Phase B: Check-Out & OT Dispatch
      IF COALESCE((v_rule ->> 'checkOutEnabled')::boolean, false) THEN
        v_target_time := COALESCE(v_rule ->> 'checkOutDispatchTime', '');
        IF v_target_time ~ '^\d{1,2}:\d{2}$' THEN
          v_target_mins := split_part(v_target_time, ':', 1)::int * 60 + split_part(v_target_time, ':', 2)::int;
          v_diff := v_now_mins - v_target_mins;
          v_run_key := v_shift_code || '_CHECK_OUT';

          IF v_diff >= 0 AND v_diff < 10 AND COALESCE(v_run_log ->> v_run_key, '') <> v_today::text THEN
            v_run_log := jsonb_set(v_run_log, ARRAY[v_run_key], to_jsonb(v_today::text), true);
            UPDATE public.attendance_report_schedules
            SET shift_run_log = v_run_log, updated_at = now()
            WHERE id = v_sched.id;

            PERFORM net.http_post(
              url := 'https://ysiajemrqakfngasehhi.supabase.co/functions/v1/attendance-report-dispatcher',
              headers := jsonb_build_object('Content-Type', 'application/json'),
              body := jsonb_build_object(
                'organization_id', v_sched.organization_id,
                'slot', 'EVENING',
                'shift_code', v_shift_code,
                'shift_name', v_shift_name,
                'shift_phase', 'CHECK_OUT',
                'department', v_dept,
                'mode', 'AUTOMATED_SCHEDULE',
                'date', to_char(v_today, 'YYYY-MM-DD')
              )
            );
            v_dispatched := v_dispatched + 1;
          END IF;
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'ist_date', to_char(v_today, 'YYYY-MM-DD'),
    'ist_minutes', v_now_mins,
    'shift_reports_dispatched', v_dispatched
  );
END;
$$;

-- 5. Schedule pg_cron job every 5 minutes (idempotent)
DO $$
BEGIN
  PERFORM cron.unschedule('shift-mis-report-dispatcher');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule(
  'shift-mis-report-dispatcher',
  '*/5 * * * *',
  'SELECT public.fn_dispatch_shift_attendance_reports();'
);
