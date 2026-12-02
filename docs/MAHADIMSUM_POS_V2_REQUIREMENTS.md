# MAHADIMSUM POS V2 — Multi-Branch Requirements

**Baseline:** source archive `e-mahadimsum-main.zip`, commit `890c3b0096ea014899d028dd01d3db40d64f7f7a` (15 November 2026).  
**Status:** spesifikasi pengembangan; belum diimplementasikan / belum lolos UAT.  
**Dokumen terkait:** [Acceptance Criteria & UAT](MAHADIMSUM_POS_V2_ACCEPTANCE_CRITERIA.md).

## 1. Tujuan dan prinsip yang disepakati

Satu aplikasi MAHADIMSUM POS (domain existing, Vercel, Supabase PostgreSQL) melayani banyak cabang tanpa pembatasan jumlah yang di-hardcode. SUPERADMIN mengendalikan perusahaan; setiap cabang beroperasi mandiri. Ekspansi tidak mengubah atau menghapus histori existing.

**Independent by default, centralized by authority, synchronized only by explicit action.**

- Seluruh config, pengaturan, ketentuan, master operasional, transaksi, stok dan data cabang independen. Admin cabang tidak dapat melihat atau memodifikasi cabang lain, termasuk melalui request API, export, notifikasi, atau ID resource yang diketahui.
- SUPERADMIN memiliki full access untuk monitoring dan perubahan seluruh cabang. Saat login memilih satu cabang atau Semua Cabang; dapat berpindah tanpa logout.
- Akun `admin` existing tetap dipertahankan dan ditugaskan ke Cabang Utama oleh SUPERADMIN. Cabang lain memiliki ADMIN sendiri. Role STAFF dan granular permission existing dipertahankan. Tidak wajib menambah role Finance/Manager.
- SUPERADMIN dapat menerapkan perubahan konfigurasi tertentu (misalnya desain receipt) ke satu, beberapa (rekomendasi), atau semua cabang secara eksplisit. Setelah diterapkan, konfigurasi tetap menjadi salinan independen.
- Tidak ada shared mutable master/config yang membuat perubahan ADMIN A berdampak ke B. Tidak ada fallback diam-diam ke config cabang lain.
- Semua fitur current production tetap tersedia sesuai scope; ketentuan bisnis historical dilindungi dan tidak berubah hanya karena migrasi.

Prioritas: **P0** = syarat go-live multi-cabang; **P1** = penguatan operasional yang direkomendasikan, tidak boleh memblokir P0 kecuali ditetapkan Owner; **P2** = roadmap setelah stabil. Rekomendasi desain yang belum disetujui eksplisit tidak dianggap telah menjadi kebijakan production.

## 2. Baseline teknis dan titik perubahan

Hasil inspeksi statis arsip, bukan audit database production atau runtime:

| Area | Kondisi source existing | Implikasi V2 |
|---|---|---|
| `src/db/schema.postgres.sql` | `settings.key` PK global; `inventory_items.current_stock` global; `addons.name` UNIQUE; `transactions.trx_no` dan `idempotency_key` UNIQUE; `attendance` UNIQUE(employee_id,date) | Branch scope, relasi dan constraint harus dirancang ulang tanpa kehilangan histori |
| `src/db/index.js`, `pg-worker.js`, `sql-bind.js`, `bootstrap.js`, root `bootstrap.js`, `seed/seed.js` | Adapter PostgreSQL, bootstrap/seed, `getSetting`, `setSetting`, `getAllSettings` tanpa cabang | Hilangkan pemakaian config global operasional; seed/sync/boot tidak boleh mereset config per cabang. Jangan jalankan demo seed di prod |
| `src/routes/auth.js`, `src/middleware/rbac.js`, `staff-location-access.js` | Sesi user/role/pegawai, permission role-level, GPS Staff | Tambah branch scope server-side, validasi role/permission aktual dan relasi resource pada setiap request |
| `src/routes/admin.js` | Pengaturan, user/role, Utilities, payroll, payslip, audit, Dashboard, report; perubahan setting takaran saus langsung UPDATE `recipe_items` via nama | Semua jalur dan query terkait perlu branch-aware; perubahan recipe harus atomic dan terbatas branch |
| `src/routes/{pos,menu,addons,inventory}.js` | Checkout/manual/bulk, QRIS/status/void, katalog, recipe, restock | Scope seluruh read/write, termasuk detail, template, validasi foreign key dan autocomplete |
| `src/services/{pos,inventory,restocks,material-sales,stock-reconciliation,bulk-pricing,addon-portions,reporting,reporting-fallback,dashboard-expenses,excel}.js` | Logika transaksi, bahan, HPP, pelaporan | Scope service dan fallback, idempotensi, biaya dan snapshot historis |
| `src/services/{qris,qris-interactive,qris-sync,payment-status}.js` | Konfigurasi/polling provider dan status transaksi | Merchant scope dan sesi/cache terpisah, referensi immutable, proses latar per invoice asal |
| `src/routes/{attendance,location}.js`, `src/services/{attendance,attendance-time,location-logic,location-monitor,location-push}.js` | Jadwal, GPS, geofence, event, push, cleanup | Scope cabang penugasan/shift; kebijakan dan subscriber masing-masing |
| `src/services/payroll*.js`, `allowance-*.js`, `historical-payroll.js`, `payslip*.js`, `utilities-filters.js` | Perhitungan/ledger/snapshot/cash reconciliation/payslip | Scope payroll dan biaya, kebijakan efektif per tanggal, settlement tidak ganda |
| `src/routes/owner-finance.js`, `src/services/owner-finance*.js`, `audit*.js` | Ledger Owner/Profit Sharing dan audit | Khusus SUPERADMIN untuk data perusahaan; atribusi biaya dan perlindungan histori |
| `public/{index,admin,staff}.html`, `api.js`, `modern.js`, `modern.css`, service worker/PWA, `profit-sharing.js`, `audit-view.js` | UI existing role-based | Branch picker/switcher, cache, filter, menu, report dan notifikasi sesuai scope; mobile tanpa horizontal scroll |
| Receipt (struk pelanggan) | Tidak ditemukan modul template struk pelanggan yang eksplisit pada route POS/UI yang diperiksa; kata receipt juga digunakan untuk penerimaan merchant | Receipt Management adalah kebutuhan pengembangan baru; tidak disamakan dengan PDF payslip |

