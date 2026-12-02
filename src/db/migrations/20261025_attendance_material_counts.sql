-- MAHADIMSUM POS: material counts entered by staff at Clock In / Clock Out.
-- Safe/idempotent PostgreSQL migration. Does NOT change inventory or old sales.
-- Existing attendance rows are left NULL (unknown), never backfilled as zero.
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS check_in_dimsum INTEGER;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS check_in_ekado INTEGER;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS check_in_lumpia INTEGER;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS check_out_dimsum INTEGER;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS check_out_ekado INTEGER;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS check_out_lumpia INTEGER;
