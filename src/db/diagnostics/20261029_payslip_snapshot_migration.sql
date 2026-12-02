-- Run ONCE on existing Supabase project before deploying new payroll code.
-- Additive only: no modification of existing payroll, employee, attendance or utilities rows.
BEGIN;
CREATE TABLE IF NOT EXISTS public.payroll_snapshots (
  payroll_id BIGINT PRIMARY KEY REFERENCES public.payroll(id) ON DELETE RESTRICT,
  payload JSONB NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.payroll_snapshots ENABLE ROW LEVEL SECURITY;
COMMIT;
-- IMPORTANT: pre-existing PAID payslips have no historical snapshot; they
-- remain available with an explicit legacy notice, not fabricated locked detail.
SELECT to_regclass('public.payroll_snapshots') AS snapshot_table;
