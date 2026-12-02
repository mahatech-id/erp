-- MAHADIMSUM POS | INJECT ABSENSI IKI SEPTEMBER 2026
-- 23 hari hadir berdasarkan payslip resmi September 2026.
-- 4 September: SAKIT, 13 September: IZIN (tidak mengisi check_in palsu).
-- Dokumen resmi menghitung 12 jam OT dengan metode historis berbeda.
-- Import ini menghitung 6 jam OT berdasarkan formula aplikasi terbaru;
-- JANGAN gunakan hasil generate ulang untuk mengganti payslip historis PAID tanpa rekonsiliasi.
-- Perhitungan dari jam yang diberikan (batas 13:30; normal 480 menit;
-- lembur per hari hanya jam penuh, minimum 60 menit):
-- Keterlambatan: 164 menit (cocok dengan payslip; 25 Sep jam IN 13:30)
-- Lembur dibayar: 360 menit = 6 jam (bukan 12 jam)
-- Payslip historis memakai cara pembulatan/lembur berbeda; perlu keputusan
-- eksplisit jika ingin mereproduksi nominal OT lama (Rp60.000).
-- Tidak membuat GPS, foto absensi, atau jumlah bahan fiktif.
-- Aman diulang: absen identik akan dilewati; benturan data ditolak.
-- Jika payroll September aktif/PAID sudah ada, ABORT agar histori aman.
-- BACKUP DB dan jalankan sebagai satu batch di Supabase SQL Editor.

BEGIN;

-- Cegah injeksi ganda bersamaan untuk batch ini.
SELECT pg_advisory_xact_lock(20260930, 23001);

CREATE TEMP TABLE _mh_iki_sep26_input (
    tanggal DATE PRIMARY KEY,
    jam_in TIME NOT NULL,
    jam_out TIME NOT NULL,
    CHECK (jam_out > jam_in)
) ON COMMIT DROP;

INSERT INTO _mh_iki_sep26_input (tanggal, jam_in, jam_out) VALUES
('2026-09-01','13:00:00','21:00:00'),
('2026-09-02','13:00:00','21:00:00'),
('2026-09-03','13:00:00','21:00:00'),
('2026-09-05','13:00:00','21:00:00'),
('2026-09-06','13:00:00','21:00:00'),
('2026-09-08','13:00:00','21:00:00'),
('2026-09-09','13:00:00','21:00:00'),
('2026-09-10','13:00:00','21:00:00'),
('2026-09-11','13:00:00','21:00:00'),
('2026-09-12','13:00:00','21:00:00'),
('2026-09-15','13:00:00','21:00:00'),
('2026-09-17','13:02:00','22:19:00'),
('2026-09-18','13:00:00','21:00:00'),
('2026-09-19','12:56:00','22:43:00'),
('2026-09-20','13:41:00','22:33:00'),
('2026-09-22','13:30:00','23:00:00'),
('2026-09-23','14:00:00','23:10:00'),
('2026-09-24','13:45:00','22:50:00'),
('2026-09-25','13:30:00','22:59:00'),
('2026-09-26','14:35:00','21:00:00'),
('2026-09-27','14:09:00','23:00:00'),
('2026-09-29','13:34:00','22:45:00'),
('2026-09-30','13:15:00','22:27:00');

-- Formula sama dengan attendance-time.js, untuk jam berakhiran :00.
CREATE TEMP TABLE _mh_iki_sep26_calc ON COMMIT DROP AS
WITH perhari AS (
    SELECT tanggal,
           to_char(jam_in,'HH24:MI:SS') AS check_in,
           to_char(jam_out,'HH24:MI:SS') AS check_out,
           (EXTRACT(EPOCH FROM (jam_out - jam_in))/60)::INTEGER AS aktual_menit,
           GREATEST(0,(EXTRACT(EPOCH FROM (jam_in - TIME '13:30:00'))/60)::INTEGER) AS telat_menit
    FROM _mh_iki_sep26_input
), diakui AS (
    SELECT *, GREATEST(0, aktual_menit-telat_menit) AS diakui_menit
    FROM perhari
)
SELECT *,
    CASE WHEN diakui_menit-480 >= 60
         THEN ((diakui_menit-480)/60)*60
         ELSE 0 END::INTEGER AS ot_dibayar_menit,
    CASE WHEN telat_menit>0 THEN 'LATE' ELSE 'PRESENT' END AS status
