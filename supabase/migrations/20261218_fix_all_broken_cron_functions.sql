-- Fix all 4 schema-drifted pg_cron functions so every scheduled job executes cleanly

CREATE OR REPLACE FUNCTION public.fn_batch_settle_daily_attendance(
    p_date date DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata'::text))::date
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_emp RECORD;
    v_active_count INTEGER := 0;
    v_settled_count INTEGER := 0;
    v_absent_count INTEGER := 0;
    v_holiday_count INTEGER := 0;
    v_leave_count INTEGER := 0;
    v_present_recalc INTEGER := 0;

    v_day_of_week INTEGER;
    v_is_holiday BOOLEAN;
    v_has_approved_leave BOOLEAN;
    v_leave_is_unpaid BOOLEAN;
    v_punch_count INTEGER;
BEGIN
    v_day_of_week := EXTRACT(DOW FROM p_date);

    FOR v_emp IN
        SELECT e.id, e.organization_id, e.branch_id, e.employment_status
        FROM public.employees e
        WHERE e.employment_status IN ('Active', 'Confirmed', 'Probation', 'ACTIVE', 'CONFIRMED', 'PROBATION')
    LOOP
        v_active_count := v_active_count + 1;

        IF EXISTS (
            SELECT 1 FROM public.attendance_daily
            WHERE employee_id = v_emp.id AND attendance_date = p_date
        ) THEN
            SELECT COUNT(*) INTO v_punch_count
            FROM public.attendance_punches
            WHERE employee_id = v_emp.id
              AND (punch_time AT TIME ZONE 'Asia/Kolkata')::DATE = p_date;

            IF v_punch_count > 0 THEN
                PERFORM public.fn_recalculate_daily_attendance(v_emp.id, p_date);
                v_present_recalc := v_present_recalc + 1;
            END IF;
            CONTINUE;
        END IF;

        SELECT COUNT(*) INTO v_punch_count
        FROM public.attendance_punches
        WHERE employee_id = v_emp.id
          AND (punch_time AT TIME ZONE 'Asia/Kolkata')::DATE = p_date;

        IF v_punch_count > 0 THEN
            PERFORM public.fn_recalculate_daily_attendance(v_emp.id, p_date);
            v_present_recalc := v_present_recalc + 1;
            v_settled_count := v_settled_count + 1;
            CONTINUE;
        END IF;

        v_has_approved_leave := false;
        v_leave_is_unpaid := false;

        SELECT
            true,
            COALESCE(lt.is_paid = false, false)
        INTO
            v_has_approved_leave,
            v_leave_is_unpaid
        FROM public.leave_requests lr
        LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
        WHERE lr.employee_id = v_emp.id
          AND lr.status IN ('APPROVED', 'Approved')
          AND p_date BETWEEN lr.start_date AND lr.end_date
        LIMIT 1;

        IF v_has_approved_leave THEN
            INSERT INTO public.attendance_daily (
                organization_id, employee_id, attendance_date,
                status, payable_status, is_regularized,
                total_work_minutes, break_minutes, late_entry_minutes, early_exit_minutes, overtime_minutes
            ) VALUES (
                v_emp.organization_id, v_emp.id, p_date,
                'ON_LEAVE', CASE WHEN v_leave_is_unpaid THEN 0.00 ELSE 1.00 END, false,
                0, 0, 0, 0, 0
            ) ON CONFLICT (employee_id, attendance_date) DO NOTHING;

            v_leave_count := v_leave_count + 1;
            v_settled_count := v_settled_count + 1;
            CONTINUE;
        END IF;

        v_is_holiday := (v_day_of_week = 0);

        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'holiday_calendar'
        ) THEN
            IF EXISTS (
                SELECT 1 FROM public.holiday_calendar
                WHERE organization_id = v_emp.organization_id
                  AND holiday_date = p_date
            ) THEN
                v_is_holiday := true;
            END IF;
        END IF;

        IF v_is_holiday THEN
            INSERT INTO public.attendance_daily (
                organization_id, employee_id, attendance_date,
                status, payable_status, is_regularized,
                total_work_minutes, break_minutes, late_entry_minutes, early_exit_minutes, overtime_minutes
            ) VALUES (
                v_emp.organization_id, v_emp.id, p_date,
                CASE WHEN v_day_of_week = 0 THEN 'WEEK_OFF' ELSE 'HOLIDAY' END, 1.00, false,
                0, 0, 0, 0, 0
            ) ON CONFLICT (employee_id, attendance_date) DO NOTHING;

            v_holiday_count := v_holiday_count + 1;
            v_settled_count := v_settled_count + 1;
        ELSE
            INSERT INTO public.attendance_daily (
                organization_id, employee_id, attendance_date,
                status, payable_status, is_regularized,
                total_work_minutes, break_minutes, late_entry_minutes, early_exit_minutes, overtime_minutes
            ) VALUES (
                v_emp.organization_id, v_emp.id, p_date,
                'ABSENT', 0.00, false,
                0, 0, 0, 0, 0
            ) ON CONFLICT (employee_id, attendance_date) DO NOTHING;

            v_absent_count := v_absent_count + 1;
            v_settled_count := v_settled_count + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'date', p_date,
        'active_employees_checked', v_active_count,
        'settled_records_created', v_settled_count,
        'recalculated_present', v_present_recalc,
        'marked_absent_lop', v_absent_count,
        'marked_leave', v_leave_count,
        'marked_holiday_weekoff', v_holiday_count,
        'executed_at', now()
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_check_biometric_device_heartbeats()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_stale_count INTEGER := 0;
    v_online_count INTEGER := 0;
