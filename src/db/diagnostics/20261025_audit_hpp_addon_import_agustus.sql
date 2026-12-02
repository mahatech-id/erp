-- MAHADIMSUM POS | Audit HPP Add On historis Agustus 2026 (READ ONLY)
-- Tidak melakukan INSERT/UPDATE/DELETE dan tidak menyentuh stock_movements.
-- HPP memakai master Add On & harga bahan SAAT INI jika snapshot transaksi belum ada.
-- Jika master/harga bahan belum lengkap, tampilkan alasan dan jangan anggap HPP nol.
WITH matched AS (
 SELECT t.trx_no, t.date, t.type, m.name AS menu_name,
   aia.addon_name, aia.quantity AS addon_qty, aia.unit_price AS addon_price,
   aia.inventory_item_id AS historic_inventory_id,
   aia.quantity_per_addon AS historic_formula,
   ma.inventory_item_id AS master_inventory_id,
   ma.quantity_per_addon AS master_formula,
   CASE WHEN LOWER(m.name) ~ 'dimsum[[:space:]]+satuan' THEN 1::numeric / 6
    WHEN SUBSTRING(LOWER(m.name) FROM '([0-9]+)[[:space:]]*pcs?') IS NOT NULL
      THEN SUBSTRING(LOWER(m.name) FROM '([0-9]+)[[:space:]]*pcs?')::numeric / 6
    WHEN m.pcs_per_unit > 0 THEN m.pcs_per_unit::numeric / 6
    ELSE 1::numeric END AS menu_portion_ratio
 FROM public.transaction_item_addons aia
 JOIN public.transaction_items ti ON ti.id=aia.transaction_item_id
 JOIN public.transactions t ON t.id=ti.transaction_id
 JOIN public.menu m ON m.id=ti.menu_id
 LEFT JOIN LATERAL (
   SELECT MIN(a.inventory_item_id) AS inventory_item_id,
          MIN(a.quantity_per_addon) AS quantity_per_addon
   FROM public.addons a
   WHERE (aia.addon_id IS NOT NULL AND a.id=aia.addon_id)
      OR (aia.addon_id IS NULL AND LOWER(BTRIM(a.name))=LOWER(BTRIM(aia.addon_name)))
   HAVING COUNT(*)=1
 ) ma ON TRUE
 WHERE t.date >= '2026-08-01' AND t.date < '2026-09-01'
   AND t.payment_status='PAID'
), cost_basis AS (
 SELECT matched.*,
   CASE WHEN historic_inventory_id IS NOT NULL AND historic_formula > 0
     THEN historic_inventory_id ELSE master_inventory_id END AS cost_inventory_id,
   CASE WHEN historic_inventory_id IS NOT NULL AND historic_formula > 0
     THEN historic_formula::numeric
     WHEN master_inventory_id IS NOT NULL AND master_formula > 0
     THEN master_formula * menu_portion_ratio
     ELSE NULL END AS unit_formula,
   CASE WHEN historic_inventory_id IS NOT NULL AND historic_formula > 0
     THEN 'SNAPSHOT TRANSAKSI'
     WHEN master_inventory_id IS NOT NULL AND master_formula > 0
     THEN 'ESTIMASI MASTER AKTIF'
     ELSE 'TIDAK ADA REFERENSI' END AS formula_source
 FROM matched
)
SELECT c.trx_no,c.date,c.type,c.menu_name,c.addon_name,c.addon_qty,
       c.addon_price,c.menu_portion_ratio,
       c.formula_source,i.name AS inventory_name,i.unit_price AS current_unit_cost,
       c.unit_formula AS ingredient_per_addon,
       CASE WHEN c.cost_inventory_id IS NOT NULL AND c.unit_formula > 0 AND i.unit_price > 0
            THEN ROUND((c.addon_qty * c.unit_formula * i.unit_price)::numeric,2)
            ELSE NULL END AS estimated_hpp,
       CASE WHEN c.cost_inventory_id IS NULL THEN 'Nama Add On tidak cocok ke Master / tidak ada referensi bahan'
            WHEN c.unit_formula IS NULL OR c.unit_formula <= 0 THEN 'Takaran formula Master belum valid'
            WHEN i.unit_price IS NULL OR i.unit_price <= 0 THEN 'Harga bahan inventory belum diisi (>0)'
            ELSE 'OK' END AS status_hpp
FROM cost_basis c LEFT JOIN public.inventory_items i ON i.id=c.cost_inventory_id
ORDER BY c.date,c.trx_no,c.addon_name;
