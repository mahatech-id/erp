-- MAHADIMSUM POS — AUDIT READ-ONLY: dua POS 21 Oktober 2026 yang belum teralokasi.
-- Tidak mengubah transaksi, stok, absensi, payroll, ataupun utilities.
-- Jalankan query 1 dan 2 secara terpisah di Supabase SQL Editor.

-- QUERY 1 — Periksa POS, kasir, varian, dan stock movement SALE untuk dua transaksi.
SELECT t.id AS transaction_id, t.trx_no, t.date, t.time, t.type, t.payment_status,
       t.cashier_id, u.username AS akun_kasir, u.employee_id AS pegawai_akun_kasir,
       e.name AS nama_pegawai_kasir,
       COALESCE(items.rincian_menu, '[tidak ada item]') AS rincian_menu,
       COALESCE(mov.qty_movement_dimsum, 0) AS pcs_movement_dimsum,
       COALESCE(mov.jumlah_baris_movement, 0) AS jumlah_baris_movement,
       COALESCE(mov.rincian_movement, '[tidak ada movement varian Dimsum]') AS rincian_movement
FROM public.transactions t
LEFT JOIN public.users u ON u.id = t.cashier_id
LEFT JOIN public.employees e ON e.id = u.employee_id
LEFT JOIN LATERAL (
  SELECT STRING_AGG(m.name || ' x' || ti.quantity::text ||
                    ' [pcs_per_unit=' || COALESCE(m.pcs_per_unit::text, '-') ||
                    ', notes=' || COALESCE(ti.notes, '') || ']', ' | ' ORDER BY ti.id) AS rincian_menu
  FROM public.transaction_items ti
  JOIN public.menu m ON m.id = ti.menu_id
  WHERE ti.transaction_id = t.id
) items ON TRUE
LEFT JOIN LATERAL (
  SELECT SUM(-sm.quantity) AS qty_movement_dimsum,
         COUNT(*) AS jumlah_baris_movement,
         STRING_AGG('id=' || sm.id::text || ', qty=' || (-sm.quantity)::text ||
                    ', note=' || COALESCE(sm.note,''), ' | ' ORDER BY sm.id) AS rincian_movement
  FROM public.stock_movements sm
  JOIN public.inventory_items ii ON ii.id = sm.inventory_item_id
  WHERE sm.reference_id = t.trx_no
    AND sm.type = 'SALE' AND sm.quantity < 0
    AND sm.note LIKE 'Varian terjual:%'
    AND LOWER(TRIM(ii.name)) = 'dimsum'
) mov ON TRUE
WHERE t.trx_no IN ('TRX-20261021-0051', 'TRX-20261021-0061')
ORDER BY t.trx_no;

-- QUERY 2 — Status alokasi berdasarkan aturan aplikasi SESUDAH PATCH.
-- Gunakan hasil ini untuk memastikan ada shift dan status PAID; hanya SELECT.
WITH target AS (
  SELECT t.id, t.trx_no, t.date, t.time, t.type, t.payment_status,
         t.cashier_id, u.employee_id AS cashier_employee_id
  FROM public.transactions t
  LEFT JOIN public.users u ON u.id=t.cashier_id
  WHERE t.trx_no IN ('TRX-20261021-0051', 'TRX-20261021-0061')
), candidates AS (
  SELECT t.*, a.id AS attendance_id, a.employee_id AS shift_employee_id,
         e.name AS shift_employee_name, a.check_in, a.check_out,
         CASE WHEN a.id IS NULL OR t.time IS NULL THEN FALSE
              WHEN a.check_out IS NULL THEN t.time >= a.check_in
              WHEN a.check_out < a.check_in THEN t.time >= a.check_in OR t.time <= a.check_out
              ELSE t.time >= a.check_in AND t.time <= a.check_out
         END AS within_shift
  FROM target t
  LEFT JOIN public.attendance a ON a.date=t.date AND a.check_in IS NOT NULL
  LEFT JOIN public.employees e ON e.id=a.employee_id
), agg AS (
  SELECT trx_no,date,time,type,payment_status,cashier_id,cashier_employee_id,
         COUNT(attendance_id) AS count_shifts,
         COUNT(attendance_id) FILTER (WHERE within_shift) AS matching_time_shifts,
         COUNT(attendance_id) FILTER (WHERE cashier_employee_id=shift_employee_id) AS same_employee_shifts,
         COUNT(attendance_id) FILTER (WHERE cashier_employee_id=shift_employee_id AND within_shift) AS same_employee_time_shifts,
         STRING_AGG('attendance_id=' || attendance_id || ' ' || COALESCE(shift_employee_name,'?') ||
                    ' (' || check_in || ' - ' || COALESCE(check_out,'BELUM OUT') || ')' ||
                    CASE WHEN within_shift THEN ' [JAM COCOK]' ELSE '' END,
                    ' | ' ORDER BY attendance_id) AS shifts
  FROM candidates
  GROUP BY trx_no,date,time,type,payment_status,cashier_id,cashier_employee_id
)
SELECT *, CASE
  WHEN payment_status <> 'PAID' THEN 'BELUM PAID: tidak masuk perhitungan penjualan PAID'
  WHEN count_shifts = 0 THEN 'BELUM ADA SHIFT: data penjualan tetap PAID, atribusi bahan per pegawai belum bisa dilakukan'
  WHEN type = 'POS' AND same_employee_time_shifts = 1 THEN 'TERALOKASI: kasir pegawai dan jam shift cocok'
  WHEN type = 'POS' AND same_employee_time_shifts > 1 THEN 'PERLU VERIFIKASI: beberapa shift kasir cocok'
  WHEN type = 'POS' AND cashier_employee_id IS NOT NULL AND same_employee_shifts = 1
    THEN 'TERALOKASI: kasir pegawai, satu shift per tanggal, input setelah closing diperbolehkan'
  WHEN type = 'POS' AND cashier_employee_id IS NOT NULL
    THEN 'PERLU VERIFIKASI: kasir terhubung ke pegawai yang tidak punya shift tunggal tanggal itu'
  WHEN type = 'POS' AND matching_time_shifts = 1 THEN 'TERALOKASI: kasir Admin, satu shift cocok jam'
  WHEN type = 'POS' AND matching_time_shifts > 1 THEN 'PERLU VERIFIKASI: Admin dan beberapa shift cocok jam'
  WHEN type = 'POS' AND count_shifts = 1 THEN 'TERALOKASI: kasir Admin, satu shift tanggal bisnis meskipun setelah closing'
  WHEN type IN ('MANUAL','BULK') AND same_employee_time_shifts = 1 THEN 'TERALOKASI: jam pegawai cocok'
  WHEN type IN ('MANUAL','BULK') AND count_shifts = 1 THEN 'TERALOKASI: input historis, satu shift tanggal bisnis'
  WHEN type IN ('MANUAL','BULK') AND matching_time_shifts = 1 THEN 'TERALOKASI: satu shift cocok jam'
  ELSE 'PERLU VERIFIKASI: beberapa shift/jenis transaksi tidak bisa dipastikan'
END AS hasil_patch
FROM agg ORDER BY trx_no;

-- Catatan:
-- 1. Dua nomor transaksi yang belum tercatat sebelumnya adalah penjualan BARU,
--    bukan perintah menjalankan INSERT lagi. Jangan mengulang injeksi transaksi.
-- 2. Query ini tidak menghitung tambahan saldo inventory; audit qty SALE
--    existing di query 1, fallback item dipakai laporan jika movement tidak ada.
-- 3. Hasil TERALOKASI baru berlaku di laporan setelah source ini di-deploy.
