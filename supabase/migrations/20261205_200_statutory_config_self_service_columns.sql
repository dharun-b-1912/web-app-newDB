-- Add self-service statutory configuration columns so HR can manage all PF/ESI rules from the UI without code overrides
ALTER TABLE public.payroll_statutory_configs
  ADD COLUMN IF NOT EXISTS pf_apply_wage_ceiling BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS esi_apply_wage_ceiling BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pf_exclude_ot BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS esi_exclude_ot BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pf_esi_wage_base_mode TEXT NOT NULL DEFAULT 'BASIC_ONLY';

-- Persist Jawin Technocrafts' statutory rules in DB
UPDATE public.payroll_statutory_configs
SET
  pf_apply_wage_ceiling = false,
  esi_apply_wage_ceiling = false,
  pf_exclude_ot = true,
  esi_exclude_ot = true,
  pf_esi_wage_base_mode = 'MAX_BASIC_DA_OR_50_PERCENT_GROSS',
  updated_at = now()
WHERE organization_id = 'c2946ee3-a16b-4691-8192-4f5a56ca5005';
