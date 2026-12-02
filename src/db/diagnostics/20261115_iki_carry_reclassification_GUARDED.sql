-- MAHADIMSUM POS — Iki: change opening debt classification only, NON-KAS.
-- Run before deploying the matching ZIP (20261115 IKI KASBON NOVEMBER).
-- No Utilities movements, no edits to historic PAID payroll or settlements.
-- All data-specific changes are atomic and guarded. Rerunning is safe.
BEGIN;
ALTER TABLE public.payroll_manual_adjustments ADD COLUMN IF NOT EXISTS
  late_carry_reclassified_to_kasbon NUMERIC(14,2) NOT NULL DEFAULT 0
  CHECK(late_carry_reclassified_to_kasbon>=0 AND late_carry_reclassified_to_kasbon<=late_deferred_amount);
DO $$
DECLARE
  v_employee BIGINT;
  v_n INTEGER;
  v_payroll public.payroll%ROWTYPE;
  v_adj public.payroll_manual_adjustments%ROWTYPE;
  v_settled NUMERIC;
BEGIN
  SELECT COUNT(*), MIN(id) INTO v_n, v_employee FROM public.employees WHERE LOWER(TRIM(name))='iki';
  IF v_n<>1 THEN RAISE EXCEPTION 'STOP: nama Iki tidak unik/ditemukan.'; END IF;
  PERFORM 1 FROM public.employees WHERE id=v_employee FOR UPDATE;
  SELECT * INTO v_payroll FROM public.payroll WHERE id=28 FOR UPDATE;
  IF NOT FOUND OR v_payroll.employee_id IS DISTINCT FROM v_employee
    OR v_payroll.period_start IS DISTINCT FROM '2026-10-01' OR v_payroll.period_end IS DISTINCT FROM '2026-10-31'
    OR v_payroll.status IS DISTINCT FROM 'PAID' OR v_payroll.net_pay IS DISTINCT FROM 666500
    OR v_payroll.bank_transfer_amount IS DISTINCT FROM 666500 OR v_payroll.late_deduction_total IS DISTINCT FROM 62500
    OR v_payroll.utilities_deduction_total IS DISTINCT FROM 616000 THEN
    RAISE EXCEPTION 'STOP: Payroll #28 berbeda dari audit terakhir.';
  END IF;
  SELECT COUNT(*) INTO v_n FROM public.payroll WHERE employee_id=v_employee AND status='PAID'
    AND period_start<='2026-10-31' AND period_end>='2026-10-01';
  IF v_n<>1 THEN RAISE EXCEPTION 'STOP: Payroll PAID Oktober tidak unik.'; END IF;
  SELECT amount_signed INTO v_settled FROM public.payroll_utility_settlements
    WHERE payroll_id=28 AND employee_id=v_employee AND payroll_kind='KASBON' FOR UPDATE;
  IF NOT FOUND OR v_settled IS DISTINCT FROM 376000 THEN
    RAISE EXCEPTION 'STOP: settlement kasbon Oktober tidak cocok dengan Rp376.000.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll WHERE employee_id=v_employee AND status<>'CANCELED'
       AND period_end>='2026-11-01') THEN
    RAISE EXCEPTION 'STOP: terdapat Payroll November atau periode lebih baru yang aktif. Audit dulu; jangan batalkan payroll PAID sembarangan.';
  END IF;
  SELECT * INTO v_adj FROM public.payroll_manual_adjustments WHERE employee_id=v_employee
    AND period_start='2026-10-01' AND period_end='2026-10-31' FOR UPDATE;
  IF NOT FOUND OR v_adj.overtime_extra_amount<>20000 OR v_adj.late_correction_amount<>35833
    OR v_adj.late_deferred_amount<>62500 OR v_adj.kasbon_deferred_amount<>376000
    OR v_adj.late_carry_reclassified_to_kasbon NOT IN (0,62500) THEN
    RAISE EXCEPTION 'STOP: record penyesuaian Oktober berbeda dari audit.';
  END IF;
  UPDATE public.payroll_manual_adjustments SET late_carry_reclassified_to_kasbon=62500
    WHERE id=v_adj.id AND late_carry_reclassified_to_kasbon=0;
END $$;
COMMIT;

-- The original columns intentionally stay unchanged: they describe October.
-- The new column shifts the unpaid amount only in future payrolls.
SELECT e.name AS pegawai,p.id AS payroll_paid_oktober,p.net_pay,p.bank_transfer_amount,
       a.kasbon_deferred_amount AS kasbon_asli_ditunda,
       a.late_deferred_amount AS keterlambatan_asli_ditunda,
       a.late_carry_reclassified_to_kasbon AS reklasifikasi_nonkas,
       a.kasbon_deferred_amount+a.late_carry_reclassified_to_kasbon AS target_saldo_kasbon_november,
       a.late_deferred_amount-a.late_carry_reclassified_to_kasbon AS target_tagihan_terlambat_november
FROM public.payroll_manual_adjustments a JOIN public.employees e ON e.id=a.employee_id
JOIN public.payroll p ON p.employee_id=a.employee_id AND p.period_start=a.period_start AND p.period_end=a.period_end
WHERE p.id=28 AND LOWER(TRIM(e.name))='iki';
