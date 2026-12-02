const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const migration = fs.readFileSync(path.join(root, 'src/db/migrations/20261112_security_advisor_hardening.sql'), 'utf8');
const bootstrap = fs.readFileSync(path.join(root, 'src/db/bootstrap.js'), 'utf8');
const tables = ["app_sessions", "background_job_locks", "business_owners", "employee_location_events", "employee_location_push_subscriptions", "employee_location_status", "mahadimsum_aug2026_cleanup_archive", "mahadimsum_cleanup_runs", "owner_financial_entries", "owner_profit_batch_items", "owner_profit_batches", "payroll_cancellations", "payroll_cash_reconciliations", "payroll_legacy_utility_credits", "payroll_snapshots", "payroll_utility_settlements", "qris_provider_sessions", "transaction_adjustment_classifications", "utilities_edit_history"];
const fks = ["addons_inventory_item_id_fkey", "audit_log_actor_id_fkey", "employee_location_events_paired_exit_id_fkey", "employee_location_status_outside_event_id_fkey", "menu_addons_addon_id_fkey", "owner_financial_entries_created_by_fkey", "owner_financial_entries_profit_batch_id_fkey", "owner_profit_batch_items_owner_id_fkey", "owner_profit_batches_created_by_fkey", "payroll_approved_by_fkey", "payroll_employee_id_fkey", "payroll_cancellations_actor_id_fkey", "payroll_legacy_utility_credits_payroll_id_fkey", "payroll_utility_settlements_employee_id_fkey", "recipe_items_inventory_item_id_fkey", "recipe_items_recipe_id_fkey", "recipes_menu_id_fkey", "role_permissions_permission_id_fkey", "schedules_employee_id_fkey", "stock_movements_created_by_fkey", "transaction_adjustment_classifications_updated_by_fkey", "transaction_item_addons_addon_id_fkey", "transaction_item_addons_inventory_item_id_fkey", "transaction_item_addons_transaction_item_id_fkey", "transaction_items_menu_id_fkey", "transaction_items_recipe_id_fkey", "transaction_items_transaction_id_fkey", "transactions_cashier_id_fkey", "users_employee_id_fkey", "users_role_id_fkey", "utilities_created_by_fkey", "utilities_employee_id_fkey", "utilities_related_utility_id_fkey", "utilities_edit_history_actor_id_fkey"];
for (const table of tables) {
  if (!migration.includes(`'${table}'`)) throw new Error(`Missing RLS policy target: ${table}`);
}
for (const fk of fks) {
  if (!migration.includes(`'${fk}'`)) throw new Error(`Missing FK index target: ${fk}`);
}
if (!migration.includes('TO anon, authenticated USING (false) WITH CHECK (false)')) throw new Error('Direct API deny policy missing');
if (!migration.includes('indisvalid') || !migration.includes('indpred IS NULL')) throw new Error('Existing-index coverage check missing');
if (!bootstrap.includes('20261112_security_advisor_hardening.sql')) throw new Error('db:setup does not execute Advisor hardening migration');
if (!fs.existsSync(path.join(root, 'vercel.json'))) throw new Error('vercel.json must remain present');
console.log('Supabase Security Advisor hardening regression checks passed.');