Inventaris ini adalah titik awal, bukan daftar file final implementasi. Audit seluruh query, route, job, seed, export, dan migration sebelum pengerjaan; jalur yang tidak tercantum tetap wajib memenuhi scope.

## 3. Requirements fungsional

### R01 — Branch Management (P0)

- SUPERADMIN membuat, melihat, mengubah, mengaktifkan/menonaktifkan cabang, menentukan kode unik, nama, alamat, kontak, status, timezone (default Asia/Jakarta), tanggal operasional dan Admin. Cabang Utama menjadi identitas data historis setelah verifikasi; kode `MHD-001` hanya contoh.
- Cabang baru bisa kosong atau menyalin konfigurasi/katalog dari template atau cabang sumber dengan pilihan komponen. Clone memakai ID dan relasi baru; recipe/BOM/add-on harus menunjuk bahan milik target. Stok awal nol sampai diinput secara eksplisit; tidak menyalin transaksi, payroll, absensi, Utilities, akun/pegawai, kredensial QRIS, alamat/GPS atau saldo stok.
- Cabang nonaktif tidak dapat digunakan untuk operasi baru oleh ADMIN/STAFF; histori tetap dapat dilihat SUPERADMIN. Penyelesaian invoice/shift yang sudah berjalan harus mengikuti prosedur yang aman, bukan hilang atau berpindah; tidak ada hard-delete cascade pada histori.
- Penambahan cabang tidak memerlukan deploy ulang. Pengaturan yang belum lengkap ditandai; QRIS/GPS yang wajib dikonfigurasi tidak boleh menggunakan identitas cabang lain.

### R02 — Identity, RBAC & Branch Context (P0)

| Kewenangan | SUPERADMIN | ADMIN | STAFF |
|---|---|---|---|
| Scope | Semua cabang & HQ | Hanya cabang yang ditugaskan | Cabang yang ditugaskan + izin existing |
| Branch management/assignment | Ya | Tidak | Tidak |
| Operasional/config | Semua cabang, target eksplisit | Cabang sendiri | Berdasarkan permission dan ownership |
| Buat akun | ADMIN/STAFF sesuai cabang | STAFF cabang sendiri sesuai permission | Tidak |
| Role/permission | Kelola global; hak SUPERADMIN dilindungi | Tidak mengubah role global; delegasi STAFF lokal jika disediakan | Tidak |
| Profit Sharing / ledger perusahaan | Ya | Tidak | Tidak |
| Distribusi config, konsolidasi | Ya | Tidak | Tidak |

- Username `superadmin` dengan role SUPERADMIN dibuat melalui bootstrap terotorisasi (password aman, hash, tanpa default plaintext); username bukan satu-satunya dasar otorisasi. Tidak ada self-escalation atau penghapusan/penonaktifan SUPERADMIN terakhir tanpa prosedur recovery. Akun `admin` existing tidak diubah password/hash/ID; penugasan Cabang Utama diatur SUPERADMIN.
- Gunakan mapping `user_branches` (default cabang bila diperlukan); masing-masing cabang memiliki ADMIN. ADMIN/STAFF tidak dapat menambahkan akses ke cabang lain. Jika SUPERADMIN memberi akun beberapa penugasan, akses hanya pada cabang yang dipilih, bukan akses agregat/cross-branch; default untuk operasional adalah satu cabang per akun.
- Login SUPERADMIN → pilih Semua Cabang (monitoring konsolidasi) atau satu cabang → Dashboard. Switcher di header tanpa logout. ADMIN/STAFF satu cabang langsung masuk; jika multiple authorized assignment, pilih salah satu. Staff tetap wajib GPS sesuai login existing; tidak ada login parsial yang memberi akses operasional tanpa validasi.
- Mode Semua Cabang adalah scope read/monitoring; aksi operasional tetap meminta target satu cabang kecuali workflow distribusi/transfer/administrasi perusahaan yang eksplisit. Tidak menganggap `branch_id=null` sebagai akses bebas. Staff tidak boleh switch saat shift aktif; proses asinkron dan request yang sedang berlangsung tetap terikat pada cabang asal. Basket/form belum tersimpan mendapat konfirmasi/reset saat switch.
- Server validasi user aktif, role/permission, assignment dan cabang aktif pada request; revoke segera berlaku. Cabang dari body/query/header/localStorage tidak dipercaya. Batasan berlaku pada list/detail/create/edit/delete/approve/void/export/PDF, foreign key, cache dan push. Tolak 401/403/404 sesuai konteks tanpa membocorkan keberadaan resource. Tidak ada default branch untuk request yang ambigu.

