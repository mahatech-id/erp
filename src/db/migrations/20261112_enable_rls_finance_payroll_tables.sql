-- Enable Row Level Security on finance/payroll tables flagged by Supabase Security Advisor.
-- Safe to execute more than once. Does not alter data or create permissive API policies.
-- The Vercel backend must connect using the trusted database owner/BYPASSRLS role.
ALTER TABLE IF EXISTS public.payroll_utility_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.payroll_legacy_utility_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.business_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.owner_profit_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.owner_profit_batch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.owner_financial_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.mahadimsum_cleanup_runs ENABLE ROW LEVEL SECURITY;
