-- MAHADIMSUM POS • Monitoring lokasi (tenant geofence) • additive migration
-- Jalankan setelah backup database dan SEBELUM deploy source code.
-- Tidak mengubah attendance, payroll, transaksi, atau inventory historis.
BEGIN;
CREATE TABLE IF NOT EXISTS public.employee_location_events (
  id BIGSERIAL PRIMARY KEY,
  attendance_id BIGINT NOT NULL REFERENCES public.attendance(id) ON DELETE RESTRICT,
  employee_id BIGINT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('EXIT_RADIUS','RETURN_RADIUS')),
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  distance_meters DOUBLE PRECISION NOT NULL,
  accuracy_meters DOUBLE PRECISION NOT NULL,
  paired_exit_id BIGINT REFERENCES public.employee_location_events(id) ON DELETE SET NULL,
  duration_seconds INTEGER,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_employee_location_event_employee_time ON public.employee_location_events(employee_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_employee_location_event_attendance_time ON public.employee_location_events(attendance_id,occurred_at DESC);
CREATE TABLE IF NOT EXISTS public.employee_location_status (
  attendance_id BIGINT PRIMARY KEY REFERENCES public.attendance(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  zone TEXT NOT NULL DEFAULT 'INSIDE' CHECK (zone IN ('INSIDE','OUTSIDE')),
  candidate_zone TEXT CHECK (candidate_zone IN ('INSIDE','OUTSIDE')),
  candidate_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at TIMESTAMPTZ,
  last_latitude DOUBLE PRECISION,
  last_longitude DOUBLE PRECISION,
  last_distance_meters DOUBLE PRECISION,
  last_accuracy_meters DOUBLE PRECISION,
  last_quality TEXT DEFAULT 'UNMONITORED',
  outside_event_id BIGINT REFERENCES public.employee_location_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_employee_location_status_employee ON public.employee_location_status(employee_id);
CREATE TABLE IF NOT EXISTS public.employee_location_push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  subscription JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,endpoint)
);
INSERT INTO public.settings(key,value,description) VALUES
 ('LOCATION_MONITOR_ENABLED','0','0=nonaktif, 1=aktif. Konfigurasikan koordinat tenant dahulu dan beri tahu pegawai.'),
 ('LOCATION_MONITOR_RADIUS_METERS','100','Jarak tenant untuk monitoring (30-2000 meter).'),
 ('LOCATION_MONITOR_RETENTION_DAYS','90','Lama penyimpanan kejadian lokasi, dalam hari (7-365).')
ON CONFLICT(key) DO NOTHING;
ALTER TABLE public.employee_location_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_location_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_location_push_subscriptions ENABLE ROW LEVEL SECURITY;
-- Tidak ada policy anon/authenticated. Hanya server backend dengan role Supabase owner.
COMMIT;
