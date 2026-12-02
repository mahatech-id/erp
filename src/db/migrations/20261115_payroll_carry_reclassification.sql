-- Additive, NON-CASH: reclassify deferred lateness as opening KASBON,
-- without changing historical payroll, actual transfer, or settlement.
BEGIN;
ALTER TABLE public.payroll_manual_adjustments ADD COLUMN IF NOT EXISTS
  late_carry_reclassified_to_kasbon NUMERIC(14,2) NOT NULL DEFAULT 0
  CHECK(late_carry_reclassified_to_kasbon>=0 AND late_carry_reclassified_to_kasbon<=late_deferred_amount);
COMMIT;
