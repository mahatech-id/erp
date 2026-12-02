# MAHADIMSUM POS V2 — Acceptance Criteria & UAT

**Baseline:** 15 November 2026; updated 2 Desember 2026. **Status seluruh test case: NOT RUN end-to-end** (sebagian source V2 sudah diimplementasikan sebagai Alpha 2, namun acceptance criteria belum diverifikasi di staging PostgreSQL/Vercel).  
**Requirements:** [MAHADIMSUM POS V2 Requirements](MAHADIMSUM_POS_V2_REQUIREMENTS.md).

## 1. Aturan kelulusan

- Semua AC P0 harus PASS di staging dengan schema migrasi aktual, API, UI desktop/mobile/PWA dan database PostgreSQL; kasus QRIS wajib dibuktikan pada lingkungan/provider yang diizinkan. Tidak ada blocker critical/high pada cross-branch access, keuangan, QRIS, stock, migration atau data corruption.
- P1/P2 tidak diklaim tersedia sebelum test case terkait PASS; jadwal terpisah dan feature flag bila perlu. Kebutuhan isolasi berlaku untuk semua fitur yang diaktifkan, termasuk P1/P2.
- Eksekusi dengan akun terpisah, minimal dua branch aktif dan satu branch nonaktif, data positif dan negatif, serta verifikasi database sebelum/sesudah. Tidak memakai data produksi sensitif sebagai fixture; tidak mengirim pembayaran nyata tanpa otorisasi.
- `PASS` hanya jika expected result, API/auth dan perubahan data sesuai. `FAIL`, `BLOCKED`, `NOT RUN` bukan PASS. Catat evidence screenshot/API status + query read-only, environment, build/commit, tester, waktu dan defect ID. Redact token/PIN/password/koordinat pribadi. Retest sesudah perbaikan.

## 2. Fixture UAT (ilustrasi, bukan konfigurasi production)

| Fixture | Cabang A / Utama | Cabang B | Cabang C (nonaktif) |
|---|---|---|---|
| Kode | MHD-001 | MHD-002 | MHD-003 |
| ADMIN | `admin` (existing saat migrasi) | `admin_b` | `admin_c` |
| STAFF | Staff A | Staff B | Staff C |
| Dimsum awal | 300 pcs | 200 pcs | 0 pcs |
| Harga 6pcs | Rp22.000 | Rp25.000 | Belum aktif |
| Batas Clock In | 13:30 | 10:30 | Belum aktif |
| Radius absensi/keluar | 100/1000 m | 50/500 m | Belum aktif |
| Target bonus / nominal | 150 pcs / Rp25.000 | 200 pcs / Rp35.000 | Belum aktif |
| Merchant | Merchant A (dummy) | Merchant B (dummy) | Tidak dikonfigurasi |
| Receipt | Template A / identitas A | Template B / identitas B | Template C |

Akun `superadmin` memiliki SUPERADMIN. Dalam setiap kasus baru reset fixture atau siapkan data khusus sehingga test tidak saling bergantung. Siapkan transaksi, menu/add-on/BOM, employee, attendance, payroll PAID, Utility, restock, GPS status/event, push subscription dan audit log di A/B dengan ID yang diketahui tester; sertakan record HQ, QRIS pending dan transaksi legacy. Untuk uji credential provider gunakan sandbox/mock terisolasi plus validasi E2E yang diotorisasi.

## 3. Test cases P0 — Foundation & authorization

