-- MAHADIMSUM POS - IKI Oktober 2026: rekonsiliasi payroll manual NON-KAS.
-- Jalankan di Supabase SQL Editor SEBELUM deploy ZIP yang mendukung tabel ini.
-- IDEMPOTEN: tidak menggandakan penyesuaian; gagal jika rekonsiliasi konflik.
-- Tidak membuat Utilities DEBIT/KREDIT, tidak mengubah absensi, payroll PAID,
-- dan tidak mengubah laba / cashflow perusahaan.
BEGIN;
CREATE TABLE IF NOT EXISTS public.payroll_manual_adjustments (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  overtime_extra_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(overtime_extra_amount>=0),
  late_correction_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(late_correction_amount>=0),
  late_deferred_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(late_deferred_amount>=0),
  kasbon_deferred_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(kasbon_deferred_amount>=0),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(employee_id,period_start,period_end),
  CHECK(period_start<=period_end)
);
ALTER TABLE public.payroll_manual_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payroll_manual_adjustments FROM anon, authenticated;

DO $$
DECLARE
  v_id BIGINT;
  v_count INTEGER;
  v_row public.payroll_manual_adjustments%ROWTYPE;
  v_attend INTEGER;
  v_kasbon NUMERIC;
  v_tunjangan NUMERIC;
BEGIN
  SELECT COUNT(*),MIN(id) INTO v_count,v_id
    FROM public.employees WHERE LOWER(TRIM(name))='iki';
  IF v_count<>1 THEN
    RAISE EXCEPTION 'STOP: Pegawai IKI harus ditemukan tepat 1, ditemukan %.',v_count;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.payroll
    WHERE employee_id=v_id AND status='PAID'
      AND period_start<='2026-10-31' AND period_end>='2026-10-01'
  ) THEN
    RAISE EXCEPTION 'STOP: Payroll Oktober IKI sudah PAID. Jangan ubah hak gaji yang sudah diarsipkan.';
  END IF;
  SELECT COUNT(*) INTO v_attend FROM public.attendance
    WHERE employee_id=v_id AND date BETWEEN '2026-10-01' AND '2026-10-31'
      AND check_in IS NOT NULL;
  IF v_attend <> 18 THEN
    RAISE EXCEPTION 'STOP: Hari hadir Oktober IKI = %, diharapkan 18. Audit absensi terlebih dahulu.',v_attend;
  END IF;
  SELECT
    COALESCE(SUM(CASE WHEN (
      payroll_kind='KASBON' OR
      (COALESCE(payroll_kind,'AUTO')='AUTO' AND LOWER(COALESCE(category,'') || ' ' || COALESCE(description,'')) ~ 'kasbon|pinjam|advance')
    ) THEN CASE WHEN type='KREDIT' THEN -amount ELSE amount END ELSE 0 END),0),
    COALESCE(SUM(CASE WHEN (
      payroll_kind='TUNJANGAN' OR
      (COALESCE(payroll_kind,'AUTO')='AUTO' AND LOWER(COALESCE(category,'') || ' ' || COALESCE(description,'')) ~ 'tunjangan|uang makan|uang transport|\bum\b')
    ) THEN CASE WHEN type='KREDIT' THEN -amount ELSE amount END ELSE 0 END),0)
    INTO v_kasbon,v_tunjangan
  FROM public.utilities
  WHERE employee_id=v_id AND payroll_id IS NULL
    AND date BETWEEN '2026-10-01' AND '2026-10-31';
  IF ABS(v_kasbon-752000)>0.01 OR ABS(v_tunjangan-240000)>0.01 THEN
    RAISE EXCEPTION 'STOP: Utilities Oktober tidak cocok: Kasbon %, UM/Transport %. Seharusnya 752000 dan 240000.',v_kasbon,v_tunjangan;
  END IF;
  INSERT INTO public.payroll_manual_adjustments
   (employee_id,period_start,period_end,overtime_extra_amount,
    late_correction_amount,late_deferred_amount,kasbon_deferred_amount,reason)
  VALUES
   (v_id,'2026-10-01','2026-10-31',20000,35833,62500,376000,
    'Rekonsiliasi payslip manual Iki Oktober 2026: OT 9 jam; terlambat aktual 125000; tenor 2 bulan untuk keterlambatan dan Kasbon. THP target 666500. NON-KAS.')
  ON CONFLICT (employee_id,period_start,period_end) DO NOTHING;
  SELECT * INTO STRICT v_row FROM public.payroll_manual_adjustments
    WHERE employee_id=v_id AND period_start='2026-10-01' AND period_end='2026-10-31'
    FOR UPDATE;
  IF v_row.overtime_extra_amount<>20000
     OR v_row.late_correction_amount<>35833
     OR v_row.late_deferred_amount<>62500
     OR v_row.kasbon_deferred_amount<>376000 THEN
    RAISE EXCEPTION 'STOP: Sudah ada penyesuaian Oktober IKI berbeda; transaksi dibatalkan.';
  END IF;
END $$;
COMMIT;

-- Verifikasi hasil. Jumlah penyesuaian Oktober = Rp494.333.
SELECT e.name, a.period_start, a.period_end,
  a.overtime_extra_amount AS tambah_lembur,
  a.late_correction_amount AS koreksi_terlambat,
  a.late_deferred_amount AS terlambat_ditunda_november,
  a.kasbon_deferred_amount AS kasbon_ditunda_november,
  (a.overtime_extra_amount+a.late_correction_amount+a.late_deferred_amount+a.kasbon_deferred_amount) AS total_kenaikan_thp,
  (a.late_deferred_amount+a.kasbon_deferred_amount) AS total_utang_tertunda
FROM public.payroll_manual_adjustments a
JOIN public.employees e ON e.id=a.employee_id
WHERE LOWER(TRIM(e.name))='iki'
  AND a.period_start='2026-10-01' AND a.period_end='2026-10-31';
