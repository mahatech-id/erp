-- MAHADIMSUM: sumber dana restock baru. Tidak mengubah catatan historis.
BEGIN;
ALTER TABLE public.restock_events ADD COLUMN IF NOT EXISTS funding_source TEXT CHECK (funding_source IN ('BUSINESS','OWNER_ADVANCE'));
ALTER TABLE public.restock_events ADD COLUMN IF NOT EXISTS funding_owner_id BIGINT REFERENCES public.business_owners(id);
ALTER TABLE public.restock_events ADD COLUMN IF NOT EXISTS request_key TEXT;
ALTER TABLE public.restock_events ADD COLUMN IF NOT EXISTS request_fingerprint TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_restock_request_key ON public.restock_events(request_key) WHERE request_key IS NOT NULL;
ALTER TABLE public.utilities ADD COLUMN IF NOT EXISTS restock_event_id BIGINT REFERENCES public.restock_events(id) ON DELETE RESTRICT;
ALTER TABLE public.owner_financial_entries ADD COLUMN IF NOT EXISTS restock_event_id BIGINT REFERENCES public.restock_events(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_advance_restock ON public.owner_financial_entries(restock_event_id) WHERE restock_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_utilities_restock_event ON public.utilities(restock_event_id) WHERE restock_event_id IS NOT NULL;
COMMIT;
