-- ============================================================================
-- Migration 195: Add Shali (WhatsApp 919840622800) as Electra EV MIS Recipient
-- ============================================================================

DO $$
DECLARE
  v_org_id UUID := 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
  v_rec_id UUID;
BEGIN
  SELECT id INTO v_rec_id
  FROM public.mis_report_recipients
  WHERE organization_id = v_org_id
    AND phone IN ('9840622800', '919840622800')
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
      'Shali',
      'HR / Management Representative',
      'EXECUTIVE',
      NULL,
      '919840622800',
      ARRAY['WHATSAPP']::text[],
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
      name = 'Shali',
      phone = '919840622800',
      delivery_channels = ARRAY['WHATSAPP']::text[],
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

  UPDATE public.attendance_report_schedules
  SET
    whatsapp_recipients = (
      SELECT COALESCE(jsonb_agg(DISTINCT p), '[]'::jsonb)
      FROM (
        SELECT jsonb_array_elements_text(COALESCE(whatsapp_recipients, '[]'::jsonb)) AS p
        UNION
        SELECT '919840622800'::text AS p
      ) sub
      WHERE p IS NOT NULL AND trim(p) <> ''
    ),
    updated_at = now()
  WHERE organization_id = v_org_id;
END $$;