FROM diakui;

DO $inject_iki_sep26$
DECLARE
    v_employee_id BIGINT;
    v_employee_count INTEGER;
    v_rows INTEGER;
    v_late INTEGER;
    v_ot INTEGER;
    v_new_rows INTEGER;
    v_clock_setting TEXT;
    v_hours_setting TEXT;
    v_ot_setting TEXT;
BEGIN
    SELECT COUNT(*), MIN(id)
      INTO v_employee_count, v_employee_id
      FROM public.employees
     WHERE LOWER(BTRIM(name)) = 'iki';

    IF v_employee_count <> 1 THEN
        RAISE EXCEPTION 'Pegawai Iki tidak unik/tidak ditemukan: % baris. Tidak ada data diubah.',v_employee_count;
    END IF;

    SELECT value INTO v_clock_setting FROM public.settings WHERE key='CLOCK_IN_TIME';
    SELECT value INTO v_hours_setting FROM public.settings WHERE key='MINIMUM_WORK_HOURS_PER_DAY';
    SELECT value INTO v_ot_setting FROM public.settings WHERE key='MINIMUM_OVERTIME_MINUTES';
    IF LEFT(COALESCE(NULLIF(v_clock_setting,''),'13:30'),5) <> '13:30'
       OR COALESCE(NULLIF(v_hours_setting,''),'8')::NUMERIC <> 8
       OR GREATEST(60,COALESCE(NULLIF(v_ot_setting,''),'60')::NUMERIC) <> 60 THEN
        RAISE EXCEPTION 'Pengaturan jam kerja saat ini bukan 13:30 / 8 jam / minimal 60 menit OT. Audit Settings dulu.';
    END IF;

    SELECT COUNT(*),COALESCE(SUM(telat_menit),0),COALESCE(SUM(ot_dibayar_menit),0)
      INTO v_rows,v_late,v_ot FROM _mh_iki_sep26_calc;
    IF v_rows<>23 OR v_late<>164 OR v_ot<>360 THEN
        RAISE EXCEPTION 'Validasi sumber gagal: % hari, % telat, % OT. Expected 23,164,360.',v_rows,v_late,v_ot;
    END IF;

    -- Hindari mengubah input keuangan dari payroll yang telah dibuat.
    IF EXISTS (
        SELECT 1 FROM public.payroll p
        WHERE p.employee_id=v_employee_id
          AND p.period_start<='2026-09-30'
          AND p.period_end>='2026-09-01'
          AND p.status<>'CANCELED'
    ) THEN
        RAISE EXCEPTION 'Payroll September Iki sudah ada dan belum CANCELED. Audit/batalkan dahulu sesuai prosedur sebelum inject.';
    END IF;

    -- Total 23 hari hadir; tanggal sakit/izin tidak dimasukkan sebagai hadir.
    -- Jika ingin mencatat absensi sakit/izin, gunakan alur izin yang disediakan aplikasi.
    IF EXISTS (
      SELECT 1 FROM public.attendance a
      WHERE a.employee_id=v_employee_id
        AND a.date BETWEEN '2026-09-01' AND '2026-09-30'
        AND a.check_in IS NOT NULL
        AND NOT EXISTS (
            SELECT 1 FROM _mh_iki_sep26_calc c
            WHERE a.date=to_char(c.tanggal,'YYYY-MM-DD')
        )
    ) THEN
       RAISE EXCEPTION 'Ada absensi Iki September pada tanggal di luar 23 hari yang diberikan. Audit terlebih dahulu.';
    END IF;

    -- Jika sudah ada absensi dengan tanggal sama, hanya bisa dilewati bila identik.
    IF EXISTS (
       SELECT 1
         FROM public.attendance a
         JOIN _mh_iki_sep26_calc c
           ON a.employee_id=v_employee_id
          AND a.date=to_char(c.tanggal,'YYYY-MM-DD')
        WHERE a.check_in IS DISTINCT FROM c.check_in
           OR a.check_out IS DISTINCT FROM c.check_out
           OR a.late_minutes IS DISTINCT FROM c.telat_menit
           OR a.overtime_minutes IS DISTINCT FROM c.ot_dibayar_menit
           OR a.status IS DISTINCT FROM c.status
    ) THEN
       RAISE EXCEPTION 'Ada absensi existing dengan jam/late/OT/status berbeda. Tidak ditimpa demi keamanan audit.';
    END IF;

    INSERT INTO public.attendance (
        employee_id,date,check_in,check_out,late_minutes,overtime_minutes,status,
        check_in_note,check_out_note
    )
    SELECT v_employee_id,to_char(tanggal,'YYYY-MM-DD'),check_in,check_out,
           telat_menit,ot_dibayar_menit,status,
           'Import historis SQL September 2026; jam dari catatan Admin; GPS/foto/bahan tidak tersedia',
           'Import historis SQL September 2026; jam dari catatan Admin; GPS/foto/bahan tidak tersedia'
    FROM _mh_iki_sep26_calc
    ORDER BY tanggal
    ON CONFLICT(employee_id,date) DO NOTHING;
    GET DIAGNOSTICS v_new_rows=ROW_COUNT;

    -- Dua status tidak hadir asli; tanpa Clock In, GPS, atau jam kerja palsu.
    IF EXISTS (
      SELECT 1 FROM public.attendance a
      WHERE a.employee_id=v_employee_id
        AND a.date IN ('2026-09-04','2026-09-13')
        AND (a.check_in IS NOT NULL OR a.check_out IS NOT NULL OR
             a.status IS DISTINCT FROM CASE WHEN a.date='2026-09-04' THEN 'SAKIT' ELSE 'IZIN' END)
    ) THEN
      RAISE EXCEPTION 'Data sakit/izin 4 atau 13 September sudah berbeda. Audit sebelum inject.';
    END IF;
    INSERT INTO public.attendance(employee_id,date,status,check_in_note,check_out_note)
    VALUES
    (v_employee_id,'2026-09-04','SAKIT','Sakit menurut catatan Excel September; tanpa Clock In',NULL),
    (v_employee_id,'2026-09-13','IZIN','Izin menurut catatan Excel September; tanpa Clock In',NULL)
    ON CONFLICT(employee_id,date) DO NOTHING;

    RAISE NOTICE 'Import Iki September 2026: % baris baru (sisanya identik), 23 hadir, 164 menit terlambat, 6 jam OT dibayar menurut formula aplikasi.',v_new_rows;
END;
$inject_iki_sep26$;

COMMIT;

-- VERIFIKASI: memperlihatkan total dan rincian dari tabel sebenarnya.
SELECT a.date,a.check_in,a.check_out,a.status,
       a.late_minutes,a.overtime_minutes,
       (a.overtime_minutes/60) AS ot_jam_dibayar
FROM public.attendance a
JOIN public.employees e ON e.id=a.employee_id
WHERE LOWER(BTRIM(e.name))='iki'
  AND a.date BETWEEN '2026-09-01' AND '2026-09-30'
ORDER BY a.date;

SELECT COUNT(*) FILTER (WHERE a.check_in IS NOT NULL) AS hari_hadir,
       COALESCE(SUM(a.late_minutes) FILTER (WHERE a.check_in IS NOT NULL),0) AS telat_menit,
       COALESCE(SUM(a.overtime_minutes) FILTER (WHERE a.check_in IS NOT NULL),0)/60 AS ot_jam_dibayar
FROM public.attendance a
JOIN public.employees e ON e.id=a.employee_id
WHERE LOWER(BTRIM(e.name))='iki'
  AND a.date BETWEEN '2026-09-01' AND '2026-09-30';