| ID / Req | Skenario dan langkah | Expected result |
|---|---|---|
| AC-001 / R01,R02 | Bootstrap SUPERADMIN melalui prosedur aman; login `superadmin` | Role SUPERADMIN valid, password hash, tidak ada plaintext/default credential atau eskalasi lewat username; tampil pilihan cabang |
| AC-002 / R02 | Superadmin login, pilih Semua Cabang | Dashboard konsolidasi mencakup semua cabang yang relevan; cabang nonaktif historis tersedia bila diperlukan; user tidak dipaksa menjadi ADMIN cabang |
| AC-003 / R02,R11 | Superadmin pilih A; switch B tanpa logout; kembali All | Header, menu, query, kartu, grafik, detail dan cache berpindah scope; hasil hanya target atau agregat yang dipilih |
| AC-004 / R02,R14 | Login akun `admin` hasil migrasi dengan password existing | ID/hash/histori tetap; masuk A tanpa picker bila hanya satu assignment; B tidak muncul |
| AC-005 / R01,R02 | SUPERADMIN buat B dan ADMIN B; Admin B login | Akun terpisah dengan role ADMIN; B saja; tidak perlu deployment; tidak mendapat akses A/HQ |
| AC-006 / R02 | ADMIN A mencoba create ADMIN B, SUPERADMIN, mengubah role global, assignment sendiri atau payload role/branch tersembunyi | Semua aksi terlarang ditolak server, tidak ada record/permission berubah; ADMIN A boleh kelola STAFF A sesuai izin |
| AC-007 / R02,R13 | ADMIN A dan STAFF A mencoba `branch_id=B`, `all`, NULL, header palsu, ID A vs B, query nested dan route Superadmin langsung | 403/404 atau validasi 400 sesuai kontrak; tidak bocor data/metadata, tidak ada perubahan pada kedua cabang; unauthenticated 401 |
| AC-008 / R02,R13 | Ambil ID transaksi B, inventory/menu/add-on/recipe B, employee/user B, attendance B, utility B, payroll B, audit B; panggil read/update/delete/export/PDF/approve/void dari A | Akses ditolak untuk seluruh resource; tidak cukup sekadar filter list; query DB menegaskan B utuh |
| AC-009 / R02,R13 | SUPERADMIN revoke assignment/disable akun atau cabang saat sesi Admin masih aktif | Request berikutnya tidak lagi memperoleh akses; cache/push/subscription kehilangan izin; tidak perlu tunggu logout |
| AC-010 / R02 | Superadmin mode All lakukan checkout/manual/restock/settings tanpa target | Sistem meminta cabang eksplisit; tidak default ke A, tidak membuat transaksi atau mutasi global |
| AC-011 / R02,R13 | Dua sesi/tabs memakai A dan B, request paralel dan delayed response saat switch | Tidak tertukar branch context, UI mengabaikan response lama; proses yang telah sah tetap cabang asal; cart/form stale tidak dikirim ke cabang baru |
| AC-012 / R01 | Buat cabang baru dari clone A dengan menu/BOM/add-on/receipt/setting terpilih | Relasi lokal valid, ID baru, saldo awal nol; tidak ada akun, histori, secret, merchant, alamat/GPS tersalin; edit clone tidak berdampak A |
| AC-013 / R01 | Nonaktifkan B yang memiliki histori dan uji login/operasi baru/akses histori; siapkan pending invoice/shift | Operasi baru diblokir; histori SUPERADMIN tetap ada; penyelesaian pending/shift dilakukan sesuai SOP tanpa memindah branch atau hilang data |

## 4. Test cases P0 — Independent configuration & distribution

