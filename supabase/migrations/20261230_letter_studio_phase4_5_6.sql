-- Migration: HR Letter Studio — Phases 4, 5 & 6
-- Adds Approval Flows & Configurable Salary Structures (strict organization_id RLS).

CREATE TABLE IF NOT EXISTS public.letter_approval_flows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  letter_type TEXT NOT NULL CHECK (
    letter_type IN (
      'OFFER','APPOINTMENT','INCENTIVE','INCREMENT','PROMOTION','EXPERIENCE','RELIEVING','WARNING','CUSTOM'
    )
  ),
  approval_enabled BOOLEAN NOT NULL DEFAULT true,
  steps JSONB NOT NULL DEFAULT '[{"order":1,"role":"HR Head"}]'::jsonb,
  disabled_reason TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, letter_type)
);

ALTER TABLE public.letter_approval_flows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "laf_select_org" ON public.letter_approval_flows;
CREATE POLICY "laf_select_org"
  ON public.letter_approval_flows FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "laf_upsert_org" ON public.letter_approval_flows;
CREATE POLICY "laf_upsert_org"
  ON public.letter_approval_flows FOR ALL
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

CREATE TABLE IF NOT EXISTS public.letter_salary_structures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Standard CTC Structure',
  components JSONB NOT NULL DEFAULT '[
    {"key":"basic","name":"Basic Salary","calc":"PERCENT_OF_CTC","value":50},
    {"key":"hra","name":"House Rent Allowance","calc":"PERCENT_OF_BASIC","value":40},
    {"key":"pf","name":"Employer PF Contribution","calc":"PERCENT_OF_BASIC","value":12,"monthly_cap":1800},
    {"key":"special","name":"Special Allowance","calc":"BALANCE","value":0}
  ]'::jsonb,
  is_default BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

ALTER TABLE public.letter_salary_structures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lss_select_org" ON public.letter_salary_structures;
CREATE POLICY "lss_select_org"
  ON public.letter_salary_structures FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "lss_upsert_org" ON public.letter_salary_structures;
CREATE POLICY "lss_upsert_org"
  ON public.letter_salary_structures FOR ALL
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
