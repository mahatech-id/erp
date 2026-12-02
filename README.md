## 2026-12-02 — MAHADIMSUM POS V2 multi-cabang Alpha 2 (integrasi ke ZIP terbaru, STAGING ONLY)

- Basis kode: `e-mahadimsum-main(1).zip` 2 Desember 2026. Perubahan existing termasuk pengeluaran saat Clock Out, monitoring pegawai, stok minus, Kas Profit Sharing, dan hotfix login/payslip dipertahankan. Ringkasan: [Implementation Status](docs/MAHADIMSUM_POS_V2_IMPLEMENTATION_STATUS.md); [Runbook Staging](docs/MAHADIMSUM_POS_V2_STAGING_DEPLOYMENT.md).
- Memasukkan layanan SUPERADMIN, registry cabang, pemilihan cabang, isolasi database PostgreSQL per schema, konfigurasi dan receipt cabang, distribusi selektif oleh SUPERADMIN, dan laporan penjualan konsolidasi awal. **Belum lulus seluruh 69 AC P0; jangan deploy ke production.** Perubahan V2 hanya diperbolehkan pada staging sampai uji integrasi/regresi lengkap.
- Verifikasi source-level: `npm test` lulus 116 cek regresi offline ditambah 4 cek V2; `npm run test:vercel` lulus. Integrasi database, QRIS dan PDF nyata belum diuji. File `package-lock.json` lama sengaja tidak diikutkan karena tidak cocok dengan dependencies terbaru (`pg`, `web-push`); generate ulang menggunakan `npm install` di staging dan commit sebelum `npm ci` / Vercel Preview.
- Konfigurasi cabang harus independen. SUPERADMIN dapat mendistribusikan komponen yang ditentukan secara eksplisit; Admin/Staff dilarang cross-cabang. Fitur yang belum lengkap dan risiko dicatat secara terbuka di dokumen status.

---

## 2026-11-18 — Hotfix startup/login: missing payslip-version.js

- Full ZIP sebelumnya berisi `src/services/payslip-version.js`, tetapi Patch Profit Sharing Kas tidak menyertakan modul dari rilis sebelumnya. Error production membuktikan file tidak tersedia saat startup; penyebab persis hilangnya file (repo/patch/bundle) belum terverifikasi. Ini modul lokal, bukan dependency npm.
- Server tidak lagi mengimpor modul diagnostik payslip saat startup. Marker renderer dipertahankan sebagai konstanta build di server dan generator PDF; router admin mengambilnya dari generator yang sudah diimpor. File marker lama dipertahankan untuk kompatibilitas pengujian. Tidak ada perubahan layout PDF atau perhitungan.
- `/api/health` menampilkan `startupVersion: 20261118-startup-hotfix-v1`, selain `ownerCashVersion: 20261118-sales-cash-v1`. `payslipRendererVersion` adalah marker build yang diharapkan, bukan jaminan file PDF dapat dirender. Tes `node tests/source-module-closure.js` memeriksa resolusi seluruh import lokal literal; tes startup memaksa modul diagnostik tidak tersedia. Pengujian startup dengan stub, bukan login nyata pada production.
- Deploy Full ZIP ke root repo yang sama (jangan menaruh folder proyek di dalam root). Pastikan file baru turut di-commit, deploy commit baru (bukan redeploy commit lama), verifikasi health dan login Admin/Staff, Profit Sharing Kas, dan payslip. Jika perlu gunakan rollback ke deployment terakhir yang login berhasil untuk pemulihan segera. Tidak ada SQL/migrasi.
- Hotfix Patch ditujukan untuk repo yang telah menerima semua rilis sebelumnya; menyertakan ulang modul marker serta aset logo dan modul Kas. Jika tidak yakin, gunakan Full ZIP.

## 2026-11-18 — Pemisahan Kas Profit Sharing dan Dashboard

- Dashboard tetap 6 KPI dan range tanggal yang sama. Utilities `OWNER_ADVANCE` (pembelian langsung dibayar Owner) dan pengembalian talangan (relasi `ADVANCE_REPAYMENT` atau kategori persis `Pengembalian Dana Talangan`) dikecualikan dari total dan rincian pengeluaran Dashboard. Utilities asli tidak dihapus atau diubah.
- Card Kas pada Profit Sharing menampilkan estimasi kas hasil penjualan kumulatif dari transaksi PAID pertama sampai hari ini WIB, tanpa mengikuti filter Owner. Rumus: penjualan Cash + QRIS - Utilities bersih yang termasuk Dashboard - transfer payroll tambahan - pembayaran talangan aktual - bagi hasil ditransfer - pengembalian modal - pinjaman Owner dicairkan + pelunasan pinjaman Owner aktual. Offset nonkas tidak ditambahkan; talangan belum dibayar tidak dikurangkan. Setoran modal, saldo awal rekening, dan dana masuk Owner yang belum terklasifikasi sebagai penerimaan aktual tidak dimasukkan; ini bukan saldo bank live atau laba akuntansi.
- Semua `ADVANCE_REPAYMENT` dalam periode dihitung dari ledger Owner, baik terhubung ke Utilities maupun historis (tanpa relasi restock). Utilities pelunasan yang ditandai tidak dihitung ulang; tidak membuat transaksi baru, termasuk untuk talangan historis yang telah LUNAS. Baris pengembalian dengan kategori standar tanpa ledger pasangan tidak otomatis dihitung dari Utilities; tampilkan ID untuk audit. Kandidat duplikat kategori lain, pembayaran belum terhubung, talangan asal tanpa relasi, dan payroll belum direkonsiliasi diberi peringatan. Jangan menganggap kartu identik dengan rekening sebelum histori direkonsiliasi.
- Endpoint read-only `/api/admin/profit-sharing/cash-summary` (izin utilities.view). Penanda `/api/health`: `ownerCashVersion: 20261118-sales-cash-v1`. Tidak ada migrasi SQL atau perubahan payroll, HPP, stok, maupun ledger historis. Tes simulasi owner-sales-cash dijalankan lewat npm test.
- File: `src/services/dashboard-expenses.js`, `src/services/owner-sales-cash.js`, `src/routes/owner-finance.js`, `src/server.js`, `public/admin.html`, `public/profit-sharing.js`, `public/profit-sharing.css`, `tests/owner-sales-cash.js`, `tests/profit-sharing-row-payments.js`, `tests/profit-sharing-bulk-upload.js`, `package.json`, `README.md`.

## 2026-11-15 — Payslip: simetri rincian Kasbon, Mines dan Utilities

- Rincian Kasbon dan Mines memakai urutan enam baris yang sama termasuk komponen bernilai nol, padding horizontal 8 pt, nominal rata kanan, baris alternatif abu-abu muda dan saldo akhir tebal.
- Riwayat Utilities dan penyelesaian memakai empat kolom tetap (Tanggal, Jenis / penyelesaian, Keterangan, Nominal). Keterangan panjang dibungkus; header tabel dan identitas perusahaan diulang pada halaman lanjutan; total tetap mengikuti snapshot payroll.
- Gunakan minus ASCII (`-Rp...`) yang kompatibel dengan font standar Helvetica/PDFKit, bukan minus Unicode yang dapat salah dirender.
- Layout ringkasan Talenta, logo embedded, font, palet dan siklus tunjangan Senin–Minggu dipertahankan. Tidak ada perubahan SQL, perhitungan payroll, nominal atau snapshot.
- File diubah: `src/services/payslip.js`, `tests/payslip-layout-unified-utilities.js`, `README.md`. Tes geometri mock termasuk contoh November dan riwayat panjang lulus; render PDFKit asli perlu diuji di lingkungan dengan dependensi terpasang.

## 2026-11-15 — Penyempurnaan desain payslip PDF dan akses pegawai

- PDF A4 portrait, header dan panel take-home pay marun, tabel kehadiran berulang pada halaman lanjutan, rincian tunjangan mingguan dalam tabel. Arsip lama mengikuti identitas visual baru, tetapi tetap menggunakan rincian snapshot/version lama.
- Profile pegawai hanya menampilkan daftar periode slip gaji, dengan Lihat PDF (inline browser) dan Unduh PDF (attachment); hak akses payroll sendiri APPROVED/PAID tetap berlaku. Arsip lintas tahun dipertahankan.
- Tidak ada perubahan perhitungan, saldo, snapshot, schema atau query migrasi Supabase. Excel admin tetap tersedia.
- File berubah: `src/services/payslip.js`, `src/routes/admin.js`, `public/staff.html`, `tests/payslip-pdf-safety.js`, `README.md`.

## 2026-11-15 — Iki: koreksi saldo Kasbon bawaan November (NON-KAS)

- Payroll PAID Oktober #28 tetap Rp666.500; settlement, snapshot, saldo bank, data absensi dan kolom penyesuaian historis tidak diubah. Kolom baru `late_carry_reclassified_to_kasbon` pada penyesuaian manual memindahkan bagian tagihan keterlambatan yang ditunda ke saldo Kasbon pembuka periode berikutnya. Settlement Kasbon PAID berikutnya mengurangi saldo tersebut secara normal, tanpa DEBIT/KREDIT Utilities buatan.
- SQL khusus Iki di `src/db/diagnostics/20261115_iki_carry_reclassification_GUARDED.sql` memeriksa Payroll #28, data penyesuaian, settlement dan memastikan belum ada payroll aktif November atau setelahnya. Jalankan sebelum redeploy; `src/db/migrations/20261115_payroll_carry_reclassification.sql` hanya migrasi struktur generik, bukan koreksi data pegawai.
- `src/db/diagnostics/20261115_iki_allowance_kind_GUARDED.sql` mengklasifikasikan DEBIT UM Transport Iki 10 Nov Rp60.000 sebagai TUNJANGAN setelah validasi data dan mencatat histori edit; tidak mengubah kas. Pasangan DEBIT/KREDIT Rp97.000 belum diasumsikan sebagai pelunasan transaksi tertentu dan tidak diubah, hasil audit harus diperiksa sebelum Mark Paid jika klasifikasinya belum konsisten.
- Rincian mingguan memakai pembayaran bersih: DEBIT TUNJANGAN dikurangi KREDIT TUNJANGAN, minimal nol. Refund ditautkan ke minggu hanya jika ada referensi DEBIT atau minggu eksplisit; refund yang belum dipetakan ditampilkan terpisah dan tetap mengurangi total pembayaran bersih. Snapshot PAID tidak dihitung ulang.
- Target dari data audit 1–15 November jika seluruh klasifikasi Utilities konsisten: saldo Kasbon Rp438.500, late carry Rp0, penyesuaian gapok November Rp243.021, tunjangan dibayar terpisah Rp60.000, potongan kasbon sementara Rp256.979, sisa Kasbon Rp181.521, Net Pay Rp0. Hitung ulang dari data terbaru sebelum menyimpan payroll; angka bersifat sementara.
- File diubah: `src/services/payroll-manual-adjustments.js`, `src/services/payroll-utilities.js`, `src/services/payroll-weekly-allowance.js`, `src/services/payslip.js`, `src/db/schema.postgres.sql`, `src/db/bootstrap.js`, `public/admin.html`, `package.json`, `README.md`. File ditambah: `src/db/migrations/20261115_payroll_carry_reclassification.sql`, `src/db/diagnostics/20261115_iki_carry_reclassification_GUARDED.sql`, `src/db/diagnostics/20261115_iki_allowance_kind_GUARDED.sql`, `tests/payroll-iki-november-carry.js`. Tidak ada file dihapus.

---

## 2026-11-14 — Dashboard: posisi rincian pengeluaran di bawah grafik

- Memindahkan tabel Rincian Pengeluaran ke bawah kedua grafik Produk / Menu Terlaris dan Produk / Menu Paling Sedikit Terjual, sebelum Item Perlu Restock.
- Enam card, filter tanggal, tabel pengeluaran, grafik, rekomendasi restock, API, dan seluruh rumus keuangan tetap sama. Tidak ada migrasi SQL.
- File diubah: `public/admin.html`, `tests/dashboard-expense-details.js`, `README.md`. Tidak ada file ditambah atau dihapus.

---

## 2026-11-14 — Dashboard: pertahankan enam card, tambah rincian pengeluaran

- Mengembalikan enam card Dashboard dan urutan aslinya: Pendapatan Bersih, Total Pengeluaran, Pendapatan Cash, Pendapatan QRIS, Jumlah Pcs Dimsum Terjual, dan Jumlah Transaksi (PAID). Grid desktop tiga kolom, responsif di layar sempit. Grafik produk terlaris/paling sedikit terjual dan daftar item perlu restock tetap tersedia.
- Tabel Rincian Pengeluaran ditempatkan langsung di bawah enam card, mengikuti filter tanggal Dashboard. Tanda minus untuk pengeluaran dan plus untuk pengembalian/kredit sesuai card Total Pengeluaran asli. Footer dan card menggunakan nilai backend yang sama; Payroll yang sudah tercatat di Utilities tidak ditambahkan ulang.
- Koreksi ini menggantikan rancangan tiga card di catatan sebelumnya. Backend, rumus laporan, dan audit data historis tidak diubah. Tidak ada SQL migration baru atau integrasi otomatis Restock/Utilities/Owner.
- File diubah: `public/admin.html`, `tests/dashboard-expense-details.js`, `README.md`. Tidak ada file ditambah atau dihapus.

---

## 2026-11-14 — Dashboard keuangan ringkas dan audit data lama Restock/Owner

- Dashboard hanya menampilkan tiga card: Pendapatan Kotor (Cash + QRIS, dengan rincian kedua metode), Total Pengeluaran, dan Pendapatan Bersih. Grafik penjualan, jumlah pcs/transaksi, dan saran restock tidak lagi ditampilkan pada Dashboard; API lama dan menu terkait dipertahankan.
- Tabel Rincian Pengeluaran menampilkan tanggal, kategori, deskripsi dan nilai bersih per transaksi berdasarkan filter Dashboard (default hari ini). DEBIT positif, KREDIT negatif; total tabel menggunakan perhitungan yang sama dengan card. Gaji tambahan hanya berasal dari rekonsiliasi Payroll PAID dan tetap menggunakan akhir periode payroll, bukan mengklaim tanggal transfer bank.
- Riwayat Restock dan Profit Sharing tidak ditambahkan lagi ke total pengeluaran karena dapat merupakan catatan dari biaya Utilities yang sama. Tidak mengubah basis laporan atau mengurangi/menambah saldo, stok, Payroll, atau Utilities. Integrasi input otomatis belum diaktifkan; audit data historis terlebih dahulu.
- `src/db/diagnostics/20261114_audit_restock_owner_utilities_READ_ONLY.sql` membandingkan bukti Restock, Utilities, dan ledger Owner. Kandidat tanggal/nominal perlu konfirmasi manual, termasuk transaksi terpisah/gabungan. Tidak ada migrasi database baru.
- File diubah: `public/admin.html`, `src/routes/admin.js`, `package.json`, `README.md`. File ditambah: `src/services/dashboard-expenses.js`, `tests/dashboard-expense-details.js`, `src/db/diagnostics/20261114_audit_restock_owner_utilities_READ_ONLY.sql`. Tidak ada file dihapus.

---

### 13 November 2026 — Hotfix Supabase 42P18 pada pengelolaan akun Staff

- Gejala di Supabase Logs: `could not determine data type of parameter $2` / SQLSTATE `42P18` pada pemeriksaan keterhubungan `users.employee_id` ketika Admin menambah atau mengedit pengguna Staff.
- Penyebab: kondisi SQL `(? IS NULL OR u.id <> ?)` menjadi `($2 IS NULL OR u.id <> $3)` pada adapter PostgreSQL. Parameter `$2` berdiri sendiri tanpa informasi tipe data, sehingga PostgreSQL menolak query dalam tahap `PARSE`.
- Solusi: saat **tambah** akun Staff, cek duplikasi dengan satu parameter `employee_id` saja; saat **edit**, tambahkan syarat `u.id <> ?` dengan satu parameter tambahan `user_id`. Tidak ada lagi placeholder `? IS NULL` yang tidak bisa diketik PostgreSQL.
- Tes regresi `tests/staff-employee-link-management.js` sekarang memeriksa SQL hasil konversi `$n`, jumlah parameter, pembuatan akun baru, penyuntingan akun lama, penyimpanan ulang relasi sendiri, dan penolakan dua akun Staff aktif pada pegawai yang sama.
- Perbaikan hanya pada query; **tidak ada perubahan skema, data users, Payroll, Utilities, absensi, atau kewajiban GPS**. Tidak perlu menjalankan SQL manual, menghapus/membuat ulang akun, atau membuat ulang payslip.
- File berubah: `src/routes/admin.js`, `tests/staff-employee-link-management.js`, `README.md`; tidak ada file lain ditambah atau dihapus.

---

## 2026-11-13 — Konfirmasi GPS Staff bisa dicoba ulang tanpa refresh; dukungan browser komputer

- Saat Staff menekan **Masuk ke aplikasi**, backend memvalidasi username/password terlebih dahulu. Jika benar tetapi belum ada posisi (HTTP `428`), aplikasi selalu membuka dialog konfirmasi **Izinkan lokasi untuk login Staff**; user menekan **Izinkan lokasi** untuk memicu `navigator.geolocation.getCurrentPosition()` langsung dari klik (user gesture).
- Saat Staff memilih **Tidak izinkan** di browser atau membatalkan dialog, **tidak ada sesi login**. Pesan kegagalan tampil dan tombol **Masuk** tetap aktif. Pada percobaan berikutnya dialog aplikasi muncul lagi **tanpa reload/refresh halaman**. Tidak ada kredensial atau data lokasi yang disimpan di localStorage.
- **Batasan perangkat/browser:** izin yang sudah diblokir permanen tidak dapat di-reset dari JavaScript, sehingga pop-up izin bawaan sistem bisa tidak muncul lagi. Dialog aplikasi tetap muncul, disertai instruksi mengubah Lokasi menjadi Izinkan pada pengaturan situs/aplikasi/OS; setelah diizinkan, Staff dapat mencoba ulang tanpa reload.
- **Komputer desktop/laptop:** akun Staff dapat login melalui Chrome/Edge/Safari pada HTTPS jika browser bisa memberi koordinat dengan akurasi sesuai validasi server (**maksimum 5 km**) dan izin lokasi aktif di browser serta Windows/macOS. Tidak ada pengecualian lokasi untuk desktop, dan Admin tidak diminta GPS.
- Endpoint `POST /api/auth/login`, relasi Staff–pegawai, keamanan sesi, GPS shift, payroll, Utilities, dan transaksi tidak diubah. Tidak ada migrasi database.
- File **diubah**: `public/index.html`, `tests/staff-login-gps-required.js`, `README.md`. Tidak ada file ditambah/dihapus.

---

## 2026-11-13 — GPS wajib pada tombol Masuk untuk akun Staff


### 13 November 2026 — Perbaikan akun Staff belum terhubung pegawai

- Gejala: login Staff berhenti dengan **“Akun Staff belum terhubung dengan pegawai”** meskipun username/password benar. Penyebab: kolom `users.employee_id` kosong; menu Admin → Pengguna → Edit sebelumnya **tidak** menyediakan pilihan pegawai untuk memperbaiki akun lama. Ini bukan masalah GPS.
- Admin kini bisa membuka **Pengguna → Edit** pada akun yang sama lalu memilih **Pegawai terhubung** dari master Karyawan; akun lama tidak perlu dihapus atau dibuat ulang. Daftar Pengguna menampilkan nama pegawai dan memperjelas status akun STAFF tanpa relasi.
- Saat tambah maupun edit, backend mewajibkan pegawai aktif bagi role STAFF, memeriksa ID yang valid, dan menolak satu pegawai dihubungkan ke dua akun STAFF aktif untuk menghindari kerancuan absensi dan penjualan. Tidak ada pengaitan otomatis berdasarkan username karena nama bukan identitas unik.
- Pesan login kini menjelaskan langkah pemulihan. Setelah link disimpan, Staff harus login ulang dan **tetap wajib mengizinkan GPS pada saat tombol Masuk ditekan**. Admin tetap tidak diwajibkan GPS.
- Password tidak dicatat di audit CREATE/UPDATE pengguna. Tidak ada migrasi SQL, penghapusan payroll, perubahan Utilities, atau perubahan data absensi/penjualan.
- File berubah: `src/routes/admin.js`, `src/routes/auth.js`, `public/admin.html`, `package.json`, `README.md`; ditambah `tests/staff-employee-link-management.js`.


- Akun **STAFF** kini harus memberikan izin lokasi pada saat menekan **Masuk ke aplikasi**. Backend mengembalikan `428 STAFF_GPS_REQUIRED` setelah kredensial benar tetapi **belum membuat sesi** sampai menerima koordinat GPS yang valid. Jika izin ditolak, GPS mati, atau verifikasi gagal, Staff tetap di halaman login dan tidak mendapatkan sesi.
- Untuk browser/PWA yang memerlukan user gesture, tombol Masuk bisa ditekan lagi; percobaan ulang meminta GPS langsung (tanpa menunggu preflight autentikasi kedua). Pesan penolakan GPS ditampilkan jelas.
- Akun **ADMIN** tetap login tanpa meminta GPS. Setelah login Staff sukses, tidak ada lagi tombol izin GPS kedua di halaman Staff; sesi memanfaatkan verifikasi saat login. Pemeriksaan ulang setelah 120 detik dan pemantauan lokasi saat shift tetap berlaku.
- Sesi Staff lama yang belum memverifikasi GPS **saat login** akan diarahkan untuk masuk ulang. Validasi GPS tidak berarti server dapat membuktikan posisi fisik perangkat; server hanya memvalidasi data lokasi yang dikirim browser.
- Data Payroll, Utilities, absensi historis, harga, dan laporan tidak diubah; tidak perlu migrasi SQL ataupun membuat ulang payslip.
- File diubah: `src/routes/auth.js`, `public/index.html`, `public/staff.html`, `tests/dashboard-compact-staff-pwa.js`, `tests/staff-gps-mandatory-access.js`, `package.json`, `README.md`. File ditambahkan: `tests/staff-login-gps-required.js`. Tidak ada file dihapus.

---

## 2026-11-13 — Dashboard lebih ringkas dan login Staff aplikasi terpasang

- Kartu Dashboard bertuliskan **Total Pengeluaran** saja; perhitungan tetap mencakup Utilities bersih dan pembayaran Payroll PAID yang belum tercakup Utilities. Baris rincian bawah kartu disembunyikan.
- Hilangkan kartu peringatan **Periksa pencatatan transfer payroll** dari Dashboard. Metadata audit rekonsiliasi di backend tetap tersedia dan nominal pengeluaran tidak diubah.
- Hapus paragraf penjelasan panjang tentang pemantauan lokasi dari tampilan **Staff → Absensi** saja. Verifikasi GPS dan pemantauan selama shift **tetap berjalan** seperti sebelumnya.
- Memperbaiki pengalaman masuk akun Staff dari PWA terpasang di Android/iPhone: verifikasi GPS pertama dijalankan setelah tombol **Aktifkan GPS & Lanjutkan** ditekan, bukan permintaan otomatis saat halaman dibuka. Jika izin/perangkat/jaringan gagal pada percobaan awal, sesi Staff tidak langsung dihapus; layar tetap terkunci dan menampilkan panduan retry. API operasional Staff tetap memerlukan bukti GPS yang terverifikasi server. Pencabutan izin lokasi setelah berhasil aktif tetap memicu pemutusan sesi.
- Tidak mengubah perhitungan Payroll, Utilities, saldo, transaksi maupun status PAID; tidak membutuhkan migrasi SQL atau generate ulang payslip. Aplikasi terpasang menggunakan penyimpanan/sesi tersendiri, khususnya di iOS, sehingga login ulang di ikon PWA berbeda dari tab Safari.
- File diubah: `public/admin.html`, `public/staff.html`, `tests/staff-gps-mandatory-access.js`, `tests/staff-location-automatic.js`, `package.json`, `README.md`. File ditambahkan: `tests/dashboard-compact-staff-pwa.js`. Tidak ada file dihapus.

---

## 2026-11-12 — Rincian tunjangan mingguan pada build Supabase Advisor Hardening

- Menggabungkan fitur **Rincian UM & Transport per minggu** dari update payslip terakhir ke **ZIP MAHADIMSUM_POS_Supabase_Advisor_Hardening_Vercel** yang diunggah. Seluruh migrasi, pengamanan RLS, dan perubahan Supabase Advisor Hardening tetap dipertahankan.
- Di **Preview Payroll Admin** dan PDF payslip untuk payroll reguler baru, setiap minggu ditampilkan: periode tanggal (termasuk lintas bulan), hari Clock In, uang makan, transport, total hak, pembayaran mingguan di Utilities, selisih pembayaran, dan status dibayar terpisah/digabung dengan gaji.
- Contoh Iki Oktober 2026: 29 Sep–5 Okt = Rp120.000; 6–12 Okt = Rp120.000; 13–19 Okt = Rp0; 20–31 Okt = Rp160.000. Total rincian mingguan Rp400.000. Utilities 6 dan 18 Oktober masing-masing Rp121.000, sehingga terbayar Rp242.000 dan sisa menurut rincian Rp158.000. Angka Utilities historis dipertahankan apa adanya.
- **Batasan akuntansi:** Rincian ini bersifat **read-only untuk rekonsiliasi**. Selisih hak tunjangan mingguan dengan formula payroll bulanan ditampilkan dan **tidak otomatis mengubah Net Pay**, Utilities, status PAID, atau menciptakan pembayaran baru. Periode yang sudah PAID tetap menggunakan snapshot historis. Pengaturan efektif alokasi lintas bulan perlu audit agar tidak menghitung hari yang sama dua kali.
- Tidak mengubah data Supabase, tidak memerlukan SQL migration baru, dan tidak menghapus pembaruan sebelumnya. Riwayat perubahan tetap di README.md (tanpa changelog terpisah).
- Pemeliharaan kompatibilitas dari ZIP yang diunggah: endpoint filter `attendance/status-options` dan filter `status` dipulihkan dari implementasi sebelumnya; fixture SQL audit **read-only** yang hilang dikembalikan; pengujian payroll/payslip lama diselaraskan dengan implementasi yang sudah ada. Tidak ada perubahan penghitungan uang akibat perubahan kompatibilitas ini.
- File **diubah**: `src/services/payroll.js`, `src/services/payslip.js`, `public/admin.html`, `src/routes/attendance.js`, `package.json`, `README.md`, `tests/payroll-actions-regression.js`, `tests/payroll-cancel-utilities-edit.js`, `tests/payroll-credited-hours-and-payslip.js`, `tests/payslip-layout-unified-utilities.js`.
- File **ditambahkan**: `src/services/payroll-weekly-allowance.js`, `tests/payroll-weekly-allowance-slip.js`, `src/db/diagnostics/20261031_payroll_utilities_no_auto_credit.sql` (READ ONLY). Tidak ada file dihapus.

---

## Pembaruan 2 November 2026 — Kasbon/Mines Agustus tidak masuk payroll September sebelum penyelesaian Agustus

## Pembaruan 2 November 2026 — Bulk Upload Profit Sharing (Excel / CSV)

- Menu **Admin → Profit Sharing** sekarang memiliki tombol **Upload Bulk Excel** dan **Upload Bulk CSV** serta template masing-masing. Template Excel menyediakan sheet `Transaksi Owner` untuk data dan `Panduan` untuk daftar jenis transaksi.
- Kolom: `date, owner, entry_type, amount, description, related_entry_id`. Tanggal wajib `YYYY-MM-DD`; owner menggunakan `BOY` atau `YOGO`; jumlah harus rupiah bulat positif; keterangan 4–500 karakter. `related_entry_id` wajib untuk tiga jenis pengembalian/pelunasan dan harus merujuk ID transaksi asal yang **sudah tersimpan**.
- `entry_type` yang diterima: `CAPITAL` (Setoran Modal), `CAPITAL_RETURN` (Pengembalian Modal), `ADVANCE` (Dana Talangan Owner), `ADVANCE_REPAYMENT` (Pengembalian Talangan), `LOAN` (Pinjaman Owner), `LOAN_REPAYMENT` (Pelunasan Pinjaman Owner). **Bagi hasil yang sudah ditransfer (`PROFIT_PAYOUT`) tidak boleh diimport sebagai transaksi bebas**, karena harus melalui proses *Catat Bagi Hasil Sudah Ditransfer* dengan konfirmasi balik modal, cadangan kas, perhitungan pembagian 50:50, dan pemotongan pinjaman yang benar.
- Preview melakukan validasi seluruh file, memeriksa nominal, relasi Owner, limit pengembalian, dan duplikat. Hanya tombol **Konfirmasi Simpan** yang menulis data. Jika satu baris bermasalah, seluruh upload dibatalkan; tidak ada penyimpanan sebagian. Upload ulang transaksi identik akan melewati baris yang sudah ada. Maksimal **200 baris per file** (maksimal sekitar 2 MB untuk lampiran).
- Contoh data CSV: `2026-10-25,BOY,CAPITAL,500000,Setoran modal tambahan,` (contoh saja, jangan upload kecuali benar-benar transaksi nyata). Untuk pengembalian, gunakan ID asal dari tabel riwayat Profit Sharing.
- Akses upload mengikuti izin `utilities.manage`, data tetap tercatat di `owner_financial_entries`, dan aktivitas tercatat dalam Audit Log. Tidak ada schema/migrasi database tambahan. Tidak memengaruhi transaksi penjualan, Utilities, stok, atau penggajian historis.
- File source berubah: `public/profit-sharing.js`, `public/profit-sharing.css`, `public/admin.html`, `public/audit-view.js`, `src/services/audit-readable.js`, `src/routes/owner-finance.js`, `src/services/owner-finance-bulk.js` (baru), `tests/profit-sharing-bulk-upload.js` (baru), `package.json`, dan `README.md`. Tidak dibuat changelog terpisah dan `RENDER_DEPLOY.md` tidak disertakan.


- Perbaiki `utilityLedger()` agar **tagihan Utilities mengikuti periode asalnya**. Kasbon Iki Rp3.000 dan Mines Rp12.000 bertanggal 20 Agustus 2026 tetap menjadi potongan payroll Agustus, **bukan saldo pembuka September** hanya karena payroll Agustus masih belum PAID.
- **Hanya saldo yang sungguh tertunda sesudah payroll periode sebelumnya berstatus PAID** yang boleh dibawa ke periode berikutnya, dihitung dari selisih DEBIT/KREDIT dalam periode payroll PAID dengan `payroll_utility_settlements` resmi. Jika saldo Agustus sudah lunas, September tidak mengulanginya; jika Agustus PAID dengan potongan kurang dari tagihan, hanya sisa aktual yang dibawa.
- Payroll preview menampilkan informasi non-potongan tentang Utilities periode lama yang belum diproses, supaya tagihan tidak hilang dari pengawasan. Informasi ini tidak memengaruhi net September.
- Tidak mengubah transaksi, daftar Utilities, absensi, tunjangan, tagihan historis, Kasbon/Mines, atau arus kas; **tidak membuat KREDIT fiktif, tidak ada migrasi database**.
- Jika sudah ada payroll September `PENDING_APPROVAL` atau `APPROVED` yang menggunakan saldo lama, batalkan dan Generate ulang setelah deploy. **Jangan batalkan status PAID tanpa rekonsiliasi transfer.** Agar payroll Agustus dapat diselesaikan sebelum September PAID, proses Agustus terlebih dahulu; aplikasi menolak membuat payroll mundur setelah payroll lebih baru PAID.
- `npm test` lulus; tes langsung terhadap Supabase Production belum dijalankan.

**Daftar file berubah:**
- `src/services/payroll-utilities.js` — Modified (periodisasi tagihan dan saldo lanjutan PAID).
- `src/services/payroll.js` — Modified (metadata Utilities historis yang belum diproses untuk preview).
- `public/admin.html` — Modified (penjelasan potongan dan informasi saldo periode lama, tanpa mengurangi net).
- `tests/payroll-utilities-final-ledger.js` — Modified (regresi Agustus Rp3.000 + Rp12.000, sebelum/sesudah PAID, sisa nyata).
- `tests/payroll-actions-regression.js` — Modified (mock query PAID period).
- `tests/payroll-credited-hours-and-payslip.js` — Modified (mock query PAID period).
- `src/db/diagnostics/20261102_audit_iki_aug_sep_payroll_balances_READ_ONLY.sql` — Added (audit Supabase tanpa perubahan data).
- `README.md` — Modified (riwayat perubahan terpusat).

File dihapus: tidak ada.

---

## Pembaruan 1 November 2026 — Hapus Kartu Arsip Payroll Historis Iki September

- Menu **Admin → Penggajian** tidak lagi menampilkan kartu **Arsip Payroll Historis — Iki September 2026** dan tombol **Arsipkan Payroll PAID Iki September (Rp899.000)**.
- Hapus event handler frontend `importPayrollIkiSeptember()` yang tidak lagi dipakai.
- Menu penggajian reguler, daftar payroll, status pembayaran, unduh payslip, riwayat pembatalan dan perhitungan absensi/Utilities/payroll tetap seperti sebelumnya.
- **Hanya UI yang diubah**: route dan service arsip historis di backend dibiarkan utuh, tanpa migrasi SQL ataupun perubahan data Supabase. Tidak menghapus atau membatalkan payroll yang sudah tersimpan.
- Pengujian regresi baru `tests/payroll-remove-historical-archive-card.js` dijalankan dari `npm test`.

**Daftar file berubah:**

- `public/admin.html` — Modified (hapus kartu dan fungsi frontend khusus arsip).
- `tests/payroll-remove-historical-archive-card.js` — Added (verifikasi tampilan normal dan kartu hilang).
- `package.json` — Modified (tambahan regresi di `npm test`).
- `README.md` — Modified (changelog digabung di file ini).

Tidak ada file dihapus.

---

## Pembaruan 1 November 2026 — Perbaikan Menu Absensi Admin Tidak Terbuka

- Menu **Admin → Absensi** kini menampilkan judul dan status memuat seketika ketika dibuka, sehingga kegagalan API tidak membuat halaman terlihat macet di menu sebelumnya.
- API daftar pegawai (`/api/admin/employees`) dan pilihan status (`/api/attendance/status-options`) dimuat **opsional dan independen**; kegagalannya tidak lagi menggagalkan tampilan daftar absensi. Nama pegawai dan status dapat diturunkan sementara dari absensi yang ada sampai metadata API tersedia.
- Jika API utama `/api/attendance` benar-benar gagal, menu menampilkan pesan gangguan dan tombol **Coba Lagi**, bukan area kosong atau error JavaScript tanpa penjelasan.
- Pertahankan Date Range Picker gaya Utilities, filter pegawai/status, hasil koreksi, dan semua logika absensi serta payroll. Tidak ada migrasi Supabase atau mutasi data.
- Tambah tes regresi untuk navigasi cepat, dua metadata API gagal, data absensi tetap tampil, serta error API utama dapat dicoba ulang.

**Daftar file berubah:** `public/admin.html` (perbaikan navigasi/penanganan API), `tests/admin-attendance-navigation-resilience.js` (baru), `package.json` (tes otomatis), `README.md` (riwayat perubahan). Tidak ada file dihapus.

## Pembaruan 1 November 2026 — Date Range Picker Absensi Admin (mengikuti Utilities)

- Admin → **Absensi**: filter Bulan diganti menjadi **Rentang Tanggal Absensi** (Dari Tanggal–Sampai Tanggal) memakai komponen **Date Range Picker yang sama persis dengan Utilities**: dua kalender, pilihan cepat Hari Ini/Kemarin/7 Hari Terakhir/30 Hari Terakhir/Bulan Ini/Bulan Lalu/Custom Range dan Apply/Cancel.
- Pilihan awal tetap mencakup **bulan berjalan penuh menurut WIB** seperti versi filter bulan sebelumnya. `Terapkan Filter` menerapkan tanggal beserta Nama Pegawai dan Status sekaligus; `Semua Tanggal` menampilkan seluruh tanggal sambil mempertahankan pilihan pegawai/status; `Reset Filter` mengembalikan seluruh filter ke default bulan berjalan / Semua Pegawai / Semua Status.
- Rentang **termasuk tanggal awal dan tanggal akhir**, berlaku lintas bulan dan tahun, termasuk satu hari saja. Jika hanya satu batas terisi, tanggal tidak valid, atau awal melewati akhir, tampil pesan validasi dan data tidak dimuat dengan rentang yang salah.
- Daftar dan rekap mengikuti tanggal bisnis absensi yang dipilih; pengoreksian absensi tidak menghapus pilihan filter. API `GET /api/attendance` tetap menggunakan parameter `from`, `to`, `employeeId`, `status` (tidak berubah). Tidak ada SQL migrasi, perubahan absensi, payroll, stok, QRIS, atau Utilities.
- File dimodifikasi: `public/admin.html`, `tests/admin-attendance-combined-filters.js`, `tests/date-range-picker.js`, `README.md`. File ditambah/dihapus: tidak ada. Tes: `npm test`.

---

## Pembaruan 1 November 2026 — Filter Absensi Admin (Bulan, Pegawai, Status)

- Menu **Admin → Absensi** sekarang memiliki filter **Bulan**, **Nama Pegawai**, dan **Status Absensi**, dapat digabung bersamaan. Pilihan awal bulan mengikuti bulan sekarang menurut WIB. **Semua Bulan** mengosongkan batas periode; **Reset Filter** mengembalikan bulan saat ini, Semua Pegawai, dan Semua Status.
- Filter bekerja di backend memakai tanggal bisnis absensi (bukan waktu pembuatan data). Bulan dikonversi menjadi `from` hari pertama sampai `to` hari terakhir, termasuk tahun kabisat. Pegawai difilter menggunakan ID unik; status difilter case-insensitive. Status tersedia otomatis dari nilai yang ada di Supabase, termasuk status historis seperti SAKIT dan IZIN.
- Perubahan filter memuat ulang daftar tanpa me-refresh browser. Filter tetap dipertahankan saat admin melakukan Koreksi atau Tambah Absen Manual; ketika tidak ada hasil, tampil pesan kosong informatif. Respons filter yang lebih lama tidak menimpa filter yang baru.
- Endpoint **GET /api/attendance/status-options** (hanya akun berizin `attendance.correct`) menyediakan status dari database; endpoint daftar **GET /api/attendance** mendukung parameter opsional `status` tanpa menghapus kompatibilitas `from`, `to`, dan `employeeId`.
- Hanya mengubah daftar admin dan API baca; **tidak mengubah** transaksi, payroll, perhitungan OT/late, absensi, stok, atau data Supabase. **Tidak perlu migrasi SQL**.
- Tes: `node tests/admin-attendance-combined-filters.js`; juga `npm test`.
- File diubah: `public/admin.html`, `src/routes/attendance.js`, `package.json`, `README.md`. File baru: `tests/admin-attendance-combined-filters.js`. Tidak ada file dihapus.

---

## Perbaikan 1 November 2026 — Penjualan susulan setelah closing (21 Oktober)

