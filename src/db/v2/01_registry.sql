-- STAGING ONLY. Execute once in Supabase SQL Editor after backup. Existing rows remain untouched.
BEGIN;
CREATE TABLE IF NOT EXISTS public.maha_branches (
 id BIGSERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE CHECK(code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
 name TEXT NOT NULL, schema_name TEXT NOT NULL UNIQUE CHECK(schema_name ~ '^(public|maha_branch_[1-9][0-9]*)$'),
 active BOOLEAN NOT NULL DEFAULT TRUE, address TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.maha_branches(code,name,schema_name) VALUES('MHD-001','Cabang Utama','public') ON CONFLICT(code) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.maha_config_history (
 id BIGSERIAL PRIMARY KEY, actor_id BIGINT NOT NULL REFERENCES public.users(id),
 target_code TEXT NOT NULL REFERENCES public.maha_branches(code), patch JSONB NOT NULL,
 previous JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.maha_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maha_config_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maha_branches, public.maha_config_history FROM anon,authenticated;
INSERT INTO public.roles(name) VALUES('SUPERADMIN') ON CONFLICT(name) DO NOTHING;
INSERT INTO public.role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM public.roles r CROSS JOIN public.permissions p WHERE r.name='SUPERADMIN' ON CONFLICT DO NOTHING;
-- Snapshot original QRIS merchant for all invoices generated under V2.
-- Never infer MID for legacy pending invoices: reconcile them using provider evidence.
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS qris_merchant_mid TEXT;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS qris_merchant_name TEXT;
-- Force new sign-in (legacy sessions have no branch binding).
COMMIT;
