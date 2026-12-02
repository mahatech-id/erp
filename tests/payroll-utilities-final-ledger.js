const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const { classifyUtility, validatePayrollKind, utilityLedger, capUtilitySettlement } = require('../src/services/payroll-utilities');
let cash=[], settled=[], payrolls=[];
const db={prepare(sql){return {
  get(...args) {
    if (sql.includes('SELECT p.id FROM payroll p')) {
      const missing=payrolls.find(p=>p.employee_id===args[0] && p.status==='PAID' && p.period_end<args[1] && Math.abs(p.utilities_deduction_total)>0.01 && !settled.some(s=>s.payroll_id===p.id));
      return missing || null;
    }
    throw Error('Unexpected GET: '+sql);
  },
  all(...args) {
    if (sql.includes('FROM utilities WHERE employee_id')) return cash.filter(x=>x.employee_id===args[0] && x.date<=args[1] && !x.payroll_id).sort((a,b)=>a.date.localeCompare(b.date)||a.id-b.id);
    if (sql.includes('SELECT id, period_start, period_end FROM payroll')) return payrolls.filter(p=>p.employee_id===args[0] && p.status==='PAID' && p.period_end<args[1]);
    if (sql.includes('FROM payroll_utility_settlements ps')) return settled.filter(s=>payrolls.some(p=>p.id===s.payroll_id && p.status==='PAID' && p.employee_id===args[0] && p.period_end<args[1]));
    throw Error('Unexpected ALL: '+sql);
  },
};}};
const ledger=(from,to)=>utilityLedger(db,3,from,to);
function ut(id,date,kind,type,amount,category=kind) {return {id,employee_id:3,date,type,amount,category,description:category,payroll_kind:kind,payroll_id:null};}
cash=[ut(1,'2026-10-08','KASBON','DEBIT',100000),ut(2,'2026-10-11','KASBON','DEBIT',25000),
      ut(3,'2026-10-18','TUNJANGAN','DEBIT',121000),ut(4,'2026-10-24','KASBON','KREDIT',30000)];