- `TRX-20261021-0051` (dicatat Admin) dan `TRX-20261021-0061` (dicatat Iki setelah closing) adalah penjualan nyata yang **sebelumnya belum tercatat**, bukan transaksi duplikat. Keduanya tetap penjualan tanggal bisnis **21-10-2026**.
- Dalam laporan Perbandingan Sisa Bahan Sistem vs Pegawai, POS PAID yang dibuat setelah Clock Out sekarang dialokasikan ke **satu** shift tanggal bisnisnya bila: (a) kasir terhubung ke pegawai dan hanya ada satu shift pegawai tersebut pada tanggal itu, atau (b) kasir Admin tanpa relasi pegawai hanya memiliki satu shift masuk akal berdasarkan jam / tepat satu shift pada tanggal tersebut.
- Kasir yang secara eksplisit terkait pegawai lain **tidak** boleh dipaksakan menjadi penjualan Iki. Dua shift yang sama-sama mungkin tetap dicatat untuk verifikasi, tidak dihitung ganda.
- Transaksi PAID tetap masuk penjualan, pendapatan, dan HPP lewat data transaksi yang sudah ada. Rekonsiliasi memprioritaskan stock movement yang sudah tercatat; snapshot item hanya cadangan jika movement varian tidak tersedia. **Tidak** membuat transaksi baru / stock movement duplikat dan tidak mengubah absensi atau sisa fisik.
- Catatan verifikasi transaksi ambigu di laporan tidak lagi menggunakan tampilan pesan error merah; kasus yang sukses dialokasikan tidak menghasilkan notifikasi error. Error API yang benar tetap terlihat.
- Tes regresi: `node tests/late-postclosing-pos-reconciliation.js`, bersama `npm test`. Script audit Supabase yang aman (SELECT saja): `src/db/diagnostics/20261101_audit_pos_unattributed_oct21.sql`.
- **Tidak ada migrasi database**. Deploy kode ke Vercel (Supabase tetap database), kemudian pastikan kedua transaksi memang berstatus PAID dan tanggal bisnisnya 2026-10-21; refresh laporan 21 Oktober. Bila tidak ada shift/varian atau data ambigu, verifikasi rekaman sumber, jangan memanipulasi status tanpa bukti.

**File diubah:** `src/services/stock-reconciliation.js`, `public/admin.html`, `tests/pos-unique-shift-reconciliation.js`, `tests/backdated-manual-reconciliation.js`, `src/db/diagnostics/20261101_audit_pos_unattributed_oct21.sql`, `package.json`, `README.md`.
**File ditambah:** `tests/late-postclosing-pos-reconciliation.js`.
**File dihapus:** tidak ada.

---

## FIX 31 Oktober 2026 — Monitoring Pegawai HTTP 404 (pemulihan deployment)

- **Gejala:** Halaman Monitoring muncul tetapi `GET /api/location/admin/overview` dan `GET /api/location/admin/events` sama-sama HTTP 404. Ini mengindikasikan endpoint Monitoring belum tersedia pada **backend yang aktif**, bukan salah konfigurasi radius atau GPS.
- **Akar risiko deployment:** PATCH navigasi sebelumnya hanya memperbarui `public/admin.html`, `package.json`, `README.md`, dan tes. Jika PATCH itu diunggah tanpa file Monitoring dari rilis sebelumnya, UI tampil tetapi `src/routes/location.js` tidak ada di server aktif.
- **PATCH PEMULIHAN:** ZIP recovery sengaja membawa **seluruh komponen Monitoring** sejak versi Payroll–Utilities terakhir, termasuk `src/server.js`, `src/routes/location.js`, `src/services/location-logic.js`, `src/services/location-monitor.js`, `src/services/location-push.js`, `src/db/bootstrap.js`, `src/db/schema.postgres.sql`, `src/db/migrations/**`, `public/staff.html`, `public/admin.html`, dan service worker, bukan hanya file yang berbeda dari ZIP terakhir.
- **Vercel:** `vercel.json` dan `vercel.pro.json` sekarang menetapkan `framework: express` secara eksplisit; Vercel native Express tetap menggunakan `src/server.js`, **tanpa custom rewrite** yang bisa mengubah jalur Express. Pastikan root project Vercel berisi `package.json`, `src/server.js`, `public/admin.html` (bukan hanya satu folder induk `mahadimsum-pos-main`).
- **Verifikasi setelah deploy:** buka `https://<domain>/api/health`. Respons API terbaru berisi `features.employeeLocationMonitoring: true` dan `apiVersion: "20261031-monitoring-recovery"`. Jika tidak ada, project/domain masih menunjuk deployment backend lama atau tidak menggunakan source yang sama; periksa Vercel Production Deployment, Source commit, Framework Preset, Root Directory, dan Git branch.
- Setelah login Admin, `GET /api/location/admin/overview` dan `/api/location/admin/events` harus menghasilkan JSON (atau error 403/500 yang jelas), **bukan 404**. Tanpa login, respons harus 401.
- **Supabase:** Tidak ada migrasi baru dalam patch ini. Jika belum dilakukan, jalankan dulu `20261031_employee_location_monitor.sql`, lalu `20261031_geofence_attendance_100m_exit_1km.sql` (backup terlebih dahulu). Tidak perlu menjalankan ulang bila sudah berhasil; kedua file disertakan kembali sebagai rujukan.
- **Batas tetap:** Clock In/Out dan KEMBALI = 100 m; KELUAR = 1.000 m. Notifikasi hanya saat terjadi transisi terverifikasi; tidak ada perubahan Payroll, Utilities, QRIS, POS, stok.

---


## Pembaruan Monitoring Pegawai — 31 Oktober 2026 (Navigasi Admin)

- Memperbaiki tab **Admin → Monitoring Pegawai** yang sebelumnya tampak tidak membuka halaman saat API status/histori gagal (mis. migration belum berjalan).
- Halaman Monitoring sekarang tampil **langsung** dengan indikator loading, lalu status/histori dimuat secara independen. Error HTTP 403/404/5xx ditampilkan jelas beserta langkah pemeriksaan, termasuk migrasi Supabase.
- Tombol **Coba Lagi** tersedia; error satu endpoint tidak menutupi data endpoint lainnya. Pengisian filter histori tidak di-reset oleh polling 25 detik saat sedang diedit.
- Tidak mengubah radius Clock In/Out 100 m, notifikasi keluar 1.000 m, notifikasi kembali 100 m, atau penyimpanan event GPS. Tidak ada perubahan database.

## UPDATE 31 Oktober 2026 — Radius Absensi 100 m, Notifikasi Keluar 1 km, Kembali 100 m

- Semua jarak dihitung dari **ATTENDANCE_LAT / ATTENDANCE_LNG** (titik absensi tenant yang sama).
- **ATTENDANCE_RADIUS_METERS = 100 meter**: Clock In **dan** Clock Out pegawai wajib dalam radius. Admin tetap dapat mengoreksi absensi secara terpisah dengan audit.
- **LOCATION_MONITOR_RADIUS_METERS = 1000 meter (1 km)**: KELUAR hanya jika dua GPS akurat mendeteksi jarak di luar 1 km.
- **KEMBALI** hanya jika sebelumnya ada event KELUAR dan dua GPS akurat mendeteksi posisi dalam 100 m.
- Di antara 100–1.000 m **tidak memicu event baru**; setelah keluar 1 km, status tetap di luar sampai benar-benar kembali dalam 100 m. Admin melihat status **DI ANTARA RADIUS** jika belum ada event KELUAR dan posisi terbaru di buffer ini.
- Tidak ada notifikasi selama pegawai tetap berada di lokasi. Event tetap dicatat dengan LongLat, akurasi, jarak, dan durasi di Historical Lokasi Pegawai.
- **SQL WAJIB untuk Supabase yang sudah pernah digunakan:** `src/db/migrations/20261031_geofence_attendance_100m_exit_1km.sql` memperbarui hanya dua nilai radius pada tabel settings. Tanpa menjalankan SQL ini, nilai lama di database tidak berubah walaupun source sudah di-deploy. Jalankan setelah backup, sebelum deploy. Pastikan migrasi monitoring 20261031 sebelumnya sudah dijalankan.
- Monitoring web tetap memerlukan izin dan pemberitahuan kepada pegawai, shift aktif dan halaman Staff terbuka; GPS tidak terjamin berjalan di background/ponsel terkunci. Tidak ada perubahan Payroll, QRIS, POS, stok atau Utilities.

---

## Arsip pembaruan sebelumnya: Pemisahan Radius Absensi dan Notifikasi (digantikan aturan 100 m / 1 km)

- Pengaturan lokasi tenant sekarang ditampilkan dalam **dua bagian terpisah**: `Lokasi Tenant & Batas Radius Absensi` dan `Monitoring Lokasi Tenant & Radius Notifikasi`.
- `ATTENDANCE_RADIUS_METERS` (default 150 meter) memvalidasi posisi pegawai saat **Clock In**; pada kode saat ini Clock Out menyimpan posisi tanpa pengecekan radius. Angka tersebut bisa diubah tanpa memengaruhi notifikasi.
- `LOCATION_MONITOR_RADIUS_METERS` (default 100 meter, 30–2000 meter) hanya menentukan kapan monitoring shift mencatat **KELUAR_RADIUS / KEMBALI_RADIUS** dan menotifikasi Admin. Nilainya bisa diubah tanpa mengubah syarat absensi.
- `ATTENDANCE_LAT` / `ATTENDANCE_LNG` menjadi koordinat pusat tenant **yang sama** bagi kedua radius, dengan input khusus, sehingga tidak perlu diedit dari tabel konfigurasi umum.
- Semua field memiliki tombol **Simpan** sendiri. Konfigurasi lama yang sudah tersimpan tetap digunakan, tidak di-reset. Tidak perlu migrasi Supabase karena kedua setting sudah tersedia.
- Monitoring tetap memerlukan pemberitahuan, aktivasi GPS Staff selama shift, dan dua pengukuran valid sebelum event notifikasi. Tidak ada perubahan pada payroll, POS, QRIS, atau stok.

## UPDATE 31 Oktober 2026 — Monitoring Lokasi Pegawai (Vercel + Supabase)

**Penting:** migrasikan `src/db/migrations/20261031_employee_location_monitor.sql` ke Supabase terlebih dahulu, lalu deploy kode. Monitoring **NONAKTIF** secara default. Lokasi tenant memakai `ATTENDANCE_LAT` dan `ATTENDANCE_LNG` dari pengaturan absensi; pastikan keduanya adalah koordinat tenant sebenarnya (bukan nilai placeholder). Setelah itu tentukan `LOCATION_MONITOR_RADIUS_METERS` (default 100 m) dan ubah `LOCATION_MONITOR_ENABLED=1` di Admin → Pengaturan.

- **Staff (perilaku terbaru 2 November):** Setelah Clock In, GPS mulai diperiksa otomatis tanpa tombol pemantauan terpisah; pemberitahuan dan status izin GPS tersedia di menu Absen. GPS hanya diperiksa saat halaman Staff aktif/terlihat (sekitar satu menit sekali); berhenti setelah Clock Out. Browser tetap meminta izin lokasi saat belum diberikan. Monitoring tidak dapat dipaksakan saat aplikasi ditutup/ponsel terkunci.
- **Admin → Monitoring Pegawai:** Status DI LOKASI, DI LUAR LOKASI, atau TIDAK TERPANTAU (GPS terakhir lebih dari 5 menit/tidak akurat). Hanya perubahan status keluar/kembali radius yang memicu notifikasi; tidak ada spam notifikasi selama tetap berada di dalam/di luar.
- **Validasi server:** Server menghitung jarak Haversine dengan koordinat tenant. Perubahan radius membutuhkan dua pengukuran akurat (<=75 m) yang terpisah minimal 20 detik. GPS di tepi batas atau kualitas rendah tidak dianggap sebagai bukti keluar.
- **Riwayat:** Hanya event EXIT_RADIUS dan RETURN_RADIUS yang dicatat lengkap dengan waktu WIB, latitude, longitude, jarak, akurasi, Google Maps, durasi keluar (saat kembali), pegawai, shift. Retensi default 90 hari diproses oleh maintenance cron. Tidak menyimpan lintasan GPS per menit; tabel status hanya menyimpan lokasi terakhir sementara.
- **Notifikasi Admin:** Browser Admin menampilkan event baru pada halaman mana pun melalui polling ±25 detik. Riwayat permanen tetap bisa dibuka setelah offline. Untuk Push saat halaman Admin tertutup, pasang `LOCATION_VAPID_PUBLIC_KEY`, `LOCATION_VAPID_PRIVATE_KEY`, `LOCATION_VAPID_SUBJECT` di Vercel (contoh kunci: `npx web-push generate-vapid-keys`), lalu klik **Aktifkan Notifikasi Perangkat Admin**. Dukungan Web Push tergantung browser, izin, dan jaringan.
- **Keamanan dan batasan:** Hanya role berizin `attendance.self` dapat mengirim posisi diri sendiri; hanya berizin `attendance.correct` bisa melihat seluruh status dan histori. Riwayat dilindungi RLS dan akses histori diaudit. Lokasi GPS dari browser tidak dapat dijamin anti-pemalsuan; geofence adalah indikator, bukan bukti mutlak tenant kosong. Pengawasan harus transparan, proporsional, terbatas pada jam kerja, dan disosialisasikan ke pegawai.
- **Tidak mengubah:** Payroll, Utilities, QRIS, POS, stock_movements, transaksi historis, atau formula kehadiran. Tidak ada file changelog baru.

**File yang berubah:** `src/server.js`, `src/routes/admin.js`, `src/db/schema.postgres.sql`, `src/db/bootstrap.js`, `package.json`, `.env.example`, `public/admin.html`, `public/staff.html`, `README.md`; **baru** `src/routes/location.js`, `src/services/location-monitor.js`, `src/services/location-logic.js`, `src/services/location-push.js`, `public/location-admin-sw.js`, `src/db/migrations/20261031_employee_location_monitor.sql`, `tests/location-monitor-geofence.js`.

---

## UPDATE FINAL 31 Oktober 2026 — Payroll & Utilities tanpa KREDIT fiktif (Vercel + Supabase)

**WAJIB BACKUP dan migrasi sebelum deploy:** Jalankan seluruh file
`src/db/diagnostics/20261031_payroll_utilities_no_auto_credit.sql`
di Supabase SQL Editor. Migrasi bersifat transaksional dan memverifikasi snapshot
Payroll PAID historis; jika gagal, ROLLBACK dan audit data terlebih dahulu.
Tidak menjalankan SQL inject transaksi ulang. Tidak mengubah aturan QRIS, POS atau stok.

- **Utilities adalah pembukuan kas asli:** DEBIT pengeluaran yang terjadi dan
  KREDIT hanya pemasukan nyata dari pegawai (tunai/transfer); `Mark Paid` **tidak
  membuat KREDIT otomatis**. KREDIT fiktif versi lama ditandai lewat `payroll_id`,
  diarsipkan ke `payroll_legacy_utility_credits`, lalu dihapus setelah validasi
  snapshot PAID berhasil. KREDIT manual tidak dihapus.
- **Klasifikasi pegawai:** `KASBON`, `MINES`, `TUNJANGAN`, `LAINNYA`,
  `NON_PAYROLL`, atau `AUTO` untuk data lama. Pembayaran UM/transport mingguan
  tetap DEBIT kas dan tetap dirinci pada bagian `C. UTILITIES` di payslip;
  bukan potongan pelanggaran pegawai.
- **KREDIT pengembalian Kasbon/Mines:** wajib pilih pegawai, jenis payroll,
  dan tagihan DEBIT terkait (`related_utility_id`) untuk entri baru. Sistem
  menggunakan saldo bersih per jenis untuk menangani pelunasan sebagian,
  kelebihan pengembalian, dan pembayaran lintas bulan. Input lama tetap dapat
  diproses via AUTO dan inferensi kategori, tanpa mengubah sejarahnya.
- **Pelunasan dari Payroll:** disimpan pada `payroll_utility_settlements`
  hanya setelah `Mark Paid`. Penyelesaian internal yang sudah PAID tidak dipotong
  pada periode berikutnya. Jika potongan melebihi pendapatan yang dapat dipakai,
  hanya nominal yang benar-benar dipotong yang diselesaikan; sisa tagihan
  dibawa ke periode berikutnya. Saldo negatif menjadi hak pegawai (menambah gaji).
- **Admin Payroll:** `Approve` menolak formula/ledger Utilities kedaluwarsa;
  `Paid` menyimpan snapshot PDF, penyelesaian internal, serta nominal transfer bank
  aktual. Pembuatan payroll dikunci per pegawai dalam transaksi database untuk
  mencegah Generate ganda. Pembatalan PAID harus dari periode terbaru ke terlama
  supaya pelunasan yang sudah dipakai periode selanjutnya tidak salah hitung. Setelah payroll PAID dibatalkan, penyelesaian lama menjadi tidak aktif,
  tetapi arsip/snapshot dan transaksi kas manual tetap utuh. Transfer bank lama
  dicatat agar Generate ulang membayar selisih saja (tidak transfer ganda).
- **Tampilan PDF:** seluruh DEBIT, KREDIT, saldo awal, dan tagihan tertunda
  tetap dirinci di section `C. UTILITIES`; bukan baris KREDIT kas baru.
  Perhitungan kehadiran, keterlambatan, overtime, dan tunjangan tidak berubah.
- **Penting:** total DEBIT/KREDIT di menu Utilities adalah *riwayat arus kas*,
  bukan saldo piutang pegawai. Bukti pelunasan lewat potongan gaji ada di
  payslip dan tabel penyelesaian internal; jangan menginput KREDIT manual
  untuk potongan yang sudah diproses dalam payroll.
- `npm test`: termasuk regresi `tests/payroll-utilities-final-ledger.js` untuk
  uang makan mingguan, kredit tunai, kelebihan bayar, saldo lintas periode,
  pelunasan PAID, pembatalan, dan tagihan lebih besar daripada gaji.

**Daftar file yang diubah:** lihat manifest PATCH. Riwayat lama di bawah ini
adalah dokumentasi versi sebelumnya; aturan Payroll/Utilities terbaru di atas
menggantikan aturan lama yang masih menyebut KREDIT otomatis.

---

## Update 31 Oktober 2026 — Batalkan Payroll PAID & Edit Utilities (Vercel)

**WAJIB sebelum deploy:** backup Supabase lalu jalankan
`src/db/diagnostics/20261031_payroll_cancellation_utility_edit.sql` melalui SQL Editor.
Script ini hanya menambahkan tabel `payroll_cancellations` dan `utilities_edit_history`;
**tidak mengubah data payroll/Utilities historis**. Jika belum menjalankan migration,
fitur Batalkan/Edit akan gagal, jadi pastikan SQL berhasil sebelum deploy.

- **Admin → Penggajian:** semua payroll aktif, termasuk `PAID`, dapat di-**Batalkan**
  dengan alasan. Data asli tidak dihapus: payroll berstatus `CANCELED`, snapshot PDF
  PAID tetap menjadi arsip, dan alasan/status transfer dipertahankan permanen.
  KREDIT Utilities **yang dibuat otomatis** saat `Mark Paid` dihapus dalam
  transaksi database yang sama untuk mengembalikan saldo ke sebelum settlement.
  Kasbon/Mines/KREDIT yang diinput manual **tidak ikut dihapus**.
- Untuk payroll `PAID`, Admin **harus menyatakan** apakah uang bank sudah benar-benar
  ditransfer. Pembatalan **tidak dapat membalik transfer bank sungguhan**.
  Jika sudah transfer, preview Generate ulang menampilkan nominal yang sudah
  ditransfer dan selisih yang perlu direkonsiliasi secara manual sebelum
  melakukan transfer berikutnya. Periksa laporan keuangan dan mutasi bank.
- **Admin → Utilities:** tombol **Edit** pada setiap baris biasa; edit tanggal,
  deskripsi, kategori, tipe DEBIT/KREDIT, jumlah, dan pegawai. Alasan perubahan
  wajib dicatat. Riwayat sebelum/sesudah tersimpan permanen di
  `utilities_edit_history`. Payroll belum dibayar di periode terkait akan
  dihitung ulang dan dikembalikan ke PENDING_APPROVAL jika sebelumnya APPROVED.
- Entry otomatis terkait `payroll_id` tidak boleh diedit/dihapus manual.
  Entry pegawai di periode `PAID` wajib membatalkan payroll itu terlebih dulu.
  Payroll `CANCELED` tidak boleh diaktifkan lagi; Generate ulang membuat
  payroll baru dengan ID baru. Endpoint hapus permanen tidak lagi diizinkan.
- **Batasan yang masih ada:** desain Utilities lama menggunakan `DEBIT` pegawai
  sebagai dasar potongan dan belum sepenuhnya memperhitungkan seluruh
  `KREDIT` pengembalian tunai maupun tunjangan yang dibayar mingguan secara
  otomatis. Audit dan koreksi manual saldo ini sebelum melakukan pembayaran.
  Perubahan ini tidak mengubah formula gapok, overtime, atau tunjangan.

### File berubah

- `src/services/payroll.js` (cancel atomik; arsip immutable; cegah hapus permanen)
- `src/routes/admin.js` (API cancel, daftar arsip, edit dan validasi Utilities)
- `src/services/attendance.js` (abaikan payroll CANCELED saat hitung ulang)
- `src/db/schema.postgres.sql`, `src/db/bootstrap.js` (DDL additive)
- `src/db/diagnostics/20261031_payroll_cancellation_utility_edit.sql` (SQL migration baru)
- `public/admin.html` (Batalkan, Riwayat Pembatalan, Edit Utilities)
- `scripts/recompute-unpaid-payroll.js` (abaikan yang telah dibatalkan)
- `src/db/diagnostics/20261028_fix_historical_overtime_8h.sql` (scope aman untuk arsip)
- `tests/static-checks.js`, `tests/attendance-ot-auto-recompute.js` (tes penyesuaian)
- `tests/payroll-cancel-utilities-edit.js`, `tests/utilities-edit-api.js` (tes baru)
- `package.json` (integrasi tes)
- `README.md` (dokumen ini)

## 29 Oktober 2026 — Perbaikan Dashboard: pcs Dimsum pada SQL/BULK (Vercel)

- **Masalah:** Dashboard `Jumlah Pcs Dimsum Terjual` menghitung varian sekali per baris `transaction_items`, tanpa mengalikan `ti.quantity`, sehingga 5 transaksi SQL/BULK tanggal 23 Oktober 2026 (10 box, 50 pcs) tampil **24 pcs** meskipun penjualan **Rp215.000** sudah benar.
- **Perbaikan:** `GET /admin/dashboard` menggunakan `itemMaterialCounts()` yang juga dipakai rekonsiliasi stok/bahan. Metadata `[[VARIANTS]]` adalah jumlah pcs **per box**; helper mengalikan `quantity`, sementara `[[SINGLE_UNIT]]` tidak dikalikan ulang. Menu tanpa snapshot varian memakai fallback menu/pcs yang sudah tersedia. KPI Dashboard tetap menghitung **Dimsum saja**, tidak menambahkan Ekado/Lumpia.
- **Hasil target untuk rentang 2026-10-23 hingga 2026-10-23 (khusus 5 transaksi tersebut):** 3×6 + 2×4 + 1×4 + 2×6 + 2×4 = **50 pcs**. Jika ada transaksi PAID lain pada tanggal yang sama, KPI akan mencakup pcs dari seluruh transaksi PAID dalam rentang.
- **Tidak diubah:** transaksi dan nomor transaksi existing, pendapatan, status pembayaran, inventory/stock movements, Supabase, QRIS, payroll, payslip, dan aturan BULK tidak mengurangi stok fisik sistem.
- **Tes regresi:** `tests/dashboard-bulk-dimsum-pcs.js`, menggunakan persis kelima item dengan hasil 24 lama dan 50 yang benar; memeriksa juga `[[SINGLE_UNIT]]`, campuran Ekado, fallback menu dan filter PAID.
- **Deploy:** upload file PATCH ke branch `main`; tidak perlu SQL migration, seed, ataupun re-import data Oktober. Pilih rentang tanggal Dashboard 23–23 Oktober, lalu refresh.
- **File berubah:** `src/routes/admin.js` (Modified), `tests/dashboard-bulk-dimsum-pcs.js` (Added), `package.json` (Modified), `README.md` (Modified).

---

## 29 Oktober 2026 — Payslip label dan QRIS pembatalan eksplisit (Vercel)

- Payslip PDF: ganti **Durasi aktual** menjadi **Total jam kerja aktual** pada Ringkasan Kehadiran; nilai dan formula tidak berubah.
- Payslip PDF: judul bagian tabel lampiran (halaman berikutnya) sekarang **DETAIL KEHADIRAN**, serta **DETAIL KEHADIRAN (LANJUTAN)** bila lebih dari satu halaman. Tabel, kolom, dan pemisahan halaman tetap sama.
- Popup QRIS aktif kini menggunakan **Batalkan Transaksi** dengan dialog konfirmasi dan memanggil endpoint `POST /pos/:id/qris/cancel`. Menutup modal biasa tetap dinonaktifkan selama QR aktif. Jika provider tidak dapat memastikan status sebelum pembatalan, transaksi tetap `PENDING`; `PAID` hanya dari verifikasi provider.
- Catatan: QRIS yang dibatalkan hanya pada database POS; QR provider masih mungkin menerima pembayaran sampai kadaluarsa. Rekonsiliasi `CANCELED → PAID` tetap berlaku untuk pembayaran valid. Panel QRIS PENDING dan multi-invoice tetap ada, tanpa peringatan duplikasi.
- **Tidak diubah**: logika expiry/verifikasi provider otomatis, QRIS multiple PENDING, formula gapok/OT, snapshots payroll, rincian Utilities, database dan environment variables.
- File berubah dari `MAHADIMSUM_POS_VERCEL_QRIS_MULTIPLE_PENDING_FULL_20261029.zip`:
  - Modified `src/services/payslip.js` — 2 label PDF.
  - Modified `public/api.js` — kembalikan tombol Batalkan beserta aksi backend.
  - Modified `tests/payslip-layout-unified-utilities.js` — pengujian label baru.
  - Modified `tests/qris-cancel-flow.js`, `tests/qris-resume-expiry.js`, `tests/qris-multiple-pending.js`, `tests/qris-payment-hardening.js` — pengujian QRIS pembatalan.
  - Modified `README.md` — dokumentasi pembaruan tanpa changelog baru.
- Tes: jalankan `npm test`; renderer PDFKit sungguhan memerlukan `npm install`. Tidak perlu SQL migration.

---

## 29 Oktober 2026 — Payslip: Rincian kehadiran sebagai tabel di halaman baru (Vercel)

Perubahan tampilan PDF berdasarkan ZIP `MAHADIMSUM_POS_VERCEL_PAYSLIP_UTILITIES_FULL_20261029.zip`:

- **Hapus** kalimat: “Keterlambatan telah diperhitungkan dalam jam kerja diakui dan tidak dipotong dua kali.” dari PDF. Ini hanya penghapusan teks, bukan perubahan rumus payroll.
- Bagian **D. RINCIAN KEHADIRAN HARIAN** dimulai **selalu pada halaman berikutnya**, terpisah dari ringkasan gaji dan C. Potongan. Halaman sebelum D tetap memuat Utilities dan total gaji bersih.
- Rincian kehadiran harian ditampilkan sebagai **tabel 10 kolom**: Tanggal, Clock In, Clock Out, Status, Aktual, Telat, Diakui, Reguler, Lebih, dan OT Bayar. Desain memakai header berwarna, baris selang-seling, serta garis pemisah yang halus.
- Untuk data kehadiran yang memerlukan lebih dari satu halaman, sistem melakukan **pagination antarbaris**, mengulang header kolom, serta menambahkan judul “(LANJUTAN)”. Tidak membuat halaman tambahan kosong setelah tabel selesai.
- **Tidak diubah**: formula payroll, status arsip `PAID`, snapshot payslip, itemized Utilities/kasbon di bagian C, database/schema, maupun `vercel.json`.
- **Validasi:** `npm test` lulus (termasuk tes tampilan dan pagination PDFKit mock). Uji render PDF nyata lewat Vercel setelah deploy: `node_modules`/PDFKit asli tidak dapat diunduh pada lingkungan pengujian ini. Pastikan tabel dengan 1 hari dan dengan sebulan penuh tidak terpotong.

**File berubah dibanding ZIP sebelumnya:**

| Status | File | Keterangan |
|---|---|---|
| Modified | `src/services/payslip.js` | Hapus wording, halaman baru bagian D, tabel & pagination |
| Modified | `tests/payslip-layout-unified-utilities.js` | Tes struktur tabel, halaman terpisah, header berulang, tanpa duplikasi baris |
| Modified | `tests/payslip-pdf-safety.js` | PDFKit mock mendukung operasi gambar tabel |
| Modified | `README.md` | Gabungkan dokumentasi pembaruan ke README |

Tidak ada file yang ditambahkan atau dihapus; tidak perlu SQL migration atau environment variable baru.

---

## 29 Oktober 2026 — Payslip: Bulan dan Utilities terperinci (khusus Vercel)

- **Hapus** baris `Status pembayaran` pada Payslip PDF. `Tanggal dibayar` tetap ditampilkan jika memang tersedia; status di database dan alur approval/tanda bayar **tidak diubah**.
- **Periode gaji** pada slip menggunakan **nama bulan dan tahun** (contoh `Oktober 2026`), bukan rentang tanggal harian. Jika periode melintasi dua bulan, kedua bulan ditampilkan agar informasi tidak menyesatkan.
- **C. POTONGAN** menampilkan `Penyesuaian gapok` lalu satu kelompok **Utilities**, dengan **rincian setiap transaksi** langsung di bawahnya: `Tanggal | Kategori | Deskripsi | Nominal`. Kasbon termasuk di bawah Utilities, bersama selisih penjualan dan potongan lain.
- **Subtotal Utilities** sesuai `utilitiesDeductionTotal` yang dicatat payroll; jika arsip lama memiliki data item tidak lengkap, selisih ditandai secara eksplisit untuk diperiksa Admin. **Tidak menghitung ulang nilai netPay / gaji yang sudah PAID.**
- Hapus halaman/section **D. RINCIAN KASBON / UTILITIES PER ITEM** yang duplikat. Rincian absensi menjadi **D. RINCIAN KEHADIRAN HARIAN** dan mengalir otomatis sesuai ruang tersedia, tanpa `doc.addPage()` paksa. Sisakan zona footer aman dan ukur tinggi teks item panjang untuk mencegah halaman kosong atau konten terpotong.
- **Tes:** `node tests/payslip-layout-unified-utilities.js` dan seluruh `npm test` (sumber tanpa node_modules meng-skip tes renderer PDFKit asli). Pada deployment, uji Payslip dengan potongan banyak/panjang dan pastikan tidak ada halaman kosong.
- **Tidak memerlukan migrasi SQL** atau perubahan Env Vercel; ini pembaruan tampilan PDF saja. Generator tetap menggunakan konfigurasi `includeFiles` font PDFKit dari perbaikan sebelumnya.

**File diubah dibanding ZIP MAHADIMSUM_POS_VERCEL_PDFKIT_FONT_FIX_FULL_20261029.zip:**

| Status | File | Perubahan |
|---|---|---|
| Modified | `src/services/payslip.js` | Tampilan periode bulan, gabungan rincian Utilities di C, hapus D duplikat, pagination/footer aman |
| Added | `tests/payslip-layout-unified-utilities.js` | Tes month label, status hilang, item detail dan halaman panjang tanpa halaman kosong |
| Modified | `package.json` | Daftarkan tes layout payslip |
| Modified | `README.md` | Gabungkan riwayat dan petunjuk deployment |

**Deleted: tidak ada.**

---


## Vercel PDFKit Helvetica runtime asset fix (29 Oktober 2026)

Jika Vercel Runtime Logs menampilkan `MODULE_NOT_FOUND` untuk
`/var/task/node_modules/pdfkit/js/standard-fonts/Helvetica.cjs` saat mengekspor payslip,
penyebabnya adalah metrik font standar PDFKit yang tidak ikut ter-trace ke Vercel Function.
Pada `vercel.json` dan `vercel.pro.json` sekarang tersedia konfigurasi:

```json
"functions": {
  "src/server.js": {
    "includeFiles": "node_modules/pdfkit/js/standard-fonts/**"
  }
}
```

Konfigurasi ini tetap menggunakan native Express entrypoint `src/server.js`, tidak mengubah
route, tidak mengatur ulang region Singapore di dashboard, dan tidak menambah rewrite.
File dari `node_modules/pdfkit` dipasang oleh `npm install` ketika Vercel build;
tidak perlu mengunggah file font secara manual. Lakukan **redeploy** setelah commit.

Validasi: `npm test` juga menjalankan `tests/pdfkit-runtime-fonts.js`
untuk memastikan metrik `Helvetica.cjs` dan `Helvetica-Bold.cjs` ada dan
menghasilkan PDF sungguhan pada instalasi dengan dependensi tersedia.
Jika menjalankan test di source-only folder tanpa `npm install`, pengujian
render PDF nyata akan di-skip secara eksplisit. Untuk menjalankannya penuh:
`npm install && node tests/pdfkit-runtime-fonts.js`.

Tes produksi: download payslip `APPROVED` dan `PAID` dan cek bahwa PDF memuat
rincian Kasbon dan Utilities per item. Jika error masih muncul, cari log `[payslip]` terbaru.
Tidak ada SQL migration, perubahan payroll, atau perubahan status pembayaran pada patch ini.

### File berubah pada perbaikan ini

- Modified `vercel.json` — sertakan metrik font PDFKit saat Vercel deploy.
- Modified `vercel.pro.json` — konfigurasi sama untuk cron Pro.
- Modified `tests/vercel-migration.js` — perbarui ekspektasi konfigurasi Functions.
- Added `tests/pdfkit-runtime-fonts.js` — tes dependensi Helvetica dan PDF sesungguhnya.
- Modified `package.json` — registrasi regression test.
- Modified `README.md` — dokumentasi dan daftar file yang berubah.

## 29 Oktober 2026 — Payroll jam diakui + Payslip transparan (Vercel)

**Aturan utama**: durasi aktual = Clock Out − Clock In, termasuk shift yang melewati tengah malam; keterlambatan dari pengaturan `CLOCK_IN_TIME` (default 13:30) mengurangi durasi aktual untuk menghasilkan **durasi kerja diakui**. Jam reguler dibayar hingga target `MINIMUM_WORK_HOURS_PER_DAY` (default 8 jam); kelebihan durasi diakui menjadi overtime sesuai batas `MINIMUM_OVERTIME_MINUTES` dan pembulatan 60 menit. Contoh durasi aktual 9j30m, terlambat 15m → 9j15m diakui → gapok penuh + 60 menit OT (75m kelebihan). Penyesuaian gapok dihitung **sekali** dari selisih antara gapok nominal dan gapok proporsional sesuai jam reguler diakui; tidak ada potongan menit terlambat kedua.

**Payslip**: ringkasan durasi aktual, terlambat, diakui, reguler, OT layak dan OT dibayar, tarif, pendapatan, penyesuaian gapok, **Kasbon dan Utilities per item** (tanggal, kategori, keterangan, nominal, subtotal), serta lampiran absensi per hari. Status `PAID` menyimpan snapshot permanen dalam `payroll_snapshots`, sehingga detail dan angka tidak berubah ketika data koreksi berubah. Payslip PAID historis sebelum migrasi belum memiliki snapshot; PDF menampilkan peringatan legacy, bukan mengaku data terkunci.

**Pengamanan**: Payroll PAID tidak bisa dihapus dan tidak dipurge di akhir tahun; data absensi tidak otomatis dipurge setiap bulan. Koreksi Admin, Clock Out, edit/penambahan Utilities menghitung ulang semua komponen payroll belum PAID dan membatalkan approval yang sudah tidak sesuai. Mark Paid menolak payroll yang tidak lagi cocok dengan formula terkini; hitung dan simpan ulang dulu. Konfigurasi jam, minimum lembur, dan tarif tetap di Admin → Pengaturan; `LATE_DEDUCTION_METHOD` dan `LATE_DEDUCTION_RATE` lama disembunyikan karena bukan lagi formula pembayaran.

### Penting — langkah deployment database produksi

1. **Backup Supabase** dan sesuaikan periode payroll sebelum mengubah data.
2. Jalankan **hanya** `src/db/diagnostics/20261029_payslip_snapshot_migration.sql` sekali di Supabase SQL Editor **sebelum** deployment kode baru. SQL ini bersifat tambahan dan tidak mengubah payroll yang ada.
3. Upload seluruh file PATCH/ZIP dan deploy di Vercel (region Singapore); tetap gunakan DATABASE_URL Supabase yang sekarang.
4. Periksa historis payroll belum PAID melalui `node scripts/recompute-unpaid-payroll.js` menggunakan environment database pada terminal tepercaya. Jika sudah cocok, jalankan `node scripts/recompute-unpaid-payroll.js --apply` untuk rekalkulasi **hanya payroll belum PAID** (status menjadi PENDING_APPROVAL).
5. Verifikasi Admin → Payroll → Hitung, preview payslip, tes koreksi absensi; jalankan transaksi uji dan **jangan** lakukan Mark Paid sebelum semua komponen benar. Nominal payroll PAID lama sengaja tidak disentuh.

Tidak diperlukan seed ulang, perubahan transaksi, inventori, atau QRIS. Tes lokal `npm test` hanya memeriksa kode/mocks, tidak melakukan migrasi/live payment.

**File berubah**: `src/services/attendance-time.js`, `src/services/attendance.js`, `src/services/payroll.js`, `src/services/payslip.js`, `src/routes/admin.js`, `src/server.js`, `src/db/index.js`, `src/db/schema.postgres.sql`, `src/db/bootstrap.js`, `src/db/diagnostics/20261029_payslip_snapshot_migration.sql` (baru), `scripts/recompute-unpaid-payroll.js` (baru), `public/admin.html`, `tests/static-checks.js`, `tests/overtime-policy.js`, `tests/attendance-ot-auto-recompute.js`, `tests/payroll-credited-hours-and-payslip.js` (baru), `package.json`, `README.md`.

---

## 28 Oktober 2026 — Penyatuan status pembatalan CANCELED (Vercel)

- Hanya **CANCELED** yang dipakai untuk pembatalan transaksi baru; penerimaan kode legacy **CANCELLED** tetap dipertahankan sebagai kompatibilitas data lama.
- Filter Transaksi, Laporan Admin, dan Riwayat Pegawai menampilkan satu pilihan **CANCELED**. Hasil API dan ekspor Excel menampilkan CANCELED untuk baris lama, bahkan sebelum SQL dijalankan. Pencarian CANCELED mencakup kedua ejaan di database.
- Tersedia skrip SQL idempoten dan terkendali untuk menyamakan `transactions.payment_status` lama: `src/db/diagnostics/20261028_normalize_legacy_cancelled.sql`. Jalankan setelah backup melalui SQL Editor. **Skrip tidak dijalankan otomatis saat deploy.** Tidak mengubah data PAID/PENDING/VOID/FAILED, akun, stok atau audit yang sudah ada.
- Verifikasi PAID dari QRIS provider, pemulihan pembayaran setelah pembatalan, dan perlindungan duplikasi stok tetap sama. Pembatalan lokal tidak otomatis menonaktifkan QR provider.
- File berubah: `src/services/payment-status.js` (baru), `src/services/pos.js`, `src/services/qris-sync.js`, `src/routes/pos.js`, `src/routes/admin.js`, `public/admin.html`, `public/staff.html`, `public/api.js`, `tests/payment-status-unification.js` (baru), `tests/qris-cancel-flow.js`, `tests/bulk-merchant-revenue.js`, `src/db/diagnostics/20261028_normalize_legacy_cancelled.sql` (baru), `package.json`, `README.md`.

