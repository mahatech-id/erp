/**
 * Real salary payments made outside the payroll screen.
 * They are cash Utilities records, NOT deductions or synthetic credits.
 * A linked actual refund offsets its original salary/allowance transfer.
 * Any separately paid weekly allowance stays in the TUNJANGAN ledger.
 */
function externalSalaryPayments(db, employeeId, periodStart, periodEnd) {
  const rows = db.prepare(`SELECT id, date, description, category, type, amount,
      payroll_kind, payroll_id, related_utility_id
    FROM utilities WHERE employee_id = ? AND date BETWEEN ? AND ?
      AND payroll_id IS NULL
    ORDER BY date, id`).all(employeeId, periodStart, periodEnd);
  const paid = rows.filter(u => u.type === 'DEBIT'
    && String(u.category || '').trim().toLowerCase() === 'gaji'
    && u.payroll_kind === 'NON_PAYROLL');
  const salaryIds = new Set(paid.map(u => String(u.id)));
  const refunds = rows.filter(u => u.type === 'KREDIT'
    && u.payroll_kind === 'NON_PAYROLL'
    && u.related_utility_id != null
    && salaryIds.has(String(u.related_utility_id)));
  for (const u of [...paid, ...refunds]) {
    const amount = Number(u.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error(`Utilities pembayaran gaji historis #${u.id}: nominal tidak valid.`);
  }
  const cashOut = paid.reduce((s,u)=>s+Number(u.amount),0);
  const cashRefund = refunds.reduce((s,u)=>s+Number(u.amount),0);
  if (cashRefund > cashOut + 0.01) throw new Error('Pengembalian historis gaji melebihi pembayaran asli; audit Utilities dahulu.');
  return {
    cashOut, cashRefund, netPaid:cashOut-cashRefund,
    paymentUtilitiesIds:paid.map(u=>u.id), refundUtilitiesIds:refunds.map(u=>u.id),
  };
}
module.exports = { externalSalaryPayments };
