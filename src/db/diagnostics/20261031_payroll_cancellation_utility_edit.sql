-- MAHADIMSUM Vercel | MIGRATION payroll cancellation + Utilities edit history.
-- Run ONCE after backup; additive only, no rows altered or deleted.
BEGIN;
-- Payroll cancellation is a soft reversal: original payroll and paid payslip remain archived.
CREATE TABLE IF NOT EXISTS payroll_cancellations (
  id BIGSERIAL PRIMARY KEY,
  payroll_id BIGINT NOT NULL UNIQUE REFERENCES payroll(id) ON DELETE RESTRICT,
  actor_id BIGINT REFERENCES users(id),
  previous_status TEXT NOT NULL,
  prior_net_pay DOUBLE PRECISION NOT NULL,
  transfer_status TEXT NOT NULL CHECK (transfer_status IN ('BELUM_TRANSFER','SUDAH_TRANSFER')),
  reason TEXT NOT NULL,
  prior_payroll JSONB NOT NULL,
  reversed_utility_credit JSONB,
  cancelled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS utilities_edit_history (
  id BIGSERIAL PRIMARY KEY,
  utility_id BIGINT NOT NULL,
  actor_id BIGINT REFERENCES users(id),
  reason TEXT NOT NULL,
  old_value JSONB NOT NULL,
  new_value JSONB NOT NULL,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.payroll_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.utilities_edit_history ENABLE ROW LEVEL SECURITY;
COMMIT;
SELECT to_regclass('public.payroll_cancellations') AS payroll_cancellations,
       to_regclass('public.utilities_edit_history') AS utilities_edit_history;