### R03 — Independent Configuration & Masters (P0)

- Semua setting operasional yang dapat diubah ADMIN sekarang atau kelak harus diklasifikasikan sebagai branch-owned, termasuk setting yang ditambahkan saat bootstrap. Key yang belum diklasifikasi harus ditolak/ditinjau, bukan otomatis global. Pengaturan global hanya untuk identitas/keamanan sistem, master cabang, otorisasi dan kebijakan perusahaan yang hanya SUPERADMIN dapat mengubah.
- Simpan `branch_settings` dengan unique `(branch_id,key)` atau model typed ekuivalen. API list/get/update branch-scoped. Pengubahan oleh Admin hanya satu cabang. Seed default aman hanya pada pembuatan cabang, bukan live inheritance. Cache discope dan invalidasi target saja.
- Semua konfigurasi aktual dari tabel `settings`, template, seed/bootstrap, environment override operasional dan derived setting harus diinventarisasi saat implementasi. Daftar awal hasil inspeksi (gunakan nama key asli, bukan mengganti sembarang):

| Kelompok | Key / objek minimal |
|---|---|
| Operasional | `CLOCK_IN_TIME`, `OPENING_TIME`, `CLOSING_TIME`, timezone, jam kerja & penjadwalan |
| Payroll & bonus | `MINIMUM_WORK_HOURS_PER_DAY`, `MINIMUM_OVERTIME_MINUTES`, `OVERTIME_RATE_PER_HOUR`, `BONUS_THRESHOLD_PCS`, `BONUS_AMOUNT`, ketentuan late/allowance existing; tarif di master pegawai |
| GPS | `ATTENDANCE_LAT`, `ATTENDANCE_LNG`, `ATTENDANCE_RADIUS_METERS`, `LOCATION_MONITOR_ENABLED`, `LOCATION_MONITOR_RADIUS_METERS`, `LOCATION_MONITOR_RETENTION_DAYS` |
| Recipe | `SAUCE_MENTAI_GRAMS_PER_PORTION`, `SAUCE_GARLIC_GRAMS_PER_PORTION`, BOM terkait, takaran add-on, scale mode; setting legacy tidak digunakan kembali sembarangan |
| QRIS | Seluruh `QRIS_*` dan `QRIS_INTERACTIVE_*` yang operasional termasuk static payload, merchant name/id, channel, terminal, expiry/poll/reconcile, endpoint/provider, username/password/email/PIN/MID, auto reconcile, session isolation; mapping rekening settlement |
| Receipt, laporan & notifikasi | Identitas/logo/kontak, desain struk, format output, target/recipient notifikasi, opsi export dan preferensi operasional baru |
| Master operasional | `menu`, `addons`, `menu_addons`, `recipes`, `recipe_items`, `inventory_items`, harga jual/modal, pcs/unit, counts_for_bonus, ketersediaan, stok minimum/target, frekuensi restock, izin stok negatif user/cabang, payroll/employee config dan kategori operasional yang mutable |

- Master menu, resep, add-on dan bahan adalah record lokal (atau versi template immutable + salinan lokal yang tidak memengaruhi cabang lain). Edit/delete nama, harga, relasi, recipe, foto, unit, threshold, permission lokal hanya target cabang. Semua FK menu-addon-recipe-inventory harus konsisten cabang. Unik nama add-on menjadi scoped, bukan global; evaluasi constraint lain tanpa melemahkan integritas.
- Simpan policy/version efektif untuk aturan yang memengaruhi transaksi/attendance/bonus/payroll. Perubahan default prospektif, tidak menghitung ulang transaksi atau payroll final. Koreksi historis melalui workflow resmi, terotorisasi dan diaudit.
- Setting kritis kosong/invalid (GPS/merchant) gagal secara aman; tidak memakai nilai Cabang Utama. Validasi silang radius: absensi positif, radius keluar > radius absensi, rentang keluar 30–2000 m, retensi 7–365 hari; koordinat placeholder dilarang untuk monitoring aktif. Pertahankan validasi existing dan setting rahasia tidak dihapus karena submit kosong.

### R04 — SUPERADMIN Configuration Center & Distribution (P0)

