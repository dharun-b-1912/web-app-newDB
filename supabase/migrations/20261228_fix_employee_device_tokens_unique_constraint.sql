-- ============================================================================
-- Fix 42P10 on employee_device_tokens upsert from Flutter app:
-- PushNotificationService upserts with onConflict: 'auth_user_id,fcm_token',
-- which silently failed for ALL employees because no matching UNIQUE constraint existed.
-- ============================================================================

-- 1. Remove duplicate (auth_user_id, fcm_token) rows, keeping the newest updated_at row
DELETE FROM public.employee_device_tokens a
USING public.employee_device_tokens b
WHERE a.auth_user_id = b.auth_user_id
  AND a.fcm_token = b.fcm_token
  AND a.ctid < b.ctid;

-- 2. Add the UNIQUE constraint required by onConflict: 'auth_user_id,fcm_token'
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_employee_device_tokens_auth_fcm'
      AND conrelid = 'public.employee_device_tokens'::regclass
  ) THEN
    ALTER TABLE public.employee_device_tokens
      ADD CONSTRAINT uq_employee_device_tokens_auth_fcm
      UNIQUE (auth_user_id, fcm_token);
  END IF;
END $$;
