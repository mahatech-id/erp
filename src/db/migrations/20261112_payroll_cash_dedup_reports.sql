-- Run ONCE (safe to rerun) in Supabase SQL Editor BEFORE deploying the new app.
-- This creates a reporting-only payroll / Utilities mapping; no payroll, salary,
-- Utilities or cash transactions are inserted, updated, or deleted.
BEGIN;
CREATE TABLE IF NOT EXISTS public.payroll_cash_reconciliations (
  payroll_id BIGINT PRIMARY KEY REFERENCES public.payroll(id) ON DELETE RESTRICT,
  utilities_covered_amount NUMERIC(16,2) NOT NULL DEFAULT 0
    CHECK(utilities_covered_amount >= 0),
  actual_payroll_disbursement_amount NUMERIC(16,2)
    CHECK(actual_payroll_disbursement_amount >= 0),
  note TEXT NOT NULL CHECK(LENGTH(BTRIM(note)) >= 10),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.payroll_cash_reconciliations
  ADD COLUMN IF NOT EXISTS actual_payroll_disbursement_amount NUMERIC(16,2)
  CHECK(actual_payroll_disbursement_amount >= 0);
ALTER TABLE public.payroll_cash_reconciliations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payroll_cash_reconciliations FROM anon, authenticated;
-- Use deny policy in addition to privileges, matching Supabase Advisor hardening.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='payroll_cash_reconciliations'
    AND policyname='deny_direct_api_access') THEN
    CREATE POLICY deny_direct_api_access
      ON public.payroll_cash_reconciliations FOR ALL TO anon, authenticated
      USING (false) WITH CHECK (false);
  END IF;
END $$;
COMMIT;
