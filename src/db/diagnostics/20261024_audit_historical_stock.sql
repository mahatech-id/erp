-- MAHADIMSUM POS — READ-ONLY AUDIT OF STOCK POLICY BY TRANSACTION ORIGIN
-- Updated 24 October 2026. Execute each SELECT separately in Supabase SQL Editor.
-- CURRENT POLICY: POS + MANUAL deduct inventory; BULK + direct SQL imports do not.
-- Old SQL imports may have type='MANUAL'. Identify them by idempotency_key,
-- not by type alone. Old pre-upgrade Bulk rows may also have type='MANUAL'.
-- This file contains NO mutations and does not recover existing stock.
-- WARNING: The previously generated general MANUAL stock restore script must
-- NOT be run on new stock-bearing Input Manual transactions; it may over-restock.

-- 1. Transaction count and net inventory movements by persisted source.
SELECT
  CASE WHEN t.idempotency_key LIKE 'IMPORT-BULK-MANUAL3-AGU2026-%'
       THEN 'SQL_IMPORT_202608'
       ELSE t.type END AS transaction_source,
  COUNT(DISTINCT t.id) AS transaction_count,
  COUNT(sm.id) AS stock_movement_count,
  COALESCE(SUM(CASE WHEN sm.quantity < 0 THEN sm.quantity ELSE 0 END),0) AS stock_deducted,
  COALESCE(SUM(CASE WHEN sm.quantity > 0 THEN sm.quantity ELSE 0 END),0) AS stock_returned,
  COALESCE(SUM(sm.quantity),0) AS stock_net_movement
FROM public.transactions t
LEFT JOIN public.stock_movements sm ON sm.reference_id = t.trx_no
GROUP BY 1
ORDER BY 1;

-- 2. Unexpected movements: new Bulk transactions and known direct SQL imports
-- should have zero stock_movements (except corrective movements from older bugs).
SELECT t.trx_no, t.date, t.type, t.payment_status, t.idempotency_key,
       ii.name AS inventory_item, sm.type AS movement_type,
       sm.quantity, sm.note, sm.created_at
FROM public.transactions t
JOIN public.stock_movements sm ON sm.reference_id = t.trx_no
JOIN public.inventory_items ii ON ii.id = sm.inventory_item_id
WHERE t.type = 'BULK'
   OR t.idempotency_key LIKE 'IMPORT-BULK-MANUAL3-AGU2026-%'
ORDER BY sm.id DESC LIMIT 500;

-- 3. Input Manual movements are expected only if entered through the
-- stock-bearing Input Manual flow. Legacy rows require a source-specific review.
SELECT t.trx_no, t.date, t.payment_status, t.idempotency_key,
       sm.type AS movement_type, ii.name AS inventory_item,
       sm.quantity, sm.before_stock, sm.after_stock, sm.created_at
FROM public.transactions t
JOIN public.stock_movements sm ON sm.reference_id = t.trx_no
JOIN public.inventory_items ii ON ii.id = sm.inventory_item_id
WHERE t.type = 'MANUAL'
ORDER BY sm.id DESC LIMIT 500;

-- 4. Known SQL import batch: verify it did not deduct any stock.
SELECT COUNT(DISTINCT t.id) AS sql_import_transactions,
       COUNT(sm.id) AS linked_stock_movements,
       COALESCE(SUM(sm.quantity),0) AS net_stock_movement
FROM public.transactions t
LEFT JOIN public.stock_movements sm ON sm.reference_id = t.trx_no
WHERE t.idempotency_key LIKE 'IMPORT-BULK-MANUAL3-AGU2026-%';

-- 5. Custom PostgreSQL triggers can mutate stock even when SQL import does not.
SELECT ns.nspname AS schema_name, c.relname AS table_name,
       tr.tgname AS trigger_name,
       pg_get_triggerdef(tr.oid,true) AS definition,
       p.proname AS function_name
FROM pg_catalog.pg_trigger tr
JOIN pg_catalog.pg_class c ON c.oid = tr.tgrelid
JOIN pg_catalog.pg_namespace ns ON ns.oid = c.relnamespace
JOIN pg_catalog.pg_proc p ON p.oid = tr.tgfoid
WHERE NOT tr.tgisinternal AND ns.nspname = 'public'
  AND c.relname IN ('transactions','transaction_items','transaction_item_addons',
                    'inventory_items','stock_movements')
ORDER BY c.relname,tr.tgname;