## 28 Oktober 2026 — OT otomatis dan migrasi data historis (Vercel)

- Tombol **Hitung Ulang OT** di Admin dihapus; tidak ada tindakan manual per-record.
- Clock Out, input manual, dan semua koreksi Admin otomatis hitung ulang OT berdasarkan jam kerja aktual; payroll tidak-PAID yang terdampak ikut dihitung ulang menggunakan rumus payroll aplikasi. Payroll PAID tidak berubah.
- Perbaiki catatan lama dengan SQL satu kali: `src/db/diagnostics/20261028_fix_historical_overtime_8h.sql`. **Backup sebelum menjalankan**, periksa SELECT daftar perubahan dan hasil verifikasi; SQL idempoten, tidak mengubah struktur schema maupun data absensi selain nilai OT.
- **File perubahan dari ZIP Vercel sebelumnya:** `public/admin.html`, `src/services/attendance.js`, `tests/attendance-admin-material-correction.js`, `tests/attendance-ot-auto-recompute.js` (baru), `tests/static-checks.js`, `src/db/diagnostics/20261028_fix_historical_overtime_8h.sql` (baru), `package.json`, `README.md`.

## 28 Oktober 2026 — Koreksi lembur berdasarkan 8 jam kerja aktual (Vercel)

- **Penyebab bug:** overtime lama dimulai saat jam pulang terjadwal, sehingga pegawai yang datang terlambat bisa memperoleh 60 menit OT meskipun durasi kerja baru 8 jam 3 menit.
- **Aturan baru:** hitung selisih tepat dari `check_in` sampai `check_out` (termasuk detik, dan Clock Out dapat melanjutkan absensi kemarin jika shift belum selesai setelah tengah malam). Lembur baru layak dihitung setelah target normal `MINIMUM_WORK_HOURS_PER_DAY` (default **8 jam**) terpenuhi. Minimum tambahan `MINIMUM_OVERTIME_MINUTES` (default **60 menit**) tetap berlaku; lembur dibayar dalam kelipatan jam penuh (dibulatkan ke bawah). Contoh 15:01:53–23:04:59 = 8j 3m 6d => **0 menit lembur dibayar**; 15:01:53–00:01:53 = 9 jam => **60 menit lembur**.
- Keterlambatan tetap ditampilkan (contoh **91 menit**); kebijakan potongan terlambat yang sudah ada tidak diubah. Ringkasan jam reguler payroll kini dibatasi target 8 jam per hari, bukan akhir jadwal.
- Jalur Clock Out, input absensi manual, dan **semua koreksi Admin (termasuk perubahan bahan saja)** menghitung OT ulang otomatis dengan rumus yang sama. **Tidak ada tombol "Hitung Ulang OT".** Payroll tersimpan yang **belum PAID** otomatis disegarkan setelah Clock Out, input manual, atau koreksi Admin; payroll **PAID tetap terkunci**.
- **Data historis:** untuk memperbaiki baris lama (misalnya Iki 25-10-2026: OT 60 → 0), jalankan SQL satu kali di Supabase SQL Editor: `src/db/diagnostics/20261028_fix_historical_overtime_8h.sql` setelah backup. SQL mengoreksi nilai `overtime_minutes` pada absen dengan waktu valid, memperbarui komponen OT dan net pay payroll belum PAID yang terpengaruh, dan **tidak menyentuh jam/foto/bahan/late/status maupun payroll PAID**. SQL tidak berjalan otomatis saat deployment, karena perubahan database produksi harus tetap terkontrol. Jika absensi telah terhapus karena kebijakan retensi, SQL tidak dapat memulihkannya.
- Pembaruan tidak mengubah QRIS, status pembayaran, laporan transaksi, stok, aturan bahan Clock In/Out, maupun Date Range Picker.
- **Files changed:** `src/services/attendance-time.js`, `src/services/attendance.js`, `src/services/payroll.js`, `public/admin.html`, `public/staff.html`, `tests/overtime-policy.js`, `tests/static-checks.js`, `tests/attendance-admin-material-correction.js`, `README.md`.

## 28 Oktober 2026 — Urutan Bulk Oktober & tombol password (Vercel (Pegawai))

- Transaksi, histori, dan ekspor Excel kini memakai urutan **tanggal ↓, nomor transaksi ↓, id ↓**, bukan id masuk database; nomor historis tidak diubah dan database Supabase tetap sama.
- Untuk upload Bulk berikutnya, baris Excel/CSV dengan format `YYYY-MM-DD` dan `HH:mm`/`HH:mm:ss` diproses berdasarkan tanggal dan waktu menaik agar urutan nomor harian mengikuti kronologi. Baris dengan tanggal/jam yang tidak sesuai format tetap mengikuti validasi sebelumnya; nomor baris error merujuk ke baris sumber asli.
- Tombol **Lihat/Sembunyikan password** pada login dan form Admin (pengguna, pengaturan dan dialog) memakai ikon mata dengan animasi, label aksesibel, tanpa mengubah password atau autentikasi.
- `src/db/diagnostics/20261028_audit_october_bulk_order.sql` hanya SELECT untuk melihat apakah nomor yang **sudah** tersimpan bertentangan dengan jam transaksi. **Jangan upload ulang file Bulk Oktober**, karena akan membuat duplikasi. Re-penomoran historis tidak dijalankan otomatis: mengubah `trx_no` pada database bersama akan langsung terlihat di Render dan Vercel serta dapat memutus referensi lain.
- Perubahan hanya pada kode dan tampilan, **tidak ada schema migration, seed, UPDATE, atau DELETE database**. `npm test` lulus; tombol diuji pada Chromium 320/390/1280 px, belum diuji koneksi database produksi.
- Lanjutkan dengan mengganti file patch sesuai path, commit ke repo hosting yang tepat, lalu deploy/redeploy.

| File | Status | Perubahan |
| --- | --- | --- |
| `src/routes/pos.js` | Modified | Urutan impor Bulk dan daftar/ekspor transaksi |
| `src/routes/admin.js` | Modified | Urutan laporan transaksi dan ekspor |
| `public/index.html` | Modified | Integrasi tombol password login |
| `public/admin.html` | Modified | Integrasi tombol password Admin |
| `public/dialog.js` | Modified | Dialog input password menggunakan animasi bersama |
| `public/password-toggle.js` | Added | Eye icon dan pengelolaan aksesibilitas, form dinamis |
| `public/password-toggle.css` | Added | Styling responsif dan animasi eye reveal/hide |
| `tests/bulk-order-and-password-toggle.js` | Added | Tes urutan dan tombol password |
| `tests/transaction-history-utilities-filters.js` | Modified | Sesuaikan kontrak urutan histori |
| `src/db/diagnostics/20261028_audit_october_bulk_order.sql` | Added | Audit histori Oktober read-only |
| `package.json` | Modified | Jalankan tes baru |
| `README.md` | Modified | Dokumentasi pembaruan (tanpa changelog terpisah) |

---

# MAHADIMSUM POS — Deployment Vercel + Supabase (27 Oktober 2026)

**Target:** seluruh situs, admin, staff, API dan pekerjaan terjadwal dijalankan di **Vercel Functions**, sedangkan **database yang sudah digunakan tetap Supabase PostgreSQL**. Proyek Render/Docker lama tidak digunakan. Data lama tidak dicopy, dihapus, atau di-seed ulang selama migrasi ini.

## 27 Oktober 2026 — FIX: Verifikasi TLS Supabase di Vercel (login)

- **Gejala:** saat login, Runtime Logs memuat `SELF_SIGNED_CERT_IN_CHAIN`. Ini kegagalan validasi CA TLS Supabase pooler, bukan akun login atau password database.
- **Perbaikan:** `src/db/pg-ssl-config.js` membaca CA sertifikat asli Supabase dari variabel Vercel `SUPABASE_CA_CERT` dan memverifikasi server dengan `PG_SSL_REJECT_UNAUTHORIZED=true`. Driver tetap menggunakan TLS, bukan mengabaikan kesalahan sertifikat. Variabel PEM mendukung baris baru asli atau karakter `\n` yang diubah menjadi newline.
- **Catatan penting:** `pg` dapat mengabaikan konfigurasi `ssl.ca` saat URL database memuat `?sslmode=require` atau parameter sertifikat lainnya. Kode ini sekarang menghapus parameter SSL dari salinan URL yang diteruskan kepada `pg` dan menerapkan konfigurasi TLS eksplisit. URL asli di Environment Variables **tidak perlu diubah**; parameter query non-SSL tetap dipertahankan.
- **Langkah Vercel:** Supabase → Project → Database Settings → SSL Configuration → **Download Certificate** → buka file `.crt`/`.cer` di editor teks → salin SELURUH isi PEM dari `-----BEGIN CERTIFICATE-----` sampai `-----END CERTIFICATE-----` → Vercel Project → Settings → Environment Variables → tambah **Key `SUPABASE_CA_CERT`** dengan Value isi PEM tersebut, cakupan **Production** → pastikan `PG_SSL_REJECT_UNAUTHORIZED=true` → **Redeploy** Production. Sertifikat CA bukan private key dan tidak mengandung kata sandi database; jangan memasukkan key privat.
- **Verifikasi:** `/api/health` dan login berhasil tanpa error sertifikat. Koneksi asli belum bisa dites tanpa akses ke Supabase milik pengguna. Tidak perlu membuat DB, seed ulang, menghapus atau mengganti data. Pastikan connection string tetap mengarah ke Supabase yang sama seperti Render.
- **Darurat sementara:** `PG_SSL_REJECT_UNAUTHORIZED=false` hanya mengenkripsi tetapi tidak memverifikasi identitas server; **tidak direkomendasikan untuk produksi**. Gunakan CA Supabase dan kembalikan `true`.

| Status | File | Keterangan |
|---|---|---|
| Added | `src/db/pg-ssl-config.js` | CA PEM Supabase, verifikasi TLS, normalisasi URL tanpa parameter SSL yang menimpa konfigurasi |
| Added | `tests/pg-ssl-config.js` | Tes CA multi-baris, `sslmode`, dan parameter koneksi |
| Modified | `src/db/pg-worker.js` | Gunakan opsi TLS CA terverifikasi untuk seluruh query termasuk login |
| Modified | `.env.example` | Tambahkan panduan `SUPABASE_CA_CERT` |
| Modified | `package.json` | Sertakan tes SSL dalam `npm test` dan `npm run test:vercel` |
| Modified | `tests/vercel-migration.js` | Pastikan worker memakai opsi TLS baru |
| Modified | `README.md` | Dokumentasi solusi error SSL dan cara deploy tanpa menyentuh database |

---

## 27 Oktober 2026 — FIX: Native Express routing untuk Vercel CLI 65+

- **Alasan:** Vercel memperingatkan `Internal rewrites in backend framework projects now route requests using the rewritten destination path`. Sebelumnya `vercel.json` meneruskan `/api/:path*` ke `/api/index.js`, yang dapat membuat Express melihat path berbeda dari `/api/auth/*`, `/api/pos/*`, dan `/api/health`.
- **Perbaikan:** hapus `rewrites` dan `functions` berbasis `api/index.js` dari `vercel.json` serta `vercel.pro.json`; hapus wrapper `api/index.js`; gunakan **native Express detection** dari `src/server.js` (`module.exports = app`) seperti dokumentasi resmi Vercel. Assets `public/**` tetap dilayani oleh CDN Vercel. Cron tetap menggunakan `/api/internal/*`.
- **Tidak berubah:** Supabase `DATABASE_URL`, migration schema, transaksi, aturan stok, QRIS, payroll, laporan, akun pengguna, cookie, dan session database. Jangan `seed` ulang.
- **Deployment:** commit file yang diperbarui ke GitHub, deploy ulang Vercel. Periksa `/api/health` mengembalikan `database: connected`, lalu login dan cek API terkait. Environment Variables tetap wajib (`SESSION_SECRET`, `DATABASE_URL`, dll). Tidak ada migrasi database tambahan khusus perubahan ini.
- **Validasi:** tes statis memastikan tidak ada internal rewrites dan Express export tetap tersedia. Hasil deploy live harus diverifikasi pada Vercel milik pengguna.

| Status | File | Keterangan |
|---|---|---|
| Modified | `vercel.json` | Hapus rewrite dan fungsi wrapper; pertahankan cron |
| Modified | `vercel.pro.json` | Hapus rewrite dan fungsi wrapper; pertahankan cron QRIS per menit |
| Deleted | `api/index.js` | Gunakan `src/server.js` langsung sebagai Express entrypoint |
| Modified | `tests/vercel-migration.js` | Periksa routing native tanpa rewrite yang mengubah path |
| Modified | `tests/static-checks.js` | Sesuaikan pemeriksaan routing untuk native Express |
| Modified | `README.md` | Gabungkan catatan routing dan langkah deploy ke dokumentasi yang ada |

---

## Mulai deploy (produksi)

1. **Backup database Supabase yang aktif** terlebih dahulu (gunakan PostgreSQL `pg_dump` via direct/session endpoint; jangan gunakan transaction pooler untuk backup). Jangan membagikan password database melalui chat.
2. Pastikan Node **22**, salin `.env.example` ke `.env` secara lokal, dan isi `DATABASE_URL` dari Supabase Dashboard → **Connect → Transaction pooler** (port **6543**, user `postgres.<project-ref>`), `SESSION_SECRET` dan `CRON_SECRET` dengan nilai acak rahasia minimal 32 byte. `DATABASE_URL` harus disimpan sebagai *server environment variable*, **BUKAN** `NEXT_PUBLIC_` atau di JavaScript browser. Password dengan karakter khusus harus di-URL-encode. Pastikan koneksi menggunakan TLS/SSL. Jika sertifikat valid, pertahankan verifikasi SSL (`PG_SSL_REJECT_UNAUTHORIZED=true`).
3. Dari folder project: jalankan `npm install` lalu `npm test`. **Sebelum traffic dialihkan**, jalankan **sekali** `npm run db:setup` dengan kredensial Supabase yang sama. Ini membuat tabel `app_sessions`, `qris_provider_sessions`, `background_job_locks` dan menjalankan additive schema compatibility / RLS. DDL tidak dijalankan ketika API menerima request. **Jangan** menjalankan `npm run seed` pada database produksi berisi transaksi: script seed lama menyertakan data contoh dan akun password bawaan.
4. Upload project ke GitHub → Vercel → Add New Project → Import repository; Root Directory = root project, Framework Preset = **Other**, Node.js = 22, Install Command = `npm install` (file `package-lock.json` lama dikeluarkan karena tidak sinkron dengan dependencies). Gunakan `vercel.json` yang disertakan; Vercel otomatis mengenali `src/server.js` sebagai entrypoint Express. **Jangan menambahkan rewrite `/api/:path*` ke `/api/index.js`** karena dapat mengubah URL yang diterima Express. **Tidak perlu server Render, Docker, atau host kedua**.
5. Vercel → Project Settings → Environment Variables → Production: isi `DATABASE_URL`, `SESSION_SECRET`, `CRON_SECRET`, `NODE_ENV=production`, `TZ=Asia/Jakarta`, `PG_SSL_REJECT_UNAUTHORIZED=true`, dan **`SUPABASE_CA_CERT`** berisi sertifikat CA Supabase dari Database Settings → SSL Configuration. Konfigurasikan Preview/Development ke **database terpisah** jika memerlukan pengujian tanpa menyentuh data produksi. Jangan expose credential lewat source control.
6. Deploy, lalu tes `/api/health` (harus mengembalikan `database: connected`), login Admin dan Staff, menu/stock, transaksi POS, input manual, bulk, rekonsiliasi stok, laporan dan export, absensi foto, payroll serta QRIS. Pengguna akan diminta login ulang karena session server Render lama tidak bisa dipindahkan.
7. Setelah pengujian sukses, pindahkan domain/traffic dari Render ke Vercel; jangan biarkan **dua** deployment produksi membuat transaksi aktif bersamaan selama transisi. Tetap simpan backup sebelum cutover.

### Perilaku cron QRIS

- `vercel.json` default mendaftarkan maintenance + rekonsiliasi QRIS **1 kali sehari**, agar sesuai dengan batas cron Vercel Hobby (untuk uji coba nonkomersial). Polling QRIS saat modal pembayaran terbuka tetap menggunakan API yang sudah ada.
- Untuk operasional toko dengan status QRIS otomatis meskipun kasir menutup halaman, **gunakan Vercel Pro** dan salin isi `vercel.pro.json` ke `vercel.json` sebelum deploy. Opsi ini merekonsiliasi QRIS **setiap 1 menit**, bukan 20 detik seperti polling daemon Render lama. Job cron butuh `CRON_SECRET` dan menggunakan lock dalam DB agar tidak overlap.
- Jika butuh konfirmasi QRIS dalam hitungan detik ketika **tidak ada browser kasir yang aktif**, diperlukan **webhook provider** yang terverifikasi. Cron 1 menit bukan pengganti webhook real-time.
- Cron menggunakan zona waktu **UTC**, sedangkan perhitungan POS, payroll, dan absensi tetap **Asia/Jakarta**.

### Kompatibilitas dan batasan

- API `GET/POST /api/...`, frontend HTML, logika transaksi, stok, HPP, add-on, payroll, dan laporan dipertahankan; static assets dari `public/` disajikan langsung oleh Vercel.
- Driver PostgreSQL sebelumnya `pg-native` diganti `pg` JavaScript murni dengan Worker Thread sebagai **jembatan sementara** untuk API DB sinkron yang digunakan di banyak route. Ini menghindari dependensi native `libpq` di build Vercel, tetapi semua query pada satu instance diproses secara **serial/sinkron**; untuk throughput lebih tinggi refactor ke `pg.Pool` dan `async/await` secara menyeluruh diperlukan.
- Session autentikasi disimpan di Supabase, bukan memori server. Cookie browser `httpOnly`, `sameSite=lax` dan `secure` di production. Session QRIS disimpan di Supabase, tidak di file disk ephemeral.
- Vercel Functions memiliki batas request dan response **4,5 MB**; input API dibatasi ~4 MB. Foto absensi otomatis dikecilkan di browser. Excel Bulk yang lebih besar harus dipecah. Jika memerlukan file besar, implementasikan upload objek secara langsung ke Supabase Storage.
- Jangan menjalankan `npm run catalog:sync` kecuali ingin **secara eksplisit** menyamakan nama/menu/harga ke katalog bawaan; perintah tersebut dapat mengubah harga aktif. Tidak dijalankan pada HTTP cold start.
- RLS tetap diaktifkan untuk tabel publik lewat `db:setup`. Backend memakai role PostgreSQL server-side dengan izin yang cukup; tidak ada `anon/service_role` key di frontend.
- Vercel tidak menyimpan database pada filesystem aplikasi. Produk **Vercel Postgres lama sudah tidak tersedia**; opsi dari dashboard Vercel adalah layanan *Marketplace* seperti Neon, Supabase, atau Prisma Postgres.
- Vercel Hobby diperuntukkan **penggunaan pribadi nonkomersial**. Aplikasi POS toko produksi membutuhkan **Vercel Pro / Enterprise** sesuai kebijakan penyedia.

## Plus/minus Supabase vs database dari dashboard Vercel

| Faktor | Supabase existing (direkomendasikan) | Neon/DB lain lewat Vercel Marketplace |
|---|---|---|
| Perpindahan data | Tidak ada; transaksi dan stok tetap di DB lama | Wajib backup, migrate schema+data, validasi restore, dan cutover |
| Koneksi dari Vercel | Supabase transaction pooler, port 6543 | Biasanya connection string otomatis dari Marketplace |
| Fitur managed | PostgreSQL, SQL editor, RLS, storage dan backup tergantung paket | Tergantung provider; Neon berfokus serverless Postgres, branching dan autoscaling |
| Biaya | Billing Supabase terpisah dari Vercel | Database tetap berbayar/berkuota menurut provider, meski ditagihkan lewat Vercel |
| Risiko | Sedikit perubahan pada data dan struktur existing | Tambahan risiko salah migrasi, beda extension/role/policy, koneksi dan cold starts |
| Rekomendasi | **Gunakan untuk POS aktif saat ini** | Evaluasi jika butuh branching atau konsolidasi penagihan di masa depan |

Dokumentasi resmi: https://vercel.com/docs/frameworks/backend/express , https://vercel.com/docs/postgres , https://vercel.com/docs/marketplace-storage , https://vercel.com/docs/cron-jobs/usage-and-pricing , https://supabase.com/docs/guides/database/connecting-to-postgres , https://vercel.com/docs/functions/limitations , https://vercel.com/docs/limits/fair-use-guidelines .

### File yang ditambah/diubah/dihapus untuk versi Vercel

**Added (versi awal, `api/index.js` kini dihapus saat perbaikan routing):** `vercel.json` (routes & cron default); `vercel.pro.json` (cron QRIS per menit), `.env.example`, `.gitignore`, `src/db/pg-worker.js` (driver PG JS); `src/db/bootstrap.js` (migrations manual); `src/services/pg-session-store.js` (persistent sessions); `scripts/db-setup.js`, `scripts/sync-catalog.js`; `tests/vercel-migration.js`, `tests/fixtures/modules/pg/index.js` (regresi worker tanpa DB aktif).

**Modified:** `src/db/index.js` (jembatan query sinkron PG worker, tanpa schema mutate saat start); `src/server.js` (export Express Vercel, session database, cron autentikasi/locks, tidak listen pada function); `src/services/qris-interactive.js` (session provider ke Supabase); `public/api.js` (guard ukuran request); `public/admin.html` dan `public/staff.html` (kompresi foto absensi); `tests/static-checks.js`, `tests/attendance-material-reconciliation.js` (schema pindah ke bootstrap); `package.json` (driver PG JS dan script deploy/test); `README.md` (semua catatan perubahan di sini).

**Deleted:** `render.yaml`, `Dockerfile`, `tests/render-startup-dependencies.js` (tidak diperlukan Vercel), `package-lock.json` lama (berisi `better-sqlite3` yang tidak lagi dipakai, tidak konsisten dengan dependencies aktual). Jalankan `npm install` di mesin developer untuk menghasilkan lock file baru yang valid, lalu commit bila ingin deploy deterministik.

**Validasi:** `npm test` = PASS (pemeriksaan fitur lama + adapter worker mock). **Belum** dilakukan deploy live maupun pengujian terhadap database Supabase aktif karena kredensial dan akses akun tidak disertakan. Ini adalah paket siap konfigurasi dan pengujian produksi, bukan klaim bahwa situs telah live.

---

## 25 Oktober 2026 — Fix Render Laporan HPP/Profit: PostgreSQL SQLSTATE 42P18

- **Akar masalah berdasarkan log Supabase:** SQL laporan mempunyai regexp literal `'([0-9]+)[[:space:]]*pcs?'` dalam `src/services/reporting.js`. Adapter lama `src/db/index.js` mengganti **semua** karakter `?` dengan placeholder PostgreSQL, termasuk `?` di dalam regexp `'pcs?'`. Oleh karena ada dua literal seperti ini, `WHERE t.date BETWEEN ? AND ?` keliru menjadi `BETWEEN $3 AND $4`; PostgreSQL menolak query dengan `42P18: could not determine data type of parameter $1`.
- **Perbaikan:** fungsi konversi placeholder dipindah ke `src/db/sql-bind.js`; hanya tanda `?` di luar literal string, quoted identifier, SQL comments dan dollar-quoted text yang diubah menjadi `$1`, `$2`, dan seterusnya. Named arguments dan transformasi kompatibilitas PostgreSQL tetap dipertahankan.
- **Regresi:** `tests/report-pg-placeholder-fix.js` menguji query laporan nyata (tanggal tetap `$1/$2`) dan kasus literal regex, identifier, komentar, dollar-quoted text, filter metode/kasir, serta named parameters. `npm test` lulus.
- **Cakupan:** ZIP ini khusus deployment **Render**, bukan adaptasi Vercel. Semua pembaruan terakhir termasuk HPP Add On (Chili Oil dan Saus Pedas 15 g FIXED; Nori 1 g/pcs), fallback historis, Diskon/Penyesuaian bersih, transaksi dan laporan tetap ada.
- **Data:** tidak ada DDL atau migrasi database; tidak ada perubahan nilai transaksi, stok, snapshot Add On ataupun saldo keuangan. Untuk deploy, ganti source Render dengan ZIP ini, jalankan `npm start`, lalu tes Admin → Laporan untuk Agustus 2026 dan export Excel. **Jangan** deploy ZIP versi Vercel ke Render.

| File | Status | Ringkasan |
|---|---|---|
| `src/db/sql-bind.js` | Added | Parser parameter SQL yang mengabaikan tanda tanya dalam literal/komentar |
| `src/db/index.js` | Modified | Gunakan parser binder yang aman |
| `tests/report-pg-placeholder-fix.js` | Added | Tes regresi SQLSTATE 42P18 |
| `package.json` | Modified | Tambahkan tes regresi ke `npm test` |
| `README.md` | Modified | Catatan perubahan dan prosedur deploy Render |

---

## 25 Oktober 2026 — Catatan Absensi hanya di popup Clock In / Clock Out

- Field **Catatan** yang muncul dua kali pada halaman Absensi Pegawai telah dirapikan: halaman utama tidak lagi menampilkan textarea catatan.
- **Catatan Absensi (opsional)** tetap tersedia dalam popup **Clock In** dan **Clock Out**, dan tetap disimpan bersama foto, GPS, serta jumlah Dimsum/Ekado/Lumpia.
- Tidak mengubah validasi stok (boleh 0 per bahan, tidak boleh semuanya 0), perhitungan rekonsiliasi, database, maupun fitur Admin.
- Menghapus referensi JavaScript ke textarea yang dihilangkan, agar penyimpanan absen tidak menimbulkan error setelah popup ditutup.

| File | Status | Keterangan |
|---|---|---|
| `public/staff.html` | Modified | Hapus catatan di halaman Absensi, pertahankan satu catatan di popup, hapus referensi lama |
| `tests/attendance-note-single-input.js` | Added | Tes satu input catatan dan data dikirim dari popup |
| `package.json` | Modified | Daftarkan tes catatan absensi |
| `README.md` | Modified | Gabungkan riwayat perubahan |

Tidak diperlukan migrasi database.

---

## 25 Oktober 2026 — Kolom Riwayat Transaksi & Filter Utilities Admin

### Transaksi Admin & Riwayat Pegawai
- Tabel **Admin → Transaksi** dan **Staff → Riwayat** kini menyajikan tujuh kolom yang sama seperti **Admin → Laporan → Detail Penjualan per Transaksi**: No, Tanggal, Kasir, **Menu Dibeli**, Total, Pembayaran, Status. Tabel transaksi Admin memiliki kolom kedelapan khusus **Aksi**.
- `GET /pos/transactions` sekarang menambahkan `menu_summary` dari `transaction_items`/`menu` dengan agregasi per transaksi, tanpa menduplikasi baris atau menghitung Add On sebagai transaksi tambahan.
- Klik baris tetap membuka detail lengkap transaksi. **VOID tetap khusus Admin** dengan aturan dan API yang sudah ada: hanya transaksi `PAID`/`PENDING`, konfirmasi alasan, dan tombol VOID tidak memicu klik detail baris. Staff tetap tidak mempunyai tombol VOID.
- Filter tanggal, metode, status, kasir, total revenue PAID, dan Download Excel tetap dipertahankan. Tabel lebar dapat di-scroll **di dalam kartu**, tidak membuat navigasi mobile horizontal.

### Utilities Admin
- Filter **Dari Tanggal**, **Sampai Tanggal**, **Kategori** (termasuk **Tanpa Kategori**), **Tipe** (`DEBIT`/`KREDIT`), dan **Karyawan** (termasuk **Tanpa Karyawan**) dapat digabungkan; kosong = semua. Tanggal tunggal juga bisa dipakai sebagai batas awal/akhir.
- Server melakukan filter menggunakan SQL terparameterisasi di `GET /admin/utilities`. Kategori unik berasal dari endpoint baca-saja `GET /admin/utilities/categories`; opsi karyawan tetap berasal dari daftar pegawai.
- Daftar, jumlah baris, total **DEBIT**, total **KREDIT**, dan **TOTAL UTILITIES = DEBIT − KREDIT** dihitung hanya dari entry yang lolos filter, dengan tanda negatif bila pemasukan lebih besar dari pengeluaran.
- Tombol Reset menampilkan kembali semua entry. Filter tetap tersimpan di halaman setelah tambah, upload bulk, atau hapus entry. Aturan payroll untuk utilitas karyawan tidak berubah.
- Tidak ada migrasi database atau modifikasi data transaksi, inventory, stock movements, absensi, maupun nominal Utilities sebelumnya.

| File | Status | Ringkasan |
|---|---|---|
| `src/routes/pos.js` | Modified | Kolom `menu_summary` pada API daftar transaksi |
| `public/admin.html` | Modified | Tabel transaksi seperti laporan + Aksi VOID; filter/total Utilities |
| `public/staff.html` | Modified | Tabel Riwayat Pegawai seperti laporan (tanpa VOID) |
| `src/services/utilities-filters.js` | Added | SQL filter Utilities aman dan fungsi total yang dapat dites |
| `src/routes/admin.js` | Modified | Filter Utilities API dan daftar kategori |
| `tests/transaction-history-utilities-filters.js` | Added | Pengujian struktur tabel, VOID dan filter Utilities |
| `package.json` | Modified | Menambahkan tes baru ke `npm test` |
| `README.md` | Modified | Gabungan riwayat perubahan di satu file |

**Pengujian:** `npm test` lulus secara lokal, termasuk tes regresi stok, rekonsiliasi, merchant, dan Add On. Pengujian menggunakan Supabase production belum dilakukan.

---

## 25 Oktober 2026 — Rekonsiliasi Bulk Merchant + Penyesuaian Revenue Positif

- **Perbaikan Terpakai Sistem:** transaksi PAID `POS` dan `MANUAL` tetap dibaca dari `stock_movements` varian; transaksi `BULK` PAID (ShopeeFood/GoFood/GrabFood) dibaca dari snapshot varian atau kategori/pcs menu saat transaksi dibuat, **hanya untuk rekonsiliasi absensi**. Contoh 119pcs POS/Manual + Bulk Dimsum 6pcs = **125pcs**. Bulk tetap **tidak** mengurangi saldo `inventory_items`, tidak menulis stock movement, dan VOID Bulk tidak melakukan RETURN stok. Kolom **Dari POS/Manual** dan **Dari Bulk** menjelaskan subtotal dari Terpakai Sistem pada halaman dan Excel.
- Menghitung Bulk menurut **tanggal transaksi**, bukan waktu upload. Saat satu shift, Bulk dialokasikan ke shift tersebut; jika banyak shift tanpa atribusi pasti, tidak menghitung ganda dan menampilkan peringatan. Jika varian/kategori bahan tidak dapat diidentifikasi, tampilkan peringatan tanpa menebak jenis bahan. Menu **Total Pcs Terjual** dan rekonsiliasi memakai parser bahan yang sama.
- Rekonsiliasi ini adalah estimasi pemakaian bahan berdasarkan seluruh penjualan, **bukan mutasi inventory**. Bulk yang tidak pernah membuat stock movement tetap muncul pada perbandingan fisik vs penjualan. SQL import bertipe lain tidak diasumsikan Bulk tanpa bukti.
- **Perbaikan Diskon/Penyesuaian:** rumus bertanda = `Revenue Total PAID - Revenue Menu bruto - Revenue Add On bruto`. Tambahan pendapatan merchant **+Rp125** jika net Rp22.125 dari menu Rp22.000, sedangkan diskon Rp125 muncul **−Rp125**. Berlaku pada ringkasan, per produk, profit, dan export Excel. HPP serta transaksi historis tidak diubah.
- Tidak diperlukan migrasi Supabase. Deploy ZIP mengganti perhitungan laporan dan tidak memodifikasi transaksi atau stock movement lama.

| File | Status | Keterangan |
|---|---|---|
| `src/services/material-sales.js` | Added | Parser terpusat untuk hitung pcs varian, fallback kategori menu |
| `src/services/stock-reconciliation.js` | Modified | Tambahkan Bulk PAID ke rekonsiliasi saja, alokasi tunggal dan peringatan data tak lengkap |
| `src/routes/admin.js` | Modified | Samakan hitungan pcs dan keterangan export/endpoint rekonsiliasi |
| `src/services/reporting.js` | Modified | Perbaiki tanda diskon/penyesuaian agar + berarti pendapatan lebih |
| `public/admin.html` | Modified | Penjelasan stok, peringatan transaksi, dan tampilan tanda penyesuaian |
| `tests/bulk-reconciliation-and-adjustment.js` | Added | Regresi 119+6=125, no-stock Bulk, alokasi shift, +125/−125 |
| `tests/attendance-material-reconciliation.js` | Modified | Mock query tambahan Bulk |
| `tests/backdated-manual-reconciliation.js` | Modified | Mock query tambahan Bulk |
| `tests/attendance-admin-material-correction.js` | Modified | Mock query tambahan Bulk |
| `src/db/diagnostics/20261025_audit_bulk_reconciliation.sql` | Added | Audit read-only transaksi Bulk merchant pada 24 Oktober |
| `package.json` | Modified | Tes baru dijalankan melalui npm test |
| `README.md` | Modified | Gabungkan riwayat pembaruan (tanpa changelog terpisah) |

---

## 2026-10-25 – Perbaikan nominal transaksi Bulk Upload merchant

- **Akar masalah**: `paid_amount` Bulk berjenis QRIS sebelumnya diabaikan dan `grand_total` selalu berasal dari harga master menu offline.
- **Sekarang**: QRIS Bulk dengan `paid_amount=22125` (atau teks `22.125`) menyimpan `grand_total=22125`, `paid_amount=22125`, sementara harga menu master tetap Rp22.000. Laporan & Excel menggunakan `grand_total`, sehingga selisih Rp125 tercatat sebagai **penyesuaian pendapatan merchant** (bukan perubahan master menu).
- Kolom baru pada template Bulk: `net_revenue` (opsional, prioritas di atas `paid_amount`, untuk pemasukan aktual CASH atau QRIS) dan `merchant` (opsional, mis. `ShopeeFood`, `GoFood`, `GrabFood`, disimpan dalam catatan item tanpa migrasi DB).
- `paid_amount` **CASH** tetap uang tunai yang dibayarkan pelanggan; bila berbeda dari harga offline, gunakan `net_revenue` untuk pendapatan aktual. Kembalian = `paid_amount - net_revenue`.
- Format uang: bilangan Rupiah utuh seperti `22125`, `22.125`, atau `Rp 22.125`. Kolom angka Excel `22125` disarankan. Nilai negatif / tidak valid ditolak per baris; kolom kosong tetap menggunakan harga offline.
- Transaksi POS biasa, Input Manual, QRIS dinamis, persediaan, dan kebijakan stok tidak diubah. Bulk tetap tanpa stock movement.
- Data historis yang **sudah tersimpan** Rp22.000 **tidak diubah otomatis** oleh deploy. Harus dikoreksi eksplisit setelah memverifikasi nomor transaksi; jangan unggah ulang jika menyebabkan duplikasi.
- Di detail transaksi, menu dan Add On ditampilkan pada harga aslinya; selisih menuju `grand_total` ditampilkan terpisah sebagai penyesuaian merchant. Semua rekap dan export Excel memakai `grand_total`.

| File | Status | Perubahan |
|---|---|---|
| `src/services/bulk-pricing.js` | Added | Parsing Rupiah dan penentuan pendapatan aktual Bulk |
| `src/services/pos.js` | Modified | Override `grand_total` hanya untuk tipe `BULK` |
| `src/routes/pos.js` | Modified | Proses QRIS `paid_amount`/`net_revenue`, kolom template dan catatan merchant |
| `public/admin.html` | Modified | Petunjuk Bulk dan rincian selisih harga |
| `public/staff.html` | Modified | Penjelasan penyesuaian pada detail transaksi |
| `tests/bulk-merchant-revenue.js` | Added | Uji Rp22.125 QRIS, cash tender, invalid, stok/VOID dan laporan |
| `package.json` | Modified | Registrasi uji baru |
| `README.md` | Modified | Dokumentasi dan riwayat perubahan |

---

## 25 Oktober 2026 — Takaran Add On proporsional 6pcs / 4pcs / Satuan

- **Semua jenis Add On** memakai `addons.quantity_per_addon` sebagai **formula bahan untuk 1 Add On pada menu standar 6pcs**. Ini **bukan** perhitungan ulang recipe menu utama; hanya pemakaian bahan Add On yang dipilih kasir.
- Saat **POS** dan **Input Manual**, `transaction_item_addons.quantity_per_addon` disimpan sebagai **snapshot takaran aktual per 1 unit Add On**: `formula_master × (pcs per unit menu / 6)`. Pcs mengacu pada nama menu `4pcs` / `6pcs` jika eksplisit, atau `menu.pcs_per_unit`; **Dimsum Satuan** selalu dianggap 1pcs per unit menu. Jika menu tidak punya informasi jumlah pcs, takaran default 6/6 (tidak nol).
- Contoh formula Mozzarella 1 porsi untuk 6pcs: pada Dimsum 6pcs Add On ×1 => bahan 1 porsi; Dimsum 4pcs ×1 => 2/3 porsi; Dimsum Satuan sebanyak 3pcs Add On ×1 per pcs => bahan total 3 × 1/6 = 0,5 porsi. Dua porsi menu 4pcs dengan Add On ×1 per menu => 2 × 4/6 = 1⅓ porsi.
- **Harga jual Add On tidak berubah** berdasarkan pcs: `unit_price × jumlah Add On` sesuai transaksi; hanya stok bahan dan HPP perkiraan mengikuti snapshot takaran aktual. Semua perhitungan laporan, profit, dan Export Excel sudah memakai snapshot historis; HPP menggunakan harga bahan inventory saat laporan dibuat.
- `PAID` Cash/Manual, settlement QRIS (`PENDING` → `PAID`), dan VOID mengambil snapshot per transaksi yang sama. Mengganti master formula **tidak mengubah snapshot transaksi terdahulu** atau memperbaiki stok historis secara retroaktif.
- Bulk Upload dan SQL Import tetap **tidak mengurangi stok** lewat kode POS; tidak menambahkan referensi bahan Add On untuk Bulk. Harga dan quantity historis tetap.
- Di menu **Admin → Add On**, label formula diperjelas sebagai **takaran untuk 6pcs**. Periksa ulang nilai master formula (misalnya Mozzarella) sebelum menggunakan versi ini; aplikasi tidak menormalisasi nilai master yang sudah ada.
- **Database:** tidak ada migrasi karena kolom snapshot `transaction_item_addons.quantity_per_addon` sudah berjenis desimal (`DOUBLE PRECISION`). Data lama tetap dipertahankan tanpa perubahan.
- **Tes:** `tests/addon-portion-scaling.js` (beragam ukuran porsi, jenis Add On, stok POS dan MANUAL, QRIS, VOID, Bulk, HPP dan harga jual) bersama seluruh suite `npm test`. Pengujian Supabase production belum dilakukan.

