-- Supabase Security Advisor hardening for MAHADIMSUM POS.
-- Idempotent. Denies direct PostgREST access to anon/authenticated while preserving
-- trusted server access via the database owner/BYPASSRLS connection.
DO $policies$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'app_sessions',
    'background_job_locks',
    'business_owners',
    'employee_location_events',
    'employee_location_push_subscriptions',
    'employee_location_status',
    'mahadimsum_aug2026_cleanup_archive',
    'mahadimsum_cleanup_runs',
    'owner_financial_entries',
    'owner_profit_batch_items',
    'owner_profit_batches',
    'payroll_cancellations',
    'payroll_cash_reconciliations',
    'payroll_legacy_utility_credits',
    'payroll_snapshots',
    'payroll_utility_settlements',
    'qris_provider_sessions',
    'transaction_adjustment_classifications',
    'utilities_edit_history'
  ] LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='deny_direct_api_access') THEN
        EXECUTE format('CREATE POLICY deny_direct_api_access ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)', t);
      END IF;
    END IF;
  END LOOP;
END
$policies$;

-- Add indexes only when no valid, non-partial index already has the FK columns
-- as its leading columns. This avoids duplicate indexes and keeps existing indexes.
DO $fk_indexes$
DECLARE c RECORD; cols TEXT; idx_name TEXT;
BEGIN
  FOR c IN
    SELECT con.oid, con.conname, con.conrelid, con.conkey, cls.relname AS table_name
    FROM pg_constraint con
    JOIN pg_class cls ON cls.oid=con.conrelid
    JOIN pg_namespace ns ON ns.oid=cls.relnamespace
    WHERE con.contype='f' AND ns.nspname='public'
      AND con.conname = ANY (ARRAY[
        'addons_inventory_item_id_fkey',
        'audit_log_actor_id_fkey',
        'employee_location_events_paired_exit_id_fkey',
        'employee_location_status_outside_event_id_fkey',
        'menu_addons_addon_id_fkey',
        'owner_financial_entries_created_by_fkey',
        'owner_financial_entries_profit_batch_id_fkey',
        'owner_profit_batch_items_owner_id_fkey',
        'owner_profit_batches_created_by_fkey',
        'payroll_approved_by_fkey',
        'payroll_employee_id_fkey',
        'payroll_cancellations_actor_id_fkey',
        'payroll_legacy_utility_credits_payroll_id_fkey',
        'payroll_utility_settlements_employee_id_fkey',
        'recipe_items_inventory_item_id_fkey',
        'recipe_items_recipe_id_fkey',
        'recipes_menu_id_fkey',
        'role_permissions_permission_id_fkey',
        'schedules_employee_id_fkey',
        'stock_movements_created_by_fkey',
        'transaction_adjustment_classifications_updated_by_fkey',
        'transaction_item_addons_addon_id_fkey',
        'transaction_item_addons_inventory_item_id_fkey',
        'transaction_item_addons_transaction_item_id_fkey',
        'transaction_items_menu_id_fkey',
        'transaction_items_recipe_id_fkey',
        'transaction_items_transaction_id_fkey',
        'transactions_cashier_id_fkey',
        'users_employee_id_fkey',
        'users_role_id_fkey',
        'utilities_created_by_fkey',
        'utilities_employee_id_fkey',
        'utilities_related_utility_id_fkey',
        'utilities_edit_history_actor_id_fkey'
      ])
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_index i
      WHERE i.indrelid=c.conrelid AND i.indisvalid AND i.indpred IS NULL
        AND (SELECT array_agg(k.attnum ORDER BY k.ord)
             FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum,ord)
             WHERE k.ord <= cardinality(c.conkey)) = c.conkey
    ) THEN
      SELECT string_agg(format('%I', a.attname), ', ' ORDER BY k.ord)
        INTO cols
      FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum,ord)
      JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum;
      idx_name := left('idx_fk_' || c.table_name || '_' || replace(c.conname, '_fkey', ''), 63);
      EXECUTE format('CREATE INDEX %I ON public.%I (%s)', idx_name, c.table_name, cols);
    END IF;
  END LOOP;
END
$fk_indexes$;
