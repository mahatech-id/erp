-- MAHADIMSUM POS | Link real refund to September 2026 Ocong final salary payment
-- MANDATORY before relying on external-payment reconciliation in preview/payroll.
-- This updates METADATA ONLY (payroll_kind, related_utility_id), not actual cash.
-- Does not modify PAID August payroll or September attendance/transaksi.
-- Idempotent: repeat leaves the data unchanged once linked.
BEGIN;
SET LOCAL lock_timeout='8s';
SET LOCAL statement_timeout='45s';
SELECT pg_advisory_xact_lock(hashtext('MH-OCONG-SEP2026-REAL-PAYMENT'));
DO $block$
DECLARE
  v_emp BIGINT;
  v_count INTEGER;
  v_payment RECORD;
  v_refund RECORD;
BEGIN
  SELECT COUNT(*), MIN(id) INTO v_count,v_emp FROM public.employees
   WHERE LOWER(BTRIM(name))='ocong';
  IF v_count<>1 THEN RAISE EXCEPTION 'STOP: OCONG master harus tepat 1, ada %',v_count; END IF;
  IF EXISTS (SELECT 1 FROM public.payroll WHERE employee_id=v_emp
    AND status='PAID' AND period_start<='2026-09-30' AND period_end>='2026-09-01') THEN
    RAISE EXCEPTION 'STOP: September Ocong sudah PAID; audit dulu sebelum mengubah klasifikasi.';
  END IF;
  SELECT * INTO v_payment FROM public.utilities WHERE id=451 AND employee_id=v_emp FOR UPDATE;
  IF NOT FOUND OR v_payment.date<>'2026-09-18' OR v_payment.type<>'DEBIT'
     OR ABS(v_payment.amount-838000)>0.01 OR LOWER(BTRIM(v_payment.category))<>'gaji'
     OR v_payment.payroll_kind<>'NON_PAYROLL' OR v_payment.payroll_id IS NOT NULL THEN
    RAISE EXCEPTION 'STOP: Gaji Terakhir Ocong id=451 tidak cocok, periksa data sebelum koreksi.';
  END IF;
  SELECT * INTO v_refund FROM public.utilities WHERE id=497 AND employee_id=v_emp FOR UPDATE;
  IF NOT FOUND OR v_refund.date<>'2026-09-19' OR v_refund.type<>'KREDIT'
     OR ABS(v_refund.amount-200000)>0.01 OR v_refund.payroll_id IS NOT NULL
     OR v_refund.payroll_kind NOT IN ('TUNJANGAN','NON_PAYROLL')
     OR (v_refund.related_utility_id IS NOT NULL AND v_refund.related_utility_id<>451) THEN
    RAISE EXCEPTION 'STOP: Pengembalian Ocong id=497 tidak cocok, periksa sebelum koreksi.';
  END IF;
  UPDATE public.utilities SET payroll_kind='NON_PAYROLL',related_utility_id=v_payment.id
  WHERE id=v_refund.id AND (payroll_kind<>'NON_PAYROLL' OR related_utility_id IS DISTINCT FROM v_payment.id);
  RAISE NOTICE 'OK: Ocong pembayaran historis Rp838.000 - pengembalian Rp200.000 = Rp638.000. Utilities kas tidak berubah.';
END;
$block$;
COMMIT;
SELECT id, date, category, type, amount, payroll_kind,related_utility_id
FROM public.utilities WHERE id IN (451,497) ORDER BY id;
