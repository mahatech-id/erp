-- MAHADIMSUM: Audit urutan nomor transaksi Oktober 2026 (READ ONLY).
-- Tidak mengubah transaksi, nomor, stok, audit, atau database Render/Vercel.
-- Urutan layar saat ini: date DESC, trx_no DESC, id DESC.
-- Lihat apakah nomor historis tidak sejalan dengan jam transaksi asli.
WITH october AS (
  SELECT t.id, t.date, t.time, t.trx_no, t.type, t.payment_method,
    CASE WHEN t.trx_no ~ '^TRX-[0-9]{8}-[0-9]+$'
      THEN split_part(t.trx_no, '-', 3)::bigint
      ELSE NULL END AS seq
  FROM public.transactions t
  WHERE t.date BETWEEN '2026-10-01' AND '2026-10-31'
), chronology AS (
  SELECT *,
    LAG(seq) OVER (PARTITION BY date ORDER BY time ASC, id ASC) AS previous_seq_by_time,
    ROW_NUMBER() OVER (PARTITION BY date ORDER BY time ASC, id ASC) AS position_by_time
  FROM october
)
SELECT date, time, trx_no, type, payment_method, position_by_time,
       previous_seq_by_time,
       CASE WHEN previous_seq_by_time IS NULL OR seq IS NULL THEN NULL
            ELSE seq < previous_seq_by_time END AS sequence_goes_backwards
FROM chronology
ORDER BY date ASC, time ASC, id ASC;
