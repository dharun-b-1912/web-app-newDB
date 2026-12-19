CREATE OR REPLACE FUNCTION public.fn_dispatch_shift_attendance_reports()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_ist_now TIMESTAMP;
  v_today DATE;
  v_yesterday DATE;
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
  v_dept_group RECORD;
  v_dispatched INT := 0;
BEGIN
  v_ist_now := (now() AT TIME ZONE 'Asia/Kolkata');
  v_today := v_ist_now::date;
  v_yesterday := v_today - 1;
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

    -- =======================================================================
    -- 06:00 AM IST: Next-Day Full End-of-Day (EOD) Report for Yesterday
    -- =======================================================================
    IF v_now_mins >= 360 AND v_now_mins < 370 AND COALESCE(v_run_log ->> 'NEXT_DAY_EOD', '') <> v_today::text THEN
      v_run_log := jsonb_set(v_run_log, ARRAY['NEXT_DAY_EOD'], to_jsonb(v_today::text), true);
      UPDATE public.attendance_report_schedules
      SET shift_run_log = v_run_log, updated_at = now()
      WHERE id = v_sched.id;

      -- 1. Overall Full EOD Report for HR/Admin (includes Vignesh +918668091741)
      PERFORM net.http_post(
        url := 'https://ysiajemrqakfngasehhi.supabase.co/functions/v1/attendance-report-dispatcher',
        headers := jsonb_build_object('Content-Type', 'application/json'),
        body := jsonb_build_object(
          'organization_id', v_sched.organization_id,
          'slot', 'DAILY',
          'report_scope', 'OVERALL',
          'mode', 'AUTOMATED_SCHEDULE',
          'force', true,
          'date', to_char(v_yesterday, 'YYYY-MM-DD')
        ),
        timeout_milliseconds := 60000
      );
      v_dispatched := v_dispatched + 1;

      -- 2. Department-Scoped EOD Reports for Yesterday
      FOR v_dept_group IN
        SELECT
          m.permitted_departments,
          (
            SELECT jsonb_agg(d.name ORDER BY d.name)
            FROM public.departments d
            WHERE d.id = ANY(m.permitted_departments)
          ) AS dept_names,
          jsonb_agg(m.email ORDER BY m.email) AS group_emails
        FROM public.mis_report_recipients m
        WHERE m.organization_id = v_sched.organization_id
          AND m.is_active = true
          AND m.is_verified = true
          AND (m.verified_at IS NULL OR m.verified_at <= now())
          AND m.workforce_scope = 'DEPARTMENT'
          AND m.email IS NOT NULL
          AND COALESCE(array_length(m.permitted_departments, 1), 0) > 0
          AND ('EMAIL' = ANY(m.delivery_channels))
        GROUP BY m.permitted_departments
      LOOP
        PERFORM net.http_post(
          url := 'https://ysiajemrqakfngasehhi.supabase.co/functions/v1/attendance-report-dispatcher',
          headers := jsonb_build_object('Content-Type', 'application/json'),
          body := jsonb_build_object(
            'organization_id', v_sched.organization_id,
            'slot', 'DAILY',
            'departments', v_dept_group.dept_names,
            'recipients', v_dept_group.group_emails,
            'report_scope', 'DEPARTMENT',
            'mode', 'AUTOMATED_SCHEDULE',
            'force', true,
            'date', to_char(v_yesterday, 'YYYY-MM-DD')
          ),
        timeout_milliseconds := 60000
        );
        v_dispatched := v_dispatched + 1;
      END LOOP;
    END IF;

    -- =======================================================================
    -- Shift-Wise Reports (SHIFT-1 at 06:30/15:00, GEN-01 at 09:00/17:30, etc.)
    -- =======================================================================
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

            -- 1. Overall Report for HR/Admin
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
                'report_scope', 'OVERALL',
                'mode', 'AUTOMATED_SCHEDULE',
                'date', to_char(v_today, 'YYYY-MM-DD')
              ),
        timeout_milliseconds := 60000
            );
            v_dispatched := v_dispatched + 1;

            -- 2. Department-Scoped Reports
            FOR v_dept_group IN
              SELECT
                m.permitted_departments,
                (
                  SELECT jsonb_agg(d.name ORDER BY d.name)
                  FROM public.departments d
                  WHERE d.id = ANY(m.permitted_departments)
                ) AS dept_names,
                jsonb_agg(m.email ORDER BY m.email) AS group_emails
              FROM public.mis_report_recipients m
              WHERE m.organization_id = v_sched.organization_id
                AND m.is_active = true
                AND m.is_verified = true
                AND (m.verified_at IS NULL OR m.verified_at <= now())
                AND m.workforce_scope = 'DEPARTMENT'
                AND m.email IS NOT NULL
                AND COALESCE(array_length(m.permitted_departments, 1), 0) > 0
                AND ('EMAIL' = ANY(m.delivery_channels))
              GROUP BY m.permitted_departments
            LOOP
              PERFORM net.http_post(
                url := 'https://ysiajemrqakfngasehhi.supabase.co/functions/v1/attendance-report-dispatcher',
                headers := jsonb_build_object('Content-Type', 'application/json'),
                body := jsonb_build_object(
                  'organization_id', v_sched.organization_id,
                  'slot', 'MORNING',
                  'shift_code', v_shift_code,
                  'shift_name', v_shift_name,
                  'shift_phase', 'CHECK_IN',
                  'departments', v_dept_group.dept_names,
                  'recipients', v_dept_group.group_emails,
                  'report_scope', 'DEPARTMENT',
                  'mode', 'AUTOMATED_SCHEDULE',
                  'date', to_char(v_today, 'YYYY-MM-DD')
                ),
        timeout_milliseconds := 60000
              );
              v_dispatched := v_dispatched + 1;
            END LOOP;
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

            -- 1. Overall Report for HR/Admin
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
                'report_scope', 'OVERALL',
                'mode', 'AUTOMATED_SCHEDULE',
                'date', to_char(v_today, 'YYYY-MM-DD')
              ),
        timeout_milliseconds := 60000
            );
            v_dispatched := v_dispatched + 1;

            -- 2. Department-Scoped Reports
            FOR v_dept_group IN
              SELECT
                m.permitted_departments,
                (
                  SELECT jsonb_agg(d.name ORDER BY d.name)
                  FROM public.departments d
                  WHERE d.id = ANY(m.permitted_departments)
                ) AS dept_names,
                jsonb_agg(m.email ORDER BY m.email) AS group_emails
              FROM public.mis_report_recipients m
              WHERE m.organization_id = v_sched.organization_id
                AND m.is_active = true
                AND m.is_verified = true
                AND (m.verified_at IS NULL OR m.verified_at <= now())
                AND m.workforce_scope = 'DEPARTMENT'
                AND m.email IS NOT NULL
                AND COALESCE(array_length(m.permitted_departments, 1), 0) > 0
                AND ('EMAIL' = ANY(m.delivery_channels))
              GROUP BY m.permitted_departments
            LOOP
              PERFORM net.http_post(
                url := 'https://ysiajemrqakfngasehhi.supabase.co/functions/v1/attendance-report-dispatcher',
                headers := jsonb_build_object('Content-Type', 'application/json'),
                body := jsonb_build_object(
                  'organization_id', v_sched.organization_id,
                  'slot', 'EVENING',
                  'shift_code', v_shift_code,
                  'shift_name', v_shift_name,
                  'shift_phase', 'CHECK_OUT',
                  'departments', v_dept_group.dept_names,
                  'recipients', v_dept_group.group_emails,
                  'report_scope', 'DEPARTMENT',
                  'mode', 'AUTOMATED_SCHEDULE',
                  'date', to_char(v_today, 'YYYY-MM-DD')
                ),
        timeout_milliseconds := 60000
              );
              v_dispatched := v_dispatched + 1;
            END LOOP;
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
$function$
;

