-- MAHADIMSUM POS | Diagnostik read-only untuk laporan HPP / profit yang gagal.
-- Jalankan di Supabase SQL Editor. Tidak mengubah transaksi, Master, maupun stok.
-- Ringkasan skema: data yang sebelumnya memicu generic error kini bisa diperiksa.

SELECT
  to_regclass('public.transactions') IS NOT NULL AS transactions_ada,
  to_regclass('public.transaction_items') IS NOT NULL AS transaction_items_ada,
  to_regclass('public.transaction_item_addons') IS NOT NULL AS item_addons_ada,
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='inventory_items' AND column_name='unit_price') AS harga_modal_unit_ada,
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='addons' AND column_name='scale_mode') AS addon_scale_mode_ada;

-- Periksa formula/cost untuk Add On aktif. Jika unit_price = 0, HPP tidak bisa ditentukan.
SELECT am.id, am.name, am.scale_mode, am.quantity_per_addon, am.unit,
       ii.name AS inventory_name, ii.unit AS inventory_unit,
       ii.unit_price,
       CASE WHEN ii.unit_price <= 0 THEN 'PERLU HARGA MODAL'
            WHEN LOWER(BTRIM(am.name)) IN ('nori','chili oil','saus pedas')
                 AND LOWER(BTRIM(ii.unit)) NOT IN ('g','kg') THEN 'UNIT TIDAK COCOK'
            WHEN am.quantity_per_addon <= 0 THEN 'FORMULA TIDAK VALID'
            ELSE 'OK' END AS status_hpp
FROM public.addons am
JOIN public.inventory_items ii ON ii.id=am.inventory_item_id
ORDER BY am.name;

-- Transaksi historis dengan Add On tanpa snapshot inventory (masih dapat diestimasi dari Master).
SELECT LOWER(BTRIM(a.addon_name)) AS addon_name,
       COUNT(*) AS baris_addon_historis,
       SUM(a.quantity) AS qty_addon_historis,
       COUNT(*) FILTER (WHERE a.inventory_item_id IS NULL OR a.quantity_per_addon <= 0) AS baris_perlu_formula_master
FROM public.transaction_item_addons a
JOIN public.transaction_items ti ON ti.id=a.transaction_item_id
JOIN public.transactions t ON t.id=ti.transaction_id
WHERE t.date >= '2026-08-01' AND t.date < '2026-09-01' AND t.payment_status='PAID'
GROUP BY LOWER(BTRIM(a.addon_name))
ORDER BY addon_name;
