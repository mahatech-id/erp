-- MAHADIMSUM POS | Geofence: Clock In/Out + KEMBALI 100m, KELUAR 1000m
-- Dijalankan di Supabase SQL Editor setelah migrasi employee_location_monitor.
-- Mengubah HANYA dua nilai settings yang diminta; tidak mengubah history/koordinat, attendance, payroll, dan transaksi.
-- Backup database sebelum menjalankan migration.
BEGIN;
INSERT INTO public.settings (key,value,description) VALUES
 ('ATTENDANCE_RADIUS_METERS','100','Radius absensi dan notifikasi KEMBALI: Clock In/Out harus dalam 100 meter dari koordinat tenant.'),
 ('LOCATION_MONITOR_RADIUS_METERS','1000','Radius notifikasi KELUAR: event jika jarak terverifikasi melampaui 1000 meter dari koordinat tenant.')
ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,description=EXCLUDED.description;
COMMIT;
-- Verifikasi dua radius tersimpan
SELECT key,value FROM public.settings
 WHERE key IN ('ATTENDANCE_RADIUS_METERS','LOCATION_MONITOR_RADIUS_METERS') ORDER BY key;