CREATE OR REPLACE FUNCTION public.fn_dispatch_scheduled_attendance_report(p_slot text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_slot TEXT;
    v_sched RECORD;
    v_today DATE;
    v_dispatched_count INT := 0;
    v_skipped_count INT := 0;
BEGIN
    v_today := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    v_slot := COALESCE(
        p_slot, 
        CASE WHEN EXTRACT(HOUR FROM (now() AT TIME ZONE 'Asia/Kolkata')) < 14 THEN 'MORNING' ELSE 'EVENING' END
    );

    -- Loop through ALL active tenant schedules (SaaS Multi-Tenant)
    FOR v_sched IN 
        SELECT * 
        FROM public.attendance_report_schedules 
        WHERE enabled = true 
    LOOP
        -- Check if morning / evening slot is enabled for this specific tenant
        IF v_slot = 'MORNING' AND NOT COALESCE(v_sched.morning_enabled, true) THEN
            v_skipped_count := v_skipped_count + 1;
            CONTINUE;
        END IF;

        IF v_slot = 'EVENING' AND NOT COALESCE(v_sched.evening_enabled, true) THEN
            v_skipped_count := v_skipped_count + 1;
            CONTINUE;
        END IF;

        -- Deduplication Guard: Do not re-dispatch if this tenant's slot already succeeded today
        IF v_slot = 'MORNING' 
           AND v_sched.last_morning_run_at IS NOT NULL 
           AND (v_sched.last_morning_run_at AT TIME ZONE 'Asia/Kolkata')::date = v_today 
           AND v_sched.last_morning_status = 'SUCCESS' THEN
            v_skipped_count := v_skipped_count + 1;
            CONTINUE;
        END IF;

        IF v_slot = 'EVENING' 
           AND v_sched.last_evening_run_at IS NOT NULL 
           AND (v_sched.last_evening_run_at AT TIME ZONE 'Asia/Kolkata')::date = v_today 
           AND v_sched.last_evening_status = 'SUCCESS' THEN
            v_skipped_count := v_skipped_count + 1;
            CONTINUE;
        END IF;

        -- Invoke Edge Function with tenant-scoped payload via pg_net
        IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
            PERFORM net.http_post(
                url := 'https://ysiajemrqakfngasehhi.supabase.co/functions/v1/attendance-report-dispatcher',
                headers := jsonb_build_object(
                    'Content-Type', 'application/json'
                ),
                body := jsonb_build_object(
                    'organization_id', v_sched.organization_id,
                    'slot', v_slot,
                    'mode', 'AUTOMATED_SCHEDULE',
                    'date', to_char(v_today, 'YYYY-MM-DD')
                ),
        timeout_milliseconds := 60000
            );
            v_dispatched_count := v_dispatched_count + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true, 
        'slot', v_slot, 
        'date', to_char(v_today, 'YYYY-MM-DD'),
        'tenants_dispatched', v_dispatched_count,
        'tenants_skipped', v_skipped_count
    );
END;
$function$
;