| ID / Req | Skenario dan langkah | Expected result |
|---|---|---|
| AC-014 / R03 | Ubah batas Clock In, jam operasional, bonus, overtime, payroll policy, radius dan notifikasi di A; baca A/B | A memakai nilai baru, B byte/semantic-equivalent dengan baseline; reload/restart/cold start tidak mengubah scope |
| AC-015 / R03 | Ubah setiap key existing dari inventaris setting, termasuk `QRIS_*`, takaran saus dan konfigurasi recipe yang diturunkan | Semua key operasional branch-owned; B dan derived BOM B tidak berubah; key unknown/global tidak dapat ditulis Admin; daftar inventaris aktual lengkap dilampirkan |
| AC-016 / R03,R08 | Admin B ubah menu, add-on, price, recipe, min/target stock, kode bahan, izin stok negatif dan master pegawai; buat addon bernama sama di A dan B | Scope B saja; kedua nama valid; FK tidak terhubung silang; relasi sumber A tidak berubah |
| AC-017 / R03 | B belum memiliki GPS/QRIS; coba Clock In atau generate QR, lalu set config invalid dan submit blank secret | Fitur terkait gagal aman; tidak mengambil config A; nilai invalid ditolak, blank secret tidak wipe; setting valid tidak bocor |
| AC-018 / R03,R04 | Ubah radius absensi ≥ keluar, radius keluar ≤ absensi/di luar 30–2000, retensi di luar 7–365, koordinat invalid/placeholder enable monitoring | Ditolak; config dan derived state tetap; distribusi menilai state akhir tiap target |
| AC-019 / R04,R05 | Superadmin edit footer receipt dari A, pilih cabang aktif saja, preview lalu confirm | Preview tidak menulis; A saja berubah; B/C tidak berubah; audit actor/target/patch tercatat |
| AC-020 / R04,R05 | Superadmin pilih A dan B; distribusikan layout/footer/logo saja | Dua cabang mendapat nilai yang dipilih, identitas/alamat/merchant lokal tetap; C tidak berubah; jumlah target benar |
| AC-021 / R04 | Superadmin mode Semua Cabang pilih distribusi All; uji C nonaktif dan tambah D setelah confirm | Target aktif dieksplisitkan (default desain A/B; C hanya bila dipilih eksplisit); D tidak ikut otomatis; UI menampilkan daftar target sebelum confirm |
| AC-022 / R04 | Admin B mengedit footer setelah distribusi; ubah template pusat tanpa publish | A/C dan template pusat tidak terpengaruh oleh edit B; edit template pusat tidak mengubah cabang sampai publish lagi |
| AC-023 / R04,R13 | Admin A memanggil API distribution/compare/rollback/template milik SUPERADMIN secara langsung | Ditolak; tidak mengetahui daftar/nilai config cabang B |
| AC-024 / R04,R07 | Coba masukkan GPS/alamat, password/PIN, merchant, settlement, saldo stock ke bulk patch generik | Ditolak/di-exclude secara eksplisit sebelum confirm; tidak ada kebocoran secret; perubahan individual tetap dimungkinkan oleh pihak berwenang |
| AC-025 / R04 | Distribusikan recipe dengan bahan target B tidak valid atau radius target invalid; paksa error pada target kedua | Seluruh transaksi distribusi atomic rollback; A/B tetap baseline; status gagal jelas, error redacted, tidak ada silent partial success |
| AC-026 / R04,R13 | Preview, lakukan concurrent local edit, confirm preview lama; retry request key sama | Stale preview ditolak; tidak menimpa perubahan baru; retry idempotent, tidak membuat duplikasi audit penerapan |
| AC-027 / R04 | Rollback distribusi sukses ke A saja; B sudah diedit sesudahnya; coba rollback B | A kembali nilai sebelumnya dengan revision audit baru; B konflik dan tidak ditimpa tanpa resolusi eksplisit; histori transaksi/PAID tidak berubah |
| AC-028 / R05 | Cetak/preview struk A/B, ubah footer A, reprint transaksi historis dari scope yang berbeda | Identitas dan rincian item/add-on/nominal/status berasal dari transaksi asal; B tidak berubah; reprint mengikuti policy versi yang telah disetujui; PDF payslip tidak terpengaruh |

## 5. Test cases P0 — POS, inventory, QRIS & imports

