'use strict';
const {nonCashSql}=require('./allowance-offsets');

// Repayment ledger is authoritative for Owner reimbursements. A linked Utility
// remains visible in Utilities but is not a Dashboard operating cash expense.
function isAdvanceRepaymentUtility(u) {
  return Boolean(u.advance_repayment) || String(u.category||'').trim().toLowerCase()==='pengembalian dana talangan';
}
function dashboardUtilityRows(db, from, to) {
  return db.prepare(`SELECT id, date, category, description, type, amount, funding_source,
    ${nonCashSql()} AS allowance_offset,
    EXISTS (SELECT 1 FROM owner_financial_entries f WHERE f.utility_id=utilities.id
      AND f.entry_type='ADVANCE_REPAYMENT') AS advance_repayment
    FROM utilities WHERE date BETWEEN ? AND ? ORDER BY date, id`).all(from, to);
}
// The same rows drive the KPI and its detail table. Owner finance and restock
// are reference ledgers, not extra operating expenses; do not union them here.
function dashboardExpenseDetails(db, from, to, payrollCash) {
  const utilities = dashboardUtilityRows(db, from, to);
  const rows = utilities.filter(u=>!u.allowance_offset && !isAdvanceRepaymentUtility(u) && u.funding_source!=='OWNER_ADVANCE').map(u => {
    const amount = Number(u.amount);
    return { id: `utility:${u.id}`, date: u.date, category: u.category || 'Lain-lain',
      description: u.description || '', type: u.type, net_amount: u.type === 'DEBIT' ? amount : -amount };
  });
  const utilitiesNet = rows.reduce((sum, row) => sum + row.net_amount, 0);
  for (const entry of payrollCash.entries) {
    if (entry.additionalCashExpense <= 0) continue;
    rows.push({ id: `payroll:${entry.payrollId}`, date: entry.periodEnd, category: 'Gaji Payroll',
      description: `Gaji ${entry.employeeName} — Payroll #${entry.payrollId} (periode berakhir ${entry.periodEnd})`,
      type: 'DEBIT', net_amount: entry.additionalCashExpense });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id, undefined, {numeric:true}));
  return { utilitiesNet, rows };
}
module.exports = { dashboardExpenseDetails, dashboardUtilityRows, isAdvanceRepaymentUtility };
