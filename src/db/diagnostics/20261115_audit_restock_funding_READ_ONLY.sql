-- AUDIT READ ONLY. Jalankan setelah migrasi 20261115_restock_funding.sql.
-- Kecocokan tanggal dan nominal hanya kandidat; periksa bukti asli sebelum rekonsiliasi.
BEGIN TRANSACTION READ ONLY;

-- 1. Restock lama: calon Utilities dan ADVANCE Owner yang sudah ada.
WITH legacy AS (
 SELECT r.id,r.purchased_on,r.supplier,r.note,
        CASE WHEN COUNT(i.id)>0 AND COUNT(i.id)=COUNT(i.unit_cost)
             THEN ROUND(SUM(i.quantity::numeric*i.unit_cost)) END AS amount,
        jsonb_agg(jsonb_build_object('item',i.item_name,'qty',i.quantity,'unit',i.unit,'harga',i.unit_cost)) AS items
 FROM public.restock_events r JOIN public.restock_event_items i ON i.restock_event_id=r.id
 WHERE r.funding_source IS NULL GROUP BY r.id
)
SELECT l.*,
 COALESCE(u.matches,'[]'::jsonb) AS kandidat_utilities,
 COALESCE(f.matches,'[]'::jsonb) AS kandidat_dana_talangan
FROM legacy l
LEFT JOIN LATERAL (
 SELECT jsonb_agg(jsonb_build_object('id',u.id,'tanggal',u.date,'deskripsi',u.description,
  'kategori',u.category,'nominal',u.amount,'sumber_dana',u.funding_source,'owner_id',u.funding_owner_id,
  'linked_owner_entry',f.id) ORDER BY u.id) AS matches
 FROM public.utilities u LEFT JOIN public.owner_financial_entries f ON f.utility_id=u.id
 WHERE u.type='DEBIT' AND u.restock_event_id IS NULL AND u.date=l.purchased_on::text
   AND ROUND(u.amount::numeric)=l.amount
) u ON TRUE
LEFT JOIN LATERAL (
 SELECT jsonb_agg(jsonb_build_object('id',f.id,'owner',o.name,'deskripsi',f.description,'nominal',f.amount,
  'utility_id',f.utility_id,'sudah_dikembalikan',COALESCE((SELECT SUM(p.amount) FROM public.owner_financial_entries p
    WHERE p.related_entry_id=f.id AND p.entry_type='ADVANCE_REPAYMENT'),0)) ORDER BY f.id) AS matches
 FROM public.owner_financial_entries f JOIN public.business_owners o ON o.id=f.owner_id
 WHERE f.entry_type='ADVANCE' AND f.restock_event_id IS NULL AND f.entry_date=l.purchased_on
   AND ROUND(f.amount)=l.amount
) f ON TRUE
ORDER BY l.purchased_on,l.id;

-- 2. Talangan historis, termasuk yang sudah terhubung dengan Utilities.
SELECT f.id,o.name AS owner,f.entry_date,f.amount,f.description,f.utility_id,
 u.date AS utility_date,u.amount AS utility_amount,u.description AS utility_description,u.funding_source,
 COALESCE((SELECT SUM(p.amount) FROM public.owner_financial_entries p WHERE p.related_entry_id=f.id AND p.entry_type='ADVANCE_REPAYMENT'),0) AS repaid,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'date',p.entry_date,'amount',p.amount,'utility_id',p.utility_id) ORDER BY p.entry_date,p.id)
  FROM public.owner_financial_entries p WHERE p.related_entry_id=f.id AND p.entry_type='ADVANCE_REPAYMENT'),'[]'::jsonb) AS payment_history
FROM public.owner_financial_entries f JOIN public.business_owners o ON o.id=f.owner_id
LEFT JOIN public.utilities u ON u.id=f.utility_id
WHERE f.entry_type='ADVANCE' AND f.restock_event_id IS NULL ORDER BY f.entry_date,f.id;

-- 3. Verifikasi restock baru, nominal kas, dan utang Owner dari tautan eksplisit.
SELECT r.id,r.purchased_on,r.funding_source,o.name AS owner,
  f.id AS owner_advance_id,f.amount AS owner_advance_amount,
  COALESCE((SELECT SUM(u.amount) FROM public.utilities u WHERE u.restock_event_id=r.id AND u.type='DEBIT'),0) AS kas_keluar_tercatat,
  COALESCE((SELECT SUM(p.amount) FROM public.owner_financial_entries p WHERE p.related_entry_id=f.id AND p.entry_type='ADVANCE_REPAYMENT'),0) AS talangan_dikembalikan
FROM public.restock_events r LEFT JOIN public.business_owners o ON o.id=r.funding_owner_id
LEFT JOIN public.owner_financial_entries f ON f.restock_event_id=r.id
WHERE r.funding_source IS NOT NULL ORDER BY r.purchased_on,r.id;
COMMIT;
