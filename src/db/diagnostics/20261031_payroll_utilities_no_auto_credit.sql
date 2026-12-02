-- MAHADIMSUM POS | Migrasi Payroll–Utilities final | 2026-10-31
-- BACKUP Supabase dahulu. Jalankan secara utuh di SQL Editor, sebelum deploy ZIP.
-- Jika audit histori PAID tidak cocok, transaksi ROLLBACK (jangan bypass).
-- Tidak menyentuh KREDIT manual. Hanya mengarsipkan dan menghapus KREDIT palsu
-- yang jelas ditautkan payroll_id oleh aplikasi lama, setelah validasi snapshot.
BEGIN;

CREATE TABLE IF NOT EXISTS public.payroll_utility_settlements (
  id BIGSERIAL PRIMARY KEY,
  payroll_id BIGINT NOT NULL REFERENCES public.payroll(id) ON DELETE RESTRICT,
  employee_id BIGINT NOT NULL REFERENCES public.employees(id),
  payroll_kind TEXT NOT NULL CHECK (payroll_kind IN ('KASBON','MINES','TUNJANGAN','LAINNYA')),
  amount_signed DOUBLE PRECISION NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (payroll_id, payroll_kind)
);
CREATE TABLE IF NOT EXISTS public.payroll_legacy_utility_credits (
  legacy_utility_id BIGINT PRIMARY KEY,
  payroll_id BIGINT NOT NULL REFERENCES public.payroll(id),
  payload JSONB NOT NULL,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.utilities ADD COLUMN IF NOT EXISTS payroll_kind TEXT DEFAULT 'AUTO';
ALTER TABLE public.utilities ADD COLUMN IF NOT EXISTS related_utility_id BIGINT REFERENCES public.utilities(id);
ALTER TABLE public.payroll ADD COLUMN IF NOT EXISTS bank_transfer_amount DOUBLE PRECISION;
ALTER TABLE public.payroll ADD COLUMN IF NOT EXISTS utilities_source_hash TEXT;
ALTER TABLE public.payroll_cancellations ADD COLUMN IF NOT EXISTS prior_transfer_amount DOUBLE PRECISION;

-- Snapshot is required before backfilling historical PAID settlements. If absent,
-- cannot safely decide whether Kasbon / UM Transport was already deducted.
DO $audit$
DECLARE bad TEXT;
BEGIN
  SELECT string_agg(p.id::text, ', ' ORDER BY p.id)
    INTO bad
  FROM public.payroll p
  LEFT JOIN public.payroll_snapshots s ON s.payroll_id = p.id
  WHERE p.status='PAID' AND ABS(COALESCE(p.utilities_deduction_total,0)) > 0.01
    AND NOT EXISTS (SELECT 1 FROM public.payroll_utility_settlements x WHERE x.payroll_id=p.id)
    AND (
      s.payroll_id IS NULL OR jsonb_typeof(s.payload->'utilityDeductionItems') <> 'array'
      OR ABS(COALESCE((SELECT SUM((i->>'amount')::numeric)
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(s.payload->'utilityDeductionItems')='array'
                   THEN s.payload->'utilityDeductionItems' ELSE '[]'::jsonb END) i),0)
             - p.utilities_deduction_total) > 0.01
    );
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'STOP: snapshot PAID payroll # % tidak lengkap/tidak seimbang. Audit dulu, tidak ada KREDIT terhapus.', bad;
  END IF;

  SELECT string_agg(u.id::text, ', ' ORDER BY u.id) INTO bad
  FROM public.utilities u
  WHERE u.payroll_id IS NOT NULL
    AND (u.type <> 'KREDIT' OR u.category IS DISTINCT FROM 'Pengembalian Kasbon Gaji'
         OR NOT EXISTS (SELECT 1 FROM public.payroll p WHERE p.id=u.payroll_id AND p.status='PAID'));
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'STOP: Utilities terkait payroll id % tidak dikenali sebagai KREDIT otomatis PAID. Audit manual.', bad;
  END IF;
END;
$audit$;

