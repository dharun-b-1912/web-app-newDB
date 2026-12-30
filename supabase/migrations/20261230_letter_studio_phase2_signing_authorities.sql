-- Migration: HR Letter Studio — Phase 2: Signing Authorities
-- Strict organization_id isolation. Private signature images live in `company-letter-assets`.

CREATE TABLE IF NOT EXISTS public.letter_signing_authorities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  user_profile_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  designation TEXT NOT NULL,
  signature_storage_path TEXT,
  consent_recorded_by TEXT,
  consent_recorded_at TIMESTAMPTZ,
  allowed_letter_types TEXT[] NOT NULL DEFAULT ARRAY[
    'OFFER','APPOINTMENT','INCENTIVE','INCREMENT','PROMOTION','EXPERIENCE','RELIEVING','WARNING','CUSTOM'
  ],
  default_for_types TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  valid_from DATE,
  valid_to DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_letter_signing_authorities_org
  ON public.letter_signing_authorities(organization_id, is_active);

ALTER TABLE public.letter_signing_authorities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lsa_select_org" ON public.letter_signing_authorities;
CREATE POLICY "lsa_select_org"
  ON public.letter_signing_authorities FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "lsa_insert_org" ON public.letter_signing_authorities;
CREATE POLICY "lsa_insert_org"
  ON public.letter_signing_authorities FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "lsa_update_org" ON public.letter_signing_authorities;
CREATE POLICY "lsa_update_org"
  ON public.letter_signing_authorities FOR UPDATE
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "lsa_delete_org" ON public.letter_signing_authorities;
CREATE POLICY "lsa_delete_org"
  ON public.letter_signing_authorities FOR DELETE
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );
