-- MAHADIMSUM: AUDIT KREDIT TUNJANGAN LINKED / NON-KAS (READ ONLY)
-- Tidak INSERT/UPDATE/DELETE. Jalankan sebelum redeploy dan periksa hasil.
-- Kolom kategori payroll asal penting: contoh DEBIT berlabel Tunjangan
-- dengan deskripsi Mines TIDAK otomatis direklasifikasi jika ambigu.
BEGIN TRANSACTION READ ONLY;
WITH candidates AS (
 SELECT c.id AS kredit_id, c.date AS kredit_tanggal, e.name AS pegawai,
   c.amount, c.category AS kredit_kategori, c.payroll_kind AS kredit_payroll_kind,
   c.description AS kredit_deskripsi, c.related_utility_id,
   d.id AS debit_id, d.date AS debit_tanggal, d.employee_id AS debit_employee_id,
   d.category AS debit_kategori, d.payroll_kind AS debit_payroll_kind,
   d.description AS debit_deskripsi, d.amount AS debit_nominal,
   (CASE WHEN d.payroll_id IS NOT NULL THEN 'NON_PAYROLL'
    WHEN COALESCE(d.payroll_kind,'AUTO') <> 'AUTO' THEN d.payroll_kind
    WHEN LOWER(COALESCE(d.category,'') || ' ' || COALESCE(d.description,'')) ~ '(^|[^a-z0-9_])payroll([^a-z0-9_]|$)|pembayaran gaji|transfer gaji' THEN 'NON_PAYROLL'
    WHEN LOWER(COALESCE(d.category,'') || ' ' || COALESCE(d.description,'')) ~ 'kasbon|pinjam|cicilan|advance' THEN 'KASBON'
    WHEN LOWER(COALESCE(d.category,'') || ' ' || COALESCE(d.description,'')) ~ 'mines|selisih penjualan|kekurangan penjualan' THEN 'MINES'
    WHEN LOWER(COALESCE(d.category,'') || ' ' || COALESCE(d.description,'')) ~ 'uang makan|uang transport|um[[:space:]]*(&|dan|[+]|/|-)[[:space:]]*transport|tunjangan makan|tunjangan transport' THEN 'TUNJANGAN'
    ELSE 'LAINNYA' END) AS jenis_asal,
   (c.type='KREDIT' AND c.payroll_id IS NULL AND c.employee_id IS NOT NULL
    AND (COALESCE(c.payroll_kind,'AUTO')='TUNJANGAN' OR (COALESCE(c.payroll_kind,'AUTO') <> 'NON_PAYROLL' AND LOWER(TRIM(COALESCE(c.category,''))) ~ '^tunjangan([[:space:]]|$)'))
    AND EXISTS (SELECT 1 FROM public.utilities allowance_source WHERE allowance_source.id=c.related_utility_id
      AND allowance_source.type='DEBIT' AND allowance_source.payroll_id IS NULL
      AND allowance_source.employee_id=c.employee_id AND allowance_source.date<=c.date
      AND ((CASE WHEN allowance_source.payroll_id IS NOT NULL THEN 'NON_PAYROLL'
    WHEN COALESCE(allowance_source.payroll_kind,'AUTO') <> 'AUTO' THEN allowance_source.payroll_kind
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ '(^|[^a-z0-9_])payroll([^a-z0-9_]|$)|pembayaran gaji|transfer gaji' THEN 'NON_PAYROLL'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'kasbon|pinjam|cicilan|advance' THEN 'KASBON'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'mines|selisih penjualan|kekurangan penjualan' THEN 'MINES'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'uang makan|uang transport|um[[:space:]]*(&|dan|[+]|/|-)[[:space:]]*transport|tunjangan makan|tunjangan transport' THEN 'TUNJANGAN'
    ELSE 'LAINNYA' END) IN ('KASBON','MINES','LAINNYA'))
      AND (allowance_source.payroll_kind IN ('KASBON','MINES','LAINNYA') OR ((CASE WHEN allowance_source.payroll_id IS NOT NULL THEN 'NON_PAYROLL'
    WHEN COALESCE(allowance_source.payroll_kind,'AUTO') <> 'AUTO' THEN allowance_source.payroll_kind
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ '(^|[^a-z0-9_])payroll([^a-z0-9_]|$)|pembayaran gaji|transfer gaji' THEN 'NON_PAYROLL'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'kasbon|pinjam|cicilan|advance' THEN 'KASBON'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'mines|selisih penjualan|kekurangan penjualan' THEN 'MINES'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'uang makan|uang transport|um[[:space:]]*(&|dan|[+]|/|-)[[:space:]]*transport|tunjangan makan|tunjangan transport' THEN 'TUNJANGAN'
    ELSE 'LAINNYA' END) IN ('KASBON','MINES') AND LOWER(TRIM(COALESCE(allowance_source.category,''))) !~ '^tunjangan([[:space:]]|$)')))) AS offset_non_kas,
   p.id AS payroll_paid_id,
   s.payload->>'payslipFormatVersion' AS snapshot_format,
   COALESCE(EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.payload->'utilityDeductionItems')='array' THEN s.payload->'utilityDeductionItems' ELSE '[]'::jsonb END) AS i
     WHERE i->>'id'=c.id::text AND i->>'allowanceOffset'='true'),false) AS snapshot_mengenali_offset
 FROM public.utilities c LEFT JOIN public.utilities d ON d.id=c.related_utility_id
 LEFT JOIN public.employees e ON e.id=c.employee_id
 LEFT JOIN public.payroll p ON p.employee_id=c.employee_id AND p.status='PAID' AND c.date BETWEEN p.period_start AND p.period_end
 LEFT JOIN public.payroll_snapshots s ON s.payroll_id=p.id
 WHERE c.type='KREDIT' AND (c.payroll_kind='TUNJANGAN' OR LOWER(TRIM(COALESCE(c.category,''))) ~ '^tunjangan([[:space:]]|$)')
)
SELECT *, CASE
 WHEN offset_non_kas AND payroll_paid_id IS NOT NULL AND NOT snapshot_mengenali_offset THEN 'AUDIT PAYROLL PAID SEBELUM HITUNG SALDO BARU'
 WHEN offset_non_kas THEN 'PENYELESAIAN UTANG NON-KAS (PAYROLL DAN LAPORAN BARU)'
 WHEN debit_id IS NULL THEN 'TANPA LINK: VERIFIKASI REFUND / OFFSET'
 WHEN jenis_asal='TUNJANGAN' THEN 'REFUND TUNJANGAN AKTUAL, VERIFIKASI BUKTI TRANSFER'
 ELSE 'LINK/KATEGORI AMBIGU: JANGAN KOREKSI OTOMATIS'
 END AS hasil_audit
FROM candidates ORDER BY kredit_tanggal,kredit_id;

-- Dampak pada laporan berbasis kas: kredit offset tidak lagi mengurangi pengeluaran.
-- DEBIT MINES asal tetap mengikuti aturan laporan sebelumnya.
SELECT LEFT(c.date,7) AS bulan, COUNT(*) AS jumlah_offset,
 SUM(c.amount) AS kenaikan_pengeluaran_vs_rumus_debit_minus_seluruh_kredit
FROM public.utilities c WHERE (c.type='KREDIT' AND c.payroll_id IS NULL AND c.employee_id IS NOT NULL
    AND (COALESCE(c.payroll_kind,'AUTO')='TUNJANGAN' OR (COALESCE(c.payroll_kind,'AUTO') <> 'NON_PAYROLL' AND LOWER(TRIM(COALESCE(c.category,''))) ~ '^tunjangan([[:space:]]|$)'))
    AND EXISTS (SELECT 1 FROM public.utilities allowance_source WHERE allowance_source.id=c.related_utility_id
      AND allowance_source.type='DEBIT' AND allowance_source.payroll_id IS NULL
      AND allowance_source.employee_id=c.employee_id AND allowance_source.date<=c.date
      AND ((CASE WHEN allowance_source.payroll_id IS NOT NULL THEN 'NON_PAYROLL'
    WHEN COALESCE(allowance_source.payroll_kind,'AUTO') <> 'AUTO' THEN allowance_source.payroll_kind
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ '(^|[^a-z0-9_])payroll([^a-z0-9_]|$)|pembayaran gaji|transfer gaji' THEN 'NON_PAYROLL'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'kasbon|pinjam|cicilan|advance' THEN 'KASBON'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'mines|selisih penjualan|kekurangan penjualan' THEN 'MINES'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'uang makan|uang transport|um[[:space:]]*(&|dan|[+]|/|-)[[:space:]]*transport|tunjangan makan|tunjangan transport' THEN 'TUNJANGAN'
    ELSE 'LAINNYA' END) IN ('KASBON','MINES','LAINNYA'))
      AND (allowance_source.payroll_kind IN ('KASBON','MINES','LAINNYA') OR ((CASE WHEN allowance_source.payroll_id IS NOT NULL THEN 'NON_PAYROLL'
    WHEN COALESCE(allowance_source.payroll_kind,'AUTO') <> 'AUTO' THEN allowance_source.payroll_kind
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ '(^|[^a-z0-9_])payroll([^a-z0-9_]|$)|pembayaran gaji|transfer gaji' THEN 'NON_PAYROLL'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'kasbon|pinjam|cicilan|advance' THEN 'KASBON'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'mines|selisih penjualan|kekurangan penjualan' THEN 'MINES'
    WHEN LOWER(COALESCE(allowance_source.category,'') || ' ' || COALESCE(allowance_source.description,'')) ~ 'uang makan|uang transport|um[[:space:]]*(&|dan|[+]|/|-)[[:space:]]*transport|tunjangan makan|tunjangan transport' THEN 'TUNJANGAN'
    ELSE 'LAINNYA' END) IN ('KASBON','MINES') AND LOWER(TRIM(COALESCE(allowance_source.category,''))) !~ '^tunjangan([[:space:]]|$)'))))
GROUP BY LEFT(c.date,7) ORDER BY bulan;

-- Rincian Iki November, termasuk pasangan nominal Rp97.000 dan pembayaran Rp60.000.
SELECT u.id,u.date,u.type,u.category,u.description,u.amount,u.payroll_kind,u.related_utility_id,
 d.category AS kategori_asal,d.payroll_kind AS jenis_asal,d.description AS deskripsi_asal
FROM public.utilities u JOIN public.employees e ON e.id=u.employee_id
LEFT JOIN public.utilities d ON d.id=u.related_utility_id
WHERE LOWER(TRIM(e.name))='iki' AND u.date BETWEEN '2026-11-01' AND '2026-11-30'
ORDER BY u.date,u.id;
COMMIT;