| File | Status | Perubahan |
| --- | --- | --- |
| `src/services/addon-portions.js` | Added | Fungsi takaran baku per 6pcs dan rasio pcs per menu |
| `src/services/pos.js` | Modified | Snapshot penggunaan bahan proporsional pada saat transaksi dibuat |
| `public/admin.html` | Modified | Panduan formula Add On 6pcs untuk Admin dan checkout |
| `public/staff.html` | Modified | Panduan pemakaian Add On proporsional pada kasir |
| `tests/transaction-stock-policy.js` | Modified | Mock modul perhitungan baru tanpa mengubah tes kebijakan stok |
| `tests/addon-portion-scaling.js` | Added | Tes unit/integrasi untuk HPP, stock movement, QRIS, VOID, Bulk |
| `package.json` | Modified | Menjalankan pengujian baru |
| `README.md` | Modified | Dokumentasi dan riwayat perubahan digabungkan |

---

## 25 Oktober 2026 — Status Rekonsiliasi Per Bahan dan Bantuan HPP

- **Perbaikan:** status pada tiap baris laporan Rekonsiliasi Bahan dihitung dari selisih **bahan itu sendiri**, bukan status seluruh shift. Jika Dimsum selisih −10 tetapi Ekado dan Lumpia sama-sama 0/0/0/0, statusnya berturut-turut **SELISIH, SESUAI, SESUAI**. Status keseluruhan shift tetap SELISIH sebagai ringkasan.
- Tabel Laporan dan sheet **Rekonsiliasi Bahan** pada Download Excel menampilkan status per bahan yang sama.
- Pada tabel **Penjualan Add On**, ditambahkan penjelasan **Qty Tanpa Data HPP**: jumlah Add On tanpa tautan bahan stok historis untuk estimasi biaya; nilai 0 artinya semua qty memiliki referensi bahan. Estimasi HPP memakai harga bahan saat ini, bukan snapshot modal historis.
- Tidak ada perubahan saldo gudang, stock movements, transaksi, perhitungan profit, skema database, atau migrasi.

| File | Status | Perubahan |
|---|---|---|
| `src/services/stock-reconciliation.js` | Modified | Tambahkan `categories[material].status` yang terhitung per bahan |
| `public/admin.html` | Modified | Status per baris dan penjelasan Qty Tanpa Data HPP |
| `src/routes/admin.js` | Modified | Status per bahan juga digunakan di export Excel |
| `tests/material-row-status.js` | Added | Uji contoh 200/115/85/75 dan 0/0/0/0 termasuk Excel dan data kosong |
| `tests/attendance-material-reconciliation.js` | Modified | Sesuaikan ekspektasi objek per bahan dengan atribut status baru |
| `package.json` | Modified | Sertakan pengujian baru dalam `npm test` |
| `README.md` | Modified | Riwayat perubahan digabung di sini |

---

## Update 25 Oktober 2026 — Koreksi Jumlah Bahan di Absensi Admin

- Tombol **Absensi → Koreksi** kini memuat jam Clock In/Out yang sudah tercatat dan 6 input stok fisik: **Dimsum, Ekado, Lumpia (In)** dan **Dimsum, Ekado, Lumpia (Out)**. Angka yang ada ditampilkan otomatis; angka `0` tetap terlihat dan dapat disimpan. Data historis yang belum tercatat tetap kosong, bukan dianggap 0.
- Admin boleh mengubah salah satu atau beberapa jumlah bahan dan/atau jam absensi. Untuk kelompok yang dikoreksi, ketiga nilai wajib valid, bilangan bulat non-negatif, dan **tidak boleh ketiganya 0**. Contoh valid: `100 / 0 / 0`. Jumlah kelompok Clock Out tidak bisa diisi sebelum jam Clock Out tercatat (begitu pula In). Validasi di frontend **dan backend**.
- Saat koreksi sukses, baris `attendance` yang sama diperbarui; foto, catatan, dan lokasi tidak dihapus. Perubahan lama dan baru tercatat pada `audit_log`; status keterlambatan, lembur, dan payroll belum PAID tetap mengikuti logika koreksi sebelumnya.
- **Rekonsiliasi otomatis dihitung ulang saat diminta:** halaman **Laporan → Generate Report** dan **Download Excel → Rekonsiliasi Bahan** memakai `getShiftMaterialReconciliation` yang membaca angka absensi mutakhir beserta stock movements PAID POS/Input Manual. Koreksi In mengubah estimasi `sisa sistem`; koreksi Out mengubah `sisa fisik`; keduanya otomatis mengubah `selisih`. Tidak ada cache total rekonsiliasi yang harus di-reset.
- Koreksi absensi **tidak mengubah** nilai gudang `inventory_items`, `stock_movements`, atau transaksi. Kebijakan stok lainnya tidak berubah. Tidak memerlukan migrasi database karena enam kolom jumlah bahan sudah tersedia dari versi sebelumnya.
- Pengujian: `tests/attendance-admin-material-correction.js` (service dan perhitungan dinamis) ditambah seluruh tes lama melalui `npm test`. Pengujian production Supabase tetap memerlukan verifikasi setelah deploy.

**Daftar perubahan dibanding ZIP `MAHADIMSUM_POS_ABSENSI_ALLOW_ZERO_PER_BAHAN_20261025.zip`:**

| Status | File | Perubahan |
| --- | --- | --- |
| Modified | `src/services/attendance.js` | Mengizinkan dan memvalidasi koreksi 6 jumlah bahan bersama jam absensi; audit otomatis |
| Modified | `public/admin.html` | Popup Koreksi berisi prefill 6 angka dan jam, validasi, pesan simpan, refresh data |
| Modified | `public/dialog.js` | Dialog panjang dapat di-scroll pada layar ponsel |
| Added | `tests/attendance-admin-material-correction.js` | Uji koreksi, 0 yang sah, penolakan all-zero, audit, perhitungan ulang, tanpa stock mutation |
| Modified | `package.json` | Menjalankan tes tambahan |
| Modified | `README.md` | Dokumentasi dan riwayat perubahan (tanpa changelog terpisah) |

---

## 25 Oktober 2026 — Rekonsiliasi fisik bahan pada absensi dan laporan (update terbaru)

- **Clock In Staff:** tombol absen memunculkan popup **Jumlah Bahan Hari Ini**: Dimsum, Ekado, Lumpia (pcs). Ketiga kolom wajib diisi dengan bilangan bulat >=0 dan tidak boleh semuanya 0. Foto kamera, GPS, dan jumlah lolos validasi sebelum absen disimpan; catatan opsional ikut tersimpan.
- **Clock Out Staff:** popup **Sisa Bahan Hari Ini** dengan aturan yang sama, foto dan catatan dipisahkan dari Clock In. Validasi **di browser dan di server**, sehingga panggilan API tanpa jumlah yang sah akan ditolak sebelum menulis data.
- **Absensi Admin:** jumlah awal dan sisa per kategori, catatan masing-masing absensi, serta tombol melihat foto In/Out. Data lama yang belum mempunyai jumlah fisik ditampilkan sebagai **Belum dicatat**, bukan 0.
- **Laporan Admin:** section **Perbandingan Sisa Bahan Hari Ini — Sistem vs Pegawai** pada laporan penjualan, per tanggal dan pegawai: jumlah masuk dari Clock In, pemakaian stock movement varian, sisa menurut sistem, sisa fisik Clock Out, selisih, status. End point: `GET /api/admin/reports/material-reconciliation?from=YYYY-MM-DD&to=YYYY-MM-DD`. Termasuk sheet baru **Rekonsiliasi Bahan** di Download Excel.
- **Rumus:** `sisa menurut sistem (stok shift) = jumlah awal fisik saat Clock In − pengurangan varian di stock_movements dari transaksi PAID POS / Input Manual selama jam shift pegawai`. `selisih = sisa fisik Clock Out − sisa menurut sistem`. Variabel dengan NULL (absen sebelum fitur atau belum Clock Out) dianggap **belum diketahui** dan tidak dibuat menjadi 0.
- Rekonsiliasi berbasis **mutasi stok benar-benar tercatat**, bukan hanya jumlah produk terjual. Bulk Upload dan SQL Import tanpa mutasi tidak mengurangi estimasi sistem. Filter metode bayar/kasir di laporan penjualan **tidak memotong** pemakaian stok pada rekonsiliasi karena perbandingan stok membutuhkan keseluruhan shift.
- **Penting:** Rekonsiliasi merupakan **stok per shift/karyawan**, bukan otomatis keseluruhan stok di gudang. Apabila ada pegawai yang memakai bahan bersama, pergantian kasir, transfer stok di tengah shift, atau transaksi saat pegawai tidak absen, perlu peninjauan manual. Tanggal dengan lebih dari satu kehadiran ditandai peringatan; **jangan jumlahkan** stok mereka tanpa bukti pembagian bahan.
- Angka absensi tidak menambah/mengurangi `inventory_items` atau `stock_movements`, tidak memodifikasi transaksi, serta **tidak otomatis menyesuaikan stok gudang**. Admin meninjau selisih dahulu sebelum melakukan stock adjustment terpisah.
- **Database:** 6 kolom integer NULL baru pada tabel `attendance`; `src/db/index.js` melakukan migrasi `ADD COLUMN IF NOT EXISTS` otomatis saat server start. Alternatif manual untuk Supabase SQL Editor: `src/db/migrations/20261025_attendance_material_counts.sql`. Data lama tidak dihapus. Backup sebelum deploy direkomendasikan.
- **Pengujian:** `tests/attendance-material-reconciliation.js` memvalidasi input, blocking tanpa foto, tidak ada penulisan saat input salah, perhitungan 3 bahan, sumber movement PAID POS/MANUAL, dan keberadaan laporan/Excel, tanpa koneksi database production. Tes lama tetap dijalankan oleh `npm test`.

**Daftar file yang berubah relatif ZIP `MAHADIMSUM_POS_FIX_REVENUE_ADDON_PROFIT_20261025.zip`:**

| Status | File | Keterangan |
| --- | --- | --- |
| Modified | `src/services/attendance.js` | Validasi dan simpan jumlah bahan Clock In/Out plus foto. |
| Modified | `src/routes/attendance.js` | Penerimaan data `materialCounts` dari Staff. |
| Added | `src/services/stock-reconciliation.js` | Kalkulasi stok per shift dari movement real. |
| Modified | `src/routes/admin.js` | Endpoint compare + sheet Excel Rekonsiliasi Bahan. |
| Modified | `public/staff.html` | Popup angka wajib Clock In/Out, foto dan catatan. |
| Modified | `public/admin.html` | Daftar bahan di Absensi dan rekonsiliasi di Laporan. |
| Modified | `src/db/schema.postgres.sql` | Kolom jumlah bahan pada tabel attendance. |
| Modified | `src/db/schema.sql` | Menyamakan definisi attendance. |
| Modified | `src/db/index.js` | Auto migration 6 kolom absensi. |
| Added | `src/db/migrations/20261025_attendance_material_counts.sql` | SQL migrasi alternatif. |
| Added | `tests/attendance-material-reconciliation.js` | Tes regresi baru. |
| Modified | `package.json` | Menjalankan tes tambahan dalam `npm test`. |
| Modified | `README.md` | Dokumentasi, asumsi, pembatasan, dan perubahan. |

---

# MAHADIMSUM POS & Operations

Aplikasi Kasir & Operasional untuk UMKM dimsum MAHADIMSUM — POS, Inventory, Recipe
Management, Restock, Attendance (GPS+Camera), Payroll, RBAC, Reporting, dan Audit Log
dalam satu sistem. Dibangun sesuai `PRD_MAHADIMSUM.md`.

## Update 25 Oktober 2026 — Rekonsiliasi Revenue Menu, Add On, HPP, dan Profit

**Permasalahan:** Pada 24 Oktober 2026, laporan menunjukkan total penjualan PAID Rp467.000 tetapi revenue per-menu Rp465.000. Transaksi `TRX-20261024-0002` mengandung Dimsum 6pcs Rp22.000 + Add On Mozzarella Rp2.000 = `grand_total` Rp24.000. Logika lama menghitung per-menu hanya dari `transaction_items.quantity * price`, sehingga mengabaikan `transaction_item_addons` pada revenue dan HPP.

**Perbaikan:**
- `src/services/reporting.js` menyatukan sumber query PAID dan agregasi pendapatan berdasarkan `transactions.grand_total`, dengan breakdown harga menu, Add On dari snapshot `transaction_item_addons.quantity * unit_price`, serta diskon/penyesuaian yang dialokasikan secara proporsional per baris transaksi.
- Agregasi Add On dilakukan terlebih dahulu per `transaction_item_id` sehingga 2+ Add On tidak mengalikan quantity menu atau HPP menu.
- HPP menu mengikuti resep aktif dan harga bahan **saat ini** (estimasi historis); HPP Add On mengikuti snapshot takaran (`quantity_per_addon`) dan inventory yang direferensikan saat transaksi, dikalikan harga bahan **saat ini**. Jika referensi inventory historis NULL (misalnya Bulk Upload), pendapatan tetap masuk tetapi HPP tidak dapat dihitung; jumlah Add On tanpa HPP ditandai, bukan ditebak.
- Untuk setiap transaksi dengan item, pendapatan teralokasi dijumlahkan tepat setara dengan `grand_total`. Jika suatu transaksi PAID tanpa detail item (misalnya SQL Import tidak lengkap), totalnya tampil sebagai baris **Penjualan tanpa rincian item (periksa data)**.
- `src/routes/admin.js` memperbaiki Reports **Sales per Hari**, **Per Produk**, **Per Add On**, **Profit & HPP**, **Ringkasan Bulanan**, dan semua sheet **Download Excel**. Filter tanggal, metode pembayaran, kasir, dan status diterapkan seragam pada pendapatan PAID. Non-PAID tidak dihitung sebagai revenue.
- `public/admin.html` kini menampilkan breakdown pendapatan menu, Add On, diskon/penyesuaian, HPP menu, HPP Add On, serta catatan keterbatasan biaya historis. Biaya operasional tetap dihitung untuk seluruh periode dan **tidak diproporsikan** ketika filter kasir/metode digunakan; label menjelaskan hal ini.
- **Kebijakan stok tidak berubah:** POS/Kasir dan Input Manual mengurangi stock movement; Bulk Upload tidak mengurangi; SQL Import langsung tidak memanggil logika stok aplikasi (trigger Supabase tambahan perlu diperiksa terpisah).
- Tidak mengubah nilai transaksi tersimpan, paid amount, stok, resep, atau schema database. Tidak perlu migrasi.

**Pengujian:** `npm test` termasuk `tests/report-addon-reconciliation.js` dan `tests/transaction-stock-policy.js`. Keduanya pengujian lokal/mock; akurasi di Supabase produksi perlu diverifikasi setelah deploy dengan periode 24 Oktober 2026 dan transaksi contoh di atas.

### Daftar file dibandingkan ZIP sebelumnya

| File | Status | Keterangan |
| --- | --- | --- |
| `src/services/reporting.js` | Added | Perhitungan bersama revenue/discount/HPP dan ringkasan Add On; read-only |
| `src/routes/admin.js` | Modified | Query laporan dan export Excel konsisten dengan grand_total PAID |
| `public/admin.html` | Modified | Breakdown laporan dan tabel Add On terpisah |
| `tests/report-addon-reconciliation.js` | Added | Validasi regresi kasus Rp22.000 + Rp2.000, scope dan struktur query |
| `tests/static-checks.js` | Modified | Penyesuaian kontrak filter pada metrik pcs/bulanan |
| `package.json` | Modified | Menambahkan tes laporan ke `npm test` |
| `README.md` | Modified | Dokumentasi dan seluruh riwayat perubahan dalam file ini |

---

## 1. Tech Stack

- **Backend:** Node.js + Express
- **Database:** PostgreSQL di Supabase, dihubungkan melalui `DATABASE_URL`. Schema dan default settings dibuat otomatis saat aplikasi mulai; data SQLite lama tidak dipindahkan.
- **Auth:** session cookie (`express-session`) + `bcryptjs` password hashing
- **Frontend:** Vanilla HTML/CSS/JS (mobile-first, PWA-ready), tanpa build step —
  langsung dilayani oleh Express sebagai static files di `/public`
- **Testing:** custom lightweight assertion runner (`tests/run-tests.js`), tanpa
  dependency tambahan

## 2. Cara Menjalankan (Development)

```bash
npm install
npm run seed     # mengisi database PostgreSQL baru dengan data awal (butuh DATABASE_URL)
npm start         # jalan di http://localhost:3000
```

Login demo (dibuat oleh seed):

| Role  | Username  | Password  |
|-------|-----------|-----------|
| Admin | admin     | admin123  |
| Staff | karyawanA | staff123  |
| Staff | karyawanB | staff123  |

Buka `http://localhost:3000` di browser (mobile untuk staff, desktop untuk admin).
Kamera & GPS attendance memerlukan HTTPS di production (browser modern hanya mengizinkan
`getUserMedia`/`geolocation` di `localhost` atau origin HTTPS).

## 3. Menjalankan Test

```bash
npm test
```

Menjalankan 20+ assertion yang mencakup 24 skenario di Section 57 PRD: sale/void stock,
recipe calculation (termasuk Mozza fractional slice), bonus threshold + Ekado/Lumpia
exclusion, late/overtime calculation, QRIS vs Cash, RBAC, insufficient stock, idempotency,
GPS validation, payroll calculation, recipe versioning, manual transaction, dan audit log.

## 4. System Architecture

```
┌─────────────────────────┐        ┌──────────────────────────┐
│   Browser (Mobile/PWA)   │        │  Browser (Desktop Admin)  │
│  staff.html (SPA vanilla)│        │  admin.html (SPA vanilla) │
└────────────┬─────────────┘        └────────────┬──────────────┘
             │  fetch() JSON over HTTPS            │
             └───────────────┬─────────────────────┘
                              ▼
                  ┌───────────────────────┐
                  │   Express.js Server    │
                  │  (session, RBAC MW)    │
                  ├───────────────────────┤
                  │ Routes (/api/*)        │
                  │  auth · menu · pos     │
                  │  inventory · attendance│
                  │  admin (payroll, users,│
                  │  reports, settings...) │
                  ├───────────────────────┤
                  │ Services (business     │
                  │ logic, DB-transaction, │
                  │ atomic):               │
                  │  pos.js · inventory.js │
                  │  attendance.js         │
                  │  payroll.js · audit.js │
                  ├───────────────────────┤
                  │ PostgreSQL / Supabase │
                  │  DATABASE_URL          │
                  └───────────────────────┘
```

Business logic dipisah total dari UI (Section 60 Maintainability): semua kalkulasi
(bonus, overtime, late deduction, stock deduction) berada di `src/services/*` dan
membaca parameter dari tabel `settings`, bukan hardcoded.

## 5. Database ERD (ringkas)

```
roles ──< role_permissions >── permissions
  │
  └─< users >── employees ──< schedules
                    │
                    ├─< attendance
                    └─< payroll

menu ──< recipes ──< recipe_items >── inventory_items ──< stock_movements
  │
  └─< transaction_items >── transactions (cashier_id → users)

settings (key-value, semua business rule configurable)
audit_log (actor_id → users, generic record_id/module)
```

Skema lengkap: lihat `src/db/schema.sql`.

## 6. API Structure (ringkas)

| Group | Base path | Contoh endpoint |
|---|---|---|
| Auth | `/api/auth` | POST `/login`, POST `/logout`, GET `/me` |
| Menu & Recipe | `/api/menu` | GET/POST `/`, POST `/:id/recipes` (versioning) |
| Inventory | `/api/inventory` | GET `/`, POST `/:id/adjust`, GET `/restock/suggested` |
| POS | `/api/pos` | POST `/checkout`, POST `/:id/void`, GET `/transactions` |
| Attendance | `/api/attendance` | POST `/check-in`, POST `/check-out`, GET/POST `/schedule` |
| Admin | `/api/admin` | `/dashboard`, `/payroll/*`, `/users`, `/roles`, `/settings`, `/audit-log`, `/reports/*` |

Semua route (kecuali `/auth/login`) memerlukan session aktif (`requireAuth`) dan
permission granular (`requirePermission('code')`) — lihat `src/middleware/rbac.js`.

## 7. Permission Matrix (RBAC)

Permission disimpan granular di tabel `permissions`, dipetakan ke role lewat
`role_permissions`, dan dapat diedit lewat halaman **Roles & Permissions** di Admin UI.

| Permission | Admin (default) | Staff (default) |
|---|---|---|
| dashboard.view | ✅ | ✅ |
| pos.use | ✅ | ✅ |
| transactions.view | ✅ | ✅ |
| transactions.manual / .void | ✅ | ❌ |
| menu.manage / recipe.manage | ✅ | ❌ |
| inventory.adjust / .allow_negative_stock | ✅ | ❌ |
| restock.manage | ✅ | ❌ |
| employees.manage | ✅ | ❌ |
| schedule.view | ✅ | ✅ |
| schedule.manage | ✅ | ❌ |
| attendance.self | ✅ | ✅ |
| attendance.correct | ✅ | ❌ |
| payroll.view / .manage / .approve | ✅ | ❌ |
| users.manage / roles.manage | ✅ | ❌ |
| settings.manage | ✅ | ❌ |
| audit.view | ✅ | ❌ |
| export.data | ✅ | ❌ |

(Daftar lengkap 28 permission ada di `src/middleware/rbac.js`.)

## 8. Business Rules yang Configurable (bukan hardcode)

Semua nilai berikut disimpan di tabel `settings` dan dapat diubah lewat Admin →
Settings tanpa deploy ulang kode:

`OPENING_TIME`, `CLOSING_TIME`, `BONUS_THRESHOLD_PCS`, `BONUS_AMOUNT`,
`OVERTIME_RATE_PER_HOUR`, `MINIMUM_OVERTIME_MINUTES`, `LATE_DEDUCTION_METHOD`,
`LATE_DEDUCTION_RATE`, `ATTENDANCE_RADIUS_METERS`, `ATTENDANCE_LAT/LNG`, dan
saus/portion ratios. Harga menu & recipe quantity disimpan di database (`menu`,
`recipe_items`), bukan di source code.

## 9. Fitur Utama yang Sudah Diimplementasikan

- ✅ POS: pilih menu → qty → catatan → cart → cash/QRIS → receipt (trx_no `TRX-YYYYMMDD-0001`)
- ✅ Automatic stock deduction saat `PAID`, restore saat `VOID`, atomic (DB transaction)
  + idempotency key (`idempotencyKey`) mencegah double-submit
- ✅ Negative stock protection default ON; admin bisa `allow_negative_stock` (diaudit)
- ✅ Recipe versioning — transaksi lama tetap memakai recipe version lama
- ✅ Mozza fractional slice (1 slice = 6 portion, 4pcs = 4/6 slice) via unit `portion`
- ✅ Friday Restock Day: suggested purchase = target − current, editable sebelum confirm
- ✅ Attendance: kamera (getUserMedia) + GPS (radius check) + late/overtime calculation
  dari `settings`, bukan hardcode
- ✅ Payroll: gapok + meal + transport + bonus (≥150 pcs/hari, Ekado & Lumpia excluded)
  + overtime − late deduction, dengan approval flow (`PENDING_APPROVAL → APPROVED → PAID`,
  terkunci setelah PAID)
- ✅ RBAC granular + halaman Roles & Permissions
- ✅ Audit log untuk semua create/update/delete/void/approve/login/logout penting
- ✅ Dashboard KPI (Section 5), Reports (sales & product), Search (dasar via query),
  Export data (kerangka endpoint tersedia di reports, bisa diperluas ke CSV/Excel/PDF)

## 10. Yang Perlu Dikembangkan Lebih Lanjut (Roadmap)

PRD ini sangat luas (61 section). Yang sudah solid: seluruh **engine inti** (POS,
inventory, recipe, attendance, payroll, RBAC, audit) sudah bekerja dan teruji otomatis.
Bagian berikut disiapkan strukturnya namun perlu penambahan sebelum go-live production:

- Export ke file fisik (Excel/CSV/PDF) — saat ini data reports tersedia via JSON API,
  tinggal tambah library seperti `exceljs`/`pdfkit`
- Notifikasi push/WhatsApp (Section 45) — arsitektur sudah mendukung (semua event
  tercatat di audit_log & stock_movements), tinggal tambah integration layer
- QRIS payment gateway sungguhan — saat ini status QRIS dikelola manual via
  `/api/pos/qris-callback`, siap diganti dengan webhook gateway asli
- Offline/PWA service worker (Section 44) — struktur idempotency key sudah mendukung
  sync queue, service worker belum ditambahkan
- Foto upload untuk menu (saat ini field `photo` tersedia, upload handler belum dibuat)

## 11. Deployment

1. Install dependency dengan `npm install`.
2. Set `DATABASE_URL` ke connection string PostgreSQL Supabase dan `SESSION_SECRET` ke nilai random yang kuat.
3. Jalankan di belakang HTTPS (wajib untuk kamera/GPS di perangkat mobile selain localhost).
4. Saat database baru kosong, aplikasi otomatis menjalankan seed awal. Jangan menjalankan seed berulang pada database operasional.
5. Jalankan `npm start`.
6. Backup database Supabase secara berkala. Data SQLite lama tidak dipindahkan pada migrasi ini.

## 12. Struktur Folder

```
mahadimsum/
├── src/
│   ├── db/            # schema.sql + koneksi & settings helper
│   ├── middleware/     # RBAC
│   ├── routes/         # Express routes per modul
│   ├── services/       # business logic (pos, inventory, attendance, payroll, audit)
│   └── server.js
├── public/             # frontend (staff.html, admin.html, index.html/login)
├── seed/                # seed.js — data awal
├── tests/               # automated tests (Section 57)
└── package.json
```

## 13. Changelog — Update Batch 2

- **Menu / User / Stock**: edit penuh + hapus (hard delete bila belum pernah
  digunakan di transaksi/recipe/pergerakan stock; otomatis fallback ke nonaktifkan
  bila sudah pernah dipakai, demi menjaga integritas riwayat)
- **Transaksi manual** kini mendukung tanggal & jam bebas (`transactionDate`,
  `transactionTime`) — bisa untuk tanggal lalu maupun tanggal mendatang
- **Bonus karyawan** sekarang dihitung dari **kategori menu "Dimsum"** (bukan lagi
  flag per-item) — item apa pun berkategori "Dimsum" otomatis ikut dihitung,
  kategori lain (Ekado/Lumpia/dll) otomatis tidak dihitung
- **Validasi pembayaran cash**: backend menolak transaksi jika nominal diterima
  lebih kecil dari total tagihan (`INSUFFICIENT_PAYMENT`), divalidasi juga di UI
- **Riwayat transaksi staff**: staff hanya melihat transaksi miliknya sendiri;
  admin tetap melihat semua
- **Catatan opsional** di check-in dan check-out absensi (`check_in_note`,
  `check_out_note`)
- **Detail transaksi bisa diklik** dari daftar riwayat (staff & admin) — modal
  menampilkan menu yang dibeli, status, metode pembayaran, dan kembalian
- **Reports grid baru** (`/admin/reports/transactions`) — satu baris per transaksi
  dengan ringkasan menu yang dibeli, status pembayaran, dan jenis pembayaran,
  di-filter berdasarkan rentang tanggal
- **Modul Utilities baru** — pencatatan pengeluaran/pemasukan harian (sewa listrik,
  gas, sewa lapak, admin bank, kasbon lunas, dll) secara debit/kredit, otomatis
  ikut mengurangi/menambah Pendapatan Bersih di dashboard
- **Dashboard dengan filter rentang tanggal** menampilkan 6 kartu KPI:
  Pendapatan Bersih `(cash+qris) − total utilities`, Total Utilities
  (debit−kredit utilities + gaji karyawan yang sudah PAID), Pendapatan Cash,
  Pendapatan QRIS, Jumlah Pcs Dimsum Terjual, dan jumlah transaksi — plus 4 tabel:
  produk terlaris, produk paling sedikit terjual, stock kritis, item perlu restock

Semua perubahan di atas tercakup dalam automated test (`tests/run-tests.js`,
27 skenario, semua PASS).

## 14. Changelog — Update Batch 3

- **Bulk upload via CSV** untuk tiga modul, masing-masing dengan popup upload file
  dan ringkasan hasil (jumlah berhasil + daftar baris gagal):
  - Utilities: `date,description,category,type,amount`
  - Transaksi manual: `date,time,menu_name,quantity,payment_method,paid_amount,notes`
    (satu baris = satu transaksi; time/payment_method/paid_amount/notes opsional)
  - Stock: `name,category,unit,current_stock,minimum_stock,target_stock,restock_frequency`
    (nama yang sudah ada akan diupdate — selisih stock tercatat sebagai pergerakan
    stock beraudit; nama baru akan membuat item baru)
- **Download Excel (.xlsx)**:
  - Transaksi (`/api/pos/transactions/export`) — tersedia di halaman Transactions
    (admin) dan Riwayat (staff, hanya transaksi miliknya)
  - Reports (`/api/admin/reports/export`) — file multi-sheet (Sales per Hari,
    Per Produk, Detail Transaksi) sesuai rentang tanggal yang dipilih
- **Dashboard**: tabel "Status Absensi Karyawan Hari Ini" dihapus; Produk/Menu
  Terlaris dan Paling Sedikit Terjual kini ditampilkan sebagai bar chart ringan
  (CSS, tanpa dependency eksternal) alih-alih tabel
- **Semua input berupa prompt/confirm/alert browser bawaan** (seperti pada
  screenshot "localhost:3000 says") **diganti popup kustom dalam aplikasi**
  (`public/dialog.js`: `promptDialog`, `promptSingle`, `confirmDialog`,
  `alertDialog`, `uploadCsvDialog`) — diterapkan di seluruh halaman admin & staff

Backend untuk batch ini diverifikasi lewat smoke test langsung ke server berjalan
(login, bulk upload x3, dashboard dengan rentang tanggal, download Excel transaksi
& reports, serta validasi bahwa staff hanya melihat transaksinya sendiri) — semua
berhasil. Satu bug ditemukan & diperbaiki selama proses ini: route
`/pos/transactions/export` sempat tertimpa oleh `/pos/transactions/:id` karena
urutan deklarasi route Express; sudah diperbaiki.

## 15. Changelog — Update Batch 4

- **Kolom Kasir**: halaman Transactions (admin), Reports (admin), dan Riwayat
  Transaksi (staff) kini menampilkan nama kasir/user yang melayani setiap transaksi
- **Filter tambahan** pada Transactions, Reports, dan Riwayat staff: metode
  pembayaran (Cash/QRIS), status pembayaran (PAID/PENDING/VOID/dll), dan nama
  kasir (khusus admin — staff hanya melihat transaksinya sendiri sehingga filter
  kasir tidak relevan). Endpoint `/api/pos/cashiers` menyediakan daftar kasir
  untuk dropdown filter
- **Baris Total Pendapatan**: setiap tabel transaksi (Transactions, Reports,
  Riwayat staff) dan file Excel yang diunduh kini menampilkan baris total di
  akhir, menjumlahkan `grand_total` dari transaksi berstatus PAID sesuai filter
  yang aktif
- **Riwayat Transaksi staff** diperbaiki: sebelumnya masih memperlakukan respons
  API sebagai array biasa padahal backend sudah mengirim bentuk
  `{ rows, summary }` (berpotensi error) — sekarang dirender dengan benar,
  dilengkapi filter rentang tanggal, metode, dan status pembayaran
- **Dashboard — format Total Utilities**: jika pengeluaran (debit) lebih
  dominan, nominal ditampilkan minus (mis. `-Rp99.999`) karena mengurangi
  pendapatan bersih; jika pemasukan (kredit) lebih dominan, ditampilkan sebagai
  angka positif biasa tanpa tanda minus (mis. `Rp400.001`) karena menambah
  pendapatan — logika dan nilai `pendapatanBersih` itu sendiri tidak berubah,
  hanya cara tampilannya di kartu dashboard

Semua perubahan diverifikasi lewat smoke test langsung ke server berjalan:
kolom `cashier_name` pada hasil `/pos/transactions` dan
`/admin/reports/transactions`, filter `paymentMethod`/`paymentStatus`/`cashierId`,
endpoint `/pos/cashiers`, serta dua skenario tanda Total Utilities
(dominan debit → positif/expense, dominan kredit → negatif/income) — semua
sesuai ekspektasi.

## 16. Changelog — Update Batch 5

- **Dashboard card Total Utilities**: kini selalu ditampilkan polos tanpa tanda
  minus (mis. `Rp25.000`, bukan `-Rp25.000`) — nilai mentah (`totalUtilities`)
  yang dipakai untuk kalkulasi Pendapatan Bersih tidak berubah, hanya cara
  tampilannya di kartu dashboard (`Math.abs`)
- **Dashboard**: grid table "Stock Kritis" dihapus; "Item Perlu Restock" kini
  tampil sebagai satu card memanjang penuh (bukan lagi berdampingan 2 kolom)
- **Menu Utilities**: baris "TOTAL UTILITIES" ditambahkan di akhir tabel,
  menjumlahkan net debit−kredit dari seluruh entry yang tampil, ditampilkan
  polos tanpa minus (konsisten dengan kartu dashboard)
- **Tampilan admin full-screen**: container `.app.wide` dan `.layout`/`.content`
  kini mengikuti dimensi penuh browser/device (height: 100vh, width: 100%,
  sidebar tetap + area konten scroll independen) alih-alih dibatasi max-width

Diverifikasi lewat smoke test: kombinasi debit+kredit pada tanggal yang sama
menghasilkan `totalUtilities` mentah bertanda (mis. `-25000` saat kredit lebih
besar), namun kartu dashboard dan baris Total Utilities di halaman Utilities
keduanya menampilkannya sebagai `Rp25.000` tanpa tanda minus.

## 17. Changelog — Update Batch 6

- **Dashboard card Total Utilities**: dikembalikan ke tampilan bertanda asli —
  positif tampil polos (`Rp...`), negatif tampil dengan minus di depan `Rp`
  (`-Rp...`) — menggantikan versi "selalu polos" dari batch sebelumnya
- **Filter rentang tanggal** ditambahkan ke halaman Transactions (admin),
  melengkapi filter metode/status/kasir yang sudah ada
- **Menu Restock (Friday Restock Day) dihapus** dari sidebar admin. Ditemukan
  dan diperbaiki bug kritis selama proses ini: referensi ke fungsi yang sudah
  dihapus masih tertinggal di router halaman, yang akan membuat seluruh
  aplikasi admin gagal total (blank screen) — sudah diperbaiki
- **Formula potongan keterlambatan diganti**: rate per menit kini diturunkan
  dari gaji pokok (gapok) masing-masing karyawan sendiri, dibagi total menit
  kerja minimum per hari — `rate/menit = gapok ÷ (jam_kerja_minimum × 60)`.
  Jam kerja minimum diatur lewat setting baru `MINIMUM_WORK_HOURS_PER_DAY`
  (default 8 jam). Contoh: gapok Rp50.000/hari ÷ 480 menit = Rp104,17/menit
- **Data demo**: `npm run seed` kini otomatis menginjeksikan absensi Karyawan A
  hadir penuh sepanjang September 2026 (30 hari) dengan keterlambatan 30 menit
  pada tanggal 13, lalu menghitung & menyimpan payroll periode tersebut secara
  otomatis sehingga langsung terlihat di menu Payroll:
  - Gapok: Rp1.500.000, Uang Makan: Rp300.000, Uang Transport: Rp300.000
  - Potongan Keterlambatan: Rp3.125 (30 menit × Rp104,17)
  - **Gaji Bersih (Net Pay): Rp2.096.875**
- **Payslip PDF** per payroll — tombol "⬇ Payslip PDF" di setiap baris menu
  Payroll (`GET /api/admin/payroll/:id/payslip`, dibangun dengan `pdfkit`),
  berisi: ringkasan kehadiran (hari kerja, menit terlambat, rate potongan),
  rincian pendapatan (gapok, uang makan, uang transport, bonus, lembur),
  rincian potongan (keterlambatan + ilustrasi potongan utilities — dihitung
  dari total pengeluaran/DEBIT utilities pada periode tersebut dibagi rata
  jumlah karyawan aktif, karena utilities saat ini belum terhubung langsung
  ke karyawan tertentu), dan gaji bersih final

Diverifikasi lewat smoke test: PDF payslip valid (header `%PDF`), formula
potongan keterlambatan gapok-based menghasilkan angka yang sama persis dengan
perhitungan manual, filter rentang tanggal pada Transactions bekerja benar,
dan seluruh 23 automated test tetap PASS tanpa regresi.

## 18. Changelog — Update Batch 7

- **Dashboard card Total Utilities — logika tanda diperbaiki** agar sesuai
  sudut pandang "dampak ke kas masuk" (kredit − debit − gaji), bukan sudut
  pandang pengeluaran internal:
  - Pengeluaran (debit) 50rb saja → `-Rp50.000`
  - Pemasukan (kredit) 10rb saja → `+Rp10.000`
  - Kredit 10rb + Debit 50rb → `-Rp40.000`
  - Kredit 50rb + Debit 10rb → `+Rp40.000`
  Nilai `totalUtilities` mentah yang dipakai untuk formula Pendapatan Bersih
  tidak berubah — hanya cara menampilkannya di kartu dashboard (tanda dibalik
  + selalu eksplisit `+`/`-`)
