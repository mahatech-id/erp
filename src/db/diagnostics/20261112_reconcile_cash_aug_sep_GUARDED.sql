-- IMPORTANT: first run migrations 20261112_payroll_cash_dedup_reports.sql and
-- 20261112b_payroll_actual_cash_disbursement.sql (or matching external SQL).
-- RUN READ-ONLY AUDIT 20261112_audit_payroll_cash_aug_sep_READ_ONLY.sql first.
-- Based on owner confirmation: August ALL PAID salaries have REAL cash Utilities;
-- September IKI Rp899,000 is paid by Payroll (including last-week allowance);
-- September OCONG: final payment 838k less 200k refund already in Utilities.
-- NO additional 292k transfer was made; PAID is not proof of a cash transfer.
-- No invented cash entries, no mutation of payroll or PAID snapshot.
BEGIN;
DO $reconcile$
DECLARE
  v_aug_net NUMERIC;
  v_iki_id BIGINT;
  v_ocong_id BIGINT;
  v_iki_pay BIGINT;
  v_iki_transfer NUMERIC;
  v_ocong_pay BIGINT;
  v_ocong_transfer NUMERIC;
BEGIN
  SELECT COALESCE(SUM(CASE WHEN type='DEBIT' THEN amount ELSE -amount END),0)
  INTO v_aug_net
  FROM public.utilities WHERE date BETWEEN '2026-08-01' AND '2026-08-31';
  IF v_aug_net <> 6836010 THEN
    RAISE EXCEPTION 'STOP: Utilities Agustus saat ini Rp%, tidak sama dengan target Rp6.836.010. Audit sebelum menetapkan semua transfer sudah tercatat.',v_aug_net;
  END IF;
  SELECT id INTO STRICT v_iki_id FROM public.employees WHERE LOWER(TRIM(name))='iki';
  SELECT id INTO STRICT v_ocong_id FROM public.employees WHERE LOWER(TRIM(name))='ocong';
  IF NOT EXISTS (SELECT 1 FROM public.payroll WHERE status='PAID' AND period_start='2026-08-01' AND period_end='2026-08-31') THEN
    RAISE EXCEPTION 'STOP: Payroll Agustus PAID tidak ada.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll p WHERE p.status='PAID'
    AND p.period_start='2026-08-01' AND p.period_end='2026-08-31'
    AND p.employee_id NOT IN (v_iki_id,v_ocong_id)) THEN
    RAISE EXCEPTION 'STOP: Ada pegawai lain pada Payroll Agustus; butuh audit per pegawai.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll p
    JOIN public.payroll_cash_reconciliations r ON r.payroll_id=p.id
    WHERE p.status='PAID' AND p.period_start='2026-08-01' AND p.period_end='2026-08-31'
      AND r.utilities_covered_amount IS DISTINCT FROM
      GREATEST(0,COALESCE(p.bank_transfer_amount,p.net_pay,0))) THEN
    RAISE EXCEPTION 'STOP: Rekonsiliasi Agustus yang sudah ada berbeda; tidak akan ditimpa otomatis.';
  END IF;
  -- Owner verified August payroll fully recorded as Utilities cash outlays.
  INSERT INTO public.payroll_cash_reconciliations (payroll_id,utilities_covered_amount,note)
  SELECT p.id,GREATEST(0,COALESCE(p.bank_transfer_amount,p.net_pay,0)),
    'Agustus 2026: seluruh gaji telah tercatat sebagai DEBIT Utilities; tidak boleh dihitung ulang saat PAID.'
  FROM public.payroll p WHERE p.status='PAID' AND p.period_start='2026-08-01' AND p.period_end='2026-08-31'
  ON CONFLICT (payroll_id) DO NOTHING;

  SELECT p.id,COALESCE(p.bank_transfer_amount,p.net_pay,0) INTO STRICT v_iki_pay,v_iki_transfer
  FROM public.payroll p WHERE p.employee_id=v_iki_id AND p.status='PAID'
    AND p.period_start='2026-09-01' AND p.period_end='2026-09-30';
  IF v_iki_transfer<>899000 THEN
    RAISE EXCEPTION 'STOP: Payroll PAID Iki September transfer Rp%, bukan Rp899.000. Audit transfer terlebih dahulu.', v_iki_transfer;
  END IF;
  IF EXISTS (SELECT 1 FROM public.utilities u
      WHERE u.employee_id=v_iki_id AND u.date BETWEEN '2026-09-01' AND '2026-09-30'
        AND u.type='DEBIT' AND u.amount=899000
        AND LOWER(COALESCE(u.category,'')) LIKE '%gaji%') THEN
    RAISE EXCEPTION 'STOP: Ada Gaji Iki Rp899.000 di Utilities September, perlu cek duplikasi sebelum rekonsiliasi.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_cash_reconciliations
    WHERE payroll_id=v_iki_pay AND utilities_covered_amount<>0) THEN
    RAISE EXCEPTION 'STOP: Ada rekonsiliasi Iki September berbeda.';
  END IF;
  INSERT INTO public.payroll_cash_reconciliations (payroll_id,utilities_covered_amount,note)
  VALUES(v_iki_pay,0,'Iki September: transfer Rp899.000 termasuk tunjangan minggu 4; hanya minggu 1-3 yang masuk Utilities.')
  ON CONFLICT(payroll_id) DO NOTHING;

  -- OCONG: owner confirmed NO Rp292,000 was transferred after the historic
  -- Rp838,000 salary+allowance (Utilities 451) and Rp200,000 refund (497).
  -- The Rp638,000 net of that pair is ALREADY in Utilities net outflow.
  -- Do NOT mislabel Rp292,000 as "covered in Utilities"; record actual cash = 0.
  SELECT p.id,COALESCE(p.bank_transfer_amount,p.net_pay,0)
    INTO STRICT v_ocong_pay,v_ocong_transfer
  FROM public.payroll p
  WHERE p.employee_id=v_ocong_id AND p.status='PAID'
    AND p.period_start='2026-09-01' AND p.period_end='2026-09-30';
  IF v_ocong_transfer NOT IN (0,292000) THEN
    RAISE EXCEPTION 'STOP: Sisa transfer yang tertulis untuk Ocong Rp%, tidak sesuai verifikasi 0/292000.',v_ocong_transfer;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.utilities g JOIN public.utilities k
      ON k.related_utility_id=g.id
    WHERE g.id=451 AND g.employee_id=v_ocong_id AND g.date='2026-09-18'
      AND g.type='DEBIT' AND g.amount=838000 AND g.payroll_kind='NON_PAYROLL'
      AND k.id=497 AND k.employee_id=v_ocong_id AND k.date='2026-09-19'
      AND k.type='KREDIT' AND k.amount=200000 AND k.payroll_kind='NON_PAYROLL'
  ) THEN
    RAISE EXCEPTION 'STOP: DEBIT Ocong 838000 (451) dan refund 200000 (497) tidak cocok atau belum terhubung.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_cash_reconciliations
       WHERE payroll_id=v_ocong_pay
         AND (utilities_covered_amount NOT IN (0,292000)
           OR (actual_payroll_disbursement_amount IS NOT NULL
             AND actual_payroll_disbursement_amount<>0))) THEN
    RAISE EXCEPTION 'STOP: Ada rekonsiliasi Ocong dengan nilai lain; perlu audit manual.';
  END IF;
  INSERT INTO public.payroll_cash_reconciliations
    (payroll_id,utilities_covered_amount,actual_payroll_disbursement_amount,note)
  VALUES(v_ocong_pay,0,0,
    'Ocong September 2026: TIDAK ADA transfer tambahan Rp292.000. Gaji+UM 838000 ID 451 dan refund 200000 ID 497 sudah di Utilities; net kas 638000.')
  ON CONFLICT(payroll_id) DO UPDATE
    SET utilities_covered_amount=0,
        actual_payroll_disbursement_amount=0,
        note=EXCLUDED.note,
        verified_at=NOW();
END
$reconcile$;
COMMIT;

-- Post-check: see every paid bank transfer and its treatment.
SELECT p.id,p.period_start,p.period_end,e.name,p.net_pay,p.bank_transfer_amount,
 r.utilities_covered_amount, r.actual_payroll_disbursement_amount,
 GREATEST(0,COALESCE(r.actual_payroll_disbursement_amount,p.bank_transfer_amount,p.net_pay,0)-COALESCE(r.utilities_covered_amount,0)) AS extra_cash_reported,
 r.note
FROM public.payroll p JOIN public.employees e ON e.id=p.employee_id
LEFT JOIN public.payroll_cash_reconciliations r ON r.payroll_id=p.id
WHERE p.status='PAID' AND p.period_end BETWEEN '2026-08-01' AND '2026-09-30'
ORDER BY p.period_end,e.name;
