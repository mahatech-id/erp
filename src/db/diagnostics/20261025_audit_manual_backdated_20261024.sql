-- MAHADIMSUM POS -- READ-ONLY audit for 2026-10-24 reconciliation.
-- Run in Supabase SQL Editor; this file never mutates inventory or transactions.
-- Check that the backdated Input Manual has status PAID, t.date = 2026-10-24,
-- and actual recorded 'Varian terjual:' SALE stock movements totalling 4pcs.

-- 1) All Manual transactions with their actual per-variant movement quantities.
SELECT
  t.trx_no,
  t.date AS tanggal_penjualan,
  t.time AS jam_transaksi_tersimpan,
  t.type AS sumber,
  t.payment_status AS status,
  u.username AS user_input,
  u.employee_id AS employee_id_user_input,
  ii.name AS bahan,
  SUM(-sm.quantity) AS pcs_terpakai_dari_movement,
  MIN(sm.created_at) AS dicatat_pada
FROM transactions t
LEFT JOIN users u ON u.id = t.cashier_id
LEFT JOIN stock_movements sm ON sm.reference_id = t.trx_no
  AND sm.type = 'SALE' AND sm.quantity < 0
  AND sm.note LIKE 'Varian terjual:%'
LEFT JOIN inventory_items ii ON ii.id = sm.inventory_item_id
  AND LOWER(TRIM(ii.name)) IN ('dimsum','ekado','lumpia')
WHERE t.date = '2026-10-24' AND t.type = 'MANUAL'
GROUP BY t.id,t.trx_no,t.date,t.time,t.type,t.payment_status,u.username,u.employee_id,ii.name
ORDER BY t.trx_no,ii.name;

-- 2) PAID POS/MANUAL variant movements eligible for reconciliation on 24 Oct.
-- Note: Rows with no movements are excluded, as are BULK and VOID transactions.
SELECT
  t.type AS sumber,
  ii.name AS bahan,
  SUM(-sm.quantity) AS total_pcs_terpakai,
  COUNT(DISTINCT t.id) AS jumlah_transaksi
FROM stock_movements sm
JOIN inventory_items ii ON ii.id = sm.inventory_item_id
JOIN transactions t ON t.trx_no = sm.reference_id
WHERE t.date = '2026-10-24'
  AND t.payment_status = 'PAID'
  AND t.type IN ('POS','MANUAL')
  AND sm.type = 'SALE' AND sm.quantity < 0
  AND sm.note LIKE 'Varian terjual:%'
  AND LOWER(TRIM(ii.name)) IN ('dimsum','ekado','lumpia')
GROUP BY t.type,ii.name
ORDER BY t.type,ii.name;
