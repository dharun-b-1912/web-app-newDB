-- ============================================================================
-- Migration: Fix Mobile Punch Latency, Double-Recalculation & Slow-Network Idempotency
-- ============================================================================
-- 1. Eliminates double fn_recalculate_daily_attendance() execution during
--    fn_record_attendance_punch() by guarding trg_fn_on_punch_recorded().
-- 2. Adds 120-second idempotency on Check-In and Check-Out so slow mobile
--    network retries (e.g. 0.3 KB/s) succeed cleanly without duplicate errors.
-- 3. Adds covering indexes on attendance_punches, attendance_daily, employees,
--    and user_profiles to keep mobile queries fast without rebuilding the app.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_attendance_punches_emp_date_time
  ON public.attendance_punches (employee_id, attendance_date, punch_time DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_daily_emp_date
  ON public.attendance_daily (employee_id, attendance_date DESC);

CREATE INDEX IF NOT EXISTS idx_employees_user_id
  ON public.employees (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles_auth_user_id
  ON public.user_profiles (auth_user_id)
  WHERE auth_user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.trg_fn_on_punch_recorded()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_session_date DATE;
    v_cal_date DATE;
BEGIN
    IF current_setting('app.skip_punch_trigger', true) = 'true' THEN
        RETURN NEW;
    END IF;

    v_session_date := COALESCE(
        NEW.attendance_date,
        public.fn_determine_attendance_session_date(NEW.employee_id, NEW.punch_time, NEW.punch_type)
    );
    v_cal_date := (NEW.punch_time AT TIME ZONE 'Asia/Kolkata')::DATE;

    PERFORM public.fn_recalculate_daily_attendance(NEW.employee_id, v_session_date);

    IF v_cal_date != v_session_date THEN
        IF EXISTS (SELECT 1 FROM public.attendance_daily WHERE employee_id = NEW.employee_id AND attendance_date = v_cal_date) THEN
            PERFORM public.fn_recalculate_daily_attendance(NEW.employee_id, v_cal_date);
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_record_attendance_punch(
  p_latitude numeric,
  p_longitude numeric,
  p_accuracy numeric DEFAULT 20.0,
  p_punch_type text DEFAULT 'IN'::text,
  p_reason text DEFAULT NULL::text,
  p_device_info jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_user_id UUID;
  v_user_profile_id UUID;
  v_emp_id UUID;
  v_org_id UUID;
  v_company_id UUID;
  v_emp_name TEXT;
  v_normalized_type TEXT;

  v_now TIMESTAMPTZ := NOW();
  v_now_ist TIMESTAMP := NOW() AT TIME ZONE 'Asia/Kolkata';
  v_today DATE := v_now_ist::DATE;
  v_yesterday DATE := (v_now_ist - INTERVAL '1 day')::DATE;
  v_ist_hour NUMERIC := EXTRACT(HOUR FROM v_now_ist) + (EXTRACT(MINUTE FROM v_now_ist) / 60.0);
  v_target_date DATE := v_today;

  v_shift RECORD;
  v_shift_id UUID := NULL;
  v_shift_full_day_mins INTEGER := 480;

  v_loc RECORD;
  v_dist NUMERIC;
  v_effective_radius NUMERIC;
  v_matched_loc_id UUID := NULL;
  v_matched_loc_name TEXT := NULL;
  v_matched_dist NUMERIC := NULL;
  v_is_inside BOOLEAN := false;
  v_nearest_loc_name TEXT := NULL;
  v_nearest_dist NUMERIC := 999999999;

  v_daily RECORD;
  v_daily_yesterday RECORD;
  v_recent_checkout RECORD;
  v_active_break RECORD;
  v_resolve_break BOOLEAN := COALESCE((p_device_info->>'resolve_active_break')::boolean, false);
  v_break_dur INTEGER := 0;

  v_net_minutes INTEGER := 0;
  v_overtime_minutes INTEGER := 0;
  v_overtime_eligible BOOLEAN := true;
  v_unauthorized_checkout BOOLEAN := false;
  v_saved_punch_id UUID;
  v_saved_daily_id UUID;
  v_recalc JSONB;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  SELECT up.id, e.id, e.organization_id, e.company_id, e.display_name
  INTO v_user_profile_id, v_emp_id, v_org_id, v_company_id, v_emp_name
  FROM public.user_profiles up
  JOIN public.employees e ON (
    e.id = up.employee_id
    OR e.user_id = up.id
    OR e.user_id = up.auth_user_id
    OR lower(e.work_email) = lower(up.email)
  )
  WHERE up.auth_user_id = v_user_id
  LIMIT 1;

  IF v_emp_id IS NULL THEN
    RAISE EXCEPTION 'Employee profile not linked to current authenticated identity.';
  END IF;

  v_normalized_type := UPPER(TRIM(p_punch_type));
  IF v_normalized_type NOT IN ('IN', 'CHECK_IN', 'OUT', 'CHECK_OUT') THEN
    RAISE EXCEPTION 'Invalid punch type. Allowed types: IN, OUT, CHECK_IN, CHECK_OUT.';
  END IF;

  SELECT s.* INTO v_shift
  FROM public.employee_shift_assignments esa
  JOIN public.shifts s ON s.id = esa.shift_id
  WHERE esa.employee_id = v_emp_id
    AND esa.valid_from <= v_today
    AND (esa.valid_to IS NULL OR esa.valid_to >= v_today)
  ORDER BY esa.valid_from DESC
  LIMIT 1;

  IF v_shift.id IS NOT NULL THEN
    v_shift_id := v_shift.id;
  ELSE
    IF v_ist_hour >= 18.0 THEN
      SELECT * INTO v_shift FROM public.shifts WHERE organization_id = v_org_id AND is_overnight = true AND is_active = true LIMIT 1;
    END IF;
    IF v_shift.id IS NULL THEN
      SELECT * INTO v_shift FROM public.shifts WHERE organization_id = v_org_id AND is_active = true ORDER BY created_at ASC LIMIT 1;
    END IF;
    v_shift_id := v_shift.id;
  END IF;

  v_shift_full_day_mins := COALESCE((v_shift.min_full_day_hours * 60)::INTEGER, 480);

  IF p_latitude IS NOT NULL AND p_longitude IS NOT NULL THEN
    FOR v_loc IN (
      SELECT l.id, l.name, l.latitude, l.longitude, l.geofence_radius_meters
      FROM public.fn_get_my_assigned_work_locations() l
      WHERE l.latitude IS NOT NULL AND l.longitude IS NOT NULL
    ) LOOP
      v_dist := public.fn_calculate_haversine_distance(p_latitude, p_longitude, v_loc.latitude, v_loc.longitude);
      v_effective_radius := v_loc.geofence_radius_meters;
      IF v_dist < v_nearest_dist THEN
        v_nearest_dist := v_dist;
        v_nearest_loc_name := v_loc.name;
      END IF;
      IF v_dist <= v_effective_radius THEN
        v_is_inside := true;
        v_matched_loc_id := v_loc.id;
        v_matched_loc_name := v_loc.name;
        v_matched_dist := v_dist;
        EXIT;
      END IF;
    END LOOP;
  ELSE
    v_is_inside := true;
  END IF;

  -- Prevent duplicate fn_recalculate_daily_attendance inside trg_fn_on_punch_recorded
  PERFORM set_config('app.skip_punch_trigger', 'true', true);

  IF v_normalized_type IN ('IN', 'CHECK_IN') THEN
    IF p_latitude IS NOT NULL AND p_longitude IS NOT NULL AND NOT v_is_inside THEN
      IF v_nearest_loc_name IS NOT NULL THEN
        RAISE EXCEPTION 'Check-in blocked: You are outside your assigned work locations. Nearest location: % (% m away).',
          v_nearest_loc_name, ROUND(v_nearest_dist);
      ELSE
        RAISE EXCEPTION 'Check-in blocked: No active assigned work locations with valid GPS coordinates found for your profile.';
      END IF;
    END IF;

    SELECT * INTO v_daily FROM public.attendance_daily WHERE employee_id = v_emp_id AND attendance_date = v_today;
    IF v_daily.first_check_in IS NOT NULL AND v_daily.last_check_out IS NULL THEN
      -- Slow-network retry / double-tap idempotency within 120s
      IF EXTRACT(EPOCH FROM (v_now - v_daily.first_check_in)) < 120 THEN
        RETURN jsonb_build_object(
          'success', true,
          'idempotent_retry', true,
          'daily_id', v_daily.id,
          'punch_type', 'IN',
          'attendance_date', v_today,
          'location_authorized', v_is_inside,
          'location_name', COALESCE(v_matched_loc_name, v_daily.check_in_location_name),
          'check_in_time', v_daily.first_check_in,
          'message', format('Checked in at %s.', to_char(v_daily.first_check_in AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM'))
        );
      END IF;
      RAISE EXCEPTION 'You are already checked in for today (% at %).',
        v_today, to_char(v_daily.first_check_in AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM');
    END IF;

    IF v_ist_hour < 12.0 THEN
      SELECT * INTO v_daily_yesterday FROM public.attendance_daily WHERE employee_id = v_emp_id AND attendance_date = v_yesterday;
      IF v_daily_yesterday.first_check_in IS NOT NULL AND v_daily_yesterday.last_check_out IS NULL THEN
        IF EXTRACT(HOUR FROM (v_daily_yesterday.first_check_in AT TIME ZONE 'Asia/Kolkata')) >= 17
           AND EXTRACT(EPOCH FROM (v_now - v_daily_yesterday.first_check_in)) < (16 * 3600) THEN
          RAISE EXCEPTION 'You have an active night shift from yesterday (started at %). Please check out first.',
            to_char(v_daily_yesterday.first_check_in AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM');
        ELSE
          UPDATE public.attendance_daily
          SET current_work_state = 'CHECKED_OUT', updated_at = v_now
          WHERE id = v_daily_yesterday.id AND current_work_state = 'WORKING';
        END IF;
      END IF;
    END IF;

    INSERT INTO public.attendance_punches (
      organization_id, employee_id, punch_time, punch_type, verification_mode,
      latitude, longitude, accuracy_meters, work_location_id, distance_meters,
      location_authorized, unauthorized_checkout, unauthorized_checkout_reason,
      punch_source, attendance_date, is_processed
    ) VALUES (
      v_org_id, v_emp_id, v_now, 'IN', 'GPS',
      p_latitude, p_longitude, COALESCE(p_accuracy, 20.0), v_matched_loc_id, v_matched_dist,
      v_is_inside, false, NULL, 'MOBILE_GPS', v_today, true
    ) RETURNING id INTO v_saved_punch_id;

    INSERT INTO public.attendance_daily (
      organization_id, employee_id, shift_id, attendance_date,
      first_check_in, last_check_out, status, payable_status,
      total_work_minutes, break_minutes, overtime_minutes, overtime_eligible,
      unauthorized_checkout, check_in_work_location_id, check_in_location_name,
      current_work_state, is_regularized, created_at, updated_at
    ) VALUES (
      v_org_id, v_emp_id, v_shift_id, v_today,
      v_now, NULL, 'PRESENT'::public.attendance_status_enum, 1.0,
      0, 0, 0, true, false, v_matched_loc_id, COALESCE(v_matched_loc_name, 'Mobile GPS Location'),
      'WORKING', false, v_now, v_now
    )
    ON CONFLICT (employee_id, attendance_date)
    DO UPDATE SET
      shift_id = COALESCE(public.attendance_daily.shift_id, EXCLUDED.shift_id),
      first_check_in = LEAST(public.attendance_daily.first_check_in, EXCLUDED.first_check_in),
      status = 'PRESENT'::public.attendance_status_enum,
      current_work_state = 'WORKING',
      check_in_work_location_id = COALESCE(public.attendance_daily.check_in_work_location_id, EXCLUDED.check_in_work_location_id),
      check_in_location_name = COALESCE(public.attendance_daily.check_in_location_name, EXCLUDED.check_in_location_name),
      updated_at = v_now
    RETURNING id INTO v_saved_daily_id;

    PERFORM public.fn_recalculate_daily_attendance(v_emp_id, v_today);

    RETURN jsonb_build_object(
      'success', true,
      'punch_id', v_saved_punch_id,
      'daily_id', v_saved_daily_id,
      'punch_type', 'IN',
      'attendance_date', v_today,
      'location_authorized', v_is_inside,
      'location_name', v_matched_loc_name,
      'check_in_time', v_now,
      'message', format('Checked in successfully at %s.', to_char(v_now_ist, 'HH12:MI AM'))
    );

  ELSE
    SELECT * INTO v_daily
    FROM public.attendance_daily
    WHERE employee_id = v_emp_id AND attendance_date = v_today AND first_check_in IS NOT NULL AND last_check_out IS NULL
    FOR UPDATE;

    IF v_daily.id IS NULL AND v_ist_hour < 14.0 THEN
      SELECT * INTO v_daily
      FROM public.attendance_daily
      WHERE employee_id = v_emp_id
        AND attendance_date = v_yesterday
        AND first_check_in IS NOT NULL
        AND last_check_out IS NULL
        AND EXTRACT(HOUR FROM (first_check_in AT TIME ZONE 'Asia/Kolkata')) >= 17
        AND EXTRACT(EPOCH FROM (v_now - first_check_in)) < (18 * 3600)
      FOR UPDATE;
      IF v_daily.id IS NOT NULL THEN
        v_target_date := v_yesterday;
      ELSE
        v_target_date := v_today;
      END IF;
    ELSE
      v_target_date := v_today;
    END IF;

    IF v_daily.id IS NULL THEN
      -- Slow-network retry / double-tap idempotency within 120s
      SELECT * INTO v_recent_checkout
      FROM public.attendance_daily
      WHERE employee_id = v_emp_id
        AND attendance_date IN (v_today, v_yesterday)
        AND last_check_out IS NOT NULL
        AND EXTRACT(EPOCH FROM (v_now - last_check_out)) < 120
      ORDER BY attendance_date DESC
      LIMIT 1;

      IF v_recent_checkout.id IS NOT NULL THEN
        v_net_minutes := COALESCE(v_recent_checkout.net_payable_minutes, v_recent_checkout.total_work_minutes, 0);
        RETURN jsonb_build_object(
          'success', true,
          'idempotent_retry', true,
          'daily_id', v_recent_checkout.id,
          'punch_type', 'OUT',
          'attendance_date', v_recent_checkout.attendance_date,
          'check_out_time', v_recent_checkout.last_check_out,
          'total_work_minutes', v_net_minutes,
          'hours_worked', v_net_minutes / 60,
          'minutes_worked', v_net_minutes % 60,
          'overtime_minutes', COALESCE(v_recent_checkout.overtime_minutes, 0),
          'message', format('Checked out at %s.', to_char(v_recent_checkout.last_check_out AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM'))
        );
      END IF;

      RAISE EXCEPTION 'No active check-in found for today or yesterday night shift. Please check in first.';
    END IF;

    -- Active Break Guard
    SELECT * INTO v_active_break
    FROM public.attendance_break_events
    WHERE attendance_daily_id = v_daily.id
      AND status = 'ACTIVE'
    ORDER BY started_at DESC
    LIMIT 1
    FOR UPDATE;

    IF v_active_break.id IS NOT NULL THEN
      IF NOT v_resolve_break THEN
        RAISE EXCEPTION 'ACTIVE_BREAK_EXISTS: You are currently on a % break. Please end your break before checking out.',
          v_active_break.break_category;
      END IF;

      v_break_dur := GREATEST(1, ROUND(EXTRACT(EPOCH FROM (v_now - v_active_break.started_at)) / 60.0)::INTEGER);
      UPDATE public.attendance_break_events
      SET
        ended_at = v_now,
        duration_minutes = v_break_dur,
        paid_minutes = CASE WHEN is_paid THEN v_break_dur ELSE 0 END,
        unpaid_minutes = CASE WHEN is_paid THEN 0 ELSE v_break_dur END,
        status = 'COMPLETED',
        end_source = 'mobile',
        notes = COALESCE(notes || ' | Auto-ended on check-out', 'Auto-ended on check-out'),
        updated_at = v_now
      WHERE id = v_active_break.id;
    END IF;

    IF p_latitude IS NOT NULL AND p_longitude IS NOT NULL AND NOT v_is_inside THEN
      v_unauthorized_checkout := true;
      v_overtime_eligible := false;
      IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
        RAISE EXCEPTION 'Check-out reason is required when checking out outside your assigned work locations.';
      END IF;
    ELSE
      v_unauthorized_checkout := false;
      v_overtime_eligible := true;
    END IF;

    INSERT INTO public.attendance_punches (
      organization_id, employee_id, punch_time, punch_type, verification_mode,
      latitude, longitude, accuracy_meters, work_location_id, distance_meters,
      location_authorized, unauthorized_checkout, unauthorized_checkout_reason,
      punch_source, attendance_date, is_processed
    ) VALUES (
      v_org_id, v_emp_id, v_now, 'OUT', 'GPS',
      p_latitude, p_longitude, COALESCE(p_accuracy, 20.0), v_matched_loc_id,
      CASE WHEN v_is_inside THEN v_matched_dist ELSE v_nearest_dist END,
      v_is_inside, v_unauthorized_checkout,
      CASE WHEN v_unauthorized_checkout THEN TRIM(p_reason) ELSE NULL END,
      'MOBILE_GPS', v_target_date, true
    ) RETURNING id INTO v_saved_punch_id;

    UPDATE public.attendance_daily
    SET
      last_check_out = v_now,
      overtime_eligible = v_overtime_eligible,
      unauthorized_checkout = v_unauthorized_checkout,
      unauthorized_checkout_reason = CASE WHEN v_unauthorized_checkout THEN TRIM(p_reason) ELSE NULL END,
      check_out_work_location_id = v_matched_loc_id,
      check_out_location_name = CASE WHEN v_is_inside THEN COALESCE(v_matched_loc_name, 'Mobile GPS Location') ELSE 'Off-Site / External Location' END,
      current_work_state = 'CHECKED_OUT',
      updated_at = v_now
    WHERE id = v_daily.id
    RETURNING id INTO v_saved_daily_id;

    v_recalc := public.fn_recalculate_daily_attendance(v_emp_id, v_target_date);
    v_net_minutes := COALESCE((v_recalc->>'net_payable_minutes')::INTEGER, 0);
    v_overtime_minutes := COALESCE((v_recalc->>'overtime_minutes')::INTEGER, 0);

    RETURN jsonb_build_object(
      'success', true,
      'punch_id', v_saved_punch_id,
      'daily_id', v_saved_daily_id,
      'punch_type', 'OUT',
      'attendance_date', v_target_date,
      'is_night_shift', (v_target_date = v_yesterday),
      'check_out_time', v_now,
      'resolved_active_break', (v_active_break.id IS NOT NULL),
      'total_work_minutes', v_net_minutes,
      'hours_worked', v_net_minutes / 60,
      'minutes_worked', v_net_minutes % 60,
      'overtime_minutes', v_overtime_minutes,
      'message', format('Checked out successfully. Net payable duration: %s hrs %s mins.', v_net_minutes / 60, v_net_minutes % 60)
    );
  END IF;
END;
$$;
