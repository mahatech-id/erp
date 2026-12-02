-- An approved/PAID payroll is not proof of a NEW bank transfer.
-- Reporting-only metadata: no changes to payroll or Utilities cash ledger.
BEGIN;
ALTER TABLE public.payroll_cash_reconciliations
  ADD COLUMN IF NOT EXISTS actual_payroll_disbursement_amount NUMERIC(16,2)
  CHECK(actual_payroll_disbursement_amount >= 0);
COMMIT;
