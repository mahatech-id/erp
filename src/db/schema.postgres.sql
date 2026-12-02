-- MAHADIMSUM POS PostgreSQL schema for Supabase
CREATE TABLE IF NOT EXISTS roles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS permissions (
  id BIGSERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  description TEXT
);
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id BIGINT NOT NULL REFERENCES roles(id),
  permission_id BIGINT NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);
CREATE TABLE IF NOT EXISTS employees (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  base_salary DOUBLE PRECISION NOT NULL DEFAULT 50000,
  meal_rate DOUBLE PRECISION NOT NULL DEFAULT 10000,
  transport_rate DOUBLE PRECISION NOT NULL DEFAULT 10000,
  overtime_rate DOUBLE PRECISION NOT NULL DEFAULT 5000,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role_id BIGINT NOT NULL REFERENCES roles(id),
  employee_id BIGINT REFERENCES employees(id),
  active INTEGER NOT NULL DEFAULT 1,
  allow_negative_stock INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text)
);
CREATE TABLE IF NOT EXISTS schedules (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id),
  day_of_week INTEGER NOT NULL,
  focus TEXT NOT NULL DEFAULT 'JUALAN',
  start_time TEXT NOT NULL DEFAULT '14:00',
  end_time TEXT NOT NULL DEFAULT '22:00'
);
CREATE TABLE IF NOT EXISTS menu (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT,
  price DOUBLE PRECISION NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  photo TEXT,
  description TEXT,
  unit TEXT NOT NULL DEFAULT 'porsi',
  pcs_per_unit INTEGER NOT NULL DEFAULT 0,
  counts_for_bonus INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS inventory_items (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT,
  unit TEXT NOT NULL,
  unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  current_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
  minimum_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
  target_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
  restock_frequency TEXT NOT NULL DEFAULT 'WEEKLY',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS recipes (
  id BIGSERIAL PRIMARY KEY,
  menu_id BIGINT NOT NULL REFERENCES menu(id),
  version INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text)
);
CREATE TABLE IF NOT EXISTS recipe_items (
  id BIGSERIAL PRIMARY KEY,
  recipe_id BIGINT NOT NULL REFERENCES recipes(id),
  inventory_item_id BIGINT NOT NULL REFERENCES inventory_items(id),
  quantity DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS addons (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  inventory_item_id BIGINT NOT NULL REFERENCES inventory_items(id),
  price DOUBLE PRECISION NOT NULL DEFAULT 2000,
  quantity_per_addon DOUBLE PRECISION NOT NULL DEFAULT 1,
  scale_mode TEXT NOT NULL DEFAULT 'PER_PCS' CHECK (scale_mode IN ('PER_PCS','FIXED')),
  unit TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS menu_addons (
  menu_id BIGINT NOT NULL REFERENCES menu(id),
  addon_id BIGINT NOT NULL REFERENCES addons(id),
  PRIMARY KEY (menu_id, addon_id)
);
CREATE TABLE IF NOT EXISTS transactions (
  id BIGSERIAL PRIMARY KEY,
  trx_no TEXT UNIQUE NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  cashier_id BIGINT REFERENCES users(id),
  subtotal DOUBLE PRECISION NOT NULL,
  discount DOUBLE PRECISION NOT NULL DEFAULT 0,
  grand_total DOUBLE PRECISION NOT NULL,
  payment_method TEXT NOT NULL,
  paid_amount DOUBLE PRECISION,
  change_amount DOUBLE PRECISION,
  qris_reference TEXT,
  qris_merchant_mid TEXT,
  qris_merchant_name TEXT,
  payment_status TEXT NOT NULL DEFAULT 'PENDING',
  type TEXT NOT NULL DEFAULT 'POS',
  manual_entry INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
  qris_contract_id TEXT,
  qris_qr_url TEXT,
  qris_qr_content TEXT,
  qris_expires_at TEXT,
  qris_paid_at TEXT
);
CREATE TABLE IF NOT EXISTS transaction_items (
  id BIGSERIAL PRIMARY KEY,
  transaction_id BIGINT NOT NULL REFERENCES transactions(id),
  menu_id BIGINT NOT NULL REFERENCES menu(id),
  recipe_id BIGINT REFERENCES recipes(id),
  quantity INTEGER NOT NULL,
  price DOUBLE PRECISION NOT NULL,
  notes TEXT
);
CREATE TABLE IF NOT EXISTS transaction_item_addons (
  id BIGSERIAL PRIMARY KEY,
  transaction_item_id BIGINT NOT NULL REFERENCES transaction_items(id),
  addon_id BIGINT REFERENCES addons(id),
  addon_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price DOUBLE PRECISION NOT NULL,
  inventory_item_id BIGINT REFERENCES inventory_items(id),
  quantity_per_addon DOUBLE PRECISION NOT NULL DEFAULT 1,
  unit TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id BIGSERIAL PRIMARY KEY,
  inventory_item_id BIGINT NOT NULL REFERENCES inventory_items(id),
  type TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL,
  before_stock DOUBLE PRECISION NOT NULL,
  after_stock DOUBLE PRECISION NOT NULL,
  reference_id TEXT,
  note TEXT,
  created_by BIGINT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text)
);
-- Restock events: one purchase trip can contain multiple inventory items.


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


CREATE TABLE IF NOT EXISTS attendance (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id),
  date TEXT NOT NULL,
  check_in TEXT,
  check_out TEXT,
  check_in_lat DOUBLE PRECISION,
  check_in_lng DOUBLE PRECISION,
  check_in_photo TEXT,
  check_in_note TEXT,
  check_out_lat DOUBLE PRECISION,
  check_out_lng DOUBLE PRECISION,
  check_out_photo TEXT,
  check_out_note TEXT,
  check_in_dimsum INTEGER,
  check_in_ekado INTEGER,
  check_in_lumpia INTEGER,
  check_out_dimsum INTEGER,
  check_out_ekado INTEGER,
  check_out_lumpia INTEGER,
  late_minutes INTEGER NOT NULL DEFAULT 0,
  overtime_minutes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PRESENT',
  UNIQUE(employee_id, date)
);
CREATE TABLE IF NOT EXISTS employee_location_events (
  id BIGSERIAL PRIMARY KEY,
  attendance_id BIGINT NOT NULL REFERENCES attendance(id) ON DELETE RESTRICT,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('EXIT_RADIUS','RETURN_RADIUS')),
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  distance_meters DOUBLE PRECISION NOT NULL,
  accuracy_meters DOUBLE PRECISION NOT NULL,
  paired_exit_id BIGINT REFERENCES employee_location_events(id) ON DELETE SET NULL,
  duration_seconds INTEGER,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_employee_location_event_employee_time ON employee_location_events(employee_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_employee_location_event_attendance_time ON employee_location_events(attendance_id,occurred_at DESC);
CREATE TABLE IF NOT EXISTS employee_location_status (
  attendance_id BIGINT PRIMARY KEY REFERENCES attendance(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  zone TEXT NOT NULL DEFAULT 'INSIDE' CHECK (zone IN ('INSIDE','OUTSIDE')),
  candidate_zone TEXT CHECK (candidate_zone IN ('INSIDE','OUTSIDE')),
  candidate_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at TIMESTAMPTZ,
  last_latitude DOUBLE PRECISION,
  last_longitude DOUBLE PRECISION,
  last_distance_meters DOUBLE PRECISION,
  last_accuracy_meters DOUBLE PRECISION,
  last_quality TEXT DEFAULT 'UNMONITORED',
  outside_event_id BIGINT REFERENCES employee_location_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_employee_location_status_employee ON employee_location_status(employee_id);
CREATE TABLE IF NOT EXISTS employee_location_push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  subscription JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,endpoint)
);
CREATE TABLE IF NOT EXISTS payroll (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  base_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  meal_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  transport_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  bonus_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  overtime_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  late_deduction_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  utilities_deduction_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  net_pay DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
  approved_by BIGINT REFERENCES users(id),
  bank_transfer_amount DOUBLE PRECISION,
  utilities_source_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text)
);
CREATE TABLE IF NOT EXISTS payroll_snapshots (
  payroll_id BIGINT PRIMARY KEY REFERENCES payroll(id) ON DELETE RESTRICT,
  payload JSONB NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT
);
CREATE TABLE IF NOT EXISTS utilities (
  id BIGSERIAL PRIMARY KEY,
  date TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT,
  type TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  employee_id BIGINT REFERENCES employees(id),
  created_by BIGINT REFERENCES users(id),
  payroll_id BIGINT REFERENCES payroll(id),
  payroll_kind TEXT DEFAULT 'AUTO' CHECK (payroll_kind IN ('AUTO','KASBON','MINES','TUNJANGAN','LAINNYA','NON_PAYROLL')),
  related_utility_id BIGINT REFERENCES utilities(id),
  created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text)
);
-- Payroll cancellation is a soft reversal: original payroll and paid payslip remain archived.
CREATE TABLE IF NOT EXISTS payroll_cancellations (
  id BIGSERIAL PRIMARY KEY,
  payroll_id BIGINT NOT NULL UNIQUE REFERENCES payroll(id) ON DELETE RESTRICT,
  actor_id BIGINT REFERENCES users(id),
  previous_status TEXT NOT NULL,
  prior_net_pay DOUBLE PRECISION NOT NULL,
  prior_transfer_amount DOUBLE PRECISION,
  transfer_status TEXT NOT NULL CHECK (transfer_status IN ('BELUM_TRANSFER','SUDAH_TRANSFER')),
  reason TEXT NOT NULL,
  prior_payroll JSONB NOT NULL,
  reversed_utility_credit JSONB,
  cancelled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Reporting-only reconciliation: which part of a real PAID payroll transfer
-- was ALREADY recorded as a cash Utilities outflow? No synthetic Utilities rows.
CREATE TABLE IF NOT EXISTS payroll_cash_reconciliations (
  payroll_id BIGINT PRIMARY KEY REFERENCES payroll(id) ON DELETE RESTRICT,
  utilities_covered_amount NUMERIC(16,2) NOT NULL DEFAULT 0
    CHECK (utilities_covered_amount >= 0),
  actual_payroll_disbursement_amount NUMERIC(16,2)
    CHECK (actual_payroll_disbursement_amount >= 0),
  note TEXT NOT NULL CHECK (LENGTH(BTRIM(note)) >= 10),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Internal settlement only: NEVER counted as actual Utilities KREDIT or DEBIT.
CREATE TABLE IF NOT EXISTS payroll_utility_settlements (
  id BIGSERIAL PRIMARY KEY,
  payroll_id BIGINT NOT NULL REFERENCES payroll(id) ON DELETE RESTRICT,
  employee_id BIGINT NOT NULL REFERENCES employees(id),
  payroll_kind TEXT NOT NULL CHECK (payroll_kind IN ('KASBON','MINES','TUNJANGAN','LAINNYA')),
  amount_signed DOUBLE PRECISION NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(payroll_id, payroll_kind)
);
-- Archive of legacy auto-credited cash entries removed after successful migration.
CREATE TABLE IF NOT EXISTS payroll_legacy_utility_credits (
  legacy_utility_id BIGINT PRIMARY KEY,
  payroll_id BIGINT NOT NULL REFERENCES payroll(id),
  payload JSONB NOT NULL,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS utilities_edit_history (
  id BIGSERIAL PRIMARY KEY,
  utility_id BIGINT NOT NULL,
  actor_id BIGINT REFERENCES users(id),
  reason TEXT NOT NULL,
  old_value JSONB NOT NULL,
  new_value JSONB NOT NULL,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT REFERENCES users(id),
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  record_id TEXT,
  old_value TEXT,
  new_value TEXT,
  timestamp TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
  ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_trx_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_stockmov_item ON stock_movements(inventory_item_id);
CREATE INDEX IF NOT EXISTS idx_attendance_emp_date ON attendance(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_utilities_date ON utilities(date);

-- Owner Profit Sharing tables & Utilities funding provenance (2026-10-31)
CREATE TABLE IF NOT EXISTS business_owners (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK(code IN ('BOY','YOGO')),
  name TEXT NOT NULL,
  role_title TEXT NOT NULL,
  equity_percent NUMERIC(5,2) NOT NULL CHECK(equity_percent > 0 AND equity_percent <= 100)
);
INSERT INTO business_owners(code,name,role_title,equity_percent) VALUES
('BOY','Boy','Founder & Owner',50),('YOGO','Yogo','Co-founder & Co-owner',50)
ON CONFLICT(code) DO NOTHING;
CREATE TABLE IF NOT EXISTS owner_financial_entries (
  id BIGSERIAL PRIMARY KEY,
  owner_id BIGINT NOT NULL REFERENCES business_owners(id),
  entry_date DATE NOT NULL,
  entry_type TEXT NOT NULL CHECK(entry_type IN ('CAPITAL','CAPITAL_RETURN','ADVANCE','ADVANCE_REPAYMENT','LOAN','LOAN_REPAYMENT','LOAN_PROFIT_OFFSET','PROFIT_PAYOUT')),
  amount NUMERIC(16,2) NOT NULL CHECK(amount > 0),
  description TEXT NOT NULL,
  related_entry_id BIGINT REFERENCES owner_financial_entries(id),
  utility_id BIGINT REFERENCES utilities(id),
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (entry_type <> 'ADVANCE' OR amount > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_finance_utility ON owner_financial_entries(utility_id) WHERE utility_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_owner_finance_owner_type_date ON owner_financial_entries(owner_id,entry_type,entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_owner_finance_related ON owner_financial_entries(related_entry_id);
CREATE TABLE IF NOT EXISTS owner_profit_batches (
  id BIGSERIAL PRIMARY KEY,
  distribution_date DATE NOT NULL,
  period_label TEXT NOT NULL,
  total_gross NUMERIC(16,2) NOT NULL CHECK(total_gross > 0),
  operational_reserve NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK(operational_reserve >= 0),
  cash_confirmed BOOLEAN NOT NULL,
  capital_recovered_confirmed BOOLEAN NOT NULL,
  note TEXT NOT NULL,
  UNIQUE(period_label),
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS owner_profit_batch_items (
  id BIGSERIAL PRIMARY KEY,
  batch_id BIGINT NOT NULL REFERENCES owner_profit_batches(id),
  owner_id BIGINT NOT NULL REFERENCES business_owners(id),
  gross_share NUMERIC(16,2) NOT NULL CHECK(gross_share >= 0),
  loan_offset NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK(loan_offset >= 0),
  net_payout NUMERIC(16,2) NOT NULL CHECK(net_payout >= 0),
  UNIQUE(batch_id,owner_id),
  CHECK (gross_share = loan_offset + net_payout)
);
ALTER TABLE owner_financial_entries
  ADD COLUMN IF NOT EXISTS profit_batch_id BIGINT REFERENCES owner_profit_batches(id);
ALTER TABLE utilities ADD COLUMN IF NOT EXISTS funding_source TEXT NOT NULL DEFAULT 'BUSINESS' CHECK(funding_source IN ('BUSINESS','OWNER_ADVANCE'));
ALTER TABLE utilities ADD COLUMN IF NOT EXISTS funding_owner_id BIGINT REFERENCES business_owners(id);
CREATE INDEX IF NOT EXISTS idx_utilities_funding_owner ON utilities(funding_owner_id,date) WHERE funding_owner_id IS NOT NULL;

-- Non-cash adjustment ledger: never included in Utilities cashflow.
CREATE TABLE IF NOT EXISTS payroll_manual_adjustments (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  overtime_extra_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(overtime_extra_amount>=0),
  late_correction_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(late_correction_amount>=0),
  late_deferred_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(late_deferred_amount>=0),
  kasbon_deferred_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(kasbon_deferred_amount>=0),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(employee_id,period_start,period_end),
  CHECK(period_start<=period_end)
);
ALTER TABLE payroll_manual_adjustments ADD COLUMN IF NOT EXISTS
  late_carry_reclassified_to_kasbon NUMERIC(14,2) NOT NULL DEFAULT 0
  CHECK(late_carry_reclassified_to_kasbon>=0 AND late_carry_reclassified_to_kasbon<=late_deferred_amount);
  ALTER TABLE payroll_manual_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE payroll_manual_adjustments FROM anon, authenticated;

-- MAHADIMSUM: sumber dana restock baru. Tidak mengubah catatan historis.
ALTER TABLE public.restock_events ADD COLUMN IF NOT EXISTS funding_source TEXT CHECK (funding_source IN ('BUSINESS','OWNER_ADVANCE'));
ALTER TABLE public.restock_events ADD COLUMN IF NOT EXISTS funding_owner_id BIGINT REFERENCES public.business_owners(id);
ALTER TABLE public.restock_events ADD COLUMN IF NOT EXISTS request_key TEXT;
ALTER TABLE public.restock_events ADD COLUMN IF NOT EXISTS request_fingerprint TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_restock_request_key ON public.restock_events(request_key) WHERE request_key IS NOT NULL;
ALTER TABLE public.utilities ADD COLUMN IF NOT EXISTS restock_event_id BIGINT REFERENCES public.restock_events(id) ON DELETE RESTRICT;
ALTER TABLE public.owner_financial_entries ADD COLUMN IF NOT EXISTS restock_event_id BIGINT REFERENCES public.restock_events(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_advance_restock ON public.owner_financial_entries(restock_event_id) WHERE restock_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_utilities_restock_event ON public.utilities(restock_event_id) WHERE restock_event_id IS NOT NULL;
