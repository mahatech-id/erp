-- Read-only audit for actual cash in August / September. NO MUTATION.
-- Bank transfer is NOT the same as net_pay; the transfer may already be in Utilities.
WITH months AS (
  SELECT '2026-08' AS month UNION ALL SELECT '2026-09'
), util AS (
  SELECT SUBSTRING(date,1,7) AS month,
    SUM(CASE WHEN type='DEBIT' THEN amount ELSE -amount END) AS util_net,
    SUM(CASE WHEN type='DEBIT' THEN amount ELSE 0 END) AS util_debit,
    SUM(CASE WHEN type='KREDIT' THEN amount ELSE 0 END) AS util_credit
  FROM public.utilities WHERE date BETWEEN '2026-08-01' AND '2026-09-30'
  GROUP BY SUBSTRING(date,1,7)
), sales AS (
  SELECT SUBSTRING(date,1,7) AS month, SUM(grand_total) AS paid_sales
  FROM public.transactions WHERE date BETWEEN '2026-08-01' AND '2026-09-30'
    AND payment_status='PAID'
  GROUP BY SUBSTRING(date,1,7)
), payrolls AS (
  SELECT SUBSTRING(p.period_end,1,7) AS month,
    SUM(GREATEST(0,COALESCE(p.bank_transfer_amount,p.net_pay,0))) AS bank_transfer,
    SUM(GREATEST(0,COALESCE(r.actual_payroll_disbursement_amount,p.bank_transfer_amount,p.net_pay,0))) AS real_transfer,
    SUM(COALESCE(r.utilities_covered_amount,0)) AS already_in_utilities,
    SUM(GREATEST(0,COALESCE(r.actual_payroll_disbursement_amount,p.bank_transfer_amount,p.net_pay,0)-COALESCE(r.utilities_covered_amount,0))) AS extra_cash,
    COUNT(*) FILTER (WHERE r.payroll_id IS NULL AND COALESCE(p.bank_transfer_amount,p.net_pay,0)>0) AS unreviewed
  FROM public.payroll p LEFT JOIN public.payroll_cash_reconciliations r ON r.payroll_id=p.id
  WHERE p.status='PAID' AND p.period_end BETWEEN '2026-08-01' AND '2026-09-30'
  GROUP BY SUBSTRING(p.period_end,1,7)
)
SELECT m.month, COALESCE(s.paid_sales,0) AS penjualan_paid,
  COALESCE(u.util_debit,0) AS debit_utilities, COALESCE(u.util_credit,0) AS kredit_utilities,
  COALESCE(u.util_net,0) AS utilities_net,
  COALESCE(p.bank_transfer,0) AS total_transfer_tertera_di_payroll,
  COALESCE(p.real_transfer,0) AS transfer_aktual_terverifikasi,
  COALESCE(p.already_in_utilities,0) AS transfer_sudah_tercatat,
  COALESCE(p.extra_cash,0) AS transfer_belum_di_utilities,
  COALESCE(u.util_net,0)+COALESCE(p.extra_cash,0) AS total_pengeluaran_tanpa_duplikasi,
  COALESCE(s.paid_sales,0)-COALESCE(u.util_net,0)-COALESCE(p.extra_cash,0) AS pendapatan_bersih_kas,
  COALESCE(p.unreviewed,0) AS payroll_belum_direkonsiliasi
FROM months m LEFT JOIN util u ON u.month=m.month
LEFT JOIN sales s ON s.month=m.month LEFT JOIN payrolls p ON p.month=m.month
ORDER BY m.month;

SELECT p.id AS payroll_id, e.name, p.period_start, p.period_end,
  p.status, p.net_pay, p.bank_transfer_amount,
  r.actual_payroll_disbursement_amount AS override_transfer_aktual,
  r.utilities_covered_amount AS nominal_sudah_di_utilities,
  GREATEST(0,COALESCE(r.actual_payroll_disbursement_amount,p.bank_transfer_amount,p.net_pay,0)-COALESCE(r.utilities_covered_amount,0)) AS tambahan_pengeluaran,
  r.note
FROM public.payroll p JOIN public.employees e ON e.id=p.employee_id
LEFT JOIN public.payroll_cash_reconciliations r ON r.payroll_id=p.id
WHERE p.status='PAID' AND p.period_end BETWEEN '2026-08-01' AND '2026-09-30'
ORDER BY p.period_end,e.name;

-- This third query verifies which salary transfers (NOT weekly allowances)
-- are already in Utilities. Review before marking a payroll as fully covered.
SELECT SUBSTRING(u.date,1,7) AS month, e.name AS pegawai,
  u.id AS utilities_id, u.date, u.type, u.category, u.amount,
  u.payroll_kind, u.description
FROM public.utilities u LEFT JOIN public.employees e ON e.id=u.employee_id
WHERE u.date BETWEEN '2026-08-01' AND '2026-09-30'
  AND (LOWER(COALESCE(u.category,'')) LIKE '%gaji%'
       OR LOWER(COALESCE(u.description,'')) LIKE '%gaji%'
       OR LOWER(COALESCE(u.description,'')) LIKE '%payroll%')
ORDER BY u.date,u.id;
