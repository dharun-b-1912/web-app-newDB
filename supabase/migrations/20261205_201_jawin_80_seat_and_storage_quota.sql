-- Add storage quota & seat-lock tracking columns to organizations
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS storage_quota_gb NUMERIC(10,2) NOT NULL DEFAULT 50.00,
  ADD COLUMN IF NOT EXISTS seat_limit_locked BOOLEAN NOT NULL DEFAULT false;

-- Lock Jawin Technocrafts to 80 employees and 40 GB (0.5 GB / seat) document storage quota
UPDATE public.organizations
SET
  seat_limit = 80,
  seat_limit_locked = true,
  storage_quota_gb = 40.00,
  updated_at = now()
WHERE id = 'c2946ee3-a16b-4691-8192-4f5a56ca5005';
