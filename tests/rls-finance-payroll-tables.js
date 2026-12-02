const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const tables = [
  'payroll_utility_settlements',
  'payroll_legacy_utility_credits',
  'business_owners',
  'owner_profit_batches',
  'owner_profit_batch_items',
  'owner_financial_entries',
  'mahadimsum_cleanup_runs',
];
const migration = fs.readFileSync(path.join(root, 'src/db/migrations/20261112_enable_rls_finance_payroll_tables.sql'), 'utf8');
const bootstrap = fs.readFileSync(path.join(root, 'src/db/bootstrap.js'), 'utf8');
for (const table of tables) {
  if (!migration.includes(`ALTER TABLE IF EXISTS public.${table} ENABLE ROW LEVEL SECURITY`)) {
    throw new Error(`Missing RLS migration for ${table}`);
  }
  if (!bootstrap.includes(`'${table}'`)) throw new Error(`Missing bootstrap RLS safeguard for ${table}`);
}
if (!fs.existsSync(path.join(root, 'vercel.json'))) throw new Error('vercel.json must remain present');
console.log('Finance/payroll RLS regression checks passed.');