| ID / Req | Skenario dan langkah | Expected result |
|---|---|---|
| AC-029 / R06,R08 | Checkout CASH 1 porsi Dimsum 6pcs di A (stok A 300/B 200); ulang test manual 1 porsi B | Setelah checkout A=294/B=200; setelah manual B=194/A=294; transaksi, item dan movement terikat cabang asal, masing-masing sekali |
| AC-030 / R06,R08 | Bulk upload dan SQL import historis A masing-masing transaksi 6pcs plus add-on | Stok A/B tidak berubah; paid_amount/net receipt dan historical add-on price tercatat sesuai sumber; branch/date/type valid |
| AC-031 / R06,R08 | Void transaksi POS A, void transaksi bulk A dan cancel QRIS pending A | POS reversal A +6 pcs (karena pernah berkurang); bulk/pending tidak membuat stock increment; B tetap; retry tidak membuat reversal ganda |
| AC-032 / R06,R08 | Checkout dengan menu A tetapi add-on/recipe/inventory item B; import spreadsheet yang menyisipkan cabang B | Ditolak/row rejected sesuai atomicity kontrak, tidak ada relasi silang, stock dan biaya tetap; tidak membocorkan katalog B |
| AC-033 / R06,R13 | Checkout paralel beberapa user/cabang pada tanggal sama; retry idempotency key, lalu backdated manual | Nomor unik, tanggal nomor sesuai tanggal transaksi; tidak ada lost update/double trx; idempotency scope tidak mengaitkan pembayaran ke cabang salah; histori nomor existing utuh |
| AC-034 / R06,R08 | Transaksi add-on Mozzarella 4/6pcs, Chili Oil, Saus Pedas, Nori; ubah unit price/recipe A sesudah transaksi PAID | Scale mode existing benar (FIXED 15g, PER_PCS sesuai BOM); stock dan HPP hanya A; snapshot biaya final tidak berubah ketika harga modal/recipe baru disimpan |
| AC-035 / R06,R08 | Stok terbatas, dua checkout paralel di A; uji izin stok negatif | Atomic movement, tidak lost update dan tidak negatif tanpa izin; B tetap; jika diizinkan negatif, audit konsisten |
| AC-036 / R08,R10 | Restock A dengan link Utilities/funding; retry request key, filter laporan B | Saldo dan event A bertambah sekali; expense tidak didobel; B tidak melihat event, item, harga modal maupun saldo A |
| AC-037 / R07 | A/B generate invoice QRIS nominal sama menggunakan merchant berbeda | PENDING di branch asal, ref/account berbeda, token/cache tidak tertukar; tidak mengurangi stok sebelum PAID; A tidak bisa status/cancel invoice B |
| AC-038 / R07 | Provider konfirmasi hanya invoice A; replay reconciliation/callback/poll bersamaan | A PAID tepat sekali dan mutasi stock A sekali; B tetap PENDING; mismatch merchant/ref/amount ditolak; callback tidak dapat dipalsukan |
| AC-039 / R07 | Ganti merchant/account A ketika invoice A masih pending, switch cabang UI ke B, jalankan sync | Invoice lama menggunakan merchant version/referensi asal; invoice baru mengikuti config baru; B tidak diakses; error rotasi terkontrol bila provider tidak mendukung |
| AC-040 / R07 | Cancel A pending; resume beberapa invoice; expiry/race paid vs cancel, restart instance | Status mengikuti bukti provider dan state machine existing; tidak double payment/deduction; invoice dapat dipulihkan branch asal; tidak silent auto-paid |
| AC-041 / R07,R13 | GET config, export, audit/log error, template clone, network response, cache antar request A/B | Password/PIN/token tidak keluar plaintext; auth/merchant B tidak bisa diambil A; app settlement label sesuai verifikasi provider bukan klaim transfer bank |
| AC-042 / R06,R09 | Catat transaksi susulan tanggal historis setelah closing A (termasuk dua transaksi valid terpisah seperti kasus 21 Okt legacy); hitung rekonsiliasi | Masing-masing terhitung sekali pada tanggal/shift/cabang benar, audit tanggal input vs transaksi; B tidak ikut dan saldo tidak replay |

## 6. Test cases P0 — Attendance, GPS, payroll, Utilities & finance