let x=ledger('2026-10-01','2026-10-31');
assert.equal(x.byKind.KASBON,95000);assert.equal(x.byKind.TUNJANGAN,121000);
assert.equal(x.utilitiesDeductionTotal,216000);assert.equal(x.utilityDebitTotal,246000);
assert.equal(x.utilityCreditTotal,30000);
let capped=capUtilitySettlement(x,1124167);
assert.equal(capped.utilitiesDeductionTotal,216000);
assert.equal(1124167-capped.utilitiesDeductionTotal,908167);
// The paid settlement is INTERNAL, never a KREDIT in cash entries.
const originals=cash.map(u=>({...u}));
settled=[{payroll_id:5,payroll_kind:'KASBON',amount_signed:95000},{payroll_id:5,payroll_kind:'TUNJANGAN',amount_signed:121000}];
payrolls=[{id:5,employee_id:3,status:'PAID',period_start:'2026-10-01',period_end:'2026-10-31',utilities_deduction_total:216000}];
assert.equal(ledger('2026-11-01','2026-11-30').utilitiesDeductionTotal,0,'October loans/allowances cannot be deducted twice');
assert.deepEqual(cash,originals,'Mark Paid must not create cash ledger entries');
// Over-repayment of a separate Mines invoice becomes employee credit carried into November.
cash.push(ut(5,'2026-11-02','MINES','DEBIT',50000),ut(6,'2026-11-04','MINES','KREDIT',70000));
x=ledger('2026-11-01','2026-11-30');
assert.equal(x.byKind.MINES,-20000);assert.equal(x.utilitiesDeductionTotal,-20000);
assert.equal(100000-x.utilitiesDeductionTotal,120000,'credit excess increases pay owed, not cash revenue');
settled.push({payroll_id:6,payroll_kind:'MINES',amount_signed:-20000});
payrolls.push({id:6,employee_id:3,status:'PAID',period_start:'2026-11-01',period_end:'2026-11-30',utilities_deduction_total:-20000});
assert.equal(ledger('2026-12-01','2026-12-31').utilitiesDeductionTotal,0,'employee credit not paid twice');
// Canceling PAID releases settlements; original DEBIT / manual KREDIT persist.
payrolls[0].status='CANCELED';
assert.equal(ledger('2026-12-01','2026-12-31').utilitiesDeductionTotal,0, 'canceled October debt stays assigned to October until the October payroll is re-finalized');
assert.equal(ledger('2026-10-01','2026-10-31').byKind.KASBON,95000, 'canceled October loan remains owed in its original billing month');
// Debt greater than earned wages: DO NOT mark all debt repaid.
cash=[ut(7,'2027-01-01','KASBON','DEBIT',300000)];settled=[];payrolls=[];
x=capUtilitySettlement(ledger('2027-01-01','2027-01-31'),50000);
assert.equal(x.utilitiesDeductionTotal,50000);
assert.equal(x.deferredUtilityDebt,250000);
assert.equal(x.utilityDeductionItems.reduce((n,u)=>n+u.amount,0),50000);
settled=[{payroll_id:7,payroll_kind:'KASBON',amount_signed:50000}];
payrolls=[{id:7,employee_id:3,status:'PAID',period_start:'2027-01-01',period_end:'2027-01-31',utilities_deduction_total:50000}];
assert.equal(ledger('2027-02-01','2027-02-28').utilitiesDeductionTotal,250000);
// Manual credit against a paid loan in a later period is refundable, not an extra cash KREDIT.
cash.push(ut(8,'2027-02-05','KASBON','KREDIT',300000));
assert.equal(ledger('2027-02-01','2027-02-28').utilitiesDeductionTotal,-50000);
assert.equal(classifyUtility({category:'UM & Transport',description:'Iki Minggu 1'}),'TUNJANGAN');
assert.equal(classifyUtility({category:'Pengembalian Kasbon',description:'Cash'}),'KASBON');
assert.equal(classifyUtility({category:'Mines Penjualan',description:'Selisih'}),'MINES');
assert.throws(()=>validatePayrollKind('AUTO','KREDIT','Pemasukan','Terima uang',3),/KREDIT pegawai/);
assert.equal(validatePayrollKind('KASBON','KREDIT','Kasbon','Bayar',3),'KASBON');
const src=fs.readFileSync(path.join(__dirname,'../src/services/payroll.js'),'utf8');
const migration=fs.readFileSync(path.join(__dirname,'../src/db/diagnostics/20261031_payroll_utilities_no_auto_credit.sql'),'utf8');
assert.ok(src.includes('INSERT INTO payroll_utility_settlements'));
assert.ok(!src.includes('INSERT INTO utilities'));
assert.ok(migration.includes('payroll_legacy_utility_credits') && migration.includes('ROLLBACK'));

// Imported historical August debt must remain in August, even if September is
// generated before August has an active PAID payroll.
cash=[ut(91,'2026-08-20','KASBON','DEBIT',3000,'Kasbon Pegawai'),
      ut(92,'2026-08-20','MINES','DEBIT',12000,'Mines Penjualan'),
      ut(93,'2026-09-06','MINES','DEBIT',10000,'Mines Penjualan')];
settled=[];payrolls=[];
assert.equal(ledger('2026-08-01','2026-08-31').utilitiesDeductionTotal,15000,
  'August payroll must still deduct the August Kasbon and Mines');
x=ledger('2026-09-01','2026-09-30');
assert.equal(x.opening.KASBON,0);
assert.equal(x.opening.MINES,0);
assert.equal(x.unprocessedPriorTotal,15000, 'August remains pending in original month, not a September deduction');
assert.equal(x.utilitiesDeductionTotal,10000,'September payroll only deducts September entries');
assert.ok(!x.utilityDeductionItems.some(i=>i.type==='SALDO'), 'No phantom August SALDO on September payslip');
// After August is PAID, the same debt must not be deducted in September again.
payrolls=[{id:91,employee_id:3,status:'PAID',period_start:'2026-08-01',period_end:'2026-08-31',utilities_deduction_total:15000}];
settled=[{payroll_id:91,payroll_kind:'KASBON',amount_signed:3000},
         {payroll_id:91,payroll_kind:'MINES',amount_signed:12000}];
