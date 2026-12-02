'use strict';
/**
 * A PAID payroll settles employee liabilities internally. It is not automatically
 * a NEW cash expense: the same transfer may already be present in Utilities.
 * This report-only bridge assigns the real (remaining) payroll bank transfer to
 * the payroll's period_end month and deducts the part already posted to Utilities.
 * No Utilities rows or payroll PAID snapshots are created or changed here.
 *
 * A reconciliation row is mandatory for claiming cash has already been booked.
 * Unreviewed payrolls retain the old conservative cash inclusion and are flagged
 * so an administrator can match actual transfers before trusting a report.
 */
function paidPayrollCashEntries(db, from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(to)) || from > to) {
    throw new Error('Periode laporan payroll tidak valid.');
  }
  const rows = db.prepare(`SELECT p.id, p.employee_id, e.name AS employee_name,
      p.period_start, p.period_end, p.net_pay, p.bank_transfer_amount,
      r.utilities_covered_amount, r.actual_payroll_disbursement_amount,
      r.note AS reconciliation_note
    FROM payroll p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN payroll_cash_reconciliations r ON r.payroll_id = p.id
    WHERE p.status = 'PAID' AND p.period_end BETWEEN ? AND ?
    ORDER BY p.period_end, p.id`).all(from, to);
  return rows.map(row => {
    // bank_transfer_amount is the payroll's calculated remaining amount, NOT
    // irrefutable proof that an owner actually sent this additional transfer.
    // Historical cases (OCONG Sep 2026) can be PAID with zero NEW disbursement:
    // Rp838k out and Rp200k refund are already represented in Utilities.
    const expectedTransfer = Number(row.bank_transfer_amount == null ? row.net_pay : row.bank_transfer_amount);
    const reviewed = row.utilities_covered_amount != null;
    const covered = reviewed ? Number(row.utilities_covered_amount) : 0;
    const hasVerifiedCash = row.actual_payroll_disbursement_amount != null;
    const actualDisbursed = hasVerifiedCash
      ? Number(row.actual_payroll_disbursement_amount) : expectedTransfer;
    if (!Number.isFinite(expectedTransfer) || expectedTransfer < 0 ||
        !Number.isFinite(actualDisbursed) || actualDisbursed < 0 ||
        actualDisbursed > expectedTransfer + 0.01 ||
        !Number.isFinite(covered) || covered < 0 ||
        covered > actualDisbursed + 0.01 ||
        (hasVerifiedCash && !reviewed)) {
      throw new Error(`Payroll PAID #${row.id}: rekonsiliasi pembayaran melebihi nominal transfer atau tidak valid.`);
    }
    return {
      payrollId: row.id, employeeId: row.employee_id, employeeName: row.employee_name,
      periodStart: row.period_start, periodEnd: row.period_end,
      bankTransfer: expectedTransfer, actualCashDisbursed: actualDisbursed,
      hasVerifiedCash, alreadyInUtilities: covered,
      additionalCashExpense: Math.max(0, actualDisbursed - covered),
      reviewed, note: row.reconciliation_note || null,
    };
  });
}
function paidPayrollCashSummary(db, from, to) {
  const entries = paidPayrollCashEntries(db, from, to);
  return {
    entries,
    extraCash: entries.reduce((sum, e) => sum + e.additionalCashExpense, 0),
    coveredByUtilities: entries.reduce((sum, e) => sum + e.alreadyInUtilities, 0),
    unreviewed: entries.filter(e => !e.reviewed && e.bankTransfer > 0).map(e => e.payrollId),
  };
}
function payrollCashReportRows(db, from, to) {
  return paidPayrollCashEntries(db, from, to)
    .filter(e => e.additionalCashExpense > 0)
    .map(e => ({
      date: e.periodEnd,
      description: `Transfer gaji Payroll PAID #${e.payrollId} — ${e.employeeName} (belum tercatat di Utilities)`,
      category: 'Gaji dibayar melalui Payroll', type: 'DEBIT',
      amount: e.additionalCashExpense, net_amount: e.additionalCashExpense,
      source: 'PAYROLL_TANPA_UTILITIES',
    }));
}
module.exports = { paidPayrollCashEntries, paidPayrollCashSummary, payrollCashReportRows };
