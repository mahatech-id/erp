-- MAHADIMSUM POS: AUDIT READ ONLY, 28 OKTOBER 2026
-- BUKAN query untuk mengubah jumlah awal, sisa fisik, status, atau stok.
-- Perhatikan bahwa "estimasi pcs dari label menu" adalah indikasi awal saja.
-- Perhitungan aplikasi menggunakan [[VARIANTS]] per box jika tersedia,
-- termasuk campuran Dimsum/Ekado/Lumpia, dan tidak menghitung double ledger.

-- 1. Daftar item transaksi PAID (cek 8 transaksi dan pengelompokan material)
SELECT t.trx_no,t.date,t.time,t.type,t.payment_status,
       m.name AS menu_name,m.category,ti.quantity AS jumlah_box,
       m.pcs_per_unit,ti.notes,
       COALESCE(sm.total_movement,0) AS movement_pcs_tercatat,
       sm.material AS movement_material
FROM public.transactions t
JOIN public.transaction_items ti ON ti.transaction_id=t.id
JOIN public.menu m ON m.id=ti.menu_id
LEFT JOIN LATERAL (
 SELECT LOWER(TRIM(ii.name)) AS material, SUM(-s.quantity) AS total_movement
 FROM public.stock_movements s
 JOIN public.inventory_items ii ON ii.id=s.inventory_item_id
 WHERE s.reference_id=t.trx_no AND s.type='SALE' AND s.quantity < 0
   AND s.note LIKE 'Varian terjual:%'
   AND LOWER(TRIM(ii.name)) IN ('dimsum','ekado','lumpia')
 GROUP BY LOWER(TRIM(ii.name))
) sm ON TRUE
WHERE t.date='2026-10-28' AND t.payment_status='PAID'
ORDER BY t.time,t.trx_no,m.name;

-- 2. Rekonsiliasi jumlah transaksi dan pendapatan (tidak mengubah data)
SELECT COUNT(*) AS transaksi_paid,
       COALESCE(SUM(grand_total),0) AS pendapatan_paid
FROM public.transactions
WHERE date='2026-10-28' AND payment_status='PAID';

-- 3. Data awal / fisik pegawai (untuk memastikan sisa 45)
SELECT a.id AS attendance_id, e.name AS pegawai,a.date,a.check_in,a.check_out,
       a.check_in_dimsum AS awal_dimsum,a.check_out_dimsum AS fisik_dimsum,
       a.check_in_ekado,a.check_out_ekado,
       a.check_in_lumpia,a.check_out_lumpia
FROM public.attendance a
JOIN public.employees e ON e.id=a.employee_id
WHERE a.date='2026-10-28' AND a.check_in IS NOT NULL
ORDER BY a.id;
