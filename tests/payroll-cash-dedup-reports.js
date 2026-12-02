'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const { paidPayrollCashEntries, paidPayrollCashSummary, payrollCashReportRows } = require('../src/services/payroll-cash-reconciliation');
const paidRows = [
 {id:22,employee_id:2,employee_name:'OCONG',period_start:'2026-08-01',period_end:'2026-08-31',net_pay:1090000,bank_transfer_amount:1090000,utilities_covered_amount:1090000,reconciliation_note:'Agustus sudah seluruhnya dibayar melalui Utilities'},
 {id:23,employee_id:1,employee_name:'IKI',period_start:'2026-08-01',period_end:'2026-08-31',net_pay:900000,bank_transfer_amount:900000,utilities_covered_amount:900000,reconciliation_note:'Agustus sudah seluruhnya dibayar melalui Utilities'},
 {id:24,employee_id:2,employee_name:'OCONG',period_start:'2026-09-01',period_end:'2026-09-30',net_pay:930000,bank_transfer_amount:292000,utilities_covered_amount:0,actual_payroll_disbursement_amount:0,reconciliation_note:'Ocong September: tidak ada transfer tambahan; transfer 838k, refund 200k sudah di Utilities'},
 {id:25,employee_id:1,employee_name:'IKI',period_start:'2026-09-01',period_end:'2026-09-30',net_pay:899000,bank_transfer_amount:899000,utilities_covered_amount:0,reconciliation_note:'Iki September: sudah PAID, belum ada di Utilities'},
];
function fakeDb(rows) {return {prepare(sql){assert.match(sql,/LEFT JOIN payroll_cash_reconciliations/);return {all(from,to){return rows.filter(r => r.period_end>=from && r.period_end<=to);}};}};}
let db=fakeDb(paidRows);
let aug=paidPayrollCashSummary(db,'2026-08-01','2026-08-31');
assert.equal(aug.extraCash,0);
assert.equal(aug.coveredByUtilities,1990000);
assert.equal(aug.unreviewed.length,0);
assert.equal(8229000 - 6836010 - aug.extraCash,1392990);
let sep=paidPayrollCashSummary(db,'2026-09-01','2026-09-30');
assert.equal(sep.extraCash,899000);
assert.equal(sep.coveredByUtilities,0);
assert.equal(sep.unreviewed.length,0);
assert.equal(sep.entries.find(r=>r.employeeName==='OCONG').bankTransfer,292000);
assert.equal(sep.entries.find(r=>r.employeeName==='OCONG').actualCashDisbursed,0);
assert.equal(sep.entries.find(r=>r.employeeName==='OCONG').additionalCashExpense,0);
assert.equal(7879472+sep.extraCash,8778472);
assert.equal(7284000-(7879472+sep.extraCash),-1494472);
const rows=payrollCashReportRows(db,'2026-09-01','2026-09-30');
assert.equal(rows.length,1);
assert.equal(rows[0].amount,899000);
assert.match(rows[0].description,/IKI/);
assert.deepEqual(paidPayrollCashEntries(db,'2026-08-01','2026-08-31').map(r=>r.additionalCashExpense),[0,0]);
let unmapped=paidRows.map(r=>r.id===24?{...r,utilities_covered_amount:null,actual_payroll_disbursement_amount:null,reconciliation_note:null}:r);
const needsAudit=paidPayrollCashSummary(fakeDb(unmapped),'2026-09-01','2026-09-30');
assert.deepEqual(needsAudit.unreviewed,[24]);
assert.equal(needsAudit.extraCash,1191000,'Do not silently claim payroll bank transfer has been recorded in Utilities.');
assert.throws(()=>paidPayrollCashSummary(fakeDb([{...paidRows[3],utilities_covered_amount:950000}]),'2026-09-01','2026-09-30'),/melebihi nominal/);
assert.throws(()=>paidPayrollCashSummary(fakeDb([{...paidRows[2],actual_payroll_disbursement_amount:300000}]),'2026-09-01','2026-09-30'),/melebihi nominal/);
assert.throws(()=>paidPayrollCashSummary(fakeDb([{...paidRows[2],utilities_covered_amount:292000}]),'2026-09-01','2026-09-30'),/melebihi nominal/);
assert.throws(()=>paidPayrollCashSummary(db,'2026-09-31','2026-09-01'),/Periode/);
const admin=fs.readFileSync(path.join(root,'src/routes/admin.js'),'utf8');
assert.ok(admin.includes('paidPayrollCashSummary(db, from, to)'));
assert.ok(admin.includes('payrollCashReportRows(db, from, to)'));
assert.ok(!admin.includes('SUM(net_pay),0) as total FROM payroll'));
assert.match(admin,/summary\.payrollCashExtra = payrollCash\.extraCash/);
assert.match(admin,/utilitiesNet \+ payrollCash\.extraCash/);
assert.match(admin,/monthlySummary/);
const migration=fs.readFileSync(path.join(root,'src/db/migrations/20261112_payroll_cash_dedup_reports.sql'),'utf8');
assert.match(migration,/ENABLE ROW LEVEL SECURITY/);
assert.match(migration,/REVOKE ALL/);
const guard=fs.readFileSync(path.join(root,'src/db/diagnostics/20261112_reconcile_cash_aug_sep_GUARDED.sql'),'utf8');
assert.ok(guard.includes('6836010') && guard.includes('899000'));
assert.ok(!/UPDATE\s+public\.payroll\b/i.test(guard));
assert.ok(!/INSERT\s+INTO\s+public\.utilities\b/i.test(guard));
assert.ok(guard.includes('actual_payroll_disbursement_amount'));
assert.ok(guard.includes('497') && guard.includes('451'));
console.log('PASS payroll cash dedup: August, September Iki+Ocong, unreviewed detection, validations, report consistency.');
