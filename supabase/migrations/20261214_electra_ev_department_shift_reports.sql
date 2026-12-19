-- supabase/migrations/20261214_electra_ev_department_shift_reports.sql
-- ============================================================================
-- Electra EV Shift-Wise & Department-Isolated Attendance Email Reporting
-- ============================================================================

DO $$
DECLARE
  v_org_id UUID := 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
  v_bpack_id UUID := '4960fafa-2f47-4893-98c7-5ae5077e797a';
  v_ebox_id UUID := 'bbaab2c0-9aed-4813-8b72-7473308f437f';
  v_bess_id UUID := '2d7e30b7-4aad-4c9a-9d91-dba1ba226824';
  v_company_id UUID;
  v_stores_id UUID;
  v_drivetrain_id UUID;
  v_rec RECORD;
BEGIN
  SELECT company_id INTO v_company_id
  FROM public.departments
  WHERE id = v_bpack_id
  LIMIT 1;

  -- Ensure Stores department exists for Electra EV
  SELECT id INTO v_stores_id
  FROM public.departments
  WHERE organization_id = v_org_id AND lower(name) = 'stores'
  LIMIT 1;

  IF v_stores_id IS NULL THEN
    INSERT INTO public.departments (organization_id, company_id, name, code)
    VALUES (v_org_id, v_company_id, 'Stores', 'STORES')
    RETURNING id INTO v_stores_id;
  END IF;

  -- Check if Drivetrain exists as a separate department (optional)
  SELECT id INTO v_drivetrain_id
  FROM public.departments
  WHERE organization_id = v_org_id AND lower(name) = 'drivetrain'
  LIMIT 1;

  FOR v_rec IN
    SELECT * FROM (VALUES
      ('Sakthivel G',    'Sakthivel.g@electraev.com',    'B-Pack Lead',             v_bpack_id, 'DEPARTMENT',   ARRAY[v_bpack_id]),
      ('Dinesh Kumar',   'Dinesh.kumar@electraev.com',   'B-Pack Lead',             v_bpack_id, 'DEPARTMENT',   ARRAY[v_bpack_id]),
      ('Gunasekaran K',  'Gunasekaran.k@electraev.com',  'B-Pack Lead',             v_bpack_id, 'DEPARTMENT',   ARRAY[v_bpack_id]),
      ('Kannan M',       'Kannan.m@electraev.com',       'E-Box / Drivetrain Lead', v_ebox_id,  'DEPARTMENT',   CASE WHEN v_drivetrain_id IS NOT NULL THEN ARRAY[v_ebox_id, v_drivetrain_id] ELSE ARRAY[v_ebox_id] END),
      ('Drivetrain',     'Drivetrain@electraev.com',     'E-Box / Drivetrain Team', v_ebox_id,  'DEPARTMENT',   CASE WHEN v_drivetrain_id IS NOT NULL THEN ARRAY[v_ebox_id, v_drivetrain_id] ELSE ARRAY[v_ebox_id] END),
      ('Srinath',        'Srinath@electraev.com',        'Stores Lead',             v_stores_id,'DEPARTMENT',   ARRAY[v_stores_id]),
      ('Lenin Rajkumar', 'Lenin.rajkumar@electraev.com', 'Stores Lead',             v_stores_id,'DEPARTMENT',   ARRAY[v_stores_id]),
      ('Utthirasamy',    'Utthirasamy@electraev.com',    'Stores Lead',             v_stores_id,'DEPARTMENT',   ARRAY[v_stores_id]),
      ('Sathish Kumar',  'Sathish.kumar@electraev.com',  'BESS Lead',               v_bess_id,  'DEPARTMENT',   ARRAY[v_bess_id]),
      ('Nirmal Kumar',   'Nirmal.kumar@electraev.com',   'BESS Lead',               v_bess_id,  'DEPARTMENT',   ARRAY[v_bess_id]),
      ('Meganathan',     'Meganathan@electraev.com',     'HR / Admin',              NULL::uuid, 'ORGANIZATION', ARRAY[]::uuid[]),
      ('Bavithra',       'Bavithra@electraev.com',       'HR / Admin',              NULL::uuid, 'ORGANIZATION', ARRAY[]::uuid[])
    ) AS t(name, email, designation, department_id, workforce_scope, permitted_departments)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.mis_report_recipients
      WHERE organization_id = v_org_id AND lower(email) = lower(v_rec.email)
    ) THEN
      UPDATE public.mis_report_recipients
      SET
        name = v_rec.name,
        designation = v_rec.designation,
        department_id = v_rec.department_id,
        role_type = CASE WHEN v_rec.workforce_scope = 'ORGANIZATION' THEN 'EXECUTIVE' ELSE 'DEPARTMENT_HEAD' END,
        workforce_scope = v_rec.workforce_scope,
        permitted_departments = v_rec.permitted_departments,
        permitted_report_types = ARRAY['MORNING_CHECKIN', 'EVENING_FINAL', 'DAILY', 'WEEKLY', 'MONTHLY'],
        delivery_channels = CASE
          WHEN lower(v_rec.email) = 'bavithra@electraev.com' THEN ARRAY['EMAIL', 'WHATSAPP']
          ELSE ARRAY['EMAIL']
        END,
        scheduled_morning = true,
        scheduled_evening = true,
        is_verified = true,
        is_active = true,
        updated_at = now()
      WHERE organization_id = v_org_id AND lower(email) = lower(v_rec.email);
    ELSE
      INSERT INTO public.mis_report_recipients (
        organization_id, name, email, phone, designation, department_id, role_type,
        workforce_scope, permitted_departments, permitted_report_types,
        delivery_channels, scheduled_morning, scheduled_evening,
        is_verified, is_active, verified_at
      ) VALUES (
        v_org_id, v_rec.name, v_rec.email, 'EMAIL:' || lower(v_rec.email), v_rec.designation, v_rec.department_id,
        CASE WHEN v_rec.workforce_scope = 'ORGANIZATION' THEN 'EXECUTIVE' ELSE 'DEPARTMENT_HEAD' END,
        v_rec.workforce_scope, v_rec.permitted_departments,
        ARRAY['MORNING_CHECKIN', 'EVENING_FINAL', 'DAILY', 'WEEKLY', 'MONTHLY'],
        ARRAY['EMAIL'], true, true, true, true, now()
      );
    END IF;
  END LOOP;
END $$;

-- Update shift dispatcher to send:
--   1. Overall Plant MIS report (to ORGANIZATION-scoped HR/Admin recipients)
--   2. Separate Department-Scoped Shift reports (to each DEPARTMENT-scoped group)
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
  v_dept_group RECORD;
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
              )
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
                )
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
              )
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
                )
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
$$;
