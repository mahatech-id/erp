-- MAHADIMSUM POS | READ-ONLY | Ocong September payment, refund, allowances
-- No database writes. Compare against known cash events before running migration.
SELECT u.id, e.name AS employee_name, u.date, u.category, u.type,
       u.amount, u.payroll_kind, u.related_utility_id, u.description
FROM public.utilities u
JOIN public.employees e ON e.id=u.employee_id
WHERE LOWER(BTRIM(e.name))='ocong'
  AND u.date>='2026-09-01' AND u.date<='2026-09-30'
  AND (u.id IN (451,497,569,562) OR LOWER(BTRIM(u.category)) IN ('gaji','tunjangan'))
ORDER BY u.date, u.id;

SELECT p.id,p.period_start,p.period_end,p.status,p.net_pay,p.bank_transfer_amount
FROM public.payroll p JOIN public.employees e ON e.id=p.employee_id
WHERE LOWER(BTRIM(e.name))='ocong'
  AND p.period_start<='2026-09-30' AND p.period_end>='2026-09-01'
ORDER BY p.id;