- Menu khusus SUPERADMIN: pengaturan per cabang, pembandingan konfigurasi (perbedaan normal), template pusat, clone, distribusi, histori, rollback. Mengubah setting dari cabang aktif menawarkan scope yang default-nya cabang aktif saja. Dari mode Semua Cabang target harus dipilih eksplisit.
- Scope distribusi: satu cabang / beberapa cabang / semua cabang. Daftar target konkret ditampilkan sebelum konfirmasi (jumlah, nama, status, field berubah, nilai lama/baru yang aman). Rekomendasi default Semua Cabang = semua cabang aktif pada saat konfirmasi; cabang nonaktif hanya melalui pemilihan eksplisit untuk persiapan. Cabang baru di kemudian hari tidak otomatis mengikuti distribusi lama.
- Selective field updates: patch hanya komponen yang dipilih; tidak overwrite seluruh setting. Receipt, logo, footer, tampilan, jam kerja, radius, bonus, tarif lembur, recipe, harga, format report, preferensi notifikasi dapat dipublikasikan bila valid. Identitas/alamat/GPS/kredensial QRIS/merchant/rekening, saldo stock, histori dan recipient sensitif tidak masuk distribusi massal generik; ubah satu cabang secara eksplisit. Jangan copy FK mentah dari cabang sumber.
- Gunakan copy-on-apply, bukan shared mutable template/live inheritance. Distribusi tervalidasi terhadap state akhir tiap target (misalnya dua radius sekaligus) dan dependency lokal. Jika recipe tidak punya bahan yang cocok, tampilkan konflik; jangan menebak mapping. Preview tidak menyimpan; confirm memakai request key dan revision check agar stale preview atau concurrent edit ditolak.
- Distribusi normal atomic dalam transaksi database (jika satu target invalid, seluruh paket gagal dan tidak ada perubahan; bila arsitektur batch kelak diperlukan harus ada status target/retry idempotent yang eksplisit). Audit menyimpan actor, waktu, request id, target, field, revision, nilai sebelum/sesudah yang sudah disanitasi, hasil. Tidak menyimpan/menampilkan secret plaintext. Admin lokal hanya melihat histori target sendiri, tidak daftar cabang lain.
- Rollback oleh SUPERADMIN ke satu atau banyak target dengan preview; rollback membuat versi baru, tidak menghapus audit; tolak konflik bila ada edit lebih baru kecuali resolusi eksplisit. Tidak memutar balik transaksi, stok, QRIS invoice, atau payroll yang sudah diproses.

### R05 — Receipt Management (P0)

- Tambah pengaturan desain struk pelanggan independen di masing-masing cabang: nama/logo outlet, alamat/kontak, layout, ukuran font/kertas, tampilan kasir/cabang, footer, media sosial. Preview dan hasil print/unduh sesuai desain yang disetujui; tampilkan nomor transaksi, waktu transaksi, item/quantity/varian/add-on, harga, total, metode dan status pembayaran dari transaksi asli; tidak mengklaim PAID sebelum konfirmasi.
- ADMIN mengubah struk cabangnya saja. SUPERADMIN dapat menyebarkan layout/footer/logo ke target R04 tanpa menimpa identitas lokal yang tidak dipilih. Tidak mengambil konfigurasi struk cabang aktif saat mencetak ulang transaksi cabang berbeda.
- Rekomendasi versioning: snapshot identitas/rincian dan versi template saat receipt diterbitkan, sehingga reprint historis konsisten; perubahan desain hanya untuk transaksi/receipt baru kecuali Owner memilih mode cetak ulang desain terbaru yang tetap tidak mengubah data transaksi. PDF payslip tetap modul tersendiri dan mengikuti aturan snapshot existing.

### R06 — Transactions, POS, Imports (P0)

- Semua transaksi memiliki branch immutable, cabang terlihat jelas pada POS, cart, detail, history dan export. POS/menu/add-on lookup, idempotency, detail, cashier list, void dan koreksi scope cabang; join tidak boleh menggabungkan data cabang berbeda. Staff melihat transaksi sesuai permission/ownership existing.
- Pertahankan aturan harga dan laporan existing: paid_amount POS/Manual mengikuti menu + add-on sesuai kebijakan pembayaran; historical bulk/SQL menjaga paid_amount/net receipt merchant serta harga add-on arsip sesuai sumber, tidak validasi harga add-on historis terhadap master terbaru. Detail harga menu, add-on dan total harus konsisten. Tidak menyamakan omzet gross dengan receipt merchant net.
- POS dan INPUT MANUAL mengurangi stok cabang asal tepat sekali; BULK UPLOAD dan SQL IMPORT historis tidak mengurangi stok (termasuk add-on). Void hanya mengembalikan mutasi yang benar-benar pernah terjadi dan ke cabang asal; pembatalan PENDING tidak membuat reversal stok palsu. QRIS mengikuti R07. Pertahankan pencegahan double posting, status, idempotensi, kontrol stok negatif dan audit existing.
- Nomor transaksi baru unik global; rekomendasi `TRX-MHD001-YYYYMMDD-NNNN` dengan atomic counter branch+tanggal transaksi (WIB/default timezone), bukan tanggal upload. Tidak renumber ID historis; nomor third-party yang diizinkan dijaga/referensi eksternal dideduplikasi dengan scope benar. Import template/file memiliki target eksplisit, preview, validasi seluruh mapping cabang dan hasil audit. Satu transaksi tidak dapat dipindahkan cabang dengan edit biasa.
- Transaksi susulan/backdated menggunakan tanggal transaksi dan shift/cashier/cabang relevan, tanpa menggandakan transaksi atau menghitung tanggal upload sebagai tanggal penjualan. Pertahankan audit historis 21 Oktober; koreksi transaksi mengikuti aturan existing.

