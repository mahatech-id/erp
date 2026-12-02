-- MAHADIMSUM POS: add-only schema for Owner ledger and historical payroll.
-- Run once in Supabase SQL Editor before deploying new API. Safe to re-run.
BEGIN;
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
COMMIT;
