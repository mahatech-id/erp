SELECT code,name,schema_name,active FROM public.maha_branches ORDER BY id;
SELECT u.username,r.name AS role,u.active FROM public.users u JOIN public.roles r ON r.id=u.role_id WHERE u.username IN ('admin','superadmin');
SELECT COUNT(*) AS transactions, COALESCE(SUM(paid_amount),0) AS paid_amount FROM public.transactions;
SELECT id,name,current_stock FROM public.inventory_items ORDER BY id;
SELECT COUNT(*) AS paid_payroll,COALESCE(SUM(net_pay),0) AS net_pay FROM public.payroll WHERE status='PAID';
-- No FK from a branch schema may point to public or another branch schema.
SELECT n.nspname AS source_schema,t.relname AS source_table,fn.nspname AS referenced_schema,c.conname
FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
JOIN pg_class ft ON ft.oid=c.confrelid JOIN pg_namespace fn ON fn.oid=ft.relnamespace
WHERE c.contype='f' AND n.nspname LIKE 'maha_branch_%' AND n.nspname<>fn.nspname;

-- Verify pending QRIS invoices lacking merchant snapshot (must be manually verified):
SELECT COUNT(*) AS legacy_pending_without_mid FROM public.transactions
WHERE payment_method='QRIS' AND payment_status='PENDING'
  AND qris_contract_id IS NOT NULL AND NULLIF(qris_merchant_mid,'') IS NULL;
-- Verify branch schemas contain independent settings/transactions, where provisioned:
SELECT n.nspname AS schema_name,
 SUM(CASE WHEN t.tablename='settings' THEN 1 ELSE 0 END) AS settings_tables,
 SUM(CASE WHEN t.tablename='transactions' THEN 1 ELSE 0 END) AS transaction_tables
FROM pg_namespace n LEFT JOIN pg_tables t ON t.schemaname=n.nspname
WHERE n.nspname='public' OR n.nspname LIKE 'maha_branch_%'
GROUP BY n.nspname ORDER BY n.nspname;