WITH source AS (
  SELECT p.id AS payroll_id, p.employee_id, p.period_start, p.period_end,
         item AS entry,
         LOWER(COALESCE(item->>'category','') || ' ' || COALESCE(item->>'description','')) AS label
  FROM public.payroll p
  JOIN public.payroll_snapshots s ON s.payroll_id=p.id
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(s.payload->'utilityDeductionItems')='array'
      THEN s.payload->'utilityDeductionItems' ELSE '[]'::jsonb END) item
  WHERE p.status='PAID' AND ABS(COALESCE(p.utilities_deduction_total,0))>0.01
    AND NOT EXISTS (SELECT 1 FROM public.payroll_utility_settlements old WHERE old.payroll_id=p.id)
), classified AS (
  SELECT payroll_id, employee_id, period_start, period_end,
    CASE
      WHEN label ~ 'kasbon|pinjam|cicilan|advance' THEN 'KASBON'
      WHEN label ~ 'mines|selisih penjualan|kekurangan penjualan' THEN 'MINES'
      WHEN label ~ 'uang makan|uang transport|um[[:space:]]*(&|dan|\+|/|-)[[:space:]]*transport|tunjangan makan|tunjangan transport' THEN 'TUNJANGAN'
      ELSE 'LAINNYA' END AS kind,
    (entry->>'amount')::numeric AS amount
  FROM source
)
INSERT INTO public.payroll_utility_settlements
  (payroll_id, employee_id, payroll_kind, amount_signed, period_start, period_end)
SELECT payroll_id, employee_id, kind, SUM(amount), MIN(period_start), MAX(period_end)
FROM classified GROUP BY payroll_id, employee_id, kind
HAVING ABS(SUM(amount)) > 0.001
ON CONFLICT (payroll_id, payroll_kind) DO NOTHING;

-- Verify backfill before changing any legacy fake credits.
DO $verify$
DECLARE bad TEXT;
BEGIN
  SELECT string_agg(p.id::text, ', ' ORDER BY p.id) INTO bad
  FROM public.payroll p WHERE p.status='PAID'
    AND ABS(COALESCE(p.utilities_deduction_total,0))>0.01
    AND ABS(COALESCE((SELECT SUM(x.amount_signed) FROM public.payroll_utility_settlements x
       WHERE x.payroll_id=p.id),0) - p.utilities_deduction_total)>0.01;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'STOP: total settlement PAID # % tidak cocok, tidak hapus KREDIT.', bad; END IF;
END;
$verify$;

-- Preserve original rows permanently before removing the artificial cash inflow.
INSERT INTO public.payroll_legacy_utility_credits (legacy_utility_id, payroll_id, payload)
SELECT u.id, u.payroll_id, to_jsonb(u) FROM public.utilities u
WHERE u.payroll_id IS NOT NULL AND u.type='KREDIT'
  AND u.category='Pengembalian Kasbon Gaji'
ON CONFLICT (legacy_utility_id) DO NOTHING;
DELETE FROM public.utilities u
WHERE u.payroll_id IS NOT NULL AND u.type='KREDIT'
  AND u.category='Pengembalian Kasbon Gaji'
  AND EXISTS (SELECT 1 FROM public.payroll_legacy_utility_credits h WHERE h.legacy_utility_id=u.id);

-- For future reconciliation after cancellation, retain actual transferred amount.
UPDATE public.payroll SET bank_transfer_amount=net_pay
WHERE status='PAID' AND bank_transfer_amount IS NULL;
UPDATE public.payroll_cancellations SET prior_transfer_amount=prior_net_pay
WHERE transfer_status='SUDAH_TRANSFER' AND prior_transfer_amount IS NULL;

COMMIT;

-- POST-MIGRATION AUDIT (read-only): expects zero legacy auto cash credit rows.
SELECT COUNT(*) AS auto_kredit_tersisa FROM public.utilities WHERE payroll_id IS NOT NULL;
SELECT COUNT(*) AS pelunasan_internal, COALESCE(SUM(amount_signed),0) AS total_tercatat
FROM public.payroll_utility_settlements;
SELECT COUNT(*) AS kredit_otomatis_diarsipkan FROM public.payroll_legacy_utility_credits;
