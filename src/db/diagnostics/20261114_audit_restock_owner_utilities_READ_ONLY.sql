-- READ ONLY. Tidak mengubah saldo stok, Utilities, Payroll, atau Owner.
-- Kandidat berdasarkan tanggal/nominal bukan bukti transaksi yang sama.
-- Jika Restock tidak memiliki harga semua bahan, biaya tidak dapat disimpulkan.
BEGIN TRANSACTION READ ONLY;

-- 1. Restock yang sudah dicatat, biaya bila lengkap, dan kandidat Utilities.
WITH restocks AS (
  SELECT r.id, r.purchased_on, r.supplier, r.note, r.source,
         COUNT(i.id) AS item_count,
         COUNT(i.unit_cost) AS priced_count,
         CASE WHEN COUNT(i.id)>0 AND COUNT(i.unit_cost)=COUNT(i.id)
              THEN ROUND(SUM(i.quantity::numeric*i.unit_cost),2) END AS purchase_cost,
         COALESCE(jsonb_agg(jsonb_build_object('bahan',i.item_name,'qty',i.quantity,
           'satuan',i.unit,'harga_beli',i.unit_cost,'stock_movement_id',i.stock_movement_id))
           FILTER (WHERE i.id IS NOT NULL),'[]'::jsonb) AS items
  FROM public.restock_events r
  LEFT JOIN public.restock_event_items i ON i.restock_event_id=r.id
  GROUP BY r.id
)
SELECT r.*, COALESCE(c.matches,'[]'::jsonb) AS kandidat_utilities,
       CASE WHEN r.purchase_cost IS NULL THEN 'HARGA BELUM LENGKAP'
            WHEN c.match_count=0 THEN 'PERIKSA MANUAL'
            ELSE 'KANDIDAT SAJA - KONFIRMASI BUKTI' END AS status_audit
FROM restocks r
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS match_count,
         jsonb_agg(jsonb_build_object('utility_id',u.id,'tanggal',u.date,
           'nominal',u.amount,'kategori',u.category,'deskripsi',u.description,
           'sumber_dana',u.funding_source,'owner_id',u.funding_owner_id) ORDER BY u.id) AS matches
  FROM public.utilities u
  WHERE u.type='DEBIT' AND u.date=r.purchased_on::text
    AND ROUND(u.amount::numeric,2)=r.purchase_cost
) c ON true
ORDER BY r.purchased_on,r.id;

-- 2. Semua ledger Owner, link Utilities aktual, dan kandidat talangan manual.
SELECT f.id AS owner_entry_id,o.name AS owner,f.entry_type,f.entry_date,f.amount,
       f.description,f.related_entry_id,f.utility_id,
       u.date AS linked_utility_date,u.amount AS linked_utility_amount,
       u.description AS linked_utility_description,u.funding_source,u.funding_owner_id,
       CASE WHEN f.entry_type='ADVANCE' AND f.utility_id IS NOT NULL THEN 'ADA LINK - CEK KECOCOKAN'
            WHEN f.entry_type='ADVANCE' THEN 'TALANGAN MANUAL - CEK UTILITIES'
            WHEN f.entry_type IN ('LOAN','LOAN_REPAYMENT','LOAN_PROFIT_OFFSET') THEN 'PIUTANG/PELUNASAN OWNER - BUKAN BIAYA BARU'
            ELSE 'PERTAHANKAN LEDGER OWNER' END AS status_audit,
       COALESCE(c.matches,'[]'::jsonb) AS kandidat_utilities
FROM public.owner_financial_entries f
JOIN public.business_owners o ON o.id=f.owner_id
LEFT JOIN public.utilities u ON u.id=f.utility_id
LEFT JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object('utility_id',x.id,'nominal',x.amount,'kategori',x.category,
    'deskripsi',x.description,'sumber_dana',x.funding_source,'owner_id',x.funding_owner_id,
    'already_linked_owner_entry_id',existing.id) ORDER BY x.id) AS matches
  FROM public.utilities x
  LEFT JOIN public.owner_financial_entries existing ON existing.utility_id=x.id
  WHERE f.entry_type='ADVANCE' AND f.utility_id IS NULL
    AND x.type='DEBIT' AND x.date=f.entry_date::text
    AND ROUND(x.amount::numeric,2)=f.amount
) c ON true
ORDER BY f.entry_date,f.id;

-- 3. Daftar Utilities pada periode Restock/Owner yang relevan untuk cek transaksi
-- yang tidak cocok tanggal/nominal, termasuk pembelian yang digabung/dipisah.
WITH dates AS (
  SELECT purchased_on AS d FROM public.restock_events
  UNION ALL SELECT entry_date AS d FROM public.owner_financial_entries
), bounds AS (SELECT MIN(d)::text AS first_date, MAX(d)::text AS last_date FROM dates)
SELECT u.id,u.date,u.type,u.category,u.description,u.amount,u.funding_source,u.funding_owner_id,
       f.id AS linked_owner_entry_id
FROM public.utilities u CROSS JOIN bounds b
LEFT JOIN public.owner_financial_entries f ON f.utility_id=u.id
WHERE u.date BETWEEN b.first_date AND b.last_date
ORDER BY u.date,u.id;

COMMIT;