assert.equal(ledger('2026-09-01','2026-09-30').utilitiesDeductionTotal,10000);
// A truly deferred debt after a completed August payroll remains recoverable.
settled=[{payroll_id:91,payroll_kind:'KASBON',amount_signed:3000},
         {payroll_id:91,payroll_kind:'MINES',amount_signed:5000}];
assert.equal(ledger('2026-09-01','2026-09-30').utilitiesDeductionTotal,17000,
  'only the genuine unpaid August remainder (7000) is carried');

// Regression: OCONG September 2026 after August payroll PAID.
// September: KICONG joint MINES 10k repaid in full, prepaid TUNJANGAN
// 80k + 110k, and employee refunded 200k in real CASH.
// This leaves 10k excessive TUNJANGAN KREDIT. It is NOT salary owed.
cash=[
  ut(491,'2026-08-24','TUNJANGAN','DEBIT',100000,'Tunjangan'),
  ut(608,'2026-09-06','MINES','DEBIT',10000,'Mines Penjualan'),
  ut(569,'2026-09-07','TUNJANGAN','DEBIT',80000,'Tunjangan'),
  ut(562,'2026-09-14','TUNJANGAN','DEBIT',110000,'Tunjangan'),
  {...ut(639,'2026-09-15','MINES','KREDIT',10000,'Pelunasan Mines'),related_utility_id:608},
  ut(497,'2026-09-19','TUNJANGAN','KREDIT',200000,'Tunjangan'),
];
payrolls=[{id:22,employee_id:3,status:'PAID',period_start:'2026-08-01',period_end:'2026-08-31',utilities_deduction_total:100000}];
settled=[{payroll_id:22,payroll_kind:'TUNJANGAN',amount_signed:100000}];
const originalCash=cash.map(u=>({...u}));
x=ledger('2026-09-01','2026-09-30');
assert.equal(x.byKind.MINES,0, '10k Mines already repaid on 15 September');
assert.equal(x.byKind.TUNJANGAN,0, '10k excess meal/transport refund is not a payroll bonus');
assert.equal(x.tunjanganExcessCredit,10000);
assert.equal(x.utilitiesDeductionTotal,0, 'September salary should not increase by 10k');
assert.equal(x.utilityDebitTotal,200000, 'real DEBIT excludes synthetic adjustment');
assert.equal(x.utilityCreditTotal,210000, 'real KREDIT is kept in cash ledger');
assert.equal(x.utilityDeductionItems.reduce((n,u)=>n+u.amount,0),0, 'payslip detail equals payroll subtotal');
assert.equal(x.utilityDeductionItems.filter(u=>u.type==='PENYESUAIAN_NON_KAS').length,1);
assert.deepEqual(cash,originalCash,'real Utilities are not mutated');
assert.equal(capUtilitySettlement(x,900000).utilitiesDeductionTotal,0);
// Excess TUNJANGAN credit must not automatically offset an unrelated Kasbon.
cash.push(ut(777,'2026-09-20','KASBON','DEBIT',30000,'Kasbon'));
x=ledger('2026-09-01','2026-09-30');
assert.equal(x.byKind.KASBON,30000);
assert.equal(x.byKind.TUNJANGAN,0);
assert.equal(x.utilitiesDeductionTotal,30000);
// A genuine excess Kasbon/Mines repayment still keeps prior behavior.
cash=[ut(800,'2026-09-10','MINES','DEBIT',10000),ut(801,'2026-09-11','MINES','KREDIT',15000)];
payrolls=[];settled=[];
x=ledger('2026-09-01','2026-09-30');
assert.equal(x.byKind.MINES,-5000);
assert.equal(x.utilitiesDeductionTotal,-5000);
console.log('PASS final Utilities ledger: PAID August, Ocong September no TUNJANGAN refund bonus, audit-preserved cash, genuine repayment credit');