- **Field karyawan (opsional) di menu Utilities**: setiap entry debit/kredit
  kini bisa dikaitkan ke satu karyawan tertentu (dropdown "Tidak terkait
  karyawan" / pilih nama). Entry **DEBIT** yang terkait karyawan (mis. kasbon)
  otomatis mengurangi **net pay** karyawan tsb saat payroll periode yang
  mencakup tanggal entry tersebut dihitung — muncul sebagai baris "Potongan
  Utilities" tersendiri di hasil perhitungan, Payroll, dan Payslip. Didukung
  juga lewat upload bulk CSV (kolom `employee_name` opsional)
- **Payslip PDF disederhanakan**: baris Status dihapus; Ringkasan Kehadiran
  kini menampilkan Total Menit Kerja (baru, dihitung dari check-in/check-out
  aktual) selain Total Hari Kerja dan Total Menit Terlambat; baris rate/formula
  potongan keterlambatan (`gapok ÷ jam kerja × 60`) dihapus — potongan
  keterlambatan kini hanya ditampilkan sebagai nominal akhir. Ukuran dokumen
  tetap A4.

Diverifikasi dengan ekstraksi teks PDF sesungguhnya (via pypdf, bukan sekadar
pencarian byte mentah yang keliru karena stream PDF terkompresi): seluruh teks
yang diharapkan ada/tidak ada sudah sesuai, dan ukuran halaman PDF dikonfirmasi
595.28 × 841.89 pt (A4 persis). Empat skenario tanda dashboard dan skenario
kasbon karyawan (potongan Rp100.000 mengurangi net pay dari Rp2.096.875 menjadi
Rp1.996.875) juga diverifikasi lewat smoke test langsung ke server berjalan —
semua sesuai ekspektasi. Seluruh 23 automated test tetap PASS tanpa regresi.

## 19. Changelog — Update Batch 8

- **Bug diperbaiki: nominal payslip PDF terpotong/tidak terlihat.** Penyebabnya
  adalah penggunaan pola `doc.text(label, {continued: true})` lalu
  `doc.text(value, x, y, {align:'right'})` di pdfkit — kombinasi ini tidak
  menempatkan teks kedua pada koordinat x yang diminta, melainkan mendorongnya
  ke luar batas halaman kanan sehingga nominal (Rp...) nyaris tidak terlihat.
  Diganti dengan helper `row()` yang menggambar label dan nilai sebagai dua
  pemanggilan `doc.text()` independen pada y yang sama (tanpa `continued`),
  dengan kolom tetap: label 50–400pt, nominal 400–545pt (pas di dalam margin
  A4). Kini seluruh baris (Gaji Pokok, Uang Makan, Uang Transport, Bonus,
  Lembur, Potongan Keterlambatan, Potongan Utilities, Gaji Bersih) tampil
  penuh tanpa terpotong.

Diverifikasi dengan merender PDF hasil generate ke gambar PNG (via
`pdftoppm`) dan diperiksa langsung secara visual — semua nominal terlihat utuh
di dalam batas halaman.

## 20. Changelog — Update Batch 9

- **Riwayat lama (sudah digantikan)**: tombol Hapus Payroll sempat menggunakan
  `DELETE /api/admin/payroll/:id` untuk menghapus data. Mulai 31 Oktober 2026,
  endpoint tersebut menggunakan pembatalan beralasan (`CANCELED`), tidak lagi
  menghapus payroll permanen, dan mempertahankan snapshot serta jejak audit.
- **Section Payslip di Profile karyawan**: staff kini melihat daftar payslip
  miliknya sendiri (hanya yang sudah di-approve/dibayar admin —
  `GET /api/admin/payroll/mine`, permission baru `payroll.view_own`) lengkap
  dengan tombol download PDF. Payslip bulan lalu tetap bisa diunduh selama
  masih dalam tahun yang sama; begitu tahun berganti, seluruh payslip tahun
  sebelumnya otomatis terhapus dari sistem (`purgeOldYearPayroll()`, dipanggil
  saat server start dan setiap kali daftar payroll diambil, sehingga tetap
  akurat meski server berjalan terus tanpa restart melewati pergantian tahun).
  Akses payslip per-PDF juga diperketat: karyawan hanya bisa membuka payslip
  miliknya sendiri yang berstatus APPROVED/PAID — mencoba membuka payslip
  karyawan lain akan ditolak (403), diverifikasi lewat smoke test
- **Riwayat absensi di Profile karyawan** kini hanya menampilkan bulan
  berjalan (filter tampilan, bukan hapus data) — otomatis "kosong" lagi begitu
  bulan berganti, lalu terisi ulang dengan absensi bulan baru
- **Menu Attendance (admin) — fitur baru**:
  - Tombol "+ Tambah Absen Manual" untuk input absensi karyawan yang lupa
    absen — foto dan lokasi GPS keduanya **opsional** (berbeda dari
    check-in/out mandiri karyawan yang mewajibkan keduanya). Late/overtime
    tetap dihitung otomatis dari jadwal jika jam diisi
  - Filter daftar absensi berdasarkan nama karyawan
  - Admin bisa membuka foto yang ditangkap karyawan (tombol "In"/"Out" per
    baris, menampilkan foto dalam modal)
  - Riwayat attendance mentah hanya disimpan untuk bulan berjalan — begitu
    bulan berganti, baris bulan sebelumnya **dihapus permanen** dari database
    (`purgeOldMonthAttendance()`, dipanggil saat startup dan setiap kali
    daftar attendance admin diambil). Payroll yang sudah dihitung & disimpan
    sebelumnya tidak terpengaruh karena disimpan terpisah di tabel `payroll`

Seluruh fitur baru diverifikasi lewat smoke test langsung ke server berjalan:
hapus payroll APPROVED berhasil, kontrol akses payslip staff (pending
tersembunyi, approved terlihat, lintas-karyawan ditolak) sesuai ekspektasi,
input absen manual dengan/tanpa foto & lokasi berfungsi dengan late-minutes
terhitung benar sesuai jadwal, filter karyawan pada daftar attendance akurat,
dan kedua mekanisme purge (bulan untuk attendance, tahun untuk payroll)
berhasil menghapus data lama sambil membiarkan data terkini utuh. Seluruh 23
automated test tetap PASS tanpa regresi.

## 21. QRIS Dinamis — Static → Dynamic + QRIS Interactive Mutation

Build ini **tidak menggunakan Winpay sama sekali**.

### Alur pembayaran

1. POS membuat transaksi QRIS lokal dengan status `PENDING`.
2. POS mengambil QRIS static merchant dari `QRIS_STATIC_PAYLOAD`.
3. Converter lokal mengubah Point of Initiation Method `01=11` menjadi `01=12`.
4. Converter menambahkan tag `54` dengan nominal transaksi, misalnya `540825000.00` untuk Rp25.000,00.
5. CRC-16/CCITT-FALSE pada tag `63` dihitung ulang.
6. QR dinamis ditampilkan pada layar kasir. Customer tidak perlu mengetik nominal.
7. Server melakukan reconciliation terhadap mutasi Merchant Dashboard QRIS Interactive.
8. Jika ditemukan transaksi `Success` dengan nominal yang sama di window transaksi, POS menjalankan `PENDING -> PAID` dan memotong stok tepat satu kali.

### QRIS static merchant yang digunakan

Payload default adalah payload yang diberikan pemilik aplikasi:

```text
00020101021126760024ID.CO.SPEEDCASH.MERCHANT01189360081530004565900215ID102600456590303UKE51440014ID.CO.QRIS.WWW0215ID10265372041290303UKE5204581253033605802ID5910MAHADIMSUM6008KARAWANG61054137162410509S442602920117202609181941504260703A0163043310
```

Konfigurasi merchant:

- NMID: `ID1026537204129`
- mID / Merchant ID: `127424927`
- Merchant: `MAHADIMSUM`
- Kota: `KARAWANG`
- Terminal: `A01`

### Interactive mutation adapter

Repo [`restugbk/qris-interactive`](https://github.com/restugbk/qris-interactive) adalah library PHP unofficial yang mendokumentasikan workflow:

```text
login(username, password)
       ↓
getMerchant()
       ↓
merchant_id
       ↓
getTransactionsByRange()
       / atau
getTransactionsByCustom(..., 'nominal', ...)
       ↓
transactions[]
       ↓
status = Success
```

Build Node.js ini mempertahankan workflow tersebut melalui `src/services/qris-interactive.js` dan menyimpan cookie session secara lokal. Interface hasil mutasi dinormalisasi menjadi `transaction_id`, `invoice_id`, `date`, `amount`, `status`, `payment_method`, `customer`, dan `rrn` jika tersedia.

> **Catatan penting:** library upstream adalah unofficial dan memakai endpoint internal Merchant Dashboard. Endpoint internal tersebut dapat berubah tanpa pemberitahuan. Karena itu path dashboard dibuat configurable di Settings, bukan dikunci permanen ke kode.

### Settings

Isi di Admin → Settings:

| Setting | Nilai / fungsi |
|---|---|
| `QRIS_STATIC_PAYLOAD` | QRIS static merchant di atas |
| `QRIS_MERCHANT_ID` | `ID1026537204129` (NMID) |
| `QRIS_MERCHANT_NAME` | `MAHADIMSUM` |
| `QRIS_INTERACTIVE_BASE_URL` | `https://merchant.qris.interactive.co.id` |
| `QRIS_INTERACTIVE_USERNAME` | Email/username dashboard merchant Interactive |
| `QRIS_INTERACTIVE_PASSWORD` | Password dashboard merchant Interactive |
| `QRIS_INTERACTIVE_MERCHANT_ID` | `127424927` |
| `QRIS_INTERACTIVE_LOGIN_PATH` | `/v2/m/login.php` |
| `QRIS_INTERACTIVE_MERCHANT_PATH` | Endpoint merchant dari dashboard/package |
| `QRIS_INTERACTIVE_TRANSACTION_PATH` | Endpoint mutasi dari dashboard/package |
| `QRIS_RECONCILE_SECONDS` | Interval server reconciliation, default 20 detik |
| `QRIS_EXPIRY_SECONDS` | Masa tampil QR POS, default 300 detik |

Password tidak dikirim kembali ke browser oleh endpoint Settings.

### Matching pembayaran

POS tidak menganggap transaksi lunas hanya karena ada nominal yang sama. Reconciliation memeriksa:

- nominal mutasi = `grand_total` transaksi;
- status mutasi = `Success`/`Paid`/`Berhasil`;
- timestamp mutasi berada pada window transaksi;
- reference/Invoice/RRN disimpan ke `qris_reference` ketika tersedia.

Jika nominal berbeda, transaksi tetap `PENDING` dan dicatat ke audit log.

### Tidak ada lagi Winpay

Kode berikut dari build lama sudah tidak menjadi jalur pembayaran:

- Winpay SNAP generate/query/cancel;
- RSA request signing;
- Winpay client/partner ID;
- Winpay webhook/payment notify;
- private/public key Winpay;
- access-token/HMAC Winpay.

`src/routes/qris-webhook.js` hanya dipertahankan sebagai compatibility stub dan tidak lagi dipasang oleh `server.js`.

### Pengujian lokal

Jalankan:

```bash
npm run test:qris
```

Test memeriksa converter Static → Dynamic, `01=12`, tag nominal `54`, CRC baru, guard nominal yang salah, dan settlement `PAID`.

### Sumber

- Repo mutation: https://github.com/restugbk/qris-interactive
- Merchant Dashboard: https://merchant.qris.interactive.co.id/


## Supabase PostgreSQL

Set `DATABASE_URL` di environment (Render) ke connection string PostgreSQL dari Supabase. Ganti `[YOUR-PASSWORD]` hanya di environment variable; jangan commit password ke repository. Schema PostgreSQL dibuat otomatis saat aplikasi mulai. Migrasi ini memulai database baru dan **tidak** memindahkan data SQLite lama.


## Update 2026-10-11 — Excel import, reporting, and inventory cost

- Bulk uploads for stock, utilities, and manual transactions now accept `.xlsx`.
- Each upload popup has a **Download Template Excel** link. Keep the template's first-row column names unchanged.
- Inventory has `unit_price`, the current cost per formula unit (e.g. per gram, piece, or slice). Existing records migrate automatically with a default of `0`.
- Reports include daily sales, product sales, and gross profit/HPP per menu based on the latest active recipe multiplied by current inventory unit prices.
- Profit is an estimate using current costs, not historical cost snapshots. Populate `unit_price` and maintain each menu's recipe for meaningful HPP.
- PostgreSQL migration is also available at `src/db/migrations/20261011_inventory_unit_price.sql`.

### Detail transaksi untuk semua sumber (POS, Manual Input, Bulk Upload)
Pop-up riwayat/detail transaksi di **Admin** dan **Staff** menggunakan tampilan yang sama untuk semua sumber transaksi: setiap item menampilkan subtotal harga menu, tiap Add On menampilkan jumlah, harga satuan, dan subtotal, kemudian ringkasan menampilkan **Subtotal Menu**, **Subtotal Add On**, dan **Total** (nilai `grand_total` yang tersimpan). Pembayaran CASH menampilkan Dibayar dan Kembalian.

Add On pada transaksi yang sudah tersimpan dengan harga 0 tetap ditampilkan sebagai Rp0; detail tidak mengambil ulang harga terkini dari master Add On. Pengujian regresi untuk keenam kombinasi halaman dan sumber ada di `tests/transaction-detail-all-types.js` dan dijalankan melalui `npm test`.


---

## Update 2026-10-23 — Navigasi mobile adaptif dan dokumentasi terpusat

- **Navigasi Staff:** enam tab `Home`, `Kasir`, `Riwayat`, `Absen`, `Jadwal`, `Profil` tampil bersamaan pada lebar layar mobile. Grid menggunakan `repeat(6,minmax(0,1fr))`; ukuran ikon dan label menyesuaikan viewport, tanpa scroll horizontal. Tidak ada penghapusan menu atau perubahan tujuan navigasi.
- **Admin:** sidebar tetap menggunakan navigasi mobile yang ada; tidak ada perubahan proses bisnis Admin/Staff, perhitungan transaksi, stok, ataupun database.
- **Dokumentasi:** seluruh catatan versi dari file `CHANGELOG_*.md` dan `UI_MODERN_CHANGELOG.md` digabungkan ke README ini; panduan operasional `RENDER_DEPLOY.md` juga dipindahkan ke sini. File-file dokumentasi lama dihapus, dan rilis berikutnya cukup menambahkan riwayat update ke `README.md`.
- **Verifikasi:** jalankan `npm test`; pengujian tambahan `tests/mobile-nav-no-scroll-and-readme.js` memastikan enam tab, aturan grid non-scroll, dan konsolidasi dokumentasi.
- **Catatan versi:** seluruh bagian *Arsip Riwayat Pembaruan* di bawah adalah catatan historis; bila ada aturan UI yang berbeda, gunakan aturan terbaru pada bagian ini.

## Arsip Riwayat Pembaruan (2026-10-23)

Bagian berikut adalah dokumentasi historis yang sebelumnya tersimpan pada berkas terpisah. Navigasi horizontal yang disebut pada revisi lama **sudah diganti** dengan grid enam kolom tanpa scroll sejak pembaruan terbaru.

### Arsip: `UI_MODERN_CHANGELOG.md`

#### MAHADIMSUM POS — Modern UI Refresh

**Rilis:** 2026-10-23 · UI Modern Refresh v1

##### Lingkup

Pembaruan tampilan menyeluruh tanpa migrasi database atau perubahan endpoint bisnis. Struktur, event handler, rumus transaksi, Add On, stok, absensi, dan payroll tetap menggunakan implementasi dari ZIP **mahadimsum-pos-detail-semua-tipe-final.zip**.

###### Yang baru

- Header lebih rapi dengan identitas halaman dan tanggal WIB.
- Navigasi Admin dengan ikon, penanda halaman aktif, pencarian modul, dan drawer responsif dengan backdrop di ponsel.
- Dashboard dengan KPI cards dan keterbacaan angka yang lebih baik.
- Navigasi Staff tetap dapat dijangkau dari bawah layar; form kasir, riwayat, absensi, jadwal, dan profil menggunakan tampilan seragam.
- Tipografi, input, tabel, status, tombol, card, modal, dan form lebih konsisten.
- Login yang lebih sederhana, jelas, dan mudah digunakan.
- Dukungan ukuran layar kecil, focus indicator dan pengurangan animasi sesuai preferensi perangkat.
- Ringkasan halaman dinamis untuk Admin dan Staff; konten transaksi dan catatan tidak diubah.

##### Daftar file berubah (dibanding ZIP sebelumnya)

| File | Status | Penjelasan |
| --- | --- | --- |
| `public/modern.css` | Added | Tema desain global, komponen UI, modal, navigasi, login, dan responsivitas. |
| `public/modern.js` | Added | Pencarian sidebar, menu mobile, header, dan deskripsi halaman tanpa perubahan proses bisnis. |
| `public/admin.html` | Modified | Mengaktifkan tema/skrip modern dan memperjelas judul navigasi. |
| `public/staff.html` | Modified | Mengaktifkan tema/skrip modern pada kasir dan modul Staff. |
| `public/index.html` | Modified | Layout halaman login modern dan label input yang lebih jelas. |
| `tests/modern-ui.js` | Added | Pengujian keberadaan tema pada seluruh halaman serta kontrak navigasi/transaksi. |
| `package.json` | Modified | Memasukkan tes modern UI pada perintah `npm test`. |
| `UI_MODERN_CHANGELOG.md` | Added | Daftar file dan deskripsi perubahan. |

**Backend (`src/`), schema database, seed, data, serta template impor tidak diubah.**

##### Verifikasi

- Jalankan `npm test` untuk pengujian statis dan regresi internal.
- Setelah deploy, uji langsung halaman Login, seluruh tab Admin dan Staff, kasir CASH/QRIS, modal item, detail transaksi, upload Excel, serta ekspor laporan dengan sesi dan database aktual.
- Pengujian transaksi database live tidak dapat dilakukan tanpa koneksi `DATABASE_URL` dan kredensial aktif.

##### Deploy ke Render

Deploy ZIP sebagai seluruh project untuk memastikan stylesheet dan skrip tambahan ikut terunggah. Tidak perlu migrasi tabel.


### Arsip: `CHANGELOG_20261023_MOBILE_BULK_DATE.md`

#### MAHADIMSUM POS – Perbaikan Tampilan Responsif & Nomor Bulk Upload

**Tanggal:** 23 Oktober 2026  
**Basis:** `mahadimsum-pos-modern-ui-refresh-20261023.zip`

##### Perubahan fitur

###### Tampilan Admin dan Staff
- Lebar input tanggal, jam, dropdown, textarea, serta form dibatasi agar tidak melampaui kartu / viewport.
- Filter tanggal menggunakan grid adaptif: satu kolom di layar <=600px, dua kolom untuk layar lebih lebar.
- Kolom isi formulir ditata tanpa overflow; tabel lebar tetap dapat di-scroll horizontal di dalam kartu.
- CSS modern memakai versi cache baru `20261023-2` pada login, Admin, dan Staff.

###### Nomor transaksi Bulk Upload
- Nomor transaksi mengikuti `date` di Excel, bukan tanggal saat file diunggah.
- `date = 2026-08-15` menghasilkan nomor `TRX-20260815-XXXX`.
- Sequence dipisahkan per tanggal dan dihitung berdasarkan urutan terbesar yang sudah tersimpan (tidak menggunakan COUNT, supaya urutan yang bolong tidak menduplikasi).
- Validasi tanggal masuk `YYYY-MM-DD` dan tanggal kalender harus benar; tanggal tidak valid menghasilkan pesan error di baris upload (tidak diam-diam diganti tanggal server).
- Manual Input yang mengirim `transactionDate` juga mendapat konsistensi tanggal nomor transaksi; POS yang tidak menetapkan tanggal tetap memakai tanggal saat transaksi dibuat.
- Nomor transaksi historis tidak dimigrasi/diubah.
- Tidak ada perubahan schema DB, Add On, perhitungan pembayaran, atau aturan movement stok.

##### Daftar file dibandingkan dengan ZIP sebelumnya

| File | Status | Keterangan |
|---|---|---|
| `public/modern.css` | Modified | Aturan sizing, filter tanggal responsif, pencegahan overflow field dan tabel. |
| `public/admin.html` | Modified | Cache busting stylesheet agar CSS terbaru dimuat. |
| `public/staff.html` | Modified | Cache busting stylesheet agar CSS terbaru dimuat. |
| `public/index.html` | Modified | Cache busting stylesheet terbaru. |
| `src/services/pos.js` | Modified | Nomor transaksi dibentuk dari tanggal transaksi tersimpan, bukan tanggal server. |
| `src/services/transaction-number.js` | Added | Validasi tanggal dan generator nomor transaksi per tanggal, dengan urutan terbesar. |
| `tests/bulk-transaction-date-and-mobile.js` | Added | Tes regresi penomoran per tanggal serta kontrak CSS Admin/Staff. |
| `package.json` | Modified | Menjalankan tes regresi baru pada `npm test`. |
| `CHANGELOG_20261023_MOBILE_BULK_DATE.md` | Added | Dokumentasi perubahan dan deployment. |

**Total:** 6 Modified, 3 Added, 0 Deleted.

##### Hasil pengujian
- `npm test`: lulus seluruh rangkaian tes otomatis.
- Pemeriksaan tampilan dengan browser Chromium (fixture menyerupai filter dan tabel transaksi): viewport 320, 375, 390, 430, 768, dan 1280 piksel tanpa horizontal page overflow.
- Integrasi langsung dengan database Supabase belum diuji; perlu uji di environment Render untuk upload Excel nyata.

##### Deployment
Deploy seluruh project versi terbaru. Tidak diperlukan migrasi Supabase. Setelah deploy, refresh halaman untuk mengambil CSS terbaru. Uji Bulk Upload Excel dengan tanggal `2026-08-15`, kemudian pastikan nomor transaksi yang baru berawalan `TRX-20260815-`.


### Arsip: `CHANGELOG_20261023_MANUAL_NAVIGATION.md`

#### MAHADIMSUM POS — Manual Transaction Date & Mobile Navigation

Date: 23 Oktober 2026
Baseline: `mahadimsum-pos-fix-responsive-bulk-date-20261023.zip`

##### 1. Transaction numbers for manual entry

- `POST /pos/manual` validates and explicitly forwards the selected `transactionDate` to the shared transaction creation service.
- The shared service sets both `transactions.date` and the `TRX-YYYYMMDD-NNNN` prefix from this date. It preserves the existing maximum per-day sequence (no reset/duplicate on another input date).
- Example: Input Manual dated **2026-08-15**, entered on **2026-10-23**, receives `TRX-20260815-...` (next available sequence for August 15).
- If no date is supplied, the existing system default date is used.
- Bulk Upload continues to follow its Excel date. Ordinary POS remains on its current transaction date.
- Historical transaction numbers are not changed.

##### 2. Mobile navigation

- Staff: six existing menu routes preserved; larger scrollable bottom navigation (76px tab width, >=58px touch target), icon and label separated, 12px legible labels, 8px space between links, safe-area padding.
- Staff: swipe horizontally to reach hidden navigation items. Active tab scrolls into view automatically; includes `aria-current="page"` for accessibility.
- Admin: mobile sidebar links use 48px minimum touch height, 14px text, improved spacing, bigger search control and hamburger button.
- CSS and JavaScript asset versions updated to reduce stale browser cache.

##### File changes (relative to baseline)

| File | Type | Notes |
| --- | --- | --- |
| `src/routes/pos.js` | Modified | Normalize selected Manual Input date before passing to shared transaction service. |
| `public/staff.html` | Modified | Larger icon/label navigation markup, accessible active state, cache-busting assets. |
| `public/admin.html` | Modified | Cache-busting asset versions for mobile sidebar. |
| `public/index.html` | Modified | Cache-busting CSS version. |
| `public/modern.css` | Modified | Scrollable touch-friendly Staff nav and wider-spaced Admin mobile sidebar. |
| `public/modern.js` | Modified | Automatically scroll Staff active tab into view. |
| `tests/bulk-transaction-date-and-mobile.js` | Modified | Updated new CSS version assertion. |
| `tests/manual-number-and-navigation.js` | Added | Manual/bulk date prefix regression and mobile nav contract. |
| `package.json` | Modified | Run new regression test as part of `npm test`. |
| `CHANGELOG_20261023_MANUAL_NAVIGATION.md` | Added | This change log. |

Summary: 8 modified, 2 added, 0 deleted.

##### Validation

- `npm test`: passed (includes existing POS, manual/bulk date, transaction details, inventory, attendance and payroll static/regression checks).
- Headless Chromium isolated layout test (Staff): viewport 320, 375, 390, 430, 768px — horizontal page overflow not detected; link width 76px and height about 64px for mobile; scrollable nav on narrow widths.
- Headless Chromium isolated layout test (Admin): viewport 320, 390, 430px — sidebar links height 48px and no horizontal page overflow detected.
- Tests above are isolated layout tests; do not represent live Safari or Supabase-integrated end-to-end testing.
- Database schema and inventory stock movement logic unchanged; no migration required.

##### Deployment

1. Deploy the contents of this ZIP as the whole application to Render.
2. Refresh browser to ensure updated CSS/JS are loaded.
3. Create an Input Manual transaction with date `2026-08-15`, confirm transaction prefix `TRX-20260815-`.
4. Confirm new transaction numbers for that day continue after existing numbers.
5. Check bottom navigation Staff in Safari; swipe to access Jadwal/Profil.


### Arsip: `CHANGELOG_20261023_RENDER_MODULE_FIX.md`

#### MAHADIMSUM POS — Render MODULE_NOT_FOUND fix (23 October 2026)

Baseline: `mahadimsum-pos-manual-date-mobile-navigation-20261023.zip`.

##### Root cause

The previous ZIP already contained `src/services/transaction-number.js`, but Render was running a deployed copy without that file. `src/routes/pos.js` required it at application startup and threw `MODULE_NOT_FOUND`.

##### Fix

Move the existing pure functions `normalizeTransactionDate` and `nextTrxNo` into the established `src/services/pos.js` module. `src/routes/pos.js` now imports the validator from that existing module. Remove the standalone `transaction-number.js` to prevent missing-file problems when deploying only existing files. Numbering behavior and SQL remain unchanged.

##### Changed files compared with baseline

| File | Status | Detail |
|---|---|---|
| `src/services/pos.js` | Modified | Embed date validation and per-date transaction numbering; export validator for routes. |
| `src/routes/pos.js` | Modified | Import date validator from existing `services/pos.js` instead of separate module. |
| `src/services/transaction-number.js` | Deleted | Functionality moved to `src/services/pos.js`. |
| `tests/bulk-transaction-date-and-mobile.js` | Modified | Test the relocated functions without connecting to database. |
| `tests/manual-number-and-navigation.js` | Modified | Test the relocated functions without connecting to database. |
| `tests/render-startup-dependencies.js` | Added | Detect references to the removed helper. |
| `package.json` | Modified | Include Render startup regression test. |
| `CHANGELOG_20261023_RENDER_MODULE_FIX.md` | Added | This document. |

Summary: 5 Modified, 2 Added, 1 Deleted.

##### Deploy

Deploy the entire application ZIP, preserving the `src/services/pos.js` and `src/routes/pos.js` folders. For a GitHub-backed Render service, commit and push the changed files to the configured branch and redeploy. Check the Render build/release log for the expected commit. No database migration or reset is needed.


## Panduan Deployment Render (digabung dari dokumentasi sebelumnya)

Instruksi berikut adalah rujukan deployment historis. Selalu prioritaskan informasi versi terbaru di bagian pembaruan README ini dan simpan rahasia koneksi hanya dalam Render Environment Variables.

## Render Deployment

### Automatic first-start data

The application now bootstraps itself when the Supabase PostgreSQL database has no users.
Render only needs to run the normal Node start command:

- Build Command: `npm install`
- Start Command: `npm start`

On the first startup, `src/server.js` automatically runs `seed/seed.js`.
No Render Shell command is required.

### Login immediately after deploy

- Admin: `admin` / `admin123`
- Karyawan: `Iki` / `Iki123`

The seed includes:

- Iki employee profile with base salary Rp50,000/day, meal Rp10,000/day, transport Rp10,000/day.
- Schedule 14:00–22:00 every day.
- September 2026 attendance.
- 13 September absent.
- 15 September check-in at 14:30 (30 minutes late).
- 12 September sale of 160 dimsum pcs, qualifying for the 150 pcs/day bonus.
- September payroll calculation including the achievement bonus.

The application uses Supabase PostgreSQL and does not depend on a Render persistent disk. The application intentionally retains attendance history across months.

### QRIS Interactive mobile-app invoice mode (unofficial)

This build creates provider-issued dynamic invoices through the QRIS Interactive mobile-app API described by `dianrp-space/interactive-qris-api`; it does not create a locally modified static QR for POS payments. The upstream endpoints are private/undocumented and may change or be restricted. Use only a merchant account you own and confirm that this integration is permitted by the provider.

In Admin → Settings, configure:

- `QRIS_INTERACTIVE_APP_EMAIL`: email used to sign in to the QRIS Interactive mobile app (not necessarily the merchant web dashboard).
- `QRIS_INTERACTIVE_APP_PIN`: optional app PIN, only if the mobile app login requires it. Secret is masked in the UI.
- `QRIS_INTERACTIVE_APP_MID`: optional merchant/location mID returned by the mobile app API. Leave blank to use the first location returned for that account.

The previous `QRIS_INTERACTIVE_USERNAME` / `QRIS_INTERACTIVE_PASSWORD` settings are legacy dashboard mutation settings and are not used to create the new dynamic invoice. A merchant account that can only sign in to the web dashboard, but has no eligible mobile-app account/location, may not be able to create invoices through this integration.

The POS stores the upstream `invoiceId` and `refNo`, then verifies that exact invoice. It marks a transaction `PAID` only when the provider response includes both `dateSuccess` and `rrn`; if provider verification is unavailable or the invoice remains unpaid, the transaction remains `PENDING`. This unofficial integration has not been validated with live merchant credentials in this build.

### Recipe sauce settings consistency

Admin → Settings now has a dedicated **Takaran Bahan Resep** section. Chili Oil values are configured in ml; thick sauces (Saus Pedas, Saus Mentai, Saus Garlic) are configured in grams. Saving a value updates the matching active recipe/BOM rows, so the POS stock deduction uses the saved value. Sauce inventory is still stored in kg for the thick sauces; grams are converted to kg automatically when updating recipe quantities. Current defaults: Chili Oil 20 ml for 4-pcs menus and 25 ml for 6-pcs; Saus Pedas 40 g / 50 g for 4-pcs / 6-pcs; Mentai 30 g per portion; Garlic 30 g per portion. The old unused `SAUCE_ML_PER_PORTION_MENTAI` and `SAUCE_ML_PER_PORTION_PEDAS` keys are removed.

### Safe redeploys and existing transaction data

- Deploy using the normal Render build/start commands; do not delete/recreate the Supabase project or its tables.
- Startup schema statements use `CREATE TABLE IF NOT EXISTS` and additive `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` migrations. These changes do not truncate or replace existing transaction rows.
- The automatic seed runs only when the `users` table is empty. Do not run `npm run seed` on an already-populated production database.
- This update does not add or rename database columns, so no manual SQL migration is required for the transaction-history, numeric-quantity, or pending-void changes.
- Before a production deploy, keep a Supabase backup/PITR restore point enabled where available. A successful deploy preserves existing transactions; it is not a substitute for a backup.

### Database Supabase PostgreSQL

Aplikasi ini sekarang menggunakan PostgreSQL Supabase melalui `DATABASE_URL`; SQLite (`data.sqlite`) tidak lagi dipakai. Tidak ada migrasi data lama. Pada Supabase, buka **Connect** dan pilih **Session pooler**. Render umumnya tidak mendukung koneksi IPv6 keluar, sedangkan direct host `db.<project-ref>.supabase.co:5432` menggunakan IPv6 secara default. Session pooler memakai IPv4 dan port 5432; salin seluruh connection string dari dashboard, jangan menebak hostname/username. Ganti `[YOUR-PASSWORD]` hanya di Render Environment Variables, bukan di source code/chat. Password dengan karakter khusus harus di-URL-encode.

Di Render → Environment, tambahkan:

- `DATABASE_URL` = connection string **Session pooler** dari Supabase Connect, dengan password database asli
- `SESSION_SECRET` = random secret yang panjang

Saat startup, schema PostgreSQL dan default settings dibuat otomatis. Database baru akan diisi seed operasional awal bila tabel users masih kosong. Jangan menjalankan seed berulang di database yang sudah berisi data, karena seed ini memang untuk inisialisasi instalasi baru.

**Catatan teknis:** kompatibilitas kode lama saat ini menggunakan `pg-native` synchronous query agar tidak perlu mengubah seluruh route sekaligus. Query synchronous memblokir event loop selama query berjalan; cocok hanya sebagai tahap transisi untuk trafik rendah. Untuk pemakaian jangka panjang atau beberapa kasir bersamaan, rencanakan refactor ke `pg` asynchronous + connection pool.


## Pembaruan 24 Oktober 2026 — Transaksi Historis Tidak Mengubah Stok

### Kebijakan pengurangan stok

| Jalur transaksi | Pengurangan stok ketika PAID | Pengembalian stok ketika VOID |
|---|---|---|
| Kasir POS (`type=POS`) | Ya, sesuai resep/varian/Add On | Ya, jika sebelumnya PAID |
| Input Manual (`type=MANUAL`) | **Tidak** | **Tidak** |
| Bulk Upload Excel (`type=MANUAL`) | **Tidak** | **Tidak** |
| SQL import historis (`type=MANUAL`) | **Tidak oleh kode aplikasi/SQL import** | **Tidak oleh aplikasi** |

- Penyebab sebelumnya: `createTransaction()` menjalankan `deductForSale`, `deductVariants`, dan `deductItemAddons` untuk semua transaksi `PAID`, termasuk `MANUAL`; `allowNegativeStock: true` hanya memperbolehkan saldo negatif, bukan menonaktifkan pencatatan movement.
- Penggunaan Input Manual dan Bulk Excel tetap mencatat pendapatan, item, pembayaran, varian, Add On, dan nomor transaksi bertanggal asli. Tidak membaca atau memeriksa stok, tidak membuat `stock_movements`, dan tidak mengurangi `inventory_items.current_stock`.
- Transaksi historis tidak memiliki `recipe_id` pada `transaction_items` dan tidak memiliki `inventory_item_id` pada `transaction_item_addons`. Snapshot nama, jumlah, dan harga Add On tetap tersimpan.
- Konfirmasi QRIS `PENDING` → `PAID` dan `VOID` untuk transaksi historis juga tidak akan mengubah inventory, termasuk transaksi historis lama yang memiliki referensi stok dari versi aplikasi sebelumnya.
- POS kasir biasa tetap memotong stok dan mencatat stock movements ketika `PAID`; VOID tetap mengembalikan stok, dan QRIS berstatus `PENDING` tidak dipotong sebelum `PAID`.
- SQL import historis yang pernah dibagikan sebelumnya hanya menulis tabel transaksi dan item, bukan inventory. Jika stok berubah setelah SQL Editor dijalankan, periksa trigger database (yang tidak didefinisikan dalam schema aplikasi) dan kemungkinan ada input lewat aplikasi pada saat yang sama. Gunakan `src/db/diagnostics/20261024_audit_historical_stock.sql` (SELECT saja, tanpa perubahan data).
- **Penting:** Deploy perbaikan ini **tidak secara otomatis mengembalikan stok yang sudah terpotong sebelumnya**. Lakukan audit mutasi dan saldo sebelum pembetulan, agar tidak terjadi double-restock.

### Daftar file berubah

| File | Perubahan | Penjelasan |
|---|---|---|
| `src/services/pos.js` | Modified | Pisahkan stock-tracked POS vs non-stock historical; lindungi create, QRIS settlement, dan void. |
| `src/routes/pos.js` | Modified | Hapus parameter misleading `allowNegativeStock: true` dari dua route historis. |
| `tests/historical-transactions-no-stock.js` | Added | Uji perilaku Input Manual, Bulk Add On/varian, QRIS, VOID, dan POS normal. |
| `src/db/diagnostics/20261024_audit_historical_stock.sql` | Added | Query SELECT untuk audit pergerakan stok historis dan trigger PostgreSQL. |
| `package.json` | Modified | Sertakan test regresi stok historis ke `npm test`. |
| `README.md` | Modified | Integrasikan catatan rilis dan instruksi audit tanpa membuat file changelog baru. |

Tidak ada perubahan skema database, migrasi otomatis, atau reset stok. `RENDER_DEPLOY.md` tidak disertakan.

## Update 24 Oktober 2026 — Pemisahan Stock Movement POS, Input Manual, Bulk, dan SQL Import

Pembaruan ini **menggantikan kebijakan 24 Oktober sebelumnya** yang menonaktifkan stok untuk semua `MANUAL`.

| Sumber transaksi | `transactions.type` baru | `manual_entry` | PAID mengurangi inventory | VOID mengembalikan stock | 
| --- | --- | --- | --- | --- |
| POS/Kasir biasa | `POS` | 0 | **Ya** (resep, varian, Add On) | Ya, sesuai transaksi POS |
| Input Manual | `MANUAL` | 1 | **Ya** (resep, varian, Add On) | Ya, **hanya sebesar mutasi bersih yang tercatat** |
| Upload Bulk Excel | `BULK` | 1 | **Tidak** | **Tidak** |
| SQL Import langsung | Sesuai SQL yang dijalankan; skrip historis lama menggunakan `MANUAL` | 1 | **Tidak dari aplikasi**, karena melewati service POS | Tidak jika tidak ada mutasi stok tercatat |

- Input Manual kembali mengurangi `inventory_items.current_stock` dan menambah catatan `stock_movements` ketika transaksi `PAID`. Sesuai perilaku Manual lama, pengurangan boleh menghasilkan saldo negatif (`allowNegativeStock: true`); bukan berarti mode stok dimatikan.
- Upload Bulk tetap menyimpan total pembayaran, varian, dan Add On historis, tetapi **tidak** memanggil inventory service dan tidak menyimpan hubungan resep/item inventory pada data baru. `manual_entry=1` dipertahankan agar tetap diperlakukan sebagai input administratif pada laporan.
- Dibedakan secara permanen melalui `type='BULK'` pada baris baru. Tidak perlu mengubah/migrasikan transaksi Bulk lama untuk menjalankan versi aplikasi ini.
- Settlement QRIS bertipe `POS`/`MANUAL` baru memotong stok saat berstatus `PAID`; `BULK` tidak. Untuk baris MANUAL historis yang dibuat oleh versi tanpa stok dan tidak memiliki snapshot resep/Add On, settlement tidak tiba-tiba mengurangi varian.
- VOID Input Manual menggunakan pergerakan stok bersih yang sudah terjadi (`SUM(stock_movements.quantity)` berdasarkan `reference_id=trx_no`, termasuk `MANUAL_RESTORE`). Ini menghindari stok ditambahkan lagi untuk transaksi impor SQL lama yang tidak pernah mengurangi stok, atau untuk stok yang sudah dipulihkan sebelumnya.
- SQL Import menggunakan SQL Editor dan tidak memanggil kode aplikasi. Script SQL impor Agustus 2026 yang sebelumnya diberikan tidak menulis tabel stok; namun **trigger kustom pada Supabase tetap perlu diaudit** jika stok masih berubah. Lihat `src/db/diagnostics/20261024_audit_historical_stock.sql`.
- **Jangan jalankan kembali script pemulihan lama yang membalik semua transaksi `MANUAL` secara massal** setelah Input Manual kembali stok-bearing. Script tersebut dapat mengembalikan stok penjualan yang valid. Perbaiki stok historis hanya berdasarkan sumber transaksi dan mutasi yang telah diverifikasi.
- Versi aplikasi ini **tidak otomatis membetulkan saldo stok lama** dan tidak mengubah baris transaksi yang sudah tersimpan.

### Perubahan file dibanding ZIP sebelumnya

| File | Status | Keterangan |
| --- | --- | --- |
| `src/services/pos.js` | Modified | Stok `POS` dan `MANUAL` aktif; `BULK` non-stok; manual VOID net-stock-safe; QRIS settlement. |
| `src/routes/pos.js` | Modified | Pisahkan Bulk ke `type=BULK` dan aktifkan kembali stok Input Manual. |
| `public/admin.html` | Modified | Label Bulk dan keterangan stok saat Manual/Bulk. |
| `src/db/diagnostics/20261024_audit_historical_stock.sql` | Modified | Audit read-only sesuai empat jalur transaksi dan trigger SQL Import. |
| `tests/transaction-stock-policy.js` | Added | Uji POS, Input Manual, Bulk, SQL Import, QRIS, VOID, dan koreksi lama. |
| `tests/historical-transactions-no-stock.js` | Deleted | Diganti tes yang sesuai kebijakan baru. |
| `package.json` | Modified | Jalankan `tests/transaction-stock-policy.js` saat `npm test`. |
| `README.md` | Modified | Kebijakan baru, kompatibilitas historis, peringatan recovery, dan daftar file berubah. |

Tidak ada migrasi tabel, penghapusan data transaksi, file changelog baru, maupun `RENDER_DEPLOY.md`.


## Klarifikasi validasi jumlah bahan saat Clock In / Clock Out — 25 Oktober 2026

Ketiga kolom jumlah bahan Dimsum, Ekado, dan Lumpia **wajib diisi**, tetapi **setiap nilai individual boleh 0**. Setidaknya satu dari ketiganya harus lebih besar dari nol. Contoh input yang valid: `Dimsum=100, Ekado=0, Lumpia=0`, baik untuk Clock In maupun Clock Out. `0,0,0` ditolak. Ketiga angka harus bilangan bulat tidak negatif.

Perubahan terhadap ZIP sebelumnya:

| File | Status | Penjelasan |
| --- | --- | --- |
| `public/staff.html` | Modified | Perjelas aturan angka nol dan contoh valid pada popup absensi. |
| `tests/attendance-material-reconciliation.js` | Modified | Tes kasus Dimsum 100/Ekado 0/Lumpia 0 di validator dan penyimpanan Clock In/Out. |
| `README.md` | Modified | Dokumentasi validasi angka nol dan daftar perubahan. |

Tidak ada perubahan pada rumus, database, transaksi, atau stock movement; **migrasi database tambahan tidak diperlukan**. Tidak menambahkan file changelog baru.


## 2026-10-25 — Fix rekonsiliasi Input Manual bertanggal mundur

- Sumber angka **Terpakai Sistem** tetap pengurangan varian di `stock_movements` yang benar-benar tercatat; transaksi harus `PAID`, dan Bulk/SQL tanpa movement tidak dihitung.
- Transaksi POS dialokasikan berdasarkan pegawai kasir dan jam shift.
- Transaksi Input Manual memakai **tanggal bisnis transaksi** (`transactions.date`), bukan waktu movement dibuat. Jika hanya ada **satu attendance/shift** pada tanggal tersebut, seluruh movement Manual tanggal itu masuk ke shift tersebut, termasuk yang diinput admin setelah Clock Out. **Tidak mengurangi stok untuk kedua kalinya**.
- Pada beberapa shift, Manual dialokasikan hanya jika ada satu kecocokan pegawai/jam atau satu shift unik menurut jam. Jika ambigu, movement tidak dialokasikan dan ditampilkan sebagai **peringatan** di laporan dan kolom *Perhatian* pada Excel; jangan menghitung bahan dua kali.
- Contoh regresi 24 Oktober 2026: Clock In Dimsum 200, pemakaian POS 115, Input Manual backdate 4, Clock Out 75 → Terpakai Sistem **119**, Sisa Sistem **81**, Selisih **-6**.
- Koreksi angka absensi, status per bahan, perhitungan revenue/Add On dan aturan stock movement tidak diubah. Tidak diperlukan migrasi database.

Query pendamping (read-only): `src/db/diagnostics/20261025_audit_manual_backdated_20261024.sql` untuk mengecek transaksi Manual 24 Oktober dan 4pcs movement-nya langsung di Supabase. Jika ternyata tidak ada movement, source laporan tidak boleh mengarang +4pcs; penyebab pada transaksi perlu diselidiki terpisah.

**Daftar file berubah (terhadap `MAHADIMSUM_POS_ADDON_PROPORSIONAL_6PCS_4PCS_20261025.zip`)**:
- Modified: `src/services/stock-reconciliation.js` — atribusi movement PAID POS/Manual per tanggal bisnis ke satu shift, peringatan untuk ambigu.
- Modified: `src/routes/admin.js` — keterangan basis rekonsiliasi dan peringatan dalam export Excel.
- Modified: `public/admin.html` — petunjuk metode baru dan peringatan transaksi manual yang tidak dialokasikan.
- Modified: `tests/attendance-material-reconciliation.js`, `tests/attendance-admin-material-correction.js` — pembaruan mock terhadap query terpusat.
- Added: `src/db/diagnostics/20261025_audit_manual_backdated_20261024.sql` — audit read-only transaksi 24 Oktober.
- Added: `tests/backdated-manual-reconciliation.js` — test backdate +4, jam setelah shift, akun admin, banyak shift, tanpa double count.
- Modified: `package.json` — menambahkan pengujian baru ke `npm test`.
- Modified: `README.md` — catatan perubahan versi ini.
- Deleted: tidak ada.


## 2026-10-25 — Klasifikasi diskon promo, merchant, dan penyesuaian lainnya

- Laporan Admin kini memecah selisih `grand_total - (menu + Add On)` menjadi **Diskon Promo (negatif)**, **Penyesuaian Merchant (positif atau negatif)**, dan **Penyesuaian Lainnya**. Total ketiganya selalu sama dengan Diskon/Penyesuaian Bersih, tanpa mengubah revenue dan profit.
- Hanya transaksi dengan penanda eksplisit `Merchant:` atau `[[ADJUSTMENT:MERCHANT]]` pada catatan yang otomatis diberi label Merchant. `[[ADJUSTMENT:PROMO]]` otomatis bertanda promo. QRIS tidak otomatis dianggap merchant.
- **Transaksi Grand Opening Agustus historis tanpa label tidak otomatis ditandai promo.** Admin dapat memilih baris yang benar pada Laporan → Klasifikasi Diskon/Penyesuaian, pilih Diskon Promo, lalu simpan. Jumlah, pembayaran, dan stok tidak berubah. Diskon Promo hanya menerima selisih negatif. Nilai positif dan negatif merchant tetap bertanda sesuai arah selisih.
- Klasifikasi tersimpan pada tabel baru `transaction_adjustment_classifications`, dengan alasan, admin pengubah, dan waktu. Migrasi additive otomatis dibuat pada startup; tersedia juga `src/db/migrations/20261025_transaction_adjustment_classifications.sql` untuk menjalankan manual.
- Laporan dan export Excel memiliki pemecahan per kategori serta sheet `Klasifikasi Penyesuaian`, menampilkan status konfirmasi per transaksi.
- Endpoint update klasifikasi memerlukan izin `settings.manage`; laporan dapat dilihat dengan `reports.view`. Pencatatan audit ditambahkan.
- **Tidak mengubah transaksi, HPP, inventory, stock movement, atau VOID.** Total revenue Agustus tetap mengacu kepada data yang sudah diimpor.

### Daftar file berubah
| File | Status | Tujuan |
| --- | --- | --- |
| `src/services/adjustment-classification.js` | Added | Query klasifikasi per transaksi, label, dan ringkasan |
| `src/services/reporting.js` | Modified | Alokasi penyesuaian per kategori di produk & profit |
| `src/routes/admin.js` | Modified | API klasifikasi, validasi admin, laporan, Excel |
| `src/db/schema.postgres.sql` | Modified | Tabel klasifikasi additive dan relasi |
| `src/db/schema.sql` | Modified | Menyamakan definisi skema lokal |
| `src/db/migrations/20261025_transaction_adjustment_classifications.sql` | Added | Migrasi Supabase manual opsional |
| `public/admin.html` | Modified | Ringkasan, tabel klasifikasi, dan input konfirmasi |
| `tests/adjustment-classification.js` | Added | Tes kategori, total, dan integrasi statis |
| `package.json` | Modified | Menjalankan tes baru |
| `README.md` | Modified | Dokumentasi historis digabung |

## 2026-10-25 — HPP historis Add On Bulk/SQL Import dari formula Master (tanpa mutasi stok)

**Masalah:** Import SQL historis Agustus 2026 sengaja menyimpan `transaction_item_addons.inventory_item_id = NULL` dan `quantity_per_addon = 0` supaya tidak membuat mutasi stok. Sebelumnya laporan menganggap semua Add On itu tidak punya HPP, termasuk Nori dan Mozzarella, walaupun formula Add On aktif ada. Revenue Add On tetap tercatat, tetapi profit menjadi terlalu tinggi karena HPP Add On = 0.

**Perbaikan pada laporan (read-only):**
- Utamakan snapshot historis (`inventory_item_id` dan `quantity_per_addon` > 0) untuk POS/Input Manual.
- Jika snapshot tidak ada, cocokkan Add On ke master: ID jika tersedia, atau nama yang sama tanpa membedakan huruf besar/kecil dan spasi. Nama ambigu tidak dipilih secara sembarang.
- Gunakan formula takaran Master Add On saat ini, dikali `6/6` untuk menu 6pcs, `4/6` untuk menu 4pcs, `1/6` untuk Dimsum Satuan, atau `pcs_per_unit/6` pada menu yang memakai field jumlah pcs tanpa teks jumlah.
- Hitung HPP memakai **qty Add On yang sudah tersimpan sebagai total** (jangan dikali qty menu lagi) × takaran terukur × `inventory_items.unit_price` terkini.
- Jika formula/bahan/harga saat ini belum bisa ditentukan, hitung qty-nya sebagai **Tanpa Data HPP** dan tampilkan di audit, bukan menyamakan HPP nol dengan gratis.
- Laporkan `Qty Estimasi dari Master` terpisah dari `Qty Tanpa Data HPP`, termasuk pada Excel. Ringkasan bulanan, per menu, dan per Add On memakai basis estimasi yang sama.
- HPP historis yang dihitung dari Master merupakan **estimasi menggunakan keadaan saat ini**; tidak mengklaim modal sebenarnya di Agustus.
- Tidak mengubah transaksi, master, inventory, stock_movements, aturan VOID, ataupun revenue; **Bulk/SQL tetap tidak mengurangi stok**, POS/Input Manual tetap mengurangi sesuai aturan.
- SQL audit read-only: `src/db/diagnostics/20261025_audit_hpp_addon_import_agustus.sql`.

**Daftar file berubah (terhadap ZIP klasifikasi promo/merchant sebelumnya):**

| File | Status | Keterangan |
| --- | --- | --- |
| `src/services/reporting.js` | Modified | Estimasi HPP Add On historis dari snapshot atau Master, rasio pcs, serta indikator data belum lengkap. |
| `src/routes/admin.js` | Modified | Menampilkan kuantitas berbasis formula Master pada summary dan export Excel. |
| `public/admin.html` | Modified | Kolom Qty Estimasi dari Master dan keterangan status HPP. |
| `tests/addon-portion-scaling.js` | Modified | Menjaga snapshot tetap prioritas dan menguji fallback SQL historis. |
| `tests/report-addon-reconciliation.js` | Modified | Menyesuaikan pengujian struktur laporan. |
| `tests/material-row-status.js` | Modified | Menyesuaikan keterangan HPP yang belum dapat dihitung. |
| `tests/historical-bulk-addon-hpp.js` | Added | Tes regresi fallback tanpa mengubah stok, menu 6pcs/4pcs/Satuan, dan laporan. |
| `src/db/diagnostics/20261025_audit_hpp_addon_import_agustus.sql` | Added | Audit SQL read-only Nori/Mozzarella yang terjual Agustus. |
| `package.json` | Modified | Mengikutsertakan tes baru dalam `npm test`. |
| `README.md` | Modified | Menggabungkan riwayat perubahan ini tanpa file changelog terpisah. |

Tidak ada file dihapus. Tidak memerlukan migrasi skema Supabase.


## 2026-10-25 — Add On FIXED saus 15g dan Nori 1g per pcs

- `addons.scale_mode` menentukan `FIXED` (takaran per qty terjual tetap, tak tergantung menu) atau `PER_PCS` (formula dasar 6pcs, kemudian dikali jumlah pcs/6).
- **Chili Oil**: 1 Add On = 15g (`15` jika unit inventory `g`, `0.015` jika `kg`) untuk menu 4pcs, 6pcs, atau satuan.
- **Saus Pedas**: sama, 15g tetap per qty; contoh inventori dalam kg memakai takaran `0.015`.
- **Nori**: takaran dasar 6g untuk 6pcs; 4g untuk 4pcs; 1g untuk Dimsum Satuan per 1pcs; qty Add On dikalikan jumlah yang terjual.
- **Mozzarella** dan Add On lain dapat memakai `PER_PCS`; harga jual tidak berubah menurut rasio, hanya stok/HPP.
- POS dan Input Manual: snapshot takaran aktual saat checkout dipakai SALE, QRIS sukses, VOID; Bulk / import SQL tidak memotong inventory. Pelaporan historis tanpa snapshot memakai mode dan formula master terkini sebagai **estimasi**, tanpa mengubah stok.
- **Migrasi Supabase wajib untuk existing DB:** `src/db/migrations/20261025_addon_scaling_modes.sql` menambah mode dan memperbarui formula master bila satuan inventory terukur massa `g` / `kg`. Query ini tidak merubah movement atau transaksi lama. Sistem juga menambah kolom baru otomatis pada startup. **Sebelum migrasi formula Master diselesaikan, checkout yang memilih Chili Oil/Saus Pedas/Nori dengan formula lama akan ditolak daripada menghitung stok dengan takaran yang salah.**
- **Penting Nori inventory lama `pcs`:** itu adalah unit stok barang/bungkus, *bukan* satu gram. Jangan mengubah unit menjadi gram tanpa mengetahui berat fisik setiap unit stok lama. Migrasi standar akan melewati Nori bila unit masih `pcs`; konversi opsional `20261025_optional_convert_nori_pcs_to_grams.sql` memerlukan nilai berat gram/unit asli dan mengonversi quantity/harga untuk menjaga konsistensi. Sebelum konversi Nori ditolak saat dipilih pada POS supaya stok tidak terpotong menggunakan satuan salah.
- Catatan: perubahan tidak mengubah stock movement atau HPP snapshot historis; HPP Bulk SQL yang belum memiliki snapshot diperbarui berdasarkan formula master terbaru setelah migrasi.

### Daftar file berubah

| File | Status | Deskripsi |
|---|---|---|
| `src/services/addon-portions.js` | Modified | Mode FIXED/PER_PCS dan validasi dimensi Nori/Saus |
| `src/services/pos.js` | Modified | Snapshot per Add On sesuai mode |
| `src/services/reporting.js` | Modified | Master fallback HPP historis sesuai mode dan unit |
| `src/routes/addons.js` | Modified | Simpan/edit mode Master Add On dan validasi unit |
| `src/db/index.js` | Modified | Startup migrasi dan default Master yang benar |
| `src/db/schema.sql`, `src/db/schema.postgres.sql` | Modified | Tambahkan kolom scaling_mode |
| `seed/seed.js` | Modified | Demo data unit Nori gram + aturan default |
| `public/admin.html` | Modified | Dropdown mode formula dan petunjuk master |
| `public/staff.html` | Modified | Petunjuk untuk kasir |
| `tests/addon-portion-scaling.js` | Modified | Tes formula tetap, Nori, stock, QRIS, VOID |
| `src/db/migrations/20261025_addon_scaling_modes.sql` | Added | Migrasi Master Add On existing |
| `src/db/migrations/20261025_optional_convert_nori_pcs_to_grams.sql` | Added | Konversi stok Nori dengan faktor nyata |
| `README.md` | Modified | Riwayat perubahan tanpa changelog terpisah |

## 2026-10-25 — Pemulihan laporan HPP/profit ketika query agregasi gagal

- Pesan lama `Pastikan migration harga stock sudah berjalan` berasal dari penanganan error umum, bukan bukti bahwa `inventory_items.unit_price` hilang. Jika `/admin/reports/profit` gagal, kode SQLSTATE kini terlihat pada pesan dan error lengkap dicatat di Render Logs.
- `src/services/reporting.js` tetap menggunakan query agregasi PostgreSQL utama; jika query agregasi error, perhitungan otomatis memakai `src/services/reporting-fallback.js` (read-only, query per baris), tanpa mengubah transaksi atau stok.
- Jalur cadangan mempertahankan revenue `transactions.grand_total`, diskon/tambahan bertanda, HPP resep aktif, prioritas snapshot Add On, fallback formula Master, serta indikator Qty Tanpa Data HPP. Mode FIXED Chili Oil/Saus Pedas = 15g per Add On; mode PER_PCS Nori = 1g per pcs.
- Laporan per menu, per bulan, dan per Add On serta export Excel memakai modul bersama, sehingga setiap jenis ringkasan mengikuti basis yang sama.
- Jika database benar-benar belum memiliki kolom harga modal, jalur cadangan juga akan gagal (tidak membuat harga modal fiktif). Jalankan SQL read-only `src/db/diagnostics/20261025_diagnostik_report_hpp.sql`, lalu periksa pesan `[reports/profit]` pada Render Logs.
- Tidak ada migrasi wajib baru dan tidak ada perubahan stock movement. Tidak perlu menjalankan ulang migrasi Master Add On jika `scale_mode`/formula sudah sesuai.

### Daftar file berubah dari ZIP sebelumnya

| File | Status | Keterangan |
| --- | --- | --- |
| `src/services/reporting.js` | Modified | Recovery otomatis ke perhitungan per baris jika SQL agregasi gagal |
| `src/services/reporting-fallback.js` | Added | Fallback read-only untuk revenue, profit, HPP dan takaran Add On historis |
| `src/routes/admin.js` | Modified | Pesan gagal laporan menampilkan SQLSTATE yang dapat ditelusuri |
| `tests/addon-portion-scaling.js` | Modified | Pemeriksaan query asal pada source setelah penambahan wrapper recovery |
| `tests/report-hpp-fallback-recovery.js` | Added | Test kegagalan agregasi, fallback dan tidak ada mutasi stok |
| `src/db/diagnostics/20261025_diagnostik_report_hpp.sql` | Added | Audit Master dan skema Supabase, read-only |
| `package.json` | Modified | Mendaftarkan tes recovery |
| `README.md` | Modified | Menggabungkan riwayat perubahan |

Tidak ada file dihapus. Pengujian lokal bukan pengujian langsung di Supabase production.


## 2026-10-25 — Kembali ke Diskon/Penyesuaian tunggal (tanpa klasifikasi)

- **Dihapus:** fitur klasifikasi manual Promo/Merchant/Lainnya, tabel konfirmasi di laporan Admin, endpoint `/admin/reports/adjustments` dan `/admin/reports/adjustments/classify`, pemecahan kategori di export Excel, modul service/tes/migrasi klasifikasi. Semua perubahan riwayat sebelumnya tetap didokumentasikan pada README ini.
- **Dipertahankan:** `Diskon/Penyesuaian Bersih = Total Revenue PAID − Revenue Menu − Revenue Add On`, tampil positif untuk tambahan dan negatif untuk diskon. Revenue tidak berubah.
- **Dipertahankan:** HPP Add On historis dari Master bila snapshot tidak tersedia; FIXED 15 g untuk Chili Oil/Saus Pedas, PER_PCS untuk Nori dan Mozzarella; jalur fallback laporan jika SQL agregasi gagal; rekonsiliasi absensi/stock, menu kasir, Bulk dan SQL Import, filter Utilities, serta semua fungsi transaksi.
- **Data Supabase:** tabel `transaction_adjustment_classifications` yang sudah terlanjur dibuat **tidak dihapus otomatis** demi keamanan historis; aplikasi tidak lagi membaca atau menulisnya. Tidak diperlukan SQL migration baru untuk deploy.

### Daftar file dibandingkan versi sebelumnya

| File | Status | Keterangan |
| --- | --- | --- |
| `src/services/reporting.js` | Modified | Penyesuaian net tunggal tanpa join tabel kategori; HPP tetap |
| `src/services/reporting-fallback.js` | Modified | Hilangkan dependensi klasifikasi; perhitungan HPP cadangan tetap |
| `src/routes/admin.js` | Modified | Hapus endpoint klasifikasi dan pemecahan kategori dari laporan/export |
| `public/admin.html` | Modified | Hilangkan tabel klasifikasi dan editor; tampilkan angka net tunggal |
| `src/db/schema.sql` | Modified | Hapus definisi tabel klasifikasi untuk instalasi baru |
| `src/db/schema.postgres.sql` | Modified | Hapus definisi tabel klasifikasi untuk instalasi baru |
| `src/db/diagnostics/20261025_diagnostik_report_hpp.sql` | Modified | Pemeriksaan klasifikasi tidak diperlukan |
| `package.json` | Modified | Hapus tes klasifikasi dan tambahkan tes regresi pengembalian |
| `tests/report-hpp-fallback-recovery.js` | Modified | Tidak membutuhkan tabel klasifikasi |
| `tests/historical-bulk-addon-hpp.js` | Modified | Bersihkan fixture kategori lama; HPP historis tetap |
| `tests/report-single-adjustment.js` | Added | Verifikasi perilaku laporan net tunggal dan HPP tetap |
| `src/services/adjustment-classification.js` | Deleted | Fitur tidak dipakai lagi |
| `src/db/migrations/20261025_transaction_adjustment_classifications.sql` | Deleted | Migrasi tidak lagi diperlukan |
| `tests/adjustment-classification.js` | Deleted | Diganti tes regresi perilaku net tunggal |


## 2026-10-28 — Clock Out dapat mencatat semua sisa bahan 0 (Vercel)

- **Clock In pegawai tetap** wajib mengisi Dimsum, Ekado, dan Lumpia dengan bilangan bulat >= 0, dan minimal satu bahan harus lebih dari 0. Input `0/0/0` tetap ditolak.
- **Clock Out pegawai** tetap wajib mengisi ketiga bahan dan foto, tetapi `0/0/0` sekarang diterima sebagai sisa fisik yang benar-benar habis.
- **Koreksi Admin di aplikasi Vercel** mengikuti aturan serupa: untuk `check_out` semua nilai 0 diterima, untuk `check_in` semuanya 0 ditolak. Laporan rekonsiliasi akan menunjukkan sisa fisik 0, bukan data hilang.
- Tidak ada perubahan skema, SQL migration, stok terjual, transaksi, QRIS, maupun database Supabase. Render tetap di deployment terpisah; agar form koreksi Admin di Render mengikuti aturan ini, file yang sama perlu diterapkan juga pada kode Render dengan peninjauan kompatibilitas terlebih dahulu.

### File yang berubah dari ZIP Vercel DATE_RANGE_PICKER_20261028

| Status | File | Perubahan |
| --- | --- | --- |
| Modified | `public/staff.html` | Validasi dan petunjuk popup Clock In/Out menurut fase |
| Modified | `public/admin.html` | Koreksi Admin Clock Out boleh 0/0/0; Clock In tetap tidak |
| Modified | `src/services/stock-reconciliation.js` | Validator mendukung opsi khusus `allowAllZero`, default tetap menolak |
| Modified | `src/services/attendance.js` | Backend menerima 0/0/0 hanya untuk Clock Out dan koreksi Out |
| Modified | `tests/attendance-material-reconciliation.js` | Tes validasi layanan, penyimpanan 0/0/0 dan rekonsiliasi |
| Modified | `tests/attendance-admin-material-correction.js` | Tes koreksi Admin untuk 0/0/0 di fase Out |
| Modified | `README.md` | Dokumentasi perubahan digabung ke README |

**Tidak ada file added/deleted.** Jalankan `npm test` sebelum deploy dan verifikasi Clock In/Out dari UI. Tidak perlu `db:setup`, seed, atau query SQL.

## 2026-10-28 — Date Range Picker modern (Vercel + Supabase)

- Semua **enam** filter rentang tanggal menggunakan komponen kalender yang sama: Dashboard, Transaksi, Payroll, Utilities, Laporan (Admin), dan Riwayat (Staff).
- Tampilan referensi: panel putih dengan preset **Hari Ini, Kemarin, 7 Hari Terakhir, 30 Hari Terakhir, Bulan Ini, Bulan Lalu, Custom Range**, dua kalender bulan berdampingan di desktop, seleksi berwarna biru, dan tombol **Cancel / Apply**.
- Pada layar sempit, komponen menjadi bottom sheet dengan dua kalender tersusun ke bawah; tidak menambahkan horizontal scroll pada halaman.
- Date range menggunakan tanggal operasional **Asia/Jakarta**, tidak bergantung pada timezone perangkat. **Apply** memperbarui input tanggal tersembunyi yang menggunakan ID lama, tanpa memanggil API. Tombol Terapkan Filter/Hitung/Generate pada modul lama tetap menjalankan pemrosesan data. **Cancel** tidak menyimpan perubahan.
- Field tanggal tunggal (misalnya input manual transaksi dan Utilities) sengaja tetap native, karena bukan rentang tanggal.
- JavaScript menggunakan MutationObserver untuk melengkapi form filter yang di-render ulang lewat navigasi Admin/Staff. Tidak menambah library pihak ketiga, koneksi database, endpoint, SQL migration, ataupun mengubah aturan transaksi, stok, HPP, QRIS, dan absensi.
- Pengujian: `npm test` (termasuk `tests/date-range-picker.js`) dan uji interaksi browser Chromium pada lebar 1366, 390 dan 320 px. Pengujian database Supabase secara live dan deployment Vercel perlu dilakukan setelah commit.

### Daftar file berubah dibandingkan ZIP Vercel SSL CA FIX 2026-10-27

| Status | File | Deskripsi |
|---|---|---|
| Added | `public/date-range-picker.js` | Picker interaktif, preset, dua kalender, WIB, dinamis untuk keenam filter |
| Added | `public/date-range-picker.css` | Tampilan picker seperti referensi, desktop/mobile tanpa page horizontal scroll |
| Added | `tests/date-range-picker.js` | Uji kontrak range input dan kompatibilitas Vercel |
| Modified | `public/admin.html` | Memuat CSS/JS picker pada semua filter Admin |
| Modified | `public/staff.html` | Memuat CSS/JS picker pada riwayat Staff |
| Modified | `package.json` | Tambahkan tes picker pada `npm test` |
| Modified | `README.md` | Integrasi dokumentasi perubahan (tanpa changelog terpisah) |
| Deleted | — | Tidak ada |

**Catatan deployment dua-hosting:** ZIP ini dibuat untuk deployment **Vercel**, tidak mengubah source Render yang berjalan. Dua deployment tetap menggunakan Supabase yang sama.


## 28 Oktober 2026 — Vercel performance & QRIS verified settlement

- Single-query active POS menu/add-ons, menu cache 60 detik di halaman Kasir staff, skeleton Beranda/Kasir.
- Session store menggunakan `pg.Pool` asynchronous sehingga pemeriksaan session tidak memblokir event loop; menggunakan tabel `app_sessions` dan CA Supabase yang sudah ada.
- UI API memakai timeout terukur; kesalahan jaringan/server **tidak** dianggap logout. Hanya HTTP 401 mengarahkan login.
- QRIS PENDING hanya menjadi PAID setelah konfirmasi **invoice yang sama + nominal sesuai + referensi berhasil** dari provider. Endpoint perubahan status oleh client `/api/pos/qris-callback` kini ditolak (403).
- Update PAID + `qris_paid_at` + stock movement berada pada satu transaksi database, dengan `WHERE payment_status='PENDING'` untuk mencegah settlement ganda.
- QR generation tidak lagi menimpa invoice transaksi yang sudah dibuat permintaan lain.
- QRIS kedaluwarsa atau provider timeout **tidak** otomatis membatalkan transaksi; tetap PENDING sampai diverifikasi. Cancel ditolak saat provider tidak tersedia.
- Tidak ada migrasi schema/seed. Database Supabase tetap sama. Region Singapore diatur pada Vercel dashboard.
- Perubahan ini belum diuji terhadap provider QRIS Interactive produksi; lakukan pembayaran kecil terkendali sebelum dipakai pada kasir.

### Daftar file berubah (dibanding MAHADIMSUM_POS_VERCEL_BULK_ORDER_PASSWORD_FULL_20261028.zip)

- Modified `src/server.js`: log endpoint API lambat tanpa query string atau kredensial.
- Modified `src/services/pg-session-store.js`: query session asynchronous dengan Pool yang menggunakan konfigurasi SSL Supabase.
- Modified `src/routes/pos.js`: satu query menu+addon, blokir PAID dari callback browser, pengamanan generate QR dan pembatalan.
- Modified `src/services/pos.js`: QRIS checkout selalu PENDING, transisi PAID atomik/idempotent bersama stok dan waktu pembayaran.
- Modified `src/services/qris-sync.js`: hanya invoice provider cocok yang dapat dibayar; tidak ada auto-cancel akibat timeout/expiry.
- Modified `src/services/qris-interactive.js`: token/lokasi merchant dengan cache di database, format login provider tetap, verifikasi invoice/nominal/refno.
- Modified `public/api.js`: timeout API, offline tidak logout, QRIS single-flight polling, recovery PENDING.
- Modified `public/staff.html`: skeleton Beranda/Kasir, cache menu 60 detik, blokir double checkout, pengecekan QRIS di histori.
- Modified `tests/static-checks.js`, `tests/transaction-stock-policy.js`, `tests/addon-portion-scaling.js`: tes disesuaikan untuk pembayaran atomik.
- Added `tests/qris-payment-hardening.js`: tes verifikasi invoice yang sama, amount, reference, no client PAID.
- Modified `package.json`: jalankan tes QRIS baru dalam npm test.
- Modified `README.md`: dokumentasi dan daftar file.

**Catatan produksi:** jika provider QRIS tidak mengembalikan `invoiceId` dalam respons sukses, transaksi tetap PENDING sebagai pengamanan (*fail closed*). Periksa bentuk respons provider dan uji pembayaran kecil sebelum transaksi live; jangan matikan pemeriksaan invoice/nominal hanya untuk memaksakan PAID. Pada Vercel Hobby, cron harian bukan monitoring QRIS menit-ke-menit; polling browser atau Cron Pro setiap menit diperlukan untuk settlement otomatis saat halaman ditutup.


## 28 Oktober 2026 — QRIS: satu tombol Batalkan Transaksi dan verifikasi otomatis

- Saat QRIS sudah muncul, **dua tombol lama** (`Periksa Pembayaran`, `Tutup (tetap PENDING)`) diganti menjadi **satu** tombol `Batalkan Transaksi` dengan konfirmasi sebelum memproses pembatalan.
- **Polling otomatis tetap berjalan** selagi dialog QR terbuka (mulai sekitar 1,5 detik setelah QR dibuat, lalu setiap ±4,5 detik setelah respons selesai). Tidak ada tombol cek manual pada modal; jika ada kesalahan jaringan, status **tidak** dianggap dibayar atau dibatalkan.
- Pembatalan diperiksa sekali lagi ke provider. Jika provider mengonfirmasi uang sudah diterima, status **PAID** lebih diutamakan. Jika status belum dapat diverifikasi karena API provider bermasalah, pembatalan **ditolak** dan transaksi tetap **PENDING**.
- Jika provider mengonfirmasi belum ada pembayaran saat diminta batalkan, transaksi lokal menjadi **CANCELED**. Tidak ada stock movement saat CANCELED; data transaksi tetap ada dalam histori.
- **PENTING: pembatalan ini hanya membatalkan transaksi POS, bukan menghapus atau menonaktifkan QR yang sudah diterbitkan provider.** QR mungkin masih bisa dibayar selama aktif. Jika pembayaran baru terkonfirmasi sesudah dibatalkan, proses rekonsiliasi dapat memperbaiki transaksi **CANCELED → PAID** berdasarkan **invoice, nominal, dan referensi pembayaran sah dari provider**, menulis audit, dan membuat stock movement sekali. Perubahan tidak terjadi hanya karena nominal sama/timeout/tindakan browser.
- Riwayat masih memiliki tombol `Periksa Pembayaran QRIS` untuk transaksi PENDING yang membutuhkan pemeriksaan manual; tombol itu tidak ditampilkan pada dialog QR yang sedang berjalan.
- **Background saat browser ditutup:** `vercel.json` standar hanya menjalankan rekonsiliasi QRIS melalui maintenance harian. Pada Vercel Pro, agar cek background sekitar **setiap menit**, salin isi `vercel.pro.json` ke `vercel.json`, lalu deploy ulang dan pastikan `CRON_SECRET` tersedia. Tanpa cron menit-ke-menit, tidak ada jaminan pembaruan cepat ketika browser sudah ditutup. Provider belum memiliki endpoint cancel invoice dalam kode aplikasi ini.
- Tidak ada SQL migration, reset database, atau perubahan kredensial. Database tetap Supabase. Uji pembayaran kecil dan kasus pembatalan sebelum dipakai untuk pelanggan.

### File yang diubah dari ZIP VERCEL_PERFORMANCE_QRIS_VERIFIED_FULL_20261028

| Status | File | Keterangan |
|---|---|---|
| Modified | `public/api.js` | Satu tombol cancel, konfirmasi, auto-poll tetap hidup, penanganan gagal cancel |
| Modified | `src/routes/pos.js` | Endpoint cancel invoice QRIS, cek pembayaran provider sebelum status CANCELED |
| Modified | `src/services/qris-sync.js` | Rekonsiliasi transaksi yang dibatalkan bila terlambat terkonfirmasi PAID |
| Modified | `src/services/pos.js` | Transisi atomik CANCELED → PAID hanya untuk pembayaran provider terverifikasi |
| Modified | `public/admin.html` | Status filter CANCELED dan cache busting API JavaScript |
| Modified | `public/staff.html` | Cache busting API JavaScript supaya tampilan kasir termuat terbaru |
| Modified | `public/index.html` | Cache busting API JavaScript pada login |
| Modified | `tests/modern-ui.js` | Tetap valid saat asset api.js diberi parameter cache busting |
| Modified | `tests/qris-payment-hardening.js` | Pembaruan tes aturan modal QR |
| Added | `tests/qris-cancel-flow.js` | Tes pembatalan, pembayaran terdahulu, provider error, rekonsiliasi telat |
| Modified | `package.json` | Integrasi tes baru dalam `npm test` |
| Modified | `README.md` | Dokumentasi perubahan dikumpulkan di README |

**Deleted: tidak ada.** Pengujian adalah mock lokal tanpa koneksi QRIS produksi, jadi lakukan tes nominal kecil setelah deploy.


## Fix payslip PDF Vercel — 29 Oktober 2026

- Payslip dibangun sebagai Buffer **sebelum** HTTP headers dikirim supaya jika PDFKit / font / database gagal, browser tidak menerima PDF terpotong dengan kode HTTP 200.
- Error endpoint `GET /api/admin/payroll/:id/payslip` sekarang membawa kode `PAYSLIP_SCHEMA_MISSING` atau `PAYSLIP_RENDER_FAILED`; penyebab teknis dicatat pada Vercel **Runtime Logs** sebagai `[payslip]`.
- Untuk payroll lama yang sudah PAID, kegagalan karena tabel `payroll_snapshots` belum dibuat (`42P01`) akan fallback ke payslip legacy yang **ditandai sebagai tidak memiliki snapshot**. Tidak mengarang detail historis.
- **Tetap wajib** jalankan `src/db/diagnostics/20261029_payslip_snapshot_migration.sql` di Supabase agar payroll PAID baru menyimpan snapshot permanen. Backup dulu. Pastikan SQL berhasil melalui `SELECT to_regclass('public.payroll_snapshots');`.
- PDF dikirim dengan `Cache-Control: private, no-store`. Perhitungan gapok, OT, rincian Kasbon dan Utilities, dan status payroll tidak diubah.
- Jalankan `npm test`, termasuk tes alur buffer/error PDF; sebelum go-live periksa payslip APPROVED dan PAID nyata.
- **File berubah:** `src/services/payslip.js`, `src/services/payroll.js`, `src/routes/admin.js`, `tests/payslip-pdf-safety.js` (baru), `package.json`, `README.md`. Tidak ada file dihapus.


## 29 Oktober 2026 — Tunjangan makan dan transport tetap dihitung untuk setiap hari hadir

- **Basis tunjangan:** setiap tanggal absensi yang memiliki `check_in` dihitung sebagai **hari hadir**, sekalipun keterlambatan mengurangi durasi kerja diakui menjadi **0 menit**.
- `meal_total = meal_rate × hari hadir` dan `transport_total = transport_rate × hari hadir`. Tidak ada pengurangan tunjangan hanya karena status `LATE`.
- **Gapok dan overtime tidak berubah:** keduanya mengikuti durasi kerja yang diakui = maksimal 0 dari (durasi aktual − menit terlambat), sesuai kebijakan saat ini.
- Contoh **22 Oktober 2026** (Clock In 18:01:15, Clock Out 21:51:33, terlambat 271 menit): 230 menit aktual, 0 menit diakui, gapok hari tersebut 0, tetapi uang makan dan transport **penuh**.
- Preview Admin dan PDF payslip menampilkan masing-masing tunjangan beserta jumlah hari hadir. Perhitungan ulang koreksi Admin dan payroll belum `PAID` mengikuti fungsi payroll yang sama. Arsip `PAID` tidak diubah.
- Tidak perlu migrasi atau modifikasi SQL/Supabase; **payroll tersimpan yang belum `PAID` hanya menampilkan perhitungan terkini setelah dilakukan pembaruan / hitung ulang sesuai alur yang ada**.

### File yang berubah dari ZIP VERCEL_PAYSLIP_ATTENDANCE_TABLE_FULL_20261029

| Status | File | Penjelasan |
|---|---|---|
| Modified | `src/services/payroll.js` | Dokumentasikan dan pertahankan aturan tunjangan berdasarkan hari hadir |
| Modified | `src/services/payslip.js` | Perjelas dasar tunjangan berdasarkan jumlah hari hadir pada PDF |
| Modified | `public/admin.html` | Perjelas dasar tunjangan di preview payroll Admin |
| Modified | `tests/payroll-credited-hours-and-payslip.js` | Regression test kasus 22 Okt, jam diakui 0, serta multipel hari hadir |
| Modified | `README.md` | Dokumentasi business rule dan daftar file |

Tidak ada file baru atau file dihapus.


## 29 Oktober 2026 — QRIS Tutup & Resume (Vercel)

- Tombol QRIS **Batalkan Transaksi** pada pop-up diganti **Tutup**; ini hanya menutup dialog dan **tidak** memanggil endpoint pembatalan atau mengubah PENDING.
- Pada histori PENDING pegawai maupun detail transaksi Admin, pilih **Lihat QRIS** untuk membuka invoice/QR tersimpan. Generate memakai QR lama selama masih valid, sehingga countdown tidak di-reset.
- Waktu berlaku diambil dari respons/expiry yang disimpan oleh adapter mobile InterActive, tidak dipaksakan menjadi 30 menit dari dokumentasi Open API yang berbeda.
- UI mengambil status lokal setiap 5 detik untuk memperbarui tampilan, tetapi meminta verifikasi provider paling cepat setiap 60 detik (pertama setelah sekitar 15 detik), menghindari permintaan terlalu sering. Cron rekonsiliasi setiap menit tersedia di `vercel.pro.json`; konfigurasi Hobby/default tetap harian dan tidak memberikan pemeriksaan background cepat ketika browser ditutup.
- Setelah expiry, **jangan tampilkan QR sebagai masih valid**. Lakukan verifikasi akhir; status CANCELED hanya jika provider secara eksplisit menyatakan invoice yang cocok unpaid/expired setelah grace 2 menit. Jika provider timeout, tetap PENDING untuk mencegah kehilangan pembayaran sah. Pembayaran valid belakangan tetap bisa direkonsiliasi sebagai PAID (sekali saja).
- Endpoint cancel lama dipertahankan demi kompatibilitas, tetapi **tidak digunakan tombol UI**. Tidak ada perubahan schema database.
- Integrasi saat ini adalah adapter mobile InterActive tidak resmi; webhook resmi Open API tidak otomatis aktif. Uji respons status kedaluwarsa sebenarnya sebelum mengandalkan pembatalan otomatis di produksi.

**Perlindungan visual:** ketika hitung mundur habis, gambar QR disembunyikan agar tidak dipindai setelah kedaluwarsa; status akhir tetap menunggu verifikasi pembayaran oleh provider.


## 29 Oktober 2026 — QRIS Multiple PENDING tanpa peringatan duplikasi (Vercel)

- Checkout pelanggan baru tetap tersedia walaupun ada beberapa invoice QRIS `PENDING` yang masih berlaku; **tidak ada pop-up/validasi duplikat** berdasarkan nominal atau menu yang sama. Idempotency tetap berlaku untuk *retry request checkout yang sama*, bukan menghalangi transaksi pelanggan berbeda.
- Pada halaman Kasir, ringkasan **QRIS PENDING aktif** memperlihatkan jumlah invoice yang telah dibuat dan **belum kedaluwarsa**, beserta nomor transaksi, nominal, kasir, sisa waktu, dan tombol **Lihat QR**. Maksimal 20 ditampilkan; jumlah total tetap ditampilkan.
- Ringkasan bersifat **read-only** dan dimuat setelah menu tampil supaya tidak menahan kasir. Penyegaran status lokal setiap 30 detik ketika halaman Kasir terbuka; tidak menambah polling ke InterActive. Invoice yang kedaluwarsa tetap dapat dilacak di histori (sementara status `PENDING` belum terverifikasi).
- Menekan **Tutup** di modal tetap tidak membatalkan pembayaran. QR dari Riwayat / panel Kasir dibuka ulang dari kontrak, konten QR, dan expiry yang tersimpan; tidak mengganti invoice atau mereset waktu.
- Penyelesaian invoice yang berbeda berlangsung independen; `PAID` hanya setelah verifikasi tepat ke provider (invoice, nominal, referensi), pengurangan stok idempoten.
- Pemeriksaan saat browser tertutup memerlukan Vercel Cron aktif: konfigurasi `vercel.pro.json` menyediakan 1 menit pada plan yang mendukung; `vercel.json` standar hanya maintenance harian.
- Tidak ada perubahan schema Supabase atau Environment Variables. Tidak ada kode terkait Render.

### File berubah dari MAHADIMSUM_POS_VERCEL_QRIS_TUTUP_RESUME_FULL_20261029.zip

| Status | File | Perubahan |
|---|---|---|
| Modified | `src/routes/pos.js` | Endpoint ringkasan QRIS PENDING aktif, read-only |
| Modified | `public/staff.html` | Panel QRIS aktif, buka kembali, pembaruan status non-blocking |
| Modified | `public/modern.css` | Layout responsif panel aktif tanpa horizontal scroll |
| Added | `tests/qris-multiple-pending.js` | Tes dua invoice aktif independen dan tanpa peringatan duplikat |
| Modified | `tests/manual-number-and-navigation.js` | Uji kompatibilitas versi cache CSS Staff |
| Modified | `tests/mobile-nav-no-scroll-and-readme.js` | Validasi cache CSS mobile terbaru |
| Modified | `tests/bulk-transaction-date-and-mobile.js` | Validasi versi CSS responsive terbaru |
| Modified | `package.json` | Integrasi tes baru ke `npm test` |
| Modified | `README.md` | Dokumentasi dan changelog gabungan |

**Deleted: tidak ada.** Verifikasi pembayaran dan expiry live InterActive tetap harus diuji dengan dua transaksi kecil di produksi.


## 2026-10-30 — Rekonsiliasi bahan SQL import tanpa stock movement

- Dashboard Ringkasan Penjualan dan Sisa Sistem memakai pcs dari transaksi **PAID** yang sama, termasuk SQL inject bertipe POS/MANUAL dan BULK.
- Untuk POS/MANUAL, jumlah SALE movement (jika ada) tetap diutamakan per transaksi + jenis bahan; bila tidak ada, pcs dihitung READ-ONLY dari snapshot `transaction_items` memakai helper `itemMaterialCounts`. Tidak membuat atau mengubah `stock_movements`.
- Satu shift pada satu tanggal menerima penjualan item historis yang belum punya movement berdasarkan **tanggal transaksi** (tanpa bergantung pada `created_at`), tetapi beberapa shift ambigu tetap diberi peringatan. Clock Out `00:00:00` diperlakukan sebagai tengah malam hari berikutnya.
- Contoh 28 Oktober: In Dimsum 96, PAID sold 51 (6 movement + 45 item-only), Out 45 → Sisa Sistem 45, selisih 0, status SESUAI. Apabila terdapat penjualan Ekado/Lumpia atau transaksi tidak terbaca, angka perlu diperiksa; tidak ada pemaksaan angka 45.
- `tests/material-reconciliation-sql-injected.js` menguji hasil di atas, tanpa mengubah data Supabase.


### Perbaikan visibilitas tombol Edit Utilities — 31 Oktober 2026

- Tombol **Edit** sudah tersedia di backend, tetapi sebelumnya hanya muncul pada kolom Aksi paling kanan tabel yang mudah tersembunyi pada mobile.
- **Admin → Utilities** kini menampilkan kartu responsif di layar <=760px dengan tombol **Edit Utilities** dan **Hapus** langsung pada setiap entry manual tanpa scroll horizontal.
- Desktop mempertahankan tabel, dengan kolom **Aksi** sticky supaya tombol Edit tetap terlihat saat tabel digulir.
- Baris **KREDIT otomatis Payroll** tetap tidak dapat diedit langsung; batalkan payroll terkait dahulu.
- Form Edit tetap mewajibkan alasan, menyimpan audit trail, dan menghitung ulang payroll yang belum `PAID`.
- Perubahan pada `public/admin.html`, satu tes visibilitas baru, `package.json`, dan README; tidak diperlukan migrasi Supabase baru atau perubahan perhitungan keuangan.
- Jika tombol tetap tidak terlihat, pastikan commit terbaru sudah berstatus **Ready** di Vercel dan refresh keras halaman `admin.html#utilities` untuk membuang cache lama.


### 31 Oktober 2026 — Konsistensi tombol Approve / Paid / Hapus Payroll

- **Approve** hanya tersedia untuk `PENDING_APPROVAL`, memeriksa ulang rumus dan
  Utilities saat tombol ditekan secara transaksional; jika ada perubahan nominal,
  Admin diminta membatalkan lalu Hitung/Simpan ulang.
- **Mark Paid** hanya untuk `APPROVED` dan memerlukan konfirmasi bahwa transfer
  manual benar-benar telah dilakukan; backend menolak permintaan tanpa konfirmasi.
- Tombol **Hapus / Batalkan** tersedia untuk payroll aktif termasuk `PAID`, meminta
  alasan minimal 5 karakter. Pada `PAID`, Admin wajib mengonfirmasi apakah uang
  telah ditransfer. Hasilnya `CANCELED`, tidak hard-delete; snapshot/audit tetap
  ada dan KREDIT Utilities otomatis sebelumnya dipulihkan.
- Endpoint lama `DELETE /api/admin/payroll/:id` sekarang mengikuti aturan
  pembatalan yang sama, dengan wajib `reason` dan `transferStatus` untuk `PAID`,
  sehingga tidak lagi menampilkan error HTTP 409. Client lama yang mengirim
  DELETE tanpa alasan tetap ditolak dengan pesan validasi; gunakan tampilan baru.
- Perubahan `src/services/payroll.js`, `src/routes/admin.js`, `public/admin.html`,
  `tests/payroll-credited-hours-and-payslip.js`, `tests/static-checks.js`,
  `tests/payroll-actions-regression.js` (baru), `package.json`, dan `README.md`.
  Tidak ada SQL migration baru atau perubahan schema.

**Catatan:** rekonsiliasi pengembalian KREDIT manual, kasbon/mines lintas periode,
serta pembayaran uang makan/transport mingguan masih memerlukan perbaikan
business logic tersendiri sebelum payroll digunakan untuk pembayaran final.


## PWA Admin: iPhone Safari dan Android Chrome (31 Oktober 2026)

- PWA memakai `/manifest.webmanifest` (standalone, ikon 192/512, maskable, apple-touch-icon) pada Login, Admin, dan Staff. Instalasi via **Safari iOS 16.4+**: Bagikan → Tambahkan ke Layar Utama → buka ikon; via **Chrome Android**: menu ⋮ → Instal aplikasi/Tambahkan ke layar utama atau tombol **Pasang Aplikasi** di Admin → Monitoring Pegawai bila tersedia.
- Web Push tetap menggunakan `/location-admin-sw.js` dan endpoint `/api/location/admin/subscribe`. Set `LOCATION_VAPID_PUBLIC_KEY`, `LOCATION_VAPID_PRIVATE_KEY`, `LOCATION_VAPID_SUBJECT` di Vercel Production, kemudian deploy ulang. Jangan masukkan private key ke Git.
- Di Admin → Monitoring Pegawai, konfigurasi VAPID dibaca sebelum tombol mengaktifkan notifikasi digunakan. Izin notifikasi iOS diminta langsung saat Admin mengetuk tombol; tidak menunggu API dahulu. Perangkat harus memberikan izin; satu Admin dapat berlangganan di beberapa perangkat.
- Event Push hanya untuk **KELUAR** (>1 km) dan **KEMBALI** (<=100 m) sesuai aturan Geofence terakhir. Tidak ada Push terus-menerus saat pegawai tetap di tenant. Historis LongLat, payroll, QRIS, dan stok tidak diubah.
- Ini *bukan* pelacakan GPS background: web Staff harus masih aktif/diizinkan OS agar event keluar/kembali bisa terdeteksi. Service Worker hanya menerima notifikasi Admin, bukan melacak lokasi Staff.
- Aplikasi tetap membutuhkan internet; tidak melakukan cache offline data absensi, transaksi, payroll, atau lokasi. Ketika belum login di PWA, pengguna harus login kembali (penyimpanan Safari Home Screen dapat terpisah dari tab Safari).
- Periksa manual di perangkat nyata: iPhone Safari PWA, Chrome Android PWA, konfigurasi VAPID, dan delivery APNs/FCM. Tes kode tidak menggantikan uji perangkat produksi.

---

## Pembaruan 31 Oktober 2026 — Profit Sharing Lite + Arsip Payroll Iki September

### Modul Profit Sharing

- Admin → **Profit Sharing**: Dashboard responsif tanpa grafik berat. Menampilkan setoran modal, talangan Owner, pengembalian talangan, kasbon/pinjaman Owner, pelunasan pinjaman, dan distribusi profit.
- Master Owner diinisialisasi **Boy (Founder & Owner, 50%)** dan **Yogo (Co-founder & Co-owner, 50%)**. Nominal modal disetor **tidak otomatis diisi**—Admin harus mencatat setoran modal asli beserta tanggalnya.
- **Catat Transaksi Owner**: `CAPITAL`, `CAPITAL_RETURN`, `ADVANCE`, `ADVANCE_REPAYMENT`, `LOAN`, `LOAN_REPAYMENT`. Pengembalian dan pelunasan wajib referensi ID transaksi asal; saldo tak boleh menjadi negatif. Saldo awal = 0 sampai transaksi historis dicatat.
- **Utilities**: kolom `Sumber Dana` = Kas/Rekening Usaha atau `Dana Talangan Owner`. Jika Owner **langsung membayar vendor**, pilih `Dana Talangan Owner` dan Owner yang membayar; satu pengeluaran Utilities otomatis menambahkan kewajiban talangan (tanpa membuat DEBIT Utilities kedua). Jika Owner **mentransfer dana ke rekening usaha terlebih dahulu**, catat `ADVANCE` di Profit Sharing dan pengeluaran vendor memakai Kas Usaha agar tidak dobel.
- Talangan yang telah sebagian/lunas dikembalikan tidak boleh dihapus atau diubah nominal/sumber Owner-nya pada Utilities; histori tetap tersimpan.
- **Simulasi Bagi Hasil** memisahkan hak 50:50, pengurang kasbon Owner yang bersangkutan, dan nominal transfer bersih. Simulasi tidak memperbarui kas dan tidak otomatis menyatakan telah balik modal.
- **Catat Bagi Hasil Sudah Ditransfer** hanya setelah Admin mengonfirmasi balik modal, kas aman sesudah cadangan, dan transfer nyata. Catatan batch unik per `period_label`; dua Owner menerima hak bruto 50:50, kasbon diselesaikan secara internal tanpa Utilities KREDIT fiktif, dan transfer net dicatat pada ledger Owner. Pencatatan bersifat immutable, melalui audit; jangan mengklik konfirmasi sebelum transfer benar-benar terjadi.
- Riwayat diambil dengan pagination 10 baris; tampilan mobile berbentuk kartu tanpa horizontal scroll. Data kuangan Owner tersimpan pada tabel baru terpisah dari Kasbon Pegawai dan laporan penjualan.

### Persiapan deploy Supabase, Vercel, dan Payslip September

1. **Backup Supabase produksi**. Pastikan penyambungan database Vercel tetap ke Supabase yang sama; jangan memasukkan `.env` atau secret pada ZIP.
2. Jalankan `src/db/migrations/20261031_profit_sharing_and_historical_payroll.sql` pada **Supabase SQL Editor**. Migrasi ini hanya menambah skema; idempotent; tidak menghapus/mengedit histori Utilities lama. Jalankan **sebelum** redeploy agar kolom Utilities baru tersedia.
3. Jalankan `src/db/diagnostics/20261031_iki_september_2026_attendance_inject.sql` pada **Supabase SQL Editor** jika absensi September belum diinject. Script mengunci periode, mencari tepat satu pegawai bernama Iki, menolak data yang berbeda/payroll aktif, memasukkan 23 hadir dan status SAKIT 4 Sep serta IZIN 13 Sep **tanpa membuat GPS/foto/Clock In palsu**. Hasilnya: **23 hadir, 164 menit terlambat**; 25 Sep Clock In **13:30**; OT **6 jam menurut formula aplikasi sekarang**, bukan 12 jam Excel historis. Script aman diulang bila absensi sudah identik dan belum ada payroll September; error jika berbeda.
4. **Mines Rp56.000 September Iki telah dimasukkan oleh Admin** pada Utilities sebelumnya. **JANGAN inject/insert Mines sekali lagi.** Kasbon September Rp357.000 + Mines September Rp56.000 = Rp413.000 sudah sesuai Excel. Tidak ada Utilities KREDIT otomatis akibat potongan gaji.
5. Redeploy kode di Vercel. Login Admin → Penggajian → **Arsipkan Payroll PAID Iki September (Rp899.000)**. Konfirmasi bahwa transfer sudah pernah dilakukan. Import ini **tidak melakukan transfer bank** dan tidak mengubah formula Payroll reguler; jika absensi tidak cocok atau ada Payroll September aktif/PAYROLL PAID yang lebih baru, request akan **ditolak** agar histori tidak rusak. Jika sukses, record dibuat berstatus `PAID` + snapshot lengkap di `payroll_snapshots` + settlement internal Kasbon Rp357.000/Mines Rp56.000.
6. Di halaman Penggajian cari **Iki, 2026-09-01 – 2026-09-30**, lalu klik **⬇ Payslip PDF**. Pegawai juga dapat mengunduh dari riwayat payslip pribadi bila permission payroll.view_own tersedia. PDF arsip menggambarkan Excel historis: gapok Rp1.150.000, OT **12 jam (Rp60.000)**, potongan keterlambatan Rp18.000, Kasbon Rp357.000, Mines Rp56.000, UM/Transport Minggu 4 Rp120.000 termasuk transfer, **NET DIBAYAR Rp899.000**. Minggu 1–3 Rp300.000 sudah dibayar terpisah dan **tidak** ditambah ke transfer gaji. Lampiran kehadiran menampilkan jam asli; OT harian menggunakan aturan sekarang dan dapat berbeda dari angka Excel historis. PDF diberi penjelasan eksplisit tentang perbedaan ini.
7. **Tanggal transfer September yang sebenarnya tidak diketahui**, sehingga PDF historis tidak mengklaim tanggal import adalah tanggal bayar. Tanggal arsip dibuat dicatat berbeda. Simpan bukti transfer eksternal dalam administrasi keuangan.
8. Jalankan SQL audit `src/db/diagnostics/20261031_audit_profit_sharing_and_iki_september_READ_ONLY.sql`. Pastikan September **PAID Rp899.000**, snapshot tersedia, 23 hadir, 164 menit terlambat, settlement dua kategori total Rp413.000. Audit saldo awal bulan Oktober **sebelum** generate Payroll Oktober agar tidak ada carry dari transaksi lama lain yang belum direkonsiliasi.
9. Jika terdapat **Payroll September PAID aktif sebelumnya** dengan nominal/snapshot berbeda, jangan generate lagi atau memaksakan import; arsip harus direkonsiliasi secara manual. Begitu juga bila Payroll Oktober PAID sudah dibuat: layanan menolak menyisipkan settlement September di tengah histori yang terkunci.

### Rekonsiliasi dan performa

- `payroll-utilities.js`: transaksi gaji/payroll lama yang murni pengeluaran gaji tidak boleh diperlakukan sebagai tagihan pegawai; tunjangan yang dibayarkan di bulan lalu tidak dibawa sebagai kewajiban baru bulan berikutnya. KREDIT dengan referensi tagihan menggunakan kategori transaksi sumber. KREDIT legacy tanpa referensi tetap perlu audit manusia; jangan otomatis menganggap seluruh saldo lama sudah lunas.
- Talangan, pinjaman Owner, dan pembagian profit disimpan terpisah dari Utilities pegawai. Tidak mengubah menu POS, transaksi stok, QRIS, absensi reguler, formula OT/Gapok, Monitoring Pegawai, PWA, ataupun hosting Vercel Singapore + Supabase.
- Endpoint Admin baru: `GET /api/admin/profit-sharing/summary`, `GET /entries`, `POST /entries`, `POST /simulate`, `POST /profit-batches`, `GET /profit-batches`; dan `POST /api/admin/payroll/historical/iki-september-2026` (idempotent untuk record PAID historis yang cocok).
- Riwayat Ledger Owner adalah daftar saldo keuangan, **bukan** saldo kas bank tervalidasi. Jumlah laba yang layak dibagikan harus diperiksa Admin secara manual dari pembukuan/arus kas; catatan `profit_batch` tidak otomatis merekonsiliasi keseluruhan laporan profit penjualan.
- Uji sebelum produksi: impor September sekali dan dua kali (tidak duplikat), unduh payslip dari Admin/staff, cek foto/GPS tetap kosong untuk data historis, Kasbon/Mines Rp413.000 terselesaikan internal, tinjau payroll Oktober, uji pengembalian talangan sebagian/lunas serta pinjaman yang melebihi hak bagi hasil, dan cek tampilan ponsel.

**Catatan deployment**: Kode dan SQL dalam distribusi ini belum dijalankan ke database produksi oleh penyusun ZIP. Integrasi end-to-end di lingkungan Vercel/Supabase harus diverifikasi setelah migrasi; ZIP bukan bukti inject atau transfer baru telah terjadi.


## 2026-11-01 — Rekonsiliasi Bahan, POS Tanpa Pemetaan Kasir Pegawai

- Laporan **Perbandingan Sisa Bahan Hari Ini — Sistem vs Pegawai** kini boleh mengalokasikan pergerakan SALE dari POS yang menggunakan akun Admin/Owner **tanpa** `users.employee_id` **hanya apabila** waktu transaksi cocok dengan tepat **satu** shift kehadiran pada tanggal bisnis yang sama.
- POS yang mempunyai `cashier_employee_id` berbeda, berada di luar waktu shift, atau cocok dengan lebih dari satu shift **tetap ditandai**, tidak dihitung ke shift sembarang.
- Rekonsiliasi tetap **READ-ONLY**. Tidak ada perubahan `transactions`, `stock_movements`, `inventory_items`, `attendance`, atau aturan Bulk; duplikat antara item transaksi dan stock movement tetap dikecualikan per transaksi dan material.
- Contoh diagnostik: `TRX-20261021-0051` (Dimsum 1 pcs) dan `TRX-20261021-0061` (Dimsum 6 pcs) **dapat** dihitung ke satu shift bila kondisi di atas terpenuhi. Jika peringatan masih muncul, jalankan `src/db/diagnostics/20261101_audit_pos_unattributed_oct21.sql` dan periksa pemetaan akun/clock-in-out; jangan menambah stok otomatis.


## 2026-11-02 — FIX: Kelebihan KREDIT Tunjangan tidak menambah Net Pay

- `src/services/payroll-utilities.js`: KREDIT Tunjangan yang melebihi DEBIT Tunjangan pada periode payroll tidak menghasilkan tambahan gaji atau otomatis mengurangi tagihan Kasbon/Mines. KREDIT aktual tetap tercatat dan ditampilkan. Item `PENYESUAIAN_NON_KAS` menjelaskan penyisihan dari perhitungan payroll, bukan transaksi kas baru.
- `src/services/payslip.js`: total DEBIT/KREDIT aktual tidak termasuk item perhitungan non-kas; subtotal Utilities tetap dapat direkonsiliasi.
- `tests/payroll-utilities-final-ledger.js` dan `tests/payroll-tunjangan-overcredit-regression.js`: regresi Ocong September (MINES Rp10rb lunas; Tunjangan Rp80rb+Rp110rb; KREDIT Rp200rb); Kasbon/Mines tidak dipotong silang; kredit pengembalian utang asli tetap berlaku.
- `package.json`: registrasi pengujian. Tidak ada perubahan database, transaksi, absensi, payroll Agustus PAID, atau data Utilities.
- Setelah deploy, batalkan draft payroll September yang sebelumnya sudah dibuat (jika ada) lalu generate ulang. Jangan membatalkan payroll Agustus PAID.


## 2026-11-02 — Preview Payroll: sembunyikan baris PENYESUAIAN_NON_KAS

- `public/admin.html`: tidak menampilkan item `PENYESUAIAN_NON_KAS` sebagai baris transaksi di preview Generate Payroll; menampilkan catatan rekonsiliasi di luar tabel jika ada pengembalian Tunjangan berlebih.
- `src/services/payslip.js`: menghindari tampilan item perhitungan internal sebagai transaksi di PDF; tetap mempertahankan validasi rincian historis dan menamai subtotal sesuai potongan yang benar-benar memengaruhi Net Pay.
- `src/services/payroll.js`: mengekspor informasi `tunjanganExcessCredit` secara eksplisit untuk catatan preview/payslip.
- `src/services/payroll-utilities.js`: menjelaskan bahwa penyeimbang hanya internal dan bukan transaksi kas.
- `tests/payroll-hide-noncash-adjustment.js`: regresi Ocong September: potongan Rp0, pengembalian asli tetap dicatat, baris rekonsiliasi disembunyikan dari preview dan PDF.
- **Tidak** membuat, menghapus, atau mengubah record Utilities, transaksi, absensi, maupun payroll Agustus PAID. Tidak ada migrasi Supabase.


### 2026-11-02 — Rekonsiliasi gaji Ocong September yang dibayar di luar payroll
- Utilities `Gaji Terakhir Ocong` Rp838.000 dan pengembalian aktual Rp200.000 ditautkan melalui SQL migrasi aman. Total bersih pembayaran terakhir Rp638.000; dua tunjangan mingguan Rp80.000 dan Rp110.000 telah dibayarkan terpisah.
- Kredit pengembalian Rp200.000 diubah **klasifikasi payroll** menjadi `NON_PAYROLL` dan `related_utility_id` diarahkan ke Utilities Gaji Terakhir, tanpa mengubah nilai, kategori, tanggal atau arus kas.
- Preview/Mark Paid memperhitungkan pembayaran bersih eksternal sebagai **transfer yang sudah dilakukan**, bukan potongan Kasbon/Mines maupun perubahan hak gaji.
- PDF payslip menjelaskan pembayaran dan pengembalian riil. Tidak membuat DEBIT/KREDIT otomatis baru.
- Jalankan `src/db/migrations/20261102_ocong_final_salary_refund_reconciliation.sql` sebelum Generate ulang Ocong September. Query memiliki validasi ketat; jangan paksa bila tanggal/ID/data berubah.
- Payroll PAID Agustus tidak disentuh. Data kas asli di Utilities tetap utuh. Cek laporan profit agar pembukuan biaya gaji tidak diduplikasi antara Utilities dan Payroll.


### 2026-11-02 — Riwayat Aktivitas (Audit Log) lebih cepat dan mudah dibaca
- `src/routes/admin.js`: endpoint Audit Log menampilkan **25 aktivitas per halaman** tanpa memuat `old_value` dan `new_value` yang berukuran besar. Tombol **Tampilkan aktivitas sebelumnya** menggunakan cursor ID, dengan filter kelompok aktivitas (termasuk Bulk/QRIS, stok, dan penggajian); detail tersedia lewat endpoint per-ID. Keduanya tetap wajib izin `audit.view`.
- `src/services/audit-readable.js` (baru): ringkasan perubahan ditampilkan sebagai label dan nilai berbahasa Indonesia, dengan batas tampilan, serta penyaringan kata sandi, PIN, token dan kredensial di respons detail. Catatan audit asli di PostgreSQL **tidak diubah**.
- `public/audit-view.js` (baru): tampilan aktivitas ringkas, fitur **Lihat detail** hanya mengambil informasi saat dibutuhkan, waktu WIB, filter, tombol muat ulang / muat aktivitas sebelumnya, serta informasi error dan izin yang mudah dimengerti.
- `public/admin.html`: nama menu **Riwayat Aktivitas**, muat skrip audit baru, dan layout responsif tanpa tabel panjang atau scroll horizontal pada layar kecil.
- `tests/audit-friendly-navigation.js` (baru), `tests/static-checks.js`, `package.json`: tes untuk pagination, keamanan informasi, navigasi, timestamp WIB, pemuatan detail, serta pesan ketika izin tidak tersedia.
- Tidak ada migrasi atau pembaruan database; tidak menyentuh pembayaran payroll Agustus/September, transaksi, Utilities, atau data historis.


### 2026-11-02 — Pemantauan GPS Staff otomatis selama shift
- Hapus kartu besar **Verifikasi lokasi selama shift** beserta tombol **Aktifkan pemantauan shift** / **Hentikan pemantauan** dari beranda Staff.
- Setelah Clock In berhasil (izin GPS diberikan saat absensi), aplikasi otomatis mengirim titik GPS dan memeriksa ulang sekitar 60 detik sekali selama shift, **hanya ketika halaman Staff terbuka/terlihat**.
- Saat halaman dibuka kembali ketika masih Clock In, pemantauan dicoba kembali secara otomatis. Berhenti setelah Clock Out atau shift dinyatakan tidak aktif.
- Pemberitahuan singkat tersedia pada halaman Absensi, termasuk cara memperbaiki izin lokasi yang ditolak. Browser/iPhone **tidak mengizinkan aplikasi menyetujui atau melewati izin lokasi pengguna secara otomatis**; GPS tidak diklaim terpantau bila izin ditolak.
- Tidak mengubah tabel, radius geofence, riwayat lokasi, atau status kehadiran.


### 2026-11-02 — Akses GPS wajib untuk akun STAFF
- **Khusus STAFF:** Aplikasi menunggu izin GPS browser terlebih dahulu sebelum halaman Home/Kasir/Absensi dan API operasional dibuka. Jika izin ditolak/dicabut, halaman langsung disembunyikan dan sesi di-logout **tanpa pop-up atau notifikasi tambahan dari aplikasi**. Prompt izin dari iPhone/Safari tetap dikendalikan oleh browser dan tidak bisa dipaksa.
- Perizinan ditinjau ulang secara berkala saat halaman Staff aktif (sekitar 60 detik sekali), ketika halaman kembali foreground, dan saat browser melaporkan izin berubah. Browser tidak dapat menjalankan pemantauan secara terjamin saat ditutup/HP terkunci.
- **Perlindungan server:** Semua endpoint operasional untuk role STAFF memerlukan bukti GPS terbaru pada sesi login, kedaluwarsa setelah 120 detik. Endpoint `POST /api/location/staff/access` memvalidasi koordinat dan akurasi GPS, lalu menyimpan waktu verifikasi pada session Supabase (`app_sessions`), **bukan menyimpan koordinat di database**. GPS sebelum Clock In hanya untuk akses; pencatatan kejadian lokasi tetap hanya selama shift aktif. Perangkat Admin tidak terpengaruh.
- Apabila GPS tersedia tetapi server/jaringan sedang gagal, halaman dikunci sementara dan mencoba lagi otomatis tanpa menghapus sesi. GPS mati/tidak tersedia, izin ditolak, atau izin dicabut mengakhiri sesi Staff.
- Verifikasi browser dan `gpsAccessVerifiedAt` **bukan jaminan anti-pemalsuan lokasi**: pengguna yang memodifikasi browser/API dapat memalsukan koordinat, dan server tidak dapat memastikan status izin sistem operasi secara langsung. Untuk pengamanan anti-spoofing yang kuat dibutuhkan aplikasi native/attestation tambahan.
- Perubahan: `public/staff.html`, `src/server.js`, `src/routes/auth.js`, `src/routes/location.js`, `src/middleware/staff-location-access.js` (baru), `tests/staff-gps-mandatory-access.js` (baru), `tests/staff-location-automatic.js`, `tests/location-monitor-geofence.js`, `package.json`, `README.md`. Tidak ada migration SQL baru.


### 2026-11-02 — QRIS: Tutup modal tanpa membatalkan, verifikasi lebih cepat

- **Perubahan UI:** Klik area gelap di luar modal QRIS atau tombol **Tutup QR · Tetap PENDING** hanya menutup modal. Invoice tidak dibatalkan, tidak dibuat ulang, dan tetap bisa dibuka melalui **Riwayat → Lihat QRIS** selama belum kedaluwarsa. Tombol **Batalkan Transaksi** tetap merupakan tindakan yang terpisah dan memerlukan konfirmasi. Berlaku pada Staff dan Admin.
- **Pemeriksaan saat modal aktif:** Pemeriksaan pertama ke QRIS Interactive dijadwalkan sekitar **3 detik** setelah QR ditampilkan, berikutnya **5 detik setelah respons sebelumnya** (provider langsung `verify=1` untuk setiap siklus). Waktu jaringan/provider dapat menambah jeda; bukan jaminan PAID dalam 5 detik. Hanya provider yang bisa mengonfirmasi status PAID.
- **Saat modal ditutup:** Selama tab Staff/Admin aktif dan terlihat, pemeriksaan latar depan berputar untuk **1 invoice PENDING setiap 10 detik**, dengan daftar invoice diperbarui sekitar 30 detik sekali. Jika banyak invoice aktif, masing-masing dapat menunggu beberapa giliran. Browser yang ditutup/tertidur tidak menjalankan pemeriksaan ini. Vercel cron Pro masih dapat merekonsiliasi setiap menit jika menggunakan `vercel.pro.json`; `vercel.json` standar masih menjalankan maintenance harian. Untuk konfirmasi otomatis tanpa browser dalam hitungan detik diperlukan webhook resmi provider jika tersedia.
- **Keamanan:** Tidak ada endpoint yang boleh menerima PAID dari permintaan klien. Verifikasi provider mencocokkan invoice, jumlah, dan referensi. Request gagal tidak dianggap PAID atau CANCELED. Penghentian modal tidak membatalkan invoice atau menghapus transaksi; stok tetap mengikuti konfirmasi PAID.
- **File diubah:** `public/api.js`, `public/staff.html`, `public/admin.html`, `src/routes/pos.js`, `tests/qris-payment-hardening.js`, `tests/qris-cancel-flow.js`, `tests/qris-resume-expiry.js`, `package.json`, `README.md`. **File ditambahkan:** `tests/qris-modal-dismiss-fast-sync.js`. Tidak ada file yang dihapus. Tidak ada SQL migration baru.


### Pembaruan 12 November 2026 — tunjangan mingguan masuk ke Net Pay

- Perhitungan gaji pokok, keterlambatan, lembur, dan bonus **tetap berdasarkan absensi bulan kalender**.
- **UM dan Transport untuk payroll bulanan sekarang memakai siklus minggu kerja** (Selasa–Senin), termasuk hari hadir dari akhir bulan sebelumnya yang belum masuk bulan tunjangan sebelumnya. Minggu yang melewati akhir bulan dialokasikan penuh sesuai bulan penutupan/pembayaran tunjangan. Hari yang sama tidak boleh diakui di dua periode.
- Penutupan bulanan default adalah **Senin terakhir bulan tersebut**. Sesuai dokumen payroll manual IKI, **Oktober 2026 khusus ditutup pada 31 Oktober** (tunjangan akhir digabung gaji), sehingga September 29–30 hanya dihitung sebagai tunjangan Oktober, dan Oktober 27–31 tidak otomatis diklaim di November. Ketentuan khusus bulan lain dapat diperluas melalui daftar penutupan pada `src/services/payroll-weekly-allowance.js`; jangan mengubah cut-off historis setelah payroll PAID.
- Contoh IKI Oktober sesuai 20 hari hak tunjangan: Minggu 1 Rp120.000, Minggu 2 Rp120.000, Minggu 3 Rp0, Minggu 4 Rp160.000. Total UM Rp200.000 + Transport Rp200.000 = **Rp400.000 masuk bruto Payroll Oktober**, bukan hanya tampil di rincian. Utilities tunjangan yang *sudah dibayar* Rp120.000 + Rp120.000 tetap dipotong **sekali** dari sisa transfer; tidak ada Utilities DEBIT/KREDIT baru.
- Dengan 18 hari gaji pokok, OT versi aplikasi Rp25.000, penyesuaian gapok Rp160.833, Kasbon Rp752.000, dan UM/Transport sudah dibayar Rp240.000, perkiraan **Net Pay sistem Rp172.167**. THP manual **Rp666.500** berbeda Rp494.333 karena OT manual +Rp20.000, koreksi potongan keterlambatan Rp35.833, dan penangguhan sebagian potongan ke tenor berikutnya Rp438.500. **Jangan** memasukkan penyesuaian tersebut sebagai Utilities KREDIT bila tidak ada uang yang benar-benar diterima: KREDIT Utilities adalah kas masuk dan akan mengacaukan laporan profit. Untuk menyamakan THP harus menggunakan rekonsiliasi payroll non-kas / cicilan potongan, bukan entri kas palsu.
- Hasil payslip `PAID` tetap berasal dari snapshot immutable. Payroll `PENDING` lama yang nominalnya berbeda harus dibatalkan lalu di-Generate ulang setelah data diverifikasi; `approve` dan `markPaid` memeriksa formula terkini.
- Tidak ada SQL migration dan tidak ada perubahan otomatis pada database Production.


### 2026-11-12 — Penyesuaian payroll manual Iki Oktober TANPA Utilities fiktif
- Migrasi **WAJIB DIJALANKAN** di Supabase sebelum mencoba generate: `src/db/migrations/20261112_iki_oct_payroll_non_cash_adjustments.sql`. Migrasi membuat tabel `payroll_manual_adjustments` ber-RLS dan menginjeksi 1 row untuk Iki Oktober, setelah memverifikasi IKI unik, 18 hari hadir, Kasbon Rp752.000, tunjangan sudah dibayar Rp240.000, dan tidak ada payroll Oktober PAID. Idempotent dan rollback apabila data berbeda.
- Formula Oktober: lembur tambahan Rp20.000; koreksi terlambat Rp35.833 dari Rp160.833 menjadi Rp125.000; separuh denda Rp62.500 dan Kasbon Rp376.000 dibawa sebagai kewajiban November. Potongan Oktober yang berlaku: denda Rp62.500, Kasbon Rp376.000, UM/transport sudah dibayar Rp240.000. Dengan hak tunjangan lintas bulan Rp400.000, total Net Pay Rp666.500.
- **Tidak membuat DEBIT/KREDIT Utilities**, tidak menambah laba/pengeluaran kas, dan tidak menyentuh payroll PAID atau snapshot. Saat Oktober benar-benar sudah PAID di aplikasi, sisa Kasbon Rp376.000 akan dibawa otomatis melalui `payroll_utility_settlements` yang sudah ada; sisa denda keterlambatan Rp62.500 dibawa ke November dari tabel non-kas, hanya apabila payroll Oktober PAID. Bila Oktober tidak ditandai PAID, pembayaran manual dan sisa utang harus direkonsiliasi sebelum November.
- Tabel baru memiliki RLS aktif dan akses anon/authenticated dicabut; hanya backend DB terpercaya yang membacanya. Net Pay pada preview, validasi Approve/PAID, dan PDF memakai penyesuaian yang sama. Untuk mengedit nilai setelah payroll pending, batalkan payroll lama dan generate ulang.
- Perubahan file: `src/services/payroll-manual-adjustments.js` (baru), `src/services/payroll.js`, `src/services/payslip.js`, `public/admin.html`, `src/db/schema.postgres.sql`, `src/db/bootstrap.js`, `src/db/migrations/20261112_iki_oct_payroll_non_cash_adjustments.sql` (baru), `tests/payroll-manual-adjustments-october.js` (baru), `package.json`, `README.md`.


## 2026-11-12 — Audit pengeluaran Payroll PAID & Utilities (Agustus–September)

- **Dashboard** sebelumnya menambahkan `SUM(payroll.net_pay)` ke seluruh Utilities meskipun gaji tercatat sebagai transaksi Utilities. Sekarang dasar pengeluaran: `Utilities DEBIT − KREDIT + transfer Payroll PAID yang belum dibukukan dalam Utilities` menggunakan nilai `payroll.bank_transfer_amount`, bukan `net_pay`.
- **Analisis Profit, Ringkasan Bulanan, dan Excel Export** menggunakan pengakuan kas payroll yang sama; data transfer yang belum masuk Utilities muncul sebagai baris *Gaji dibayar melalui Payroll*, bukan Utilities palsu. Rumus Analisis Profit tetap memisahkan perkiraan HPP dan biaya operasional; angka Dashboard Pendapatan Bersih adalah pendekatan arus kas (`penjualan − pengeluaran`).
- Tambah tabel penghubung **`payroll_cash_reconciliations`** hanya untuk menandai bagian transfer Payroll PAID yang SUDAH tercatat di Utilities. Kolom `utilities_covered_amount` tidak memindahkan uang, tidak melunasi Kasbon dan tidak mengubah slip PAID. Rekonsiliasi dapat 0, penuh, atau sebagian.
- Untuk payroll `PAID` tanpa rekonsiliasi, transfer tetap dihitung sebagai pengeluaran dan Dashboard menampilkan peringatan agar tidak mengklaim transfer sudah ada di Utilities tanpa bukti. Laporan audit read-only: `GET /api/admin/reports/payroll-cash-reconciliation?from=2026-08-01&to=2026-09-30`.
- **Urutan wajib**: jalankan `src/db/migrations/20261112_payroll_cash_dedup_reports.sql` pada Supabase (DDL & RLS) → `src/db/diagnostics/20261112_audit_payroll_cash_aug_sep_READ_ONLY.sql` → setelah memeriksa transaksi gaji, jalankan `src/db/diagnostics/20261112_reconcile_cash_aug_sep_GUARDED.sql` → deploy aplikasi. Tidak perlu mengubah payroll PAID ataupun mengulang impor Utilities.
- Agustus: target sumber Utilities Rp7.609.010 DEBIT − Rp773.000 KREDIT = **Rp6.836.010**; dengan penjualan Rp8.229.000, **Pendapatan Bersih Dashboard Rp1.392.990** bila data Supabase sesuai.
- September: Utilities sebelum pembayaran Iki Rp7.879.472 (berdasarkan angka pemilik); jika payroll Iki Rp899.000 satu-satunya transfer PAID yang belum tercatat, pengeluaran gabungan **Rp8.778.472**. Pendapatan bersih = penjualan September aktual − Rp8.778.472; verifikasi penjualan produksi karena sumber impor Rp7.261.000 sedangkan data rekonsiliasi bisnis pernah menyebut Rp7.284.000.
- **Ocong September:** rekonsiliasi otomatis tidak mengasumsikan Rp292.000 sisa transfer sudah tercatat dari transaksi Gaji Terakhir Rp838.000 dan refund Rp200.000. SQL guarded hanya menandai nominal Rp292.000 sudah ada di Utilities jika ditemukan tepat satu transaksi DEBIT gaji nominal sama. Jika tidak, tetap dihitung sebagai pengeluaran payroll dan wajib diaudit secara manual.
- Catatan: transaksi Kasbon/Tunjangan yang sudah menjadi pengeluaran Utilities bukan pengeluaran kedua saat payroll PAID; settlement tetap internal. Pengelompokan laporan payroll menggunakan **bulan akhir periode payroll** (`period_end`) untuk konsistensi laporan historis, bukan tanggal transfer bank.


### 2026-11-12 — Klarifikasi transfer Ocong September (koreksi kas)
- Status `PAID` dan `bank_transfer_amount` adalah data payroll, bukan bukti bahwa transfer baru benar-benar dilakukan.
- Kolom laporan `payroll_cash_reconciliations.actual_payroll_disbursement_amount` (nullable) mencatat jumlah transfer **aktual** pada payroll tersebut; `NULL` mempertahankan logika standar.
- Khusus Ocong September 2026, dana akhir Rp838.000 sudah keluar melalui Utilities (ID 451), pengembalian Rp200.000 sudah masuk melalui Utilities (ID 497, relasi 451), sehingga transfer tambahan payroll adalah **Rp0**, bukan Rp292.000.
- Perhitungan kas `PAID` sekarang menggunakan transfer aktual, lalu mengurangi porsi yang memang sudah dibukukan pada Utilities. Tidak membuat DEBIT/KREDIT fiktif dan tidak mengubah `bank_transfer_amount` atau snapshot payroll.
- Jalankan migrasi `src/db/migrations/20261112b_payroll_actual_cash_disbursement.sql`, lalu SQL rekonsiliasi **revisi**. Jangan menggunakan SQL 03 versi sebelumnya untuk kasus Ocong.


## 2026-11-12 — Pemulihan 500 saat pemasangan route Express
- Penyebab kegagalan startup `TypeError: argument handler must be a function` adalah middleware/router yang bukan fungsi ketika dipasang di `app.use`, terpantau pada `/api/inventory` di `src/server.js`. Source ZIP memuat `module.exports = router` untuk Inventory, jadi kondisi ini juga dapat disebabkan campuran file saat deploy; log awal tidak cukup untuk memastikan asal ketidaksesuaian.
- `src/middleware/router-recovery.js` memvalidasi route sebelum `app.use`, mendukung CommonJS dan `default`/`router` export, dan bila gagal menulis pesan diagnostik `[startup-route]` di Vercel Logs. Untuk keselamatan data, route bermasalah hanya membalas HTTP 503, tidak mengeksekusi operasi apa pun, sementara bagian aplikasi lain dapat terus bekerja.
- Endpoint `/api/health` mengembalikan `buildVersion: 20261112-router-mount-recovery` (tanpa mengubah `apiVersion` lama) untuk memastikan Production menjalankan build ini. Seluruh file source harus dideploy dalam satu commit/build yang konsisten.
- Tidak ada perubahan schema/SQL, Payroll, Utilities, data transaksi, ataupun status QRIS.


## 2026-11-12 — Pemulihan route Staff/Admin gagal dimuat di Vercel (router object kosong)

- Vercel Production Logs memperlihatkan `profit-sharing`, `attendance`, `pos`, dan `inventory` terkirim sebagai `object` alih-alih Express Router. Ini membuat empat menu menjadi 503 meskipun login/Dashboard berjalan. Hotfix sebelumnya yang hanya menutup error startup **belum memperbaiki akses**.
- Keempat modul route tersebut sekarang mengekspor `router` segera setelah memanggil `express.Router()`, sebelum mengimpor layanan lainnya, untuk mencegah export CommonJS kosong bila terjadi circular initialization pada build.
- `src/server.js` kini memasang wrapper `lazyRouter`: module route baru di-load ketika diperlukan sesudah inisialisasi server selesai; route yang berhasil dibaca di-cache, route gagal tidak di-cache permanen agar bisa pulih pada percobaan berikutnya. Modul bermasalah tetap fail-closed dengan 503 tanpa memberikan hak akses ke route yang tidak valid.
- `vercel.json` dan `vercel.pro.json` memasukkan `src/routes/**`, `src/middleware/**`, dan `src/services/**` secara eksplisit dalam bundel function, di samping font PDFKit, untuk menghindari file route tertinggal dalam trace serverless.
- Endpoint `/api/health` menampilkan `buildVersion: 20261112-router-exports-lazyfix` dan `routes` untuk status pemuatan route yang sudah dicoba pada instance tersebut. `not_loaded` hanya berarti belum ada request ke route pada instance itu; bukan kegagalan.
- Tambah tes `tests/route-exports-real.js` yang membaca **file route asli** dengan stub dependency (bukan mengganti route dengan mock), serta tes pemuatan tertunda yang pulih setelah export kosong pada percobaan pertama. Tidak mengubah database, Utilities, Payroll, QRIS, maupun RLS.
- Perubahan file: `src/server.js`, `src/middleware/router-recovery.js`, `src/routes/inventory.js`, `src/routes/pos.js`, `src/routes/attendance.js`, `src/routes/owner-finance.js`, `tests/server-router-recovery.js`, `tests/route-exports-real.js` (baru), `tests/vercel-migration.js`, `vercel.json`, `vercel.pro.json`, `package.json`, `README.md`.
- **Catatan validasi:** pengujian lokal dengan stub tidak menggantikan uji pada Vercel Production. Jika sebuah route masih 503, log `[startup-route] name: module load failed: ...` akan menunjukkan error asli, bukan hanya tipe object.


### 12 November 2026 — Perbaikan validasi vercel.json (`includeFiles`)
- `vercel.json` dan `vercel.pro.json`: nilai `functions["src/server.js"].includeFiles` diubah dari array (tidak didukung schema Vercel untuk fungsi) menjadi **satu string glob**: `{node_modules/pdfkit/js/standard-fonts/**,src/**}`.
- Pola tunggal mempertahankan seluruh file `src/` termasuk route yang dimuat belakangan, plus font bawaan PDFKit.
- `tests/vercel-migration.js` memvalidasi tipe `string` agar regresi array ditolak sebelum deploy.
- Perubahan ini hanya konfigurasi deploy dan tes, bukan migrasi database atau perubahan logic operasional.


## 2026-11-13 — Riwayat Restock Bulanan untuk Admin

- Menu baru **Stok → Riwayat Restock** (tab `#restocks`). Setiap pembelian dibuat sebagai **satu nomor restock**, berisi satu atau banyak bahan. Bisa dicatat kapan pun saat bahan habis; tidak terpaku hari Jumat. Tanggal pembelian, pemasok, catatan, kuantitas dan harga pembelian per satuan (opsional) dipertahankan sebagai snapshot.
- Ringkasan **jumlah pembelian per bulan**, jumlah bahan berbeda, frekuensi restock per bahan, biaya pembelian *yang sudah diketahui*, daftar pembelian lengkap, dan tren bulan terdahulu. Harga yang kosong **tidak** dianggap Rp0. Pada mobile rekap menggunakan kartu responsif.
- Satu pembelian membuat baris `restock_events` dan beberapa `restock_event_items` sekaligus, serta **satu stock movement `PURCHASE` per bahan** dengan `reference_id=restock:<id>`. Seluruh operasi dalam transaksi database; baris stok dikunci untuk mencegah update bersamaan menghilangkan penambahan. Mutasi restock tetap dapat dilacak pada audit log.
- Pengeluaran **Utilities tidak dibuat** oleh restock. Total biaya pembelian pada halaman ini hanya untuk pemantauan; bila kas belanja sudah didebit di Utilities, jangan dicatat dua kali. Biaya pembelian tidak otomatis menimpa HPP master.
- Aksi lama `POST /api/inventory/restock/confirm` dan `POST /api/inventory/:id/adjust` dengan `type=PURCHASE` sekarang mencatat kejadian restock juga. Koreksi stok `ADJUSTMENT` dan Bulk Upload **bukan** pembelian dan tidak dihitung sebagai restock.
- Catatan PURCHASE lama tanpa nomor restock ditampilkan **terpisah** sebagai jumlah pergerakan bahan, bukan jumlah kunjungan pembelian. Sistem tidak menebak tanggal, biaya, atau berapa kunjungan yang terjadi untuk data lama. Tidak ada perubahan data historis.
- **Wajib sebelum deploy:** jalankan `src/db/migrations/20261113_restock_history_monthly.sql` pada Supabase SQL Editor (aman diulang). Migrasi hanya membuat tabel dan index, mengaktifkan RLS serta menolak akses langsung `anon/authenticated`; tidak mengubah saldo stok maupun Utilities. Setelah itu deploy FULL ZIP ke Vercel. **Jangan** menjalankan ulang migrasi/payroll historical import atau menghapus payslip.
- Endpoint Admin: `GET /api/inventory/restock/report?month=YYYY-MM` dengan `inventory.view`; `POST /api/inventory/restock/events` dengan `inventory.adjust`.
- File berubah: `public/admin.html`, `src/routes/inventory.js`, `src/db/schema.postgres.sql`, `src/services/restocks.js` (baru), `src/db/migrations/20261113_restock_history_monthly.sql` (baru), `tests/restock-monthly-tracking.js` (baru), `package.json`, `README.md`. Tidak ada file dihapus.


## 2026-11-13 — Penyederhanaan UI Riwayat Restock

- Halaman **Riwayat Restock** sekarang fokus pada laporan pembelian bulanan: ringkasan tiga KPI, riwayat yang bisa dibuka per transaksi, dan frekuensi pembelian per bahan. Riwayat bulan lain dan catatan PURCHASE lama ditempatkan dalam detail opsional agar layar tidak penuh.
- Filter bulan memakai **kalender pemilihan bulan & tahun** yang konsisten di komputer maupun PWA Android/iPhone; laporan diperbarui otomatis ketika bulan dipilih. Tombol terpisah **Tampilkan Bulan** dan **Kembali ke Stok** tidak lagi diperlukan.
- Form pembelian tertutup saat halaman dibuka; tombol utama **+ Catat restock** menampilkannya. Tanggal pembelian tetap menggunakan input kalender `type=date`. Kolom tanggal, pemasok, bahan, jumlah, dan harga memakai tinggi kontrol **44 px**, tata letak grid yang rapi, dan dua kolom sama lebar pada HP untuk jumlah dan harga.
- Beberapa bahan tetap disimpan sebagai **satu transaksi restock**; backend, API, pergerakan stok, dan perhitungan Utilities/Payroll tidak diubah. Draf form dipertahankan saat mengganti bulan laporan dan respons lambat dari bulan lama tidak menimpa pilihan terbaru.
- Tes UI baru: `tests/restock-ui-friendly.js`. Hanya `public/admin.html`, `tests/restock-ui-friendly.js`, `package.json`, dan `README.md` yang berubah; tidak perlu SQL migration baru.


## 2026-11-14 — Profit Sharing: pembayaran per baris

- Hapus tombol Upload Bulk CSV dan tautan template CSV/Excel khusus Profit Sharing, termasuk rute unduhan template dan penerimaan CSV di API Profit Sharing. Upload Bulk Excel `.xlsx` tetap tersedia dengan preview, validasi, dan deduplikasi yang sudah ada. Pembayaran historis melalui Excel tetap memakai `related_entry_id`.
- Tabel utama mengambil `GET /api/admin/profit-sharing/obligations`: satu baris per transaksi asal modal, talangan, atau pinjaman, serta satu baris per hak bagi hasil Owner dari batch. Kolom Nominal Dibayarkan berasal dari total pembayaran aktual, Tanggal Dibayarkan dari pembayaran aktual terakhir, dan Sisa Kewajiban dari nilai awal dikurangi pembayaran/offset yang relevan. Detail riwayat mempertahankan semua pembayaran dan potongan non-kas, bukan menggabungkan atau menghapus entri historis.
- Tombol **Bayar** pada baris belum lunas membuka dua field (nominal dan tanggal kalender). Nominal default adalah sisa kewajiban; pembayaran sebagian diperbolehkan. Admin mengonfirmasi uang benar-benar dibayarkan/diterima; tidak melakukan transfer bank otomatis. Pinjaman Owner adalah penerimaan pelunasan dari Owner. Jika lunas, tampilkan Lunas.
- Endpoint `POST /entries/:id/pay` menggunakan transaksi asal yang terkunci, dan `POST /profit-batch-items/:id/pay` mengunci hak bagi hasil spesifik; keduanya memvalidasi jenis, nominal, tanggal, konfirmasi aktual, dan `expectedRemaining` untuk menolak retry yang masih memakai saldo lama. Bagi hasil tetap memerlukan `utilities.manage` dan `payroll.approve`.
- **Tetapkan Bagi Hasil** menggantikan tindakan mencatat seluruh distribusi seolah sudah ditransfer. Setelah persetujuan balik modal/kas/offset, batch 50:50 menyimpan hak bersih per Owner dan offset pinjaman yang disetujui (non-kas), tetapi tidak membuat `PROFIT_PAYOUT` sampai tombol Bayar masing-masing baris digunakan. Batch historis yang telah ditransfer terbaca dari payout ledger yang sudah ada. Tidak mengubah persentase pemilik, Utilities, Payroll, atau histori; tidak membuat DEBIT/KREDIT Utilities otomatis.
- Perubahan menggunakan tabel `owner_financial_entries`, `owner_profit_batches`, dan `owner_profit_batch_items` yang sudah tersedia: **tidak perlu SQL migration baru**. Deploy FULL ZIP agar perubahan frontend, CSS dan API konsisten.
- Tes: `tests/profit-sharing-row-payments.js` mencakup cicilan, saldo, tanggal, permintaan berulang, setoran modal/talangan/pinjaman, persetujuan dan pembayaran profit terpisah, hak historis, serta UI dengan API simulasi; `tests/profit-sharing-bulk-upload.js` menjaga Excel tetap bekerja dan CSV/template tidak tersedia. Tidak ada pengujian pada Supabase/Vercel Production.

### 2026-11-14 — Profit Sharing: template Excel & layout responsif
- Tombol Download Template Excel kembali tersedia hanya di dialog Upload Bulk Excel; unduhan CSV tetap dinonaktifkan. Template berisi header kosong dan panduan, tanpa transaksi contoh yang dapat terimpor tanpa sengaja.
- Tabel pembayaran menggabungkan identitas transaksi (Owner, jenis, tanggal asal, deskripsi) dalam satu kolom, dengan nominal dibayarkan, tanggal dibayarkan, sisa dan aksi tetap terpisah. Pada area konten sempit, tampil sebagai kartu. Filter, pagination dan rincian Owner dirapikan.
- Tidak ada perubahan skema, saldo, atau aturan pencatatan pembayaran.


### 2026-11-14 — Profit Sharing: grid 4 × 2
- Delapan kartu ringkasan tetap menggunakan data dan urutan sebelumnya; desktop menampilkan empat kolom dan dua baris dengan tinggi kartu konsisten. Pada area konten di bawah 720 px tampil dua kolom agar nominal terbaca tanpa scroll horizontal.
- Versi URL CSS diperbarui untuk menghindari stylesheet cache lama. Tidak ada perubahan pada API, data Owner, Utilities, Restock, atau SQL. Usulan integrasi pencatatan pengeluaran belum diterapkan.
- File berubah: `public/profit-sharing.css`, `public/admin.html`, `README.md`.

## 2026-11-15 — Restock berdasarkan sumber dana
Jalankan `src/db/migrations/20261115_restock_funding.sql` sebelum deploy. Satu pembelian: stok + riwayat, ditambah DEBIT Utilities (kas usaha) ATAU ADVANCE Owner (talangan). Untuk talangan restock baru, pembayaran aktual menghasilkan DEBIT Utilities dan tautan pembayaran. Entry otomatis dikunci dari edit/hapus Utilities. Data historis tidak diubah, rekonsiliasi manual dahulu. Harga beli wajib, total dibulatkan ke rupiah.
Audit historis: `src/db/diagnostics/20261115_audit_restock_funding_READ_ONLY.sql` setelah migrasi. Pilih + Catat Restock di Utilities untuk menuju form yang sama. Semua data lama (termasuk talangan non-restock pada Utilities) mempertahankan perlakuan sebelumnya sampai rekonsiliasi terverifikasi. Tidak mengubah HPP master, Payroll atau tampilan Dashboard.


### 15 November 2026 — Negative Stock & Total Stock pada Rekonsiliasi Bahan

- POS dan Input Manual tetap dapat diselesaikan saat persediaan tidak mencukupi, termasuk resep, add-on, dan varian. QRIS PENDING tidak mengubah stok; settlement PAID mengurangi stok sekali. Bulk Upload dan SQL import historis tetap tidak membuat stock movement. Flag lama `allow_negative_stock` tidak lagi membatasi sale.
- Saldo minus menjadi warna merah di Dashboard/Inventory; item minus didahulukan dalam rekomendasi restock. Restock sebagian dapat menyisakan saldo minus, dan restock berikutnya menutup defisit tanpa mengulang penjualan. Integrasi sumber dana kas vs talangan Owner tetap berlaku.
- Penulisan saldo dan movement dilakukan dalam transaksi dengan row lock. VOID POS/Manual memulihkan sisa pengurangan yang benar-benar tercatat per item, tidak dihitung ulang dari resep yang dapat berubah. Status transaksi dikunci selama VOID.
- Laporan Rekonsiliasi Bahan dan ekspor Excel menyertakan Total Stock (saldo Inventory global, bukan penjumlahan saldo gerobak) dan Estimasi Stok Cadangan (Total Stock dikurangi Sisa Sistem). Shift ditutup memakai saldo ledger saat Clock Out WIB; shift belum tutup hari ini memakai saldo saat laporan; absensi lama tanpa Clock Out memakai akhir hari. Ledger mengikuti waktu posting aktual termasuk restock atau Manual bertanggal mundur, tidak mengarang saldo masa lalu. Jika tidak ada bukti historis, kolom kosong. Estimasi tidak ditampilkan jika terjadi beberapa shift pada hari yang sama atau atribusi penjualan tidak pasti. Bulk/SQL historis tidak mengurangi Inventory, sehingga estimasi berbasis saldo tercatat tidak selalu sesuai stok fisik; verifikasi manual diperlukan. Tidak ada koreksi Inventory otomatis berdasarkan Clock Out.
- Tidak ada migrasi SQL baru untuk update ini. Migration riwayat restock dan sumber dana sebelumnya tetap wajib sudah diterapkan. Uji regresi `tests/negative-stock-and-history.js` serta perluasan tes transaksi/restock berjalan tanpa akses database Production.

### 2026-11-15 — Penyelesaian Tunjangan melalui tagihan, Payslip v3

- Dasar: ZIP koreksi saldo Kasbon Iki November. Seluruh fitur restock, stok minus, dashboard enam card, GPS Staff, dan rekonsiliasi payroll sebelumnya dipertahankan.
- KREDIT berkategori/jenis Tunjangan yang terkait DEBIT utang pegawai yang sama (Kasbon/Mines/jenis utang lain yang eksplisit) menyelesaikan utang dan hak tunjangan secara non-kas. KREDIT terkait DEBIT Tunjangan biasa tetap merupakan refund aktual. Referensi yang ambigu tidak dikoreksi otomatis; audit terlebih dahulu.
- Pada Utilities, pilih KREDIT Tunjangan, pegawai, DEBIT asal, dan minggu tunjangan sesuai siklus payroll bulanan. Isi nominal potongan pada nominal KREDIT. Isi `Sisa yang benar-benar ditransfer` hanya jika pembayaran aktual sudah terjadi; isi 0 jika belum. Sistem mencatat KREDIT linked non-kas dan, jika diperlukan, DEBIT sisa transfer dalam satu transaksi. Hak tunjangan diperiksa terhadap Clock In; tanggal pembayaran tidak boleh mendahului tagihan. Nominal dan saldo diverifikasi, permintaan dengan saldo usang ditolak. Penggunaan ulang request UI tidak menggandakan transfer.
- Referensi minggu baru menyimpan nomor dan rentang tanggal pada deskripsi. Untuk preview periode custom yang tidak cocok dengan minggu kalender penuh, total penyelesaian tetap diperhitungkan, sementara alokasi minggu yang tidak pasti ditandai belum terpetakan.
- Tagihan dari payroll historis memiliki settlement agregat per jenis, bukan per baris. Batas aman per debit dihitung konservatif dengan mengurangi settlement terkait; jika saldo per transaksi tidak bisa dibuktikan, lakukan audit. Entry offset dan pasangan transfer otomatis dilindungi dari edit/hapus langsung; koreksi melalui audit.
- Dashboard, daftar Utilities, Analisis Profit, dan ekspor laporan tidak menganggap KREDIT offset sebagai kas masuk. DEBIT Mines asal tetap mengikuti perlakuan sebelumnya. Jangan membuat KREDIT kas fiktif atau DEBIT tunjangan penuh bila hanya transfer sebagian. Laporan historis periode yang mengandung link offset dapat berubah sebesar KREDIT yang sebelumnya dianggap kas masuk.
- Payroll dan payslip baru memisahkan hak tunjangan, transfer aktual, penyelesaian utang, saldo Kasbon/Mines, dan net pay. PDF menggunakan ringkasan baru + lampiran dinamis; Excel per-payroll melalui menu Payroll mengekspor snapshot yang sama. Snapshot PAID sebelumnya tidak ditulis ulang dan tetap mengikuti format sebelumnya. Jika KREDIT offset historis terkait payroll PAID tanpa snapshot yang mengakui penyelesaian, kalkulasi saldo baru dihentikan untuk audit.
- Sebelum redeploy, jalankan `src/db/diagnostics/20261115_audit_allowance_offsets_READ_ONLY.sql`. Tidak ada migration baru apabila migration payroll dan restock sebelumnya sudah dijalankan. Tidak perlu menghapus PAID atau membuat transaksi kas tambahan untuk reklasifikasi. Periksa DEBIT/KREDIT Iki Rp97.000 terlebih dahulu jika kategori asal ambigu.
- Pengujian: `npm test` mencakup handler Utilities, rollback, pengaman saldo, refund aktual vs offset, ledger payroll, dashboard, workbook view model dan simulasi layout PDF. Production Supabase/Vercel tidak diakses; tes PDFKit langsung memerlukan dependensi runtime.

### 2026-11-15 — Payslip PDF gaya Talenta
- Halaman ringkasan A4 portrait memakai logo MAHADIMSUM, identitas dua kolom, tabel Penghasilan dan Potongan berdampingan berheader abu-abu, Take Home Pay di sisi kanan, lalu ringkasan tunjangan/saldo dan kehadiran. ID pegawai berasal dari payroll yang telah lolos otorisasi. Data jabatan/NPWP/PTKP tidak ditambahkan karena tidak tersedia di master pegawai.
- Layout ringkasan berlaku untuk payroll v3 dan arsip lama. Nominal net pay dan komponen berasal dari data/snapshot tersimpan; selisih historis ditampilkan tanpa mengubah gaji. Deductions v3 membedakan tunjangan yang diperhitungkan dan utang; transfer tunjangan aktual dan penyelesaian non-kas dijelaskan terpisah, tidak dipotong dua kali. Rincian mingguan, saldo/tagihan, Utilities dan absensi tetap tersedia pada lampiran PDF. Pegawai tetap membuka atau mengunduh PDF langsung dari Profile dengan otorisasi yang sama.
- Tidak ada perubahan formula, data, snapshot, skema database atau fitur Excel. Logo kecil dimasukkan ke `src/assets` agar tercakup konfigurasi Vercel yang sudah ada. Pengujian mock layout/akses, payroll dan offset lulus; render PDFKit asli memerlukan instalasi runtime (`npm install`) dan belum dijalankan. Contoh PDF satu halaman merupakan simulasi desain dengan data fiktif, bukan slip gaji resmi.
- File berubah: `src/services/payslip.js`, `src/routes/admin.js`, `src/assets/payslip-logo.png` (baru), `tests/payslip-layout-unified-utilities.js`, `README.md`.

### 2026-11-15 — Lampiran rincian hak pada PDF Payslip
- Halaman ringkasan gaya Talenta tidak berubah. Halaman berikutnya secara khusus memuat Rincian Hak / Penghasilan: komponen, dasar perhitungan (hari/jam, tarif, sumber), dan nominal yang sama dengan ringkasan. Total hak, potongan dan Take Home Pay direkonsiliasi terhadap nilai tersimpan. Rincian tanggal hak tunjangan serta pencapaian bonus tersedia bila data pendukung tersimpan; tabel tunjangan mingguan, Utilities dan absensi tetap tersedia setelah lampiran hak.
- Hari tunjangan mengikuti siklus mingguan (termasuk lintas bulan), bukan semata hari hadir gaji pokok. Tambahan lembur non-kas diterangkan terpisah. Arsip tanpa dasar perhitungan lengkap diberi keterangan; selisih tidak mengubah nominal, dan formula jam baru tidak dipakai untuk menghitung ulang potongan historis.
- Snapshot PAID baru menyimpan tarif makan/transport serta tanggal, target, dan tarif bonus dari perhitungan yang telah divalidasi. Snapshot PAID lama tidak diubah. Preview yang belum PAID membaca bukti bonus dari data saat ini. Formula gaji, approval, ledger Utilities, hak akses PDF, dan database tidak berubah; tidak memerlukan migrasi SQL baru.
- Tes: simulasi layout termasuk lintas bulan, bonus, lembur non-kas, serta regresi payroll, akses PDF dan offset. PDFKit asli dan production tidak diuji pada lingkungan ini.
- File berubah: `src/services/payslip.js`, `src/services/payroll.js`, `tests/payslip-layout-unified-utilities.js`, `README.md`.

### 2026-11-15 — Payslip: penguncian desain contoh yang disetujui
- Acuan visual: `CONTOH_PAYSLIP_MAHADIMSUM_DETAIL_HAK.pdf`. Layout generator dipertahankan: A4 portrait; margin kiri/kanan 48 pt, atas/bawah 46 pt; logo asli 173 × 180 px pada area 42 × 42 pt; Helvetica/Helvetica-Bold; judul hitam, header tabel #E2E2E2 dan #E5E5E5, strip #F6F6F6, tanda rahasia #C43131. Logo di ZIP cocok dengan piksel terlihat dan alpha PDF contoh. Versi PDFKit langsung dikunci ke 0.20.2 untuk mengurangi perubahan mesin layout antar deploy.
- Fixture data fiktif yang sama menguji 4 halaman, font, ukuran, warna, posisi, hash logo, dan nominal. Label SIMULASI hanya muncul saat generator dipanggil oleh tes dengan opsi internal `simulation:true`; endpoint pegawai/admin tetap memakai PDF resmi tanpa label.
- Sebelum deploy: `npm install`, kemudian `npm run test:payslip-design -- ./payslip-simulasi.pdf`. Perintah wajib memakai PDFKit asli, menghasilkan PDF contoh dan gagal bila struktur bukan empat halaman/font/logo tidak sesuai. Buka PDF hasilnya dan bandingkan visual dengan contoh yang telah disetujui. Untuk data riil yang lebih panjang jumlah halaman dinamis.
- Di lingkungan penyusunan ini tes layout mock, akses PDF dan regresi payroll lulus; instalasi PDFKit asli tidak dapat dilakukan karena DNS registry npm tidak tersedia. Kesamaan visual pixel-by-pixel belum diklaim. Tidak ada migrasi SQL, perubahan payroll, atau akses production.
- File berubah: `src/services/payslip.js`, `tests/payslip-layout-unified-utilities.js`, `tests/fixtures/payslip-approved-design.js` (baru), `tests/payslip-approved-design-render.js` (baru), `package.json`, `README.md`.

### 2026-11-15 — Fix PAYSLIP_RENDER_FAILED / ENOENT logo Vercel
- Runtime Vercel tidak menemukan `/var/task/src/assets/payslip-logo.png`. Generator kini mengimpor modul JS statis `src/assets/payslip-logo.js`, yang menyimpan byte PNG asli dalam Base64 dan mendekodenya menjadi Buffer. PDFKit menerima Buffer langsung, bukan path file. PNG sumber tetap disimpan untuk kebutuhan desain, tetapi tidak dibutuhkan saat render.
- Logo identik (SHA-256 `35b9bd49b518bd3db67f3c62290ccc1f337b6e87394706e908253f0f5a8f92dd`); ukuran 42 × 42 pt, posisi, font, warna, pagination, formula dan isi PDF tidak diubah. Konfigurasi bundling font Vercel sebelumnya dipertahankan.
- Tes layout memeriksa Buffer dan hash logo pada setiap halaman, termasuk dengan PNG sumber tidak tersedia. Tidak ada migrasi SQL atau generate ulang payroll. Redeploy kode terbaru dan uji Lihat/Unduh PDF pada payroll 32. Render PDFKit asli dapat diverifikasi dengan `npm run test:payslip-design` setelah instalasi dependencies.
- File berubah: `src/services/payslip.js`, `src/assets/payslip-logo.js` (baru), `tests/payslip-layout-unified-utilities.js`, `README.md`.


## 2026-11-15 — Payslip logo runtime diagnosis (logo-buffer-v2)
- PNG logo remains embedded in JavaScript as exact approved bytes; explicit `.js` import, no runtime PNG reads. Layout and payroll calculations unchanged.
- Production `/api/health` now returns `payslipRendererVersion: "20261115-logo-buffer-v2"` with no-store. If missing or different, the domain is not serving this revision. Existing monitoring buildVersion is intentionally retained for compatibility.
- Authorized payslip requests log `[payslip-render]` with renderer and logoSource; render errors log `[payslip]` with renderer. Successful PDF responses and handled errors include `X-Payslip-Renderer`.
- Deploy the commit containing all patch files, confirm Production branch and domain alias, redeploy without existing build cache if necessary. Check `/api/health` before retrying payslip, then use fresh logs for the same deployment and request timestamp.
- No database migration or payroll recalculation. Test `node tests/payslip-layout-unified-utilities.js` and `node tests/payslip-pdf-safety.js`; after dependencies install, run `npm run test:payslip-design` for actual PDFKit.

## 2026-11-15 — Kalender hak tunjangan Senin–Minggu (mulai November 2026)
- Hak UM/Transport dari Clock In dikelompokkan menurut Senin–Minggu, dengan Senin berikutnya sebagai tanggal pembayaran/penempatan bulan tunjangan. Range preview parsial mulai tanggal 1 menggunakan batas minggu yang sama seperti payroll bulanan, dipotong pada tanggal akhir preview; pembayaran sesudah tanggal akhir tidak dianggap sudah dibayar. Bulan dengan lima Senin pembayaran dapat memiliki lima minggu. Gapok, jam, keterlambatan, lembur dan bonus tetap berdasarkan range payroll.
- November: Minggu 1 2–8, Minggu 2 9–15, Minggu 3 16–22, Minggu 4 23–29. Kehadiran 30 November–6 Desember merupakan hak Desember. Penutupan historis September dan Oktober dipertahankan; bila ada Clock In 1 November, tanggal transisi itu ditampilkan terpisah sebagai Minggu 0, bukan menggeser nomor minggu berikutnya. Baris transisi kosong tidak ditampilkan.
- Contoh Iki: Minggu 2 hadir 9, 10, 11, 12, 14, 15 November, 6 hari x Rp20.000 = Rp120.000. Pada pembayaran 16 November, KREDIT Tunjangan linked ke DEBIT MINES Rp97.000 menyelesaikan utang non-kas; DEBIT Tunjangan Rp23.000 hanya dicatat bila benar-benar ditransfer. Payroll memperhitungkan penyelesaian Rp120.000 sekali; cash reports mencatat transfer Rp23.000, bukan KREDIT kas. Tidak ada transaksi otomatis dari kalender atau script ini. Gunakan alur Utilities yang sudah ada. Jangan menginput lagi jika transaksi telah tercatat.
- Snapshot PAID tidak diubah. Setelah deploy, hitung ulang payroll belum PAID menggunakan range yang mencakup tanggal pembayaran (untuk bulanan, tanggal 1–akhir bulan). Tinjau transaksi lama dengan label rentang minggu yang tidak cocok: jangan otomatis memindahkan tag atau menggandakan settlement. Koreksi absensi lintas bulan pada payroll bulan berikutnya yang sudah tersimpan memerlukan verifikasi/hitung ulang sebelum approval.
- Desain PDF Talenta, logo embedded dan font tetap. Tidak ada SQL/migrasi baru. Uji unit kalender (mid-month/full-month, cross-month, 5 minggu), regresi Oktober, handler offset Utilities, saldo Mines, payroll, layout mock dan akses PDF. Production/Supabase dan PDFKit asli belum diuji.
- File berubah: `src/services/payroll-weekly-allowance.js`, `src/services/allowance-payment.js`, `public/admin.html`, `src/services/payslip.js`, `tests/payroll-weekly-allowance-slip.js`, `tests/payroll-allowance-offsets.js`, `tests/payroll-iki-november-carry.js`, `README.md`.


### 2026-11-15 — Fix PostgreSQL 42703 (RETURNING id)
- Adapter `.run()` now handles natural/composite key tables including employee_location_status (attendance_id), payroll_cash_reconciliations (payroll_id) and payroll_legacy_utility_credits (legacy_utility_id). Uses RETURNING 1 AS affected for these tables; ID-bearing inserts keep lastInsertRowid.
- Fixes a reproducible SQL construction defect in location updates and scheduled cleanup; the specific production log still requires the original statement for definitive attribution.
- `/api/health` exposes dbAdapterVersion `20261115-returning-42703-v1`.
- Regression test: `node tests/db-returning-42703.js`. No SQL migration, payroll or payslip changes.


### 2026-11-15 — Recovery laporan rekonsiliasi bahan
- Basis: FIX_SUPABASE_42703_20261115. Pada laporan admin, kegagalan endpoint rekonsiliasi bahan tidak lagi membatalkan keseluruhan laporan keuangan. Excel memberi status GAGAL DIMUAT jika rekonsiliasi gagal.
- Saldo stok historis: pertahankan query normal; untuk error tanggal SQLSTATE 22007/22008/22P02 coba validasi timestamp PostgreSQL 16+ sebelum cast. Jika ledger material memiliki tanggal yang tidak dapat dipastikan atau lookup gagal, tampilkan saldo/estimasi cadangan sebagai tidak tersedia, bukan nol atau stok hari ini. Saldo shift aktif dapat dibaca terpisah. Perhitungan bahan, stock movement, payroll dan payslip tidak diubah.
- Runtime Logs mencatat stage attendance, sale_movements, paid_items, calculation, inventory_history, guarded_history, atau current_inventory sesuai lokasi kegagalan. HTTP 500 untuk kegagalan rekonsiliasi inti tetap dipertahankan; UI/Excel menandai data tidak tersedia.
- Health marker: materialReportVersion = 20261115-material-report-recovery-v1. Tidak perlu migrasi atau SQL mutasi.
- Tes lokal: node tests/material-report-recovery.js. Tes memakai mock database, bukan koneksi production. Penyebab spesifik error production tetap memerlukan SQLSTATE dan log Vercel; fallback timestamp bukan diagnosis pasti.


### 18 November 2026 — POS negative stock checkout V2
- Semua gerakan SALE boleh menghasilkan stok negatif, bahkan jika pemanggil tidak mengaktifkan allowNegative. Validasi master bahan, pembayaran, dan pencatatan atomik tetap berlaku. POS/Manual PAID mengurangi stok; QRIS PENDING/CANCELED dan Bulk/SQL historis tidak mengurangi stok. Restock menggunakan saldo sebelumnya (contoh -5 + 200 = 195).
- `/api/health` menampilkan `posStockPolicyVersion: 20261118-sale-negative-v2`; respons checkout memiliki header `X-POS-Stock-Policy`. Error checkout dicatat sebagai `[pos/checkout]`.
- Tes `node tests/pos-negative-stock-checkout.js` menjalankan handler checkout dan service POS, inventory, restock asli dengan DB simulasi. Tidak ada migrasi SQL atau perubahan dashboard. Source ZIP sebelumnya telah mengizinkan stok minus; pesan persis dari screenshot production tidak ditemukan. Verifikasi versi deployment sebelum menyimpulkan penyebab production.

## Update 2026-12-02 — Clock Out Pengeluaran & Monitoring Notifikasi

- Staff > Absensi > Clock Out: daftar opsional pengeluaran operasional (keterangan + nominal). Maksimal 30 item, Rp bulat positif. Tiap item dicatat sebagai `utilities.type=DEBIT`, `category=Operasional`, `payroll_kind=NON_PAYROLL`, tanpa `employee_id` agar **tidak memotong gaji**; metadata pegawai dan ID absensi dicatat pada deskripsi. Admin mengubah/menghapus melalui Utilities existing.
- Clock Out serta insert Utilities dieksekusi dalam satu database transaction dengan row lock; pengulangan Clock Out tidak boleh menghasilkan DEBIT kedua. Tidak ada migrasi database tambahan untuk fitur ini.
- Admin > Monitoring Pegawai: status kesiapan server Web Push, jumlah browser yang terdaftar, dan tombol **Uji Notifikasi**, mengirim pengujian ke subscription pada browser admin yang sedang login. API baru: `GET /api/location/admin/push-diagnostics`, `POST /api/location/admin/test-push`.
- Notifikasi nyata hanya terjadi ketika server menerima sampel GPS dan mendeteksi transisi keluar radius / kembali ke radius; GPS browser Staff tetap memerlukan halaman aktif, tidak bisa diandalkan saat background/layar terkunci.
- Jika monitoring belum menyala, periksa Settings lokasi tenant, izin GPS pada HP Staff, endpoint `/api/location/admin/overview`, environment `LOCATION_VAPID_PUBLIC_KEY`, `LOCATION_VAPID_PRIVATE_KEY`, `LOCATION_VAPID_SUBJECT` pada Vercel, lalu aktifkan push pada masing-masing perangkat admin. Gunakan tombol Uji Notifikasi dan cek Runtime Logs Vercel; ini **bukan** bukti push berfungsi di production sebelum diuji pada perangkat.
- Tidak menghapus/memigrasi transaksi lama, payroll lama, atau database Supabase. Deployment tetap harus melalui full project ZIP terbaru dan uji Clock Out / Utilities / notification di staging sebelum production.