| ID / Req | Skenario dan langkah | Expected result |
|---|---|---|
| AC-043 / R02,R09 | Staff A login tanpa GPS/izin ditolak, ulangi tanpa reload lalu beri lokasi valid | Tidak ada sesi operasional sebelum proof valid; dialog retry existing; setelah login hanya A; tidak dapat link diri pada employee B |
| AC-044 / R09 | GPS di dalam radius A tetapi di luar radius B, coba Clock In A/B dengan konfigurasi berbeda | Hasil mengikuti cabang penugasan, bukan radius global; B tidak dapat dimasuki akun A; validasi geofence target benar |
| AC-045 / R09 | Clock In jumlah bahan semua 0 lalu sebagian valid; Clock Out semua 0 | Semua 0 pada IN ditolak, sebagian valid diterima; OUT semua 0 diizinkan; shift dan bahan A saja |
| AC-046 / R09,R10 | Check-in jam sama di A/B dengan batas jam berbeda; hitung late/credited/OT/bonus; ubah policy setelah PAID | Masing-masing memakai policy cabang efektif; payroll final tidak diregenerate; koreksi resmi hanya record yang diizinkan dan audit |
| AC-047 / R09 | Rekonsiliasi bahan A: IN 200, konsumsi sistem 115, fisik OUT 75; tambahkan transaksi B | Sisa sistem A 85, selisih fisik−sistem −10, transaksi B tidak masuk; filter tanggal/pegawai/cabang akurat; koreksi attendance recompute A saja |
| AC-048 / R09,R13 | Staff A melewati radius keluar, kembali dalam radius absensi; B juga membuat event; cleanup retensi per cabang | EXIT/RETURN paired sesuai policy dan shift; event/status/duration terpisah; push hanya Admin terkait/SUPERADMIN; retensi A tidak menghapus B lebih awal |
| AC-049 / R02,R09 | Staff aktif shift A mencoba switch B; SUPERADMIN mutasi pegawai ke B setelah shift selesai | Switch aktif ditolak; assignment baru efektif pada tanggal yang benar; histori A tidak berpindah dan ADMIN B tidak melihat A; jika multi-branch belum diaktifkan, operasi lintas cabang ditolak |
| AC-050 / R10 | Payroll contoh 8 jam aktual dengan 30 menit late, threshold A 480 menit, allowance berdasarkan hadir; uji OT minimum/rounding | Credited 450 menit, gapok proporsional sesuai formula, tidak OT; allowance hadir tetap sesuai policy; seluruh tarif berasal dari cabang/employee efektif |
| AC-051 / R10 | Minggu Senin–Minggu melintasi akhir bulan; DEBIT tunjangan, KREDIT/refund linked, offset non-kas dan carry Kasbon | Minggu dibebankan ke periode pembayaran benar; gapok tetap periode absensi; pembayaran/offset/utang tidak dihitung dua kali; tidak ada synthetic cash credit; breakdown payslip sesuai snapshot |
| AC-052 / R10 | Compute/save/approve/Mark Paid payroll A, edit Utilities terkait, cancel dan reconcile sesuai existing | Ledger, actual bank disbursement, settlement/reversal dan snapshot konsisten; audit tercatat; B tidak terpengaruh; PAID tidak dihitung ulang karena perubahan config |
| AC-053 / R10 | Jika workflow employee multi-branch diaktifkan: pegawai bekerja A dan B pada tanggal berbeda, kasbon di A | Satu payroll final periode dan satu settlement; alokasi biaya tepat sesuai assignment/tarif; SUPERADMIN saja melihat total lintas cabang; Admin A/B hanya alokasi sendiri; jika fitur belum aktif, fail closed |
| AC-054 / R10,R13 | Admin A akses list payroll, PDF inline/download, Excel, utility detail/history, related debit B dengan ID langsung; Staff A minta slip orang lain | Ditolak tanpa data bocor; Staff hanya payslip sendiri APPROVED/PAID sesuai aturan; snapshot PDF existing tampil benar |
| AC-055 / R10,R11 | Buat Utilities DEBIT/KREDIT A/B/HQ, filter tanggal/kategori/tipe/pegawai; edit/cancel transaksi A | Total mengikuti filter dan tanda existing; A hanya miliknya; B/HQ tidak berubah; relasi silang yang tidak berwenang ditolak |
| AC-056 / R10,R13 | Login ADMIN A buka route Owner Summary, Profit Sharing, entries, obligations, bulk preview/approval dan payout; superadmin kelola data perusahaan | Admin A ditolak; SUPERADMIN berwenang; funding lokal tidak membuka ledger global; payout tidak menduplikasi biaya/utilities |
| AC-057 / R10,R14 | Bandingkan snapshot PAID, saldo Kasbon/Mines, cash reconciliation, adjustment late carry dan Owner ledger sebelum/sesudah migration | Semua angka/status/ID sama kecuali perubahan atribusi cabang/HQ yang disetujui; tidak ada injection atau pembayaran historis berulang |

## 7. Test cases P0 — Dashboard, API, security & release

