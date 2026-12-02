const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {utilityLedger,capUtilitySettlement}=require('../src/services/payroll-utilities');
const src=fs.readFileSync(path.join(__dirname,'../src/services/payslip.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
assert.match(src, /u\.type!=='PENYESUAIAN_NON_KAS'/);
assert.match(html, /result\.utilitiesDeductionTotal/);
const cash=[
 {id:608,date:'2026-09-06',category:'Mines Penjualan',description:'Mines Kicong untuk Ocong',type:'DEBIT',amount:10000,payroll_kind:'MINES',payroll_id:null},
 {id:569,date:'2026-09-07',category:'Tunjangan',description:'Minggu 1',type:'DEBIT',amount:80000,payroll_kind:'TUNJANGAN',payroll_id:null},
 {id:562,date:'2026-09-14',category:'Tunjangan',description:'Minggu 2',type:'DEBIT',amount:110000,payroll_kind:'TUNJANGAN',payroll_id:null},
 {id:639,date:'2026-09-15',category:'Pelunasan Mines',description:'OCONG bayar 10rb',type:'KREDIT',amount:10000,payroll_kind:'MINES',related_utility_id:608,payroll_id:null},
 {id:497,date:'2026-09-19',category:'Tunjangan',description:'Pulangin kelebihan tunjangan',type:'KREDIT',amount:200000,payroll_kind:'TUNJANGAN',payroll_id:null},
];
const db={prepare(sql){return {
 get(){return undefined;},
 all(){if(sql.includes('FROM utilities WHERE employee_id'))return cash;
   if(sql.includes('SELECT id, period_start, period_end FROM payroll'))return [];
   if(sql.includes('FROM payroll_utility_settlements'))return [];
   throw Error('Unexpected SQL: '+sql);}
};}};
const x=utilityLedger(db,9,'2026-09-01','2026-09-30');
assert.equal(x.utilitiesDeductionTotal,0);
assert.equal(x.tunjanganExcessCredit,10000);
assert.equal(x.byKind.TUNJANGAN,0);
assert.equal(x.byKind.MINES,0);
assert.equal(x.utilityDebitTotal,200000);
assert.equal(x.utilityCreditTotal,210000);
assert.equal(capUtilitySettlement(x,500000).utilitiesDeductionTotal,0);
assert.equal(cash.length,5);
console.log('PASS: Ocong September +Rp10k TUNJANGAN overcredit not added to salary');