### R07 — Independent QRIS & Settlement (P0)

- Setiap cabang mengatur merchant dan rekening settlement masing-masing, termasuk seluruh config provider existing. SUPERADMIN melihat ringkasan semua; Admin tidak dapat melihat secret atau konfigurasi cabang lain. Rahasia terenkripsi/secret storage, masked, tidak di browser, log, audit, URL atau template export; blank update tidak wipe. Jangan menggunakan fallback ke env/global merchant untuk cabang tanpa config.
- Invoice menyimpan branch, provider, merchant/account version, unique provider reference dan status. Token/cache/session file atau storage dibedakan merchant/account; session provider satu tidak boleh terbaca merchant lain. Persistence kompatibel Vercel/serverless. Generate, poll, sync, cancel, callback/reconcile menggunakan identitas asal meski cabang aktif/pengaturan berubah. Rotasi credential menjaga kemampuan menangani pending invoice melalui versi/provider reference yang aman.
- Status PENDING saat QR dibuat; PAID hanya setelah bukti konfirmasi terverifikasi (merchant, ref, nominal, mata uang sesuai). CANCELED melalui flow existing; polling/push/void/retry/race tidak mengurangi stock dua kali atau mengubah PAID tanpa prosedur refund valid. Dua invoice bernominal sama tidak boleh salah cocok. Resume multiple pending dan idempotency existing dipertahankan.
- Settlement aktual ditetapkan provider merchant, bukan sekadar label rekening di POS. Tampilkan net settlement, fee, timestamp/reference bila tersedia dan rekonsiliasi cabang; jangan mengklaim mutasi rekening dari pengaturan POS. Perlu validasi resmi provider dan uji end-to-end tiap merchant sebelum aktif. API tidak resmi existing adalah risiko; integrasi API resmi/webhook terverifikasi bila tersedia merupakan penguatan P1.

### R08 — Inventory & Restock (P0)

- Saldo, master bahan, harga modal, stock movement, rekomendasi restock, restock event/item dan funding relation secara ketat per cabang. POS/manual atomically mengubah stock & movement pada cabang asal; race checkout dan stok negatif mengikuti permission existing dan tidak menyebabkan lost update. Void/adjustment melakukan reversal/adjustment terotorisasi dengan audit.
- Pertahankan fixed/PER_PCS add-on (Mozzarella per pcs skala porsi, Chili Oil dan Saus Pedas 15 g fixed, Nori 1 g/pcs sesuai BOM), satuan, laporan HPP dan kebijakan historis. Recipe baru memengaruhi transaksi baru saja. Snapshot HPP termasuk bahan/add-on, quantity, harga modal, recipe version ketika finalisasi; histori tanpa snapshot diberi keterangan estimasi bila diperlukan, jangan diam-diam mengubah angka baseline.
- Restock pembelian, saldo inventory, Utilities dan Owner funding terkait harus konsisten; pengulangan request tidak menduplikasi barang/pengeluaran. Restock bukan biaya ganda ketika sudah terhubung ke Utilities. Saldo awal cabang baru nol, tidak ikut clone.
- P1: transfer stok antar lokasi oleh SUPERADMIN (atau workflow sender/receiver dengan izin sempit, tanpa katalog/stock/report cross-branch), request/approve/dispatch/in transit/receive, selisih, pembatalan, jejak dua sisi, tidak dianggap revenue/pembelian baru. P1: waste/expired/internal consumption/adjustment dengan alasan dan laporan. HQ/gudang pusat opsional sebagai stock location yang diatur SUPERADMIN, bukan cabang lain yang dapat dibrowse Admin.

### R09 — Employees, Schedule, Attendance, GPS & Monitoring (P0)

- Pegawai, user link, jadwal, absensi, koreksi, bonus dan data monitoring scoped pada cabang penugasan efektif, bukan cabang aktif saat report dibuka. Staff login tetap meminta GPS valid; retry izin tanpa reload, tidak membuat sesi jika ditolak. Pegawai satu cabang secara default; pemindahan hanya SUPERADMIN, histori cabang lama tidak otomatis ikut dipindah. Penugasan beberapa cabang jika diaktifkan perlu tanggal efektif dan larangan shift aktif tumpang tindih.
- Clock In/Out memvalidasi cabang dan geofence masing-masing. Clock In mewajibkan jumlah Dimsum/Ekado/Lumpia dan tidak boleh semuanya nol; Clock Out boleh semua nol. Catat snapshot kebijakan/tarif sesuai waktu shift; late, credited minutes, overtime serta bonus mengikuti ketentuan cabang, tidak kebijakan cabang lain. Koreksi admin hanya scope cabang dan recompute yang diizinkan, audit nilai sebelum/sesudah.
- Rekonsiliasi bahan awal/terpakai/sisa sistem/sisa fisik/selisih/status memakai cabang + tanggal + shift + kasir. Tidak mengatribusikan transaksi dua kali atau memasukkan transaksi cabang lain. Pertahankan aturan transaksi manual/bulk/SQL, transaksi setelah closing dan unique shift attribution existing.
- Location monitoring hanya saat shift aktif, menggunakan radius keluar dan kembali yang valid; kembali lewat radius absensi. GPS event/status, paired exit, duration, cleanup dan retensi mengikuti branch scope. Subscription push dan recipients hanya Admin cabang terkait + SUPERADMIN sesuai opt-in/assignment; cabut akses → tidak menerima data lagi. GPS browser bukan bukti absolut lokasi fisik.