| ID / Req | Skenario dan langkah | Expected result |
|---|---|---|
| AC-058 / R11 | Siapkan revenue A Rp1.250.000, B Rp980.000 pada periode sama, status PAID; masukkan PENDING/VOID dan HQ terpisah | Admin A melihat Rp1.250.000 sesuai definisi revenue fixture; B Rp980.000; SUPERADMIN All Rp2.230.000 untuk komponen revenue yang sejenis; status lain tidak keliru masuk; HQ tampil terpisah |
| AC-059 / R11 | Report produk, add-on, kasir, HPP, net/gross, expense, inventory, attendance, payroll cash, stock reconciliation, audit; filter rentang dan cabang | Detail/chart/kartu/footer/pagination/export memakai scope dan periode identik; tidak ada join lintas cabang; fallback error juga scoped; rata-rata/margin dihitung dari total yang benar |
| AC-060 / R11,R13 | Export Excel/PDF/template A, B dan All oleh user lokal dan SUPERADMIN; ganti filter saat download | Admin tidak bisa export All/B; SUPERADMIN All memiliki identitas cabang; file hanya berisi scope request asal, bukan scope UI berikutnya; secret tidak ada di export |
| AC-061 / R13 | Coba foreign key silang dan query direct anon/authenticated Supabase, backend dengan ID palsu, CSRF request dan permission escalation | Constraint/authorization menolak, RLS/privileges existing tidak melemah; backend role privilese tinggi tetap scoped; tidak ada kebocoran error berisi detail sensitif |
| AC-062 / R13 | Jalankan job sync/cleanup bersamaan lintas worker/instance, test cache/session key dan audit | Tidak ada global active branch/process state; setiap job scope record asal; audit actor/branch jelas; setiap secret teredaksi |
| AC-063 / R13 | Buka UI desktop, mobile kecil, PWA; switch A/B dengan filter aktif dan logout-login sebagai user lain saat offline/online | Navigasi sesuai role, tidak horizontal scroll, filter date range tetap berfungsi; tidak tampil cache/data lama lintas user/cabang, tidak bocor melalui service worker |
| AC-064 / R14 | Restore backup staging; run migration dua kali; cek schema/constraints/records | Idempotent, tidak duplicate; akun/histori/nomor transaksi/ID utuh; tidak ada operasi harian bergantung pada global settings lama |
| AC-065 / R14 | Backfill legacy dengan record ambiguous/HQ/pending QRIS; audit orphan, null branch dan foreign key | Ambiguous dilaporkan, tidak ditebak; branch scope wajib sebelum go-live; saldo/pendapatan/biaya/payroll PAID tidak berubah; pending invoice tetap resolve akun asal |
| AC-066 / R14 | Uji SQL import historical dan bootstrap/seed/catalog sync di staging branch-aware; simulasi diagnostics legacy tanpa target | Tidak menyalin demo data/setting ke cabang aktif; script legacy berbahaya diblokir; import scoped dan stok tidak berkurang; RLS dan index tetap benar |
| AC-067 / R14 | Jalankan `npm test`, `npm run test:qris`, `npm run test:vercel`, `npm run test:payslip-design` dengan dependency sesuai, tambah integration/negative suite | Seluruh regresi existing dan multi-branch suite PASS; real PDFKit render diperiksa; catat hasil, tidak sekadar syntax check/mock |
| AC-068 / R13,R14 | Uji beban checkout, dashboard, QRIS dan job dengan beberapa cabang serentak; inspect query plans | Target performa yang telah disepakati tercapai, tidak ada pooler exhaustion, deadlock tak tertangani, race atau leakage; hasil baseline terukur |
| AC-069 / R14 | Simulasikan failure saat cutover dan rollback, termasuk setelah beberapa transaksi multi-cabang tercatat | Recovery procedure teruji tanpa hilang data baru/ledger; pause writes, restore atau forward-fix dengan reconciliation; Owner menyetujui hasil sebelum pembukaan kembali |

## 8. Test cases P1 — Penguatan opsional sebelum fitur diaktifkan

