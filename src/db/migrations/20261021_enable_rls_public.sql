-- MAHADIMSUM security hardening for Supabase Security Advisor.
-- Enable RLS on every existing table in public schema.
-- The POS uses a trusted server-side PostgreSQL connection (DATABASE_URL).
-- No permissive anon/authenticated policies are created.
DO $rls$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END
$rls$;
