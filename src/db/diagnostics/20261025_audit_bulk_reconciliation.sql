-- MAHADIMSUM: audit transaksi merchant Bulk / penyesuaian 24 Oktober 2026.
-- SELECT only. Tidak mengubah inventory_items, stock_movements, transaksi, atau master menu.
-- Isi notes berisi VARIANTS sebagai URI-encoded JSON; aplikasi yang menafsirkannya.

SELECT
    t.trx_no,
    t.date AS tanggal_transaksi,
    t.time AS jam_transaksi,
    t.type,
    t.payment_method,
    t.payment_status,
    m.name AS nama_menu,
    m.category AS kategori_menu,
    m.pcs_per_unit AS pcs_per_menu,
    ti.quantity AS jumlah_menu,
    ti.notes AS catatan_dan_snapshot_varian,
    t.subtotal AS harga_sebelum_penyesuaian,
    t.discount AS diskon_tercatat,
    t.grand_total AS revenue_paid,
    (t.grand_total - t.subtotal + COALESCE(t.discount,0)) AS penyesuaian_bertanda
FROM transactions t
JOIN transaction_items ti ON ti.transaction_id = t.id
JOIN menu m ON m.id = ti.menu_id
WHERE t.date = DATE '2026-10-24'
  AND t.payment_status = 'PAID'
  AND t.type = 'BULK'
ORDER BY t.trx_no, ti.id;

-- Validasi satu contoh transaksi merchant. Sesuaikan nomor jika berbeda.
SELECT trx_no, type, payment_status, subtotal, discount, grand_total,
       grand_total - subtotal + COALESCE(discount,0) AS penyesuaian_bertanda
FROM transactions
WHERE trx_no = 'TRX-20261024-0014';
