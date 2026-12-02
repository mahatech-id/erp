# MAHADIMSUM POS — Rekonsiliasi Pembayaran Akhir Ocong September 2026

## Konfirmasi kas
- 7 September: Tunjangan Rp80.000, dibayar terpisah.
- 14 September: Tunjangan Rp110.000, dibayar terpisah.
- 18 September: Gaji terakhir **termasuk tunjangan minggu terakhir** Rp838.000, dibayar riil di luar payroll aplikasi.
- 19 September: Pengembalian kelebihan pembayaran Rp200.000, uang masuk riil.
- Pembayaran akhir bersih Rp638.000 (838.000 − 200.000).
- Total arus kas bersih dari keempat catatan di atas Rp828.000, bukan seluruh hak gaji nominal.

## Klasifikasi data
- Utilities DEBIT tunjangan mingguan Rp80.000 dan Rp110.000 tetap `TUNJANGAN` sehingga tidak dibayar lagi.
- Utilities Gaji Terakhir id=451 tetap `NON_PAYROLL` sebagai pengeluaran kas yang benar-benar sudah dibayar, bukan utang/kasbon.
- KREDIT pengembalian id=497 dihubungkan ke DEBIT gaji id=451 dan diubah *metadata `payroll_kind` saja* menjadi `NON_PAYROLL` untuk mencegah penetralan tunjangan mingguan yang tidak terkait. Nominal, tanggal, deskripsi, category dan aliran kas tidak berubah.
- Pada Generate/Mark Paid September, sistem membaca pembayaran akhir bersih Rp638.000 sebagai uang yang **sudah dibayarkan**, bukan potongan baru, bukan hak gaji tambahan. `bank_transfer_amount` adalah **transfer baru** dan boleh 0 jika seluruh hak sudah dibayar.

## Urutan aman
1. Backup Supabase, jalankan SQL READ-ONLY `src/db/diagnostics/20261102_audit_ocong_sep_payment_READ_ONLY.sql`.
2. Pastikan Utilities #451 Rp838.000 dan #497 Rp200.000, karyawan Ocong, serta tidak ada payroll September yang sudah PAID.
3. Jalankan `src/db/migrations/20261102_ocong_final_salary_refund_reconciliation.sql` melalui Supabase SQL Editor. Bila gagal pengaman, jangan memaksa.
4. Deploy FULL ZIP ke Vercel.
5. Jika ada draft payroll September Ocong, batalkan draft lalu Generate ulang. Tidak perlu menyentuh payroll Agustus PAID.
6. Preview harus menunjukkan Tunjangan terbayar terpisah Rp190.000, Gaji terakhir bersih Rp638.000, serta **sisa transfer** dari hak gaji versi formula dikurangi Rp638.000. Jangan transfer ulang uang yang telah dibayar.

## Laporan keuangan
Perhitungan transfer payroll dan perhitungan biaya di laporan laba/rugi adalah hal berbeda. Jika laporan biaya menjumlahkan `Gaji` Utilities dan biaya payroll PAID, ada risiko biaya tercatat dua kali; audit laporan profit sebelum pembukuan akhir. Query ini tidak membuat arus kas fiktif dan tidak mengubah Utilities kas.

`npm test` lulus pada source ZIP ini. Tidak diuji terhadap Supabase Production.
