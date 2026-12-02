-- MAHADIMSUM POS / Vercel + Supabase / one-time historical OT correction
-- Run ONCE in Supabase SQL Editor after backing up the database.
-- Recalculates ONLY overtime_minutes on completed attendance records with valid
-- clock times. Clock In/Out, date, late_minutes, status, photos, materials and
-- stock remain unchanged. Also updates ONLY non-PAID saved payroll whose
-- period includes a corrected attendance row; PAID payroll is never modified.
-- This is idempotent: running again makes no further change.
-- Policy mirrors src/services/attendance-time.js (default 8h work,
-- minimum 60m extra OT, paid only in full 60-minute blocks).

BEGIN;

-- Capture the existing OT and new OT before updating, so the payroll change is
-- limited to the affected periods and we can inspect the differences below.
CREATE TEMP TABLE maha_ot_20261028_changes ON COMMIT DROP AS
WITH config AS (
  SELECT
    CASE WHEN (SELECT value FROM public.settings WHERE key = 'MINIMUM_WORK_HOURS_PER_DAY') ~ '^[0-9]+(\.[0-9]+)?$'
         THEN CASE WHEN (SELECT value FROM public.settings WHERE key = 'MINIMUM_WORK_HOURS_PER_DAY')::numeric > 0
                   THEN (SELECT value FROM public.settings WHERE key = 'MINIMUM_WORK_HOURS_PER_DAY')::numeric * 60
                   ELSE 480 END
         ELSE 480 END AS required_minutes,
    CASE WHEN (SELECT value FROM public.settings WHERE key = 'MINIMUM_OVERTIME_MINUTES') ~ '^[0-9]+(\.[0-9]+)?$'
         THEN GREATEST((SELECT value FROM public.settings WHERE key = 'MINIMUM_OVERTIME_MINUTES')::numeric, 0)
         ELSE 60 END AS minimum_ot_minutes
), duration AS (
  SELECT a.id, a.employee_id, a.date, a.check_in, a.check_out,
         a.overtime_minutes AS old_ot,
         CASE WHEN a.check_out::time < a.check_in::time
           THEN EXTRACT(EPOCH FROM (a.check_out::time - a.check_in::time)) + 86400
           ELSE EXTRACT(EPOCH FROM (a.check_out::time - a.check_in::time))
         END AS worked_seconds,
         cfg.required_minutes, cfg.minimum_ot_minutes
  FROM public.attendance a
  CROSS JOIN config cfg
  WHERE a.check_in ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
    AND a.check_out ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
), computed AS (
  SELECT *, GREATEST(0, worked_seconds - required_minutes * 60) AS extra_seconds
  FROM duration
)
SELECT id, employee_id, date, check_in, check_out, old_ot,
       CASE WHEN extra_seconds < minimum_ot_minutes * 60 OR extra_seconds < 3600
            THEN 0
            ELSE FLOOR(extra_seconds / 3600)::integer * 60
       END AS new_ot
FROM computed;

-- Read the affected rows in the SQL Editor result. Iki 2026-10-25 should
-- report 60 -> 0, assuming that row still exists in the database.
SELECT id, employee_id, date, check_in, check_out, old_ot, new_ot
FROM maha_ot_20261028_changes
WHERE old_ot IS DISTINCT FROM new_ot
ORDER BY date DESC, employee_id;

UPDATE public.attendance a
SET overtime_minutes = c.new_ot
FROM maha_ot_20261028_changes c
WHERE a.id = c.id AND a.overtime_minutes IS DISTINCT FROM c.new_ot;

-- Refresh only the overtime financial component for existing unpaid payroll.
-- The net total changes by exactly the difference in overtime_total; all
-- other salary components are preserved. The rate is from the employee record
-- (when nonzero), otherwise the configured hourly fallback.
WITH configured_rate AS (
  SELECT CASE WHEN (SELECT value FROM public.settings WHERE key = 'OVERTIME_RATE_PER_HOUR') ~ '^[0-9]+(\.[0-9]+)?$'
     THEN (SELECT value FROM public.settings WHERE key = 'OVERTIME_RATE_PER_HOUR')::numeric
     ELSE 0 END AS hourly_rate
), affected_payroll AS (
  SELECT p.id, p.employee_id, p.period_start, p.period_end,
         p.overtime_total AS old_total, p.net_pay AS old_net,
         COALESCE(NULLIF(e.overtime_rate, 0)::numeric, cr.hourly_rate) AS hourly_rate
  FROM public.payroll p
  JOIN public.employees e ON e.id = p.employee_id
  CROSS JOIN configured_rate cr
  WHERE p.status NOT IN ('PAID','CANCELED')
    AND EXISTS (
      SELECT 1 FROM maha_ot_20261028_changes c
      WHERE c.employee_id = p.employee_id
        AND c.date BETWEEN p.period_start AND p.period_end
        AND c.old_ot IS DISTINCT FROM c.new_ot
    )
), calculated_payroll AS (
  SELECT p.id, p.old_total, p.old_net,
         COALESCE(SUM(FLOOR(GREATEST(COALESCE(a.overtime_minutes, 0), 0)::numeric / 60) * p.hourly_rate), 0) AS new_total
  FROM affected_payroll p
  LEFT JOIN public.attendance a
    ON a.employee_id = p.employee_id AND a.date BETWEEN p.period_start AND p.period_end
  GROUP BY p.id, p.old_total, p.old_net
)
UPDATE public.payroll p
SET overtime_total = c.new_total,
    net_pay = c.old_net + (c.new_total - c.old_total)
FROM calculated_payroll c
WHERE p.id = c.id AND p.status NOT IN ('PAID','CANCELED')
  AND p.overtime_total IS DISTINCT FROM c.new_total;

-- Final verification of the example (empty if the row was purged).
SELECT e.name, a.date, a.check_in, a.check_out, a.late_minutes, a.overtime_minutes
FROM public.attendance a
JOIN public.employees e ON e.id = a.employee_id
WHERE a.date = '2026-10-25' AND LOWER(e.name) = 'iki';

COMMIT;