### R10 — Payroll, Utilities, Cost Center & Owner Finance (P0)

- Ketentuan payroll per cabang (gaji/meal/transport/overtime default/tarif pegawai, bonus, jam kerja/late); preserve algoritme existing termasuk credited = aktual − telat, reguler sesuai minimum jam cabang (existing awal 480 menit), OT di atas credited threshold dengan minimum/pembulatan yang berlaku; allowance berdasarkan hadir, tidak dipotong dua kali. Ubah tarif/kebijakan prospektif dan simpan snapshot.
- Payroll untuk pegawai cabang sendiri; Admin tidak melihat data pegawai/cabang lain. Bila pegawai berpindah/bekerja lintas cabang, satu ledger pegawai dan satu payroll final per periode di bawah SUPERADMIN, alokasi biaya berdasarkan penugasan/tanggal/tarif efektif. Admin melihat bagian cabangnya saja (tanpa akses payslip konsolidasi pegawai lain); Staff melihat payslip miliknya. Workflow lintas cabang harus mencegah dua pembayaran/settlement, dan tidak dijalankan bila belum didukung penuh. Tidak membuka akses cross-branch dengan alasan payroll.
- Pertahankan siklus tunjangan mingguan Senin–Minggu dan periode pembayaran lintas bulan sesuai baseline README terbaru: minggu yang dibayar bulan berikutnya diatribusikan ke periode pembayaran berikutnya, gapok tetap berdasar tanggal attendance; breakdown Minggu 0 hanya jika relevan. Bedakan DEBIT tunjangan cash, KREDIT/refund tunjangan linked dan offset non-kas; jangan mencatat KREDIT kas otomatis dari potongan payroll. Kasbon/Mines/manual adjustment/carry, approval, Mark Paid, cancel, settlement/reversal, actual disbursement, snapshot PAID dan historical archive tetap konsisten. Jangan regenerate PAID hanya karena migrasi.
- Utilities per cabang atau HQ explicit cost center, filter tanggal/kategori/jenis/pegawai dan total mengikuti filter; edit/delete/settlement hanya sesuai scope dan aturan existing. Tautan `related_utility_id`, payroll, restock, funding owner, refund dan cancellation wajib konsisten; ledger kasbon pegawai lintas cabang hanya SUPERADMIN yang menyelesaikan secara konsolidasi, dengan alokasi dan jejak audit yang tepat.
- Owner finance, profit sharing, kewajiban modal/pinjaman/advance/offset dan HQ dikelola SUPERADMIN saja. Admin boleh mencatat biaya restock/Utilities cabangnya tanpa melihat ledger global; bila perlu funding Owner, sediakan pilihan/flow minimum yang diotorisasi dan diverifikasi SUPERADMIN. Profit cabang bukan otomatis kas yang dapat dibagi; agregasi dan alokasi HQ tidak menduplikasi Utilities, restock, payroll atau pengembalian modal. Pertahankan baseline saldo, batch dan ledger historical.
- Payslip existing (PDF A4, logo, format terbaru, rincian kehadiran, tunjangan, Kasbon/Mines/Utilities, archive APPROVED/PAID sesuai permission) dipertahankan; scope pada endpoint PDF inline/download dan Excel. Histori PAID tidak direcompute dari setting cabang yang berubah.

### R11 — Dashboard, Reports & Export (P0)

- Dashboard ADMIN tetap desain existing (enam card, grafik produk, rincian pengeluaran, restock, filter date range); semua query terikat ke cabang. SUPERADMIN: Semua Cabang atau satu cabang; perbandingan omzet, jumlah transaksi PAID, pcs, metode CASH/QRIS, biaya, stok, kehadiran dan profit per cabang + konsolidasi. Gunakan definisi revenue/HPP/pengeluaran/P&L existing, label estimasi bila relevan, bukan mencampur cashflow dengan laba accrual. HQ ditampilkan terpisah agar biaya tidak dihitung dua kali.
- Semua report existing (detail transaksi, produk, add-on, kasir, gross/net profit, HPP, material reconciliation, stock/movement, restock, Utilities, payroll cash reconciliation, attendance, audit, owner finance) scope cabang; data perusahaan SUPERADMIN only. Filter branch, date range, payment/status, kategori/employee harus konsisten pada cards, chart, detail, total, pagination dan Excel/PDF. Konsolidasi `SUM` komponen yang comparable, ratio dari total pembilang/penyebut, distinct pegawai bila diperlukan. Tidak menjumlahkan unit bahan yang tidak sejenis.
- Export semua cabang khusus SUPERADMIN; branch code/name di output; sheet ringkasan/detail atau per cabang (rekomendasi). Admin export hanya satu cabang; termasuk template, dropdown, lookup, background download dan caching. Identitas merchant dan data rahasia tidak bocor.
- P1: target harian/mingguan, ranking, AOV, margin, branch P&L dengan gross profit/HPP/operating expenses/payroll allocation/HQ yang terpisah, alert stok dan closing, BEP per cabang setelah basis biaya disepakati.

