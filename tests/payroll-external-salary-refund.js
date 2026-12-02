const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { externalSalaryPayments } = require('../src/services/payroll-external-payments');
const { utilityLedger } = require('../src/services/payroll-utilities');
const salary = {id:451,date:'2026-09-18',category:'Gaji',description:'GAJI TERAKHIR OCONG',type:'DEBIT',amount:838000,payroll_kind:'NON_PAYROLL',payroll_id:null,related_utility_id:null};
const refund = {id:497,date:'2026-09-19',category:'Tunjangan',description:'PULANGIN KELEBIHAN',type:'KREDIT',amount:200000,payroll_kind:'NON_PAYROLL',payroll_id:null,related_utility_id:451};
const allowances = [
 {id:569,date:'2026-09-07',category:'Tunjangan',type:'DEBIT',amount:80000,payroll_kind:'TUNJANGAN',payroll_id:null},
 {id:562,date:'2026-09-14',category:'Tunjangan',type:'DEBIT',amount:110000,payroll_kind:'TUNJANGAN',payroll_id:null}
];
const mines=[{id:608,date:'2026-09-06',category:'Mines Penjualan',type:'DEBIT',amount:10000,payroll_kind:'MINES',payroll_id:null},
{id:639,date:'2026-09-15',category:'Pelunasan Mines',type:'KREDIT',amount:10000,payroll_kind:'MINES',payroll_id:null,related_utility_id:608}];
const rows=[...allowances, ...mines, salary,refund];
const db={prepare(sql){return {
 get(){return undefined;},
 all(){if(sql.includes('FROM utilities WHERE employee_id'))return rows;
   if(sql.includes('SELECT id, date, description, category, type, amount'))return rows;
   if(sql.includes('SELECT id, period_start, period_end FROM payroll'))return [];
   if(sql.includes('FROM payroll_utility_settlements'))return [];
   throw Error(sql);}
};}};
const x=externalSalaryPayments(db,9,'2026-09-01','2026-09-30');
assert.equal(x.cashOut,838000); assert.equal(x.cashRefund,200000);assert.equal(x.netPaid,638000);
assert.deepEqual(x.paymentUtilitiesIds,[451]);assert.deepEqual(x.refundUtilitiesIds,[497]);
const u=utilityLedger(db,9,'2026-09-01','2026-09-30');
assert.equal(u.byKind.MINES,0);assert.equal(u.byKind.TUNJANGAN,190000);
assert.equal(u.utilitiesDeductionTotal,190000);assert.equal(u.tunjanganExcessCredit,0);
assert.equal(838000-200000,638000);assert.equal(80000+110000+638000,828000);
const src=fs.readFileSync(path.join(__dirname,'../src/services/payroll.js'),'utf8');
assert.match(src,/Number\(row.net_pay\) - transferBefore - externalPayments.netPaid/);
const html=fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
assert.match(html,/Number\(result.netPay\|\|0\) - priorPaid - historicalPaid/);
assert.match(html,/const due=Number\(p.net_pay\)-prior-externalPaid/);
console.log('PASS: external salary Rp638k net and prior allowances Rp190k reconciled without extra cash');
