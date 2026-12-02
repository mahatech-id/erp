'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {bindSql}=require('../src/db/sql-bind');
const {ownerSalesCashSummary,calculateSalesCash}=require('../src/services/owner-sales-cash');
const {dashboardExpenseDetails}=require('../src/services/dashboard-expenses');
const from='2026-11-01',to='2026-11-18';
const utilities=[
 {id:1,date:'2026-11-02',type:'DEBIT',amount:100000,category:'Listrik'},
 {id:2,date:'2026-11-03',type:'KREDIT',amount:10000,category:'Refund'},
 {id:3,date:'2026-11-04',type:'DEBIT',amount:50000,funding_source:'OWNER_ADVANCE'},
 {id:4,date:'2026-11-05',type:'DEBIT',amount:70000,category:'Pengembalian Dana Talangan',advance_repayment:true},
 {id:5,date:'2026-11-06',type:'DEBIT',amount:47000,category:'Lainnya',advance_repayment:true},
 {id:6,date:'2026-11-07',type:'KREDIT',amount:97000,allowance_offset:true},
 {id:7,date:'2026-11-09',type:'DEBIT',amount:5000,category:'Pengembalian Dana Talangan'},
 {id:8,date:'2026-11-10',type:'DEBIT',amount:20000,category:'Restock'},
 {id:9,date:'2026-11-20',type:'DEBIT',amount:999999,category:'Listrik'},
];
const entries=[
 {id:8,entry_type:'ADVANCE_REPAYMENT',entry_date:'2026-11-05',amount:70000,utility_id:4},
 {id:13,entry_type:'ADVANCE_REPAYMENT',entry_date:'2026-11-06',amount:47000,utility_id:5},
 {id:14,entry_type:'ADVANCE_REPAYMENT',entry_date:'2026-11-08',amount:23000},
 {id:15,entry_type:'ADVANCE_REPAYMENT',entry_date:'2026-11-10',amount:20000},
 {id:16,entry_type:'ADVANCE',entry_date:'2026-11-02',amount:210000,restock_event_id:6},
 {id:17,entry_type:'ADVANCE',entry_date:'2026-11-02',amount:150000},
 {id:18,entry_type:'CAPITAL',entry_date:'2026-11-02',amount:1000000},
 {id:19,entry_type:'CAPITAL_RETURN',entry_date:'2026-11-12',amount:40000},
 {id:20,entry_type:'LOAN',entry_date:'2026-11-03',amount:30000},
 {id:21,entry_type:'LOAN_REPAYMENT',entry_date:'2026-11-05',amount:15000},
 {id:22,entry_type:'LOAN_PROFIT_OFFSET',entry_date:'2026-11-05',amount:10000},
 {id:23,entry_type:'PROFIT_PAYOUT',entry_date:'2026-11-12',amount:60000},
 {id:24,entry_type:'ADVANCE_REPAYMENT',entry_date:'2026-11-20',amount:200000},
];
const payroll=[{id:1,employee_name:'Iki',period_end:'2026-11-08',net_pay:100000,bank_transfer_amount:100000,actual_payroll_disbursement_amount:100000,utilities_covered_amount:60000}];
const db={prepare(sql){return {get(...a){bindSql(sql,a);assert.match(sql,/payment_status='PAID'/);assert.deepEqual(a,[to]);return{first_sale:from,cash:600000,qris:400000};},all(...a){bindSql(sql,a);assert.deepEqual(a,[from,to]);const rows=sql.includes('FROM utilities WHERE date BETWEEN')?utilities:sql.includes('FROM payroll p')?payroll:entries;return rows.filter(x=>{const d=x.date||x.entry_date||x.period_end;return d>=from&&d<=to;});}};}};
const x=ownerSalesCashSummary(db,to);
assert.equal(x.operatingCash,850000); // 1m - 110k net Utilities - 40k payroll
assert.equal(x.advanceRepayments,160000); // linked and unlinked; repayments once
assert.equal(x.balance,575000); // 850-160-60-40-30+15
assert.deepEqual(x.review.unlinkedRepayments,[14,15]);
assert.deepEqual(x.review.unmatchedRepaymentUtilities,[7]);
assert.deepEqual(x.review.possibleDuplicates,[15]);
assert.deepEqual(x.review.unclassifiedOwnerAdvances,[17]);
assert.deepEqual(x.review.linkedMismatch,[]);
const d=dashboardExpenseDetails(db,from,to,{entries:[]});assert.equal(d.utilitiesNet,110000);assert.deepEqual(d.rows.map(r=>r.id).sort(),['utility:1','utility:2','utility:8']);
const fixture={from,to,sales:{cash:300000,qris:0},utilities:[],payroll:{extraCash:0},entries:[]};
assert.equal(calculateSalesCash(fixture).balance,300000);
assert.equal(calculateSalesCash({...fixture,entries:[{entry_type:'ADVANCE',amount:210000}]}).balance,300000);
assert.equal(calculateSalesCash({...fixture,entries:[{entry_type:'ADVANCE_REPAYMENT',amount:100000}]}).balance,200000);
assert.equal(calculateSalesCash({...fixture,entries:[{entry_type:'ADVANCE_REPAYMENT',amount:100000},{entry_type:'ADVANCE_REPAYMENT',amount:110000}]}).balance,90000);
const ctx=vm.createContext({cash:x});vm.runInContext(fs.readFileSync('public/profit-sharing.js','utf8'),ctx);const html=vm.runInContext('profitCashCard(cash)',ctx);assert.match(html,/Kas/);assert.match(html,/575\.000/);assert.match(html,/Perlu rekonsiliasi/);assert.match(html,/Rincian perhitungan Kas/);assert.match(vm.runInContext('profitCashCard({error:"gagal"})',ctx),/belum dapat dimuat/);
console.log('PASS Sales cash: cumulative PAID sales, linked and historical repayments once, partial payments, owner-funded purchases, payroll dedup, owner actual cash flows, noncash offsets excluded, date cutoff, reconciliation flags, UI.');