### R12 — Cash Closing & Shift Control (P1)

- Pisahkan cash shift dari attendance jika diperlukan. Saldo awal, CASH sales, refund/void cash, cash out, setoran/penerimaan kas dan kas fisik dicatat cabang/shift; QRIS masuk monitoring payment namun bukan kas fisik. Expected cash = saldo awal + kas masuk − kas keluar. Selisih = fisik − expected.
- Closing, bukti setoran, approval dan koreksi/susulan diaudit; jangan otomatis menjadi Mines/potongan gaji sebelum verifikasi. Late posting menghasilkan adjustment closing yang terhubung, bukan menghapus closing lama. Scope Cabang A tidak mengetahui cash shift Cabang B. Jika belum diimplementasikan pada go-live P0, attendance closing existing tetap dipertahankan tanpa label fitur baru seolah aktif.

### R13 — Audit, Security, Privacy & UI (P0)

- RBAC + branch-aware resource authorization pada server, bukan UI saja; minimum privilege. Semua read/write join, direct ID, nested relations, subqueries, bulk, cache, jobs, sync, cron, webhooks berangkat dari scope tervalidasi atau referensi resource immutable; job global menggunakan identity terbatas dengan explicit branch iteration. Jangan menyimpan active branch di variabel global proses atau mewarisi branch antar request Vercel.
- Gunakan constraint/FK komposit atau mekanisme ekuivalen agar hubungan antar-cabang tidak terjadi, index branch+date/lookup, query parameterized. RLS/privilege defense-in-depth untuk Supabase; preserve hardening anon/authenticated existing. Jika `DATABASE_URL` menggunakan role pemilik/BYPASSRLS, RLS bukan satu-satunya proteksi; uji akses langsung dan backend secara terpisah. Jangan membuka policy anon untuk mempermudah frontend.
- Semua audit log berisi actor, role, branch/resource, action, timestamp, old/new teredaksi, target distribusi/request key; SUPERADMIN global dan Admin lokal saja. Jangan log password/PIN/token, full QR payload sensitif atau GPS di luar kebutuhan. Backup/restore dan versioning policy, session invalidation, cache partitioning, CSRF protection sesuai session cookie, rate-limit login/recovery, autentikasi kuat SUPERADMIN.
- Header menampilkan cabang aktif di tiap layar; menu mengacu permission. Semua Cabang tidak tampil untuk role lokal. Saat switch, batalkan request/abaikan response stale, kosongkan filter/basket/lookup/cache yang tidak valid, jangan tampilkan data lama sesaat. UI desktop/mobile/PWA responsif: tidak horizontal scroll, filter date range existing tetap konsisten, service worker tidak menyimpan data privat lintas user/cabang.
- Target operasional: uji beban dengan volume realistis beberapa cabang, query plan, pooler Supabase dan lifecycle Vercel. Jangan melakukan refactor adapter synchronous secara bersamaan tanpa kebutuhan terukur; evaluasi async native pg sebagai P1/P2 bila bottleneck. Jangan klaim SLA tanpa baseline.

## 4. Rancangan data (konseptual, bukan SQL siap eksekusi)

- Global: `branches`, `users` (identity, hash), `roles`, `permissions`, `role_permissions`, `user_branches`, global settings yang diizinkan, `configuration_templates`, `configuration_deployments`, `configuration_deployment_targets`, Owner ledger/profit batches/HQ. Permission STAFF lokal bila diperlukan dipisah dari role global.
- Branch-owned: `settings` → `branch_settings`, `menu`, `addons`, `menu_addons`, `recipes`, `recipe_items`, `inventory_items`, `stock_movements`, `restock_events`, `restock_event_items`, `transactions`, `transaction_items`, `transaction_item_addons`, `schedules`, `attendance`, `employee_location_events/status/push_subscriptions`, `utilities`, `utilities_edit_history`, `audit_log`; relasi child mendapat branch yang sama lewat parent dengan constraint yang dapat diverifikasi.
- Payroll: `employees` dengan assignment history, `payroll`, `payroll_snapshots`, `payroll_cancellations`, `payroll_cash_reconciliations`, `payroll_utility_settlements`, `payroll_legacy_utility_credits`, `payroll_manual_adjustments`; versi kebijakan dan allocation per branch/employee/period untuk kasus lintas cabang. Explicit HQ scope pada ledger perusahaan; tidak menggunakan NULL sebagai wildcard.
- Tambahan yang diusulkan: `branch_payment_accounts` + version, `branch_receipt_templates`, `branch_transaction_counters`, `employee_branch_assignments`, `payroll_branch_allocations`, `transaction_cost_snapshots`, `configuration_history`; P1 `stock_transfers/items`, `cashier_shifts`, `cash_closings`, `branch_targets`. Nama final mengikuti schema aktual; lakukan review migration dan constraint existing seperti uniqueness addon, employee/date, trx_no, request keys, foreign keys dan indeks. Preserve ID historis.
- Branch context wajib eksplisit pada service/repository, misalnya `getBranchSetting(branchId,key)`, `requireBranchAccess`, `requireResourceBranchAccess`, `requireSuperadmin`, `applyConfiguration({actorId,targetBranchIds,selectedFields,revision,requestKey})`. Nama interface ilustratif, bukan API terimplementasi.

