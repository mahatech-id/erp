-- MAHADIMSUM POS • one-time legacy spelling normalization: CANCELLED -> CANCELED
-- Run from Supabase SQL Editor AFTER making a database backup.
-- This ONLY updates transactions.payment_status where exactly CANCELLED.
-- It does NOT delete any row, modify accounts, change stock movements or mark anything PAID.
-- Old audit records deliberately remain unchanged to preserve what occurred historically.
-- A canceled QRIS can still become PAID later ONLY after validated provider confirmation.

-- Inspect before running the UPDATE below:
SELECT payment_status, COUNT(*) AS transaction_count
FROM public.transactions
WHERE payment_status IN ('CANCELLED', 'CANCELED')
GROUP BY payment_status ORDER BY payment_status;

BEGIN;
UPDATE public.transactions
SET payment_status = 'CANCELED'
WHERE payment_status = 'CANCELLED';

SELECT payment_status, COUNT(*) AS transaction_count
FROM public.transactions
WHERE payment_status IN ('CANCELLED', 'CANCELED')
GROUP BY payment_status ORDER BY payment_status;
COMMIT;
