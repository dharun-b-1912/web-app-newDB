-- Migration: HR Letter Studio — Phase 1: Enhanced Multi-Branch Letterhead Settings
-- Additive & non-destructive: preserves every existing row in letter_company_settings.

ALTER TABLE public.letter_company_settings
  ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS label TEXT NOT NULL DEFAULT 'Head Office',
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS trade_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS entity_type TEXT NOT NULL DEFAULT 'PRIVATE_LIMITED',
  ADD COLUMN IF NOT EXISTS registered_address_line1 TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS registered_address_line2 TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pin TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS corporate_address TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fax TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pan TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tan TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS show_pan BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_tan BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tagline TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS logo_position TEXT NOT NULL DEFAULT 'left',
  ADD COLUMN IF NOT EXISTS font_family TEXT NOT NULL DEFAULT 'Calibri, "Segoe UI", system-ui, sans-serif',
  ADD COLUMN IF NOT EXISTS divider_style TEXT NOT NULL DEFAULT 'solid',
  ADD COLUMN IF NOT EXISTS header_visibility JSONB NOT NULL DEFAULT '{"logo":true,"company_name":true,"tagline":true,"address":true,"phone":true,"email":true,"website":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS footer_visibility JSONB NOT NULL DEFAULT '{"registered_office":true,"cin":true,"phone":true,"email":true,"website":true,"branches":false,"confidentiality":true,"page_numbers":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS branch_addresses TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pre_printed_mode BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS top_margin_mm INTEGER NOT NULL DEFAULT 12,
  ADD COLUMN IF NOT EXISTS bottom_margin_mm INTEGER NOT NULL DEFAULT 14;

UPDATE public.letter_company_settings SET id = gen_random_uuid() WHERE id IS NULL;
ALTER TABLE public.letter_company_settings ALTER COLUMN id SET NOT NULL;

-- Switch primary key from organization_id -> id so an org can have multiple branch letterheads
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
     AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'letter_company_settings'
      AND tc.constraint_type = 'PRIMARY KEY'
      AND kcu.column_name = 'organization_id'
  ) THEN
    ALTER TABLE public.letter_company_settings DROP CONSTRAINT letter_company_settings_pkey;
    ALTER TABLE public.letter_company_settings ADD CONSTRAINT letter_company_settings_pkey PRIMARY KEY (id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_letter_company_settings_org
  ON public.letter_company_settings(organization_id, is_default DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_letter_company_settings_one_default
  ON public.letter_company_settings(organization_id)
  WHERE is_default = true;

-- Check constraints for allowed values (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_letter_logo_pos') THEN
    ALTER TABLE public.letter_company_settings
      ADD CONSTRAINT chk_letter_logo_pos CHECK (logo_position IN ('left', 'center', 'right'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_letter_divider_style') THEN
    ALTER TABLE public.letter_company_settings
      ADD CONSTRAINT chk_letter_divider_style CHECK (divider_style IN ('solid', 'double', 'dashed', 'none'));
  END IF;
END $$;

-- RLS remains strictly scoped to organization_id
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