## 5. R14 — Migration, Regression & Deployment (P0)

1. Backup production dan uji restore ke staging; baseline per periode untuk jumlah transaksi/PAID/revenue/merchant net, HPP, stock balances/movement, Restock, Utilities DEBIT/KREDIT, employee/attendance, payroll PAID/snapshot, settlement, Owner ledger/batches dan QRIS pending. Jangan jalankan seed demo atau inject historical yang sudah berhasil.
2. Buat migration additive/versioned/idempotent (schema + bootstrap + seed/catalog sync + diagnostic scripts diperiksa), master cabang utama dan SUPERADMIN bootstrap aman. Migrasi awal dijalankan saat write pause/controlled cutover atau dual-write teruji. Jangan hapus/drop struktur lama sebelum verifikasi dan rollback window.
3. Backfill record historis ke Cabang Utama hanya setelah konfirmasi bahwa record memang miliknya. HQ/company cost/funding diklasifikasi eksplisit; kasus ambigu quarantine/report untuk keputusan Owner, bukan ditebak. Preserve semua ID, timestamps, transaksi historis, nomor transaksi, employee/user/password hash, payroll PAID dan snapshot; pindahkan saldo inventory tanpa replay transaksi/mutasi ganda. Konfigurasi existing → Cabang Utama, secret disimpan aman, QRIS pending tetap bisa diverifikasi dengan akun asal.
4. Tambahkan branch constraints/FK/index setelah backfill dan seluruh jalur kompatibel. Lakukan audit missing/ambiguous branch, cross-branch orphan, duplicate, saldo, status dan ledger. SQL import/migration/diagnostics lama tidak boleh dijalankan untuk cross-branch scope tanpa adaptasi dan approval; nonaktifkan jalur legacy berbahaya, sediakan template baru.
5. Jalankan seluruh regresi `npm test`, `test:qris`, `test:vercel`, dan `test:payslip-design` dengan dependensi yang sesuai; lengkapi multi-branch integration + API negative tests + real PostgreSQL concurrency/staging + uji provider yang diizinkan. Test mock saja tidak cukup. UAT merujuk dokumen pasangan.
6. Release bertahap di staging, pilot Cabang Utama, pilot cabang kedua, baru aktifkan cabang berikutnya setelah semua P0 PASS. Rekonsiliasi before/after, uji login/permission, QRIS, pencatatan, laporan, rollback. Script rollback tidak boleh menghilangkan data baru; jika write sudah terjadi di multi-cabang, pause write dan restore/reconcile dari backup dengan prosedur forward fix/rollback teruji, bukan downgrade schema buta.
7. Dokumentasikan config environment, migration runbook, recovery access, SOP admin, daftar file berubah di README (tidak membuat changelog terpisah), monitoring error dan bukti UAT. No deployment otomatis dari dokumen ini.

## 6. Roadmap & ruang lingkup yang perlu keputusan Owner

| Fase | Scope | Gate |
|---|---|---|
| F1 — Foundation | R01–R04, R13, R14 landasan | Scope auth/query, konfigurasi dan migrasi staging lulus |
| F2 — Operations | R05–R09 | POS/QRIS/inventory/absensi/receipt cabang independen lulus |
| F3 — Finance & release | R10–R11 + regression R14 | Konsolidasi/ledger/legacy valid; semua P0 lulus sebelum cabang kedua go-live |
| F4 — P1/P2 | R12, transfer stok, waste, target/BEP, advanced BI; P2 forecast, supplier, loyalty, central kitchen, franchise jika diperlukan | UAT tambahan sebelum fitur terkait diaktifkan |

Keputusan yang masih perlu dikonfirmasi sebelum implementasi:

- Nama/kode/alamat dan timezone cabang nyata, daftar Admin/Staff/employee assignment, serta prosedur bootstrap credential SUPERADMIN.
- Merchant/provider & rekening settlement nyata, kemampuan rotasi/reconcile dan akses sandbox; versi receipt yang diinginkan (kertas/layout, reprint).
- Apakah pegawai lintas cabang diizinkan sejak awal atau hanya mutasi penugasan; jika ya, pembagian biaya/visibility payroll dan approval oleh SUPERADMIN wajib ditetapkan. Jangan mengaktifkan workflow yang belum lulus UAT.
- Policy biaya historis HQ vs Cabang Utama, funding Owner, baseline HPP legacy, serta target perf/volume. Data prod perlu diperiksa langsung, bukan berdasarkan contoh nominal di diskusi.
- P1 seperti transfer stok, cash closing, dashboard ranking/target dan BEP direkomendasikan; keputusan jadwal pengembangannya terpisah dari persyaratan isolasi P0.

Semua contoh nama, kode, tarif dan tampilan pada diskusi adalah ilustrasi. Nilai konfigurasi actual existing harus dimigrasikan apa adanya setelah audit, tidak diganti oleh angka contoh.