BEGIN
    SELECT
        COUNT(*) FILTER (WHERE is_active = true AND (last_heartbeat_at IS NULL OR last_heartbeat_at < now() - INTERVAL '15 minutes')),
        COUNT(*) FILTER (WHERE is_active = true AND last_heartbeat_at >= now() - INTERVAL '15 minutes')
    INTO v_stale_count, v_online_count
    FROM public.biometric_devices;

    RETURN jsonb_build_object(
        'success', true,
        'online_devices', COALESCE(v_online_count, 0),
        'stale_devices_over_15m', COALESCE(v_stale_count, 0),
        'evaluated_at', now()
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_cleanup_expired_sessions()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_cleaned_sessions INTEGER := 0;
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'platform_sessions'
    ) THEN
        UPDATE public.platform_sessions
        SET
            session_status = 'EXPIRED',
            revoked_at = now(),
            revocation_reason = 'EXPIRED_BY_CLEANUP_CRON',
            updated_at = now()
        WHERE session_status = 'ACTIVE'
          AND expires_at < now();

        GET DIAGNOSTICS v_cleaned_sessions = ROW_COUNT;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'sessions_deactivated', v_cleaned_sessions,
        'cleaned_at', now()
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_process_monthly_leave_accruals()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_accrued_count INTEGER := 0;
    v_emp RECORD;
    v_type RECORD;
    v_current_year INTEGER;
    v_monthly_credit NUMERIC(4, 2) := 1.50;
BEGIN
    v_current_year := EXTRACT(YEAR FROM now())::INTEGER;

    FOR v_emp IN
        SELECT e.id, e.organization_id
        FROM public.employees e
        WHERE e.employment_status IN ('Active', 'Confirmed', 'Probation', 'ACTIVE', 'CONFIRMED', 'PROBATION')
    LOOP
        FOR v_type IN
            SELECT id, code, name, is_paid
            FROM public.leave_types
            WHERE organization_id = v_emp.organization_id
              AND is_active = true
              AND code IN ('CL', 'EL', 'PL', 'SL', 'CASUAL_LEAVE', 'EARNED_LEAVE', 'SICK_LEAVE')
        LOOP
            IF EXISTS (
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = 'public' AND table_name = 'employee_leave_balances'
            ) THEN
                INSERT INTO public.employee_leave_balances (
                    organization_id, employee_id, leave_type_id, year,
                    opening_balance, accrued_balance, used_balance, closing_balance, updated_at
                ) VALUES (
                    v_emp.organization_id, v_emp.id, v_type.id, v_current_year,
                    0, v_monthly_credit, 0, v_monthly_credit, now()
                )
                ON CONFLICT (employee_id, leave_type_id, year) DO UPDATE SET
                    accrued_balance = public.employee_leave_balances.accrued_balance + v_monthly_credit,
                    closing_balance = public.employee_leave_balances.closing_balance + v_monthly_credit,
                    updated_at = now();

                v_accrued_count := v_accrued_count + 1;
            END IF;
        END LOOP;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'year', v_current_year,
        'leave_balances_credited', v_accrued_count,
        'executed_at', now()
    );
END;
$function$;