| ID / Req | Skenario | Expected result |
|---|---|---|
| AC-070 / R08 | Transfer 50 pcs A→B melalui request/approval/dispatch/receive | Source −50 saat dispatch, in transit 50, target +50 saat receive; total aset perusahaan tetap; tidak dianggap revenue/restock baru; audit lengkap |
| AC-071 / R08,R13 | Transfer kurang penerimaan, cancel/retry dan akses sender/receiver yang dipilih | Selisih perlu resolusi terotorisasi; tidak double post; Admin hanya data minimum workflow yang disetujui, tidak dapat browse cabang lain |
| AC-072 / R08 | Waste/expired/internal consumption/adjustment 5 pcs B | Mutasi B saja, reason/user tercatat; report stock/loss benar dan audit; A tetap |
| AC-073 / R12 | Opening cash Rp100.000 + CASH Rp650.000 − pengeluaran Rp50.000 − setoran Rp500.000; QRIS Rp330.000; fisik Rp195.000 | Expected cash Rp200.000; selisih −Rp5.000; QRIS tidak ditambah ke cash; selisih tidak otomatis menjadi Mines |
| AC-074 / R12 | Transaksi susulan/void/refund setelah closing; lakukan adjustment dan approval | Closing lama immutable, adjustment terlink dan diaudit; tidak ada akses lintas cabang; report akhir konsisten |
| AC-075 / R11 | Target penjualan, ranking/AOV, P&L/BEP cabang dan HQ | Perhitungan sesuai formula biaya yang disetujui; tidak menjumlah rasio, tidak menduplikasi payroll/restock/Utilities; no cross-branch untuk Admin |
| AC-076 / R07 | Integrasi API resmi/webhook jika tersedia; invalid signature/ref dan duplicate delivery | Signature/merchant/ref tervalidasi, replay aman, per cabang; tidak membuat PAID dari request palsu; provider resmi diuji |

## 9. Traceability & sign-off

| Requirement | Acceptance criteria utama |
|---|---|
| R01 Branch Management | AC-001, 005, 012–013 |
| R02 Identity & RBAC | AC-001–011, 043, 049, 054, 061 |
| R03 Configuration | AC-014–018, 022, 046 |
| R04 Distribution | AC-018–027 |
| R05 Receipt | AC-019–020, 028 |
| R06 POS/Import | AC-029–035, 042 |
| R07 QRIS | AC-017, 024, 037–041, 065, 076 |
| R08 Inventory | AC-012, 016, 029–036, 070–072 |
| R09 Attendance/Location | AC-042–049 |
| R10 Payroll/Utilities/Owner | AC-036, 046, 050–057 |
| R11 Reporting | AC-003, 055, 058–060, 075 |
| R12 Cash Closing | AC-073–074 (P1) |
| R13 Security/UI | AC-007–011, 023–027, 033, 041, 048, 054, 056, 060–063, 068, 071 |
| R14 Migration/readiness | AC-004, 057, 064–069 |

Template pelaporan eksekusi (diisi saat implementasi; bukan bukti lulus):

| Test ID | Build / Env | Hasil | Evidence / Defect | Tester / waktu |
|---|---|---|---|---|
| AC-___ | Staging / commit ___ | NOT RUN | — | — |

Release gate:

- [ ] Semua 69 AC P0 PASS (termasuk verifikasi fail-closed untuk fitur penugasan lintas cabang yang belum diaktifkan; uji positif jika diaktifkan).
- [ ] Tidak ada cross-branch data/config leakage atau write authorization bypass.
- [ ] Seluruh setting dan derived effect sudah diinventarisasi dan scope tervalidasi.
- [ ] Migrasi, rollback, baseline saldo dan histori PAID diverifikasi.
- [ ] QRIS merchant tiap cabang diverifikasi; konfigurasi sensitif terlindungi.
- [ ] SUPERADMIN login, switcher, distribution, preview, audit, rollback dan konsolidasi lulus.
- [ ] Existing regression suite, migration staging, UI/mobile, real PostgreSQL dan UAT Owner selesai.
- [ ] Fitur P1 yang diaktifkan lulus AC terkait; fitur yang belum siap dinonaktifkan/ditandai belum tersedia.
- [ ] Owner/SUPERADMIN menyetujui evidence, SOP operasional dan release.

**Sign-off:** Owner/SUPERADMIN ___; Developer ___; QA/UAT ___; tanggal ___; build/commit ___; status **NOT APPROVED (belum implementasi)**.
