-- MAHADIMSUM POS: grouped restock history (run once or safely rerun in Supabase SQL Editor).
-- Does NOT insert historical purchases, change inventory balances, or create Utilities expenses.
BEGIN;
CREATE TABLE IF NOT EXISTS public.restock_events (
  id BIGSERIAL PRIMARY KEY,
  purchased_on DATE NOT NULL,
  supplier TEXT,
  note TEXT,
  source TEXT NOT NULL DEFAULT 'ADMIN' CHECK (source IN ('ADMIN','LEGACY_CONFIRM','QUICK_PURCHASE')),
  created_by BIGINT REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.restock_event_items (
  id BIGSERIAL PRIMARY KEY,
  restock_event_id BIGINT NOT NULL REFERENCES public.restock_events(id) ON DELETE RESTRICT,
  inventory_item_id BIGINT NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  item_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(16,2) CHECK (unit_cost >= 0),
  stock_movement_id BIGINT UNIQUE REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  UNIQUE (restock_event_id, inventory_item_id)
);
CREATE INDEX IF NOT EXISTS idx_restock_events_date ON public.restock_events(purchased_on DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_restock_items_item ON public.restock_event_items(inventory_item_id,restock_event_id);
ALTER TABLE public.restock_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restock_event_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restock_events,public.restock_event_items FROM anon, authenticated;
-- Trusted application backend uses DATABASE_URL; direct anon/authenticated access remains denied.
COMMIT;
