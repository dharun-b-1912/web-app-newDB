-- Migration: Multi-Tenant HR Letter Studio (Templates + Company Letterhead Branding)
-- Strict organization_id isolation so each company (e.g., Jawin Technocrafts)
-- manages its own letterhead, logo, signature, stamp, and all 9 standard letter templates.

CREATE TABLE IF NOT EXISTS public.letter_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  letter_type TEXT NOT NULL CHECK (
    letter_type IN (
      'OFFER',
      'APPOINTMENT',
      'INCENTIVE',
      'INCREMENT',
      'PROMOTION',
      'EXPERIENCE',
      'RELIEVING',
      'WARNING',
      'CUSTOM'
    )
  ),
  name TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body_template TEXT NOT NULL DEFAULT '',
  signatory_name TEXT NOT NULL DEFAULT 'HR Head',
  signatory_title TEXT NOT NULL DEFAULT 'Human Resources',
  footer_note TEXT NOT NULL DEFAULT '',
  reference_pdf_bucket TEXT,
  reference_pdf_path TEXT,
  reference_pdf_name TEXT,
  letterhead_bg_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_letter_templates_org
  ON public.letter_templates(organization_id, is_active, letter_type);

ALTER TABLE public.letter_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "letter_templates_select_org" ON public.letter_templates;
CREATE POLICY "letter_templates_select_org"
  ON public.letter_templates FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "letter_templates_insert_org" ON public.letter_templates;
CREATE POLICY "letter_templates_insert_org"
  ON public.letter_templates FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "letter_templates_update_org" ON public.letter_templates;
CREATE POLICY "letter_templates_update_org"
  ON public.letter_templates FOR UPDATE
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

DROP POLICY IF EXISTS "letter_templates_delete_org" ON public.letter_templates;
CREATE POLICY "letter_templates_delete_org"
  ON public.letter_templates FOR DELETE
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

-- Company Letterhead Branding Settings (1 row per organization)
CREATE TABLE IF NOT EXISTS public.letter_company_settings (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_name TEXT NOT NULL DEFAULT '',
  company_address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  cin TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  ref_prefix TEXT NOT NULL DEFAULT 'CO',
  signatory_name TEXT NOT NULL DEFAULT 'HR Head',
  signatory_designation TEXT NOT NULL DEFAULT 'HR Manager',
  footer_note TEXT NOT NULL DEFAULT 'This letter is confidential and intended only for the addressee.',
  accent TEXT NOT NULL DEFAULT '#07563D',
  logo_data_url TEXT,
  signature_data_url TEXT,
  stamp_data_url TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.letter_company_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "letter_company_settings_select_org" ON public.letter_company_settings;
CREATE POLICY "letter_company_settings_select_org"
  ON public.letter_company_settings FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "letter_company_settings_upsert_org" ON public.letter_company_settings;
CREATE POLICY "letter_company_settings_upsert_org"
  ON public.letter_company_settings FOR ALL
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

-- Seed Jawin Technocrafts letterhead defaults (idempotent)
INSERT INTO public.letter_company_settings (
  organization_id, company_name, ref_prefix, signatory_name, signatory_designation, footer_note, accent
)
VALUES (
  'c2946ee3-a16b-4691-8192-4f5a56ca5005'::uuid,
  'Jawin Technocrafts',
  'JTC',
  'S. Ranjitha',
  'HR Head',
  'This letter is confidential and intended only for the addressee.',
  '#07563D'
)
ON CONFLICT (organization_id) DO NOTHING;

-- Dedicated Private, Org-Isolated Storage Bucket for Company Logos, Signatures, Stamps & Letter PDFs
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'company-letter-assets',
  'company-letter-assets',
  false,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Strict tenant path isolation: tenants/<organization_id>/(logo|signature|stamp|templates)/...
DROP POLICY IF EXISTS "company_letter_assets_select_org" ON storage.objects;
CREATE POLICY "company_letter_assets_select_org"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'company-letter-assets'
    AND (storage.foldername(name))[1] = 'tenants'
    AND (storage.foldername(name))[2] IN (
      SELECT up.organization_id::text
      FROM public.user_profiles up
      WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "company_letter_assets_insert_org" ON storage.objects;
CREATE POLICY "company_letter_assets_insert_org"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'company-letter-assets'
    AND (storage.foldername(name))[1] = 'tenants'
    AND (storage.foldername(name))[2] IN (
      SELECT up.organization_id::text
      FROM public.user_profiles up
      WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "company_letter_assets_update_org" ON storage.objects;
CREATE POLICY "company_letter_assets_update_org"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'company-letter-assets'
    AND (storage.foldername(name))[1] = 'tenants'
    AND (storage.foldername(name))[2] IN (
      SELECT up.organization_id::text
      FROM public.user_profiles up
      WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "company_letter_assets_delete_org" ON storage.objects;
CREATE POLICY "company_letter_assets_delete_org"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'company-letter-assets'
    AND (storage.foldername(name))[1] = 'tenants'
    AND (storage.foldername(name))[2] IN (
      SELECT up.organization_id::text
      FROM public.user_profiles up
      WHERE up.auth_user_id = auth.uid()
    )
  );
