-- Classify the confirmed Rp60,000 meal/transport advance (10 Nov) only.
-- No cash balances/date/amount changes; preserve audit history.
-- The other rows, especially the ambiguous 97,000 DEBIT/KREDIT, are NOT altered.
BEGIN;
DO $$
DECLARE
  v_employee BIGINT;
  v_n INTEGER;
  v_u public.utilities%ROWTYPE;
  v_new public.utilities%ROWTYPE;
  v_net NUMERIC;
BEGIN
  SELECT COUNT(*), MIN(id) INTO v_n,v_employee FROM public.employees WHERE LOWER(TRIM(name))='iki';
  IF v_n<>1 THEN RAISE EXCEPTION 'STOP: nama Iki tidak unik/ditemukan.'; END IF;
  PERFORM 1 FROM public.employees WHERE id=v_employee FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.payroll WHERE employee_id=v_employee AND status<>'CANCELED'
    AND period_end>='2026-11-01') THEN RAISE EXCEPTION 'STOP: Payroll November atau setelahnya sudah aktif. Audit dulu.'; END IF;
  SELECT COUNT(*) INTO v_n FROM public.utilities WHERE employee_id=v_employee
    AND date='2026-11-10' AND type='DEBIT' AND amount=60000 AND payroll_id IS NULL
    AND LOWER(TRIM(category))='tunjangan' AND LOWER(TRIM(description))='um transport iki';
  IF v_n<>1 THEN RAISE EXCEPTION 'STOP: DEBIT UM Transport Iki Rp60.000 tanggal 10 Nov ditemukan % baris (harus 1).',v_n; END IF;
  SELECT * INTO v_u FROM public.utilities WHERE employee_id=v_employee
    AND date='2026-11-10' AND type='DEBIT' AND amount=60000 AND payroll_id IS NULL
    AND LOWER(TRIM(category))='tunjangan' AND LOWER(TRIM(description))='um transport iki' FOR UPDATE;
  IF COALESCE(v_u.payroll_kind,'AUTO') NOT IN ('AUTO','LAINNYA','TUNJANGAN') THEN
    RAISE EXCEPTION 'STOP: klasifikasi saat ini % perlu diperiksa manual.',v_u.payroll_kind;
  END IF;
  SELECT COALESCE(SUM(CASE WHEN type='DEBIT' THEN amount WHEN type='KREDIT' THEN -amount ELSE 0 END),0)
    INTO v_net FROM public.utilities WHERE employee_id=v_employee AND payroll_id IS NULL
    AND date BETWEEN '2026-11-01' AND '2026-11-15';
  IF v_net<>60000 THEN RAISE EXCEPTION 'STOP: saldo Utilities 1-15 Nov = %, bukan 60000; audit data terbaru dahulu.',v_net; END IF;
  IF v_u.payroll_kind IS DISTINCT FROM 'TUNJANGAN' THEN
    UPDATE public.utilities SET payroll_kind='TUNJANGAN' WHERE id=v_u.id RETURNING * INTO v_new;
    INSERT INTO public.utilities_edit_history(utility_id,actor_id,reason,old_value,new_value)
    VALUES(v_u.id,NULL,'NON-KAS: UM Transport Iki Rp60.000 sudah dibayarkan di luar gaji; koreksi klasifikasi saja.',to_jsonb(v_u),to_jsonb(v_new));
  END IF;
END $$;
COMMIT;

-- Audit all November entries including existing linked refund/repayment IDs.
SELECT u.id,u.date,u.type,u.category,u.description,u.amount,u.payroll_kind,
       u.related_utility_id,u.payroll_id,src.type AS related_type,src.amount AS related_amount,
       src.category AS related_category,src.description AS related_description,src.payroll_kind AS related_payroll_kind
FROM public.utilities u JOIN public.employees e ON e.id=u.employee_id
LEFT JOIN public.utilities src ON src.id=u.related_utility_id
WHERE LOWER(TRIM(e.name))='iki' AND u.date BETWEEN '2026-11-01' AND '2026-11-15'
ORDER BY u.date,u.id;
