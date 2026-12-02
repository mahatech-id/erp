'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { dashboardExpenseDetails } = require('../src/services/dashboard-expenses');
const { paidPayrollCashSummary } = require('../src/services/payroll-cash-reconciliation');
const utilities = [
  {id:'451',date:'2026-09-18',category:'Gaji',description:'Gaji terakhir Ocong',type:'DEBIT',amount:838000},
  {id:'497',date:'2026-09-19',category:'Gaji',description:'Refund Ocong',type:'KREDIT',amount:200000},
  {id:'500',date:'2026-09-20',category:'Restock',description:'Dibayar Owner',type:'DEBIT',amount:360000},
  {id:'501',date:'2026-10-01',category:'Operasional',description:'Di luar periode',type:'DEBIT',amount:1000},
];
const payroll = [
  {id:24,employee_name:'OCONG',period_end:'2026-09-30',net_pay:930000,bank_transfer_amount:292000,actual_payroll_disbursement_amount:0,utilities_covered_amount:0},
  {id:25,employee_name:'Iki',period_end:'2026-09-30',net_pay:899000,bank_transfer_amount:899000,utilities_covered_amount:0},
  {id:26,employee_name:'Iki',period_end:'2026-08-31',net_pay:1135000,bank_transfer_amount:1135000,utilities_covered_amount:1135000},
];
const db={prepare(sql){
  assert.match(sql,/FROM (utilities|payroll p)/);
  assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE)\b/i);
  return {all(from,to){assert.equal(arguments.length,2);return (/FROM utilities/.test(sql)?utilities:payroll).filter(r=>(r.date||r.period_end)>=from&&(r.date||r.period_end)<=to);}};
}};
function report(from,to){const p=paidPayrollCashSummary(db,from,to);const d=dashboardExpenseDetails(db,from,to,p);assert.equal(d.rows.reduce((s,r)=>s+r.net_amount,0),d.utilitiesNet+p.extraCash);return d;}
const sep=report('2026-09-01','2026-09-30');
assert.equal(sep.utilitiesNet,998000);
assert.equal(sep.rows.length,4);
assert.equal(sep.rows.find(r=>r.id==='utility:497').net_amount,-200000);
assert.equal(sep.rows.find(r=>r.id==='payroll:25').net_amount,899000);
assert.equal(sep.rows.some(r=>r.id==='payroll:24'),false);
assert.equal(sep.rows.some(r=>r.id==='utility:501'),false);
assert.deepEqual(report('2026-08-01','2026-08-31').rows,[]);
assert.equal(report('2026-09-20','2026-09-20').rows.length,1);
assert.equal(report('2026-09-19','2026-09-19').utilitiesNet,-200000);
const ui=fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
const view=ui.slice(ui.indexOf('async function renderDashboard()'),ui.indexOf('function applyDashFilter()'));
assert.equal((view.match(/class="card kpi"/g)||[]).length,6);
const labels = [...view.matchAll(/<div class="label">([^<]+)<\/div>/g)].map(m=>m[1]);
assert.deepEqual(labels, ['Pendapatan Bersih','Total Pengeluaran','Pendapatan Cash','Pendapatan QRIS','Jumlah Pcs Dimsum Terjual','Jumlah Transaksi (PAID)']);
assert.match(view,/d\.totalPcs/);assert.match(view,/d\.salesRange\.cnt/);
assert.ok(view.lastIndexOf('class="card kpi"') < view.indexOf('class="card dash-expenses"'));
const expensePosition = view.indexOf('class="card dash-expenses"');
assert.ok(view.indexOf('Produk / Menu Terlaris') > view.lastIndexOf('class="card kpi"'));
assert.ok(view.indexOf('Produk / Menu Terlaris') < expensePosition);
assert.ok(view.indexOf('Produk / Menu Paling Sedikit Terjual') < expensePosition);
assert.ok(expensePosition < view.indexOf('Item Perlu Restock'));
assert.match(view,/formatSignedRupiah\(r.net_amount\)/);
assert.equal((view.match(/formatSignedRupiah\(d.totalUtilities\)/g)||[]).length,2);
assert.match(view,/d\.cashTotal/);assert.match(view,/d\.qrisTotal/);
assert.match(view,/Rincian Pengeluaran/);assert.match(view,/expenseRows/);
assert.match(view,/escapeHtml\(r.description\)/);
assert.match(view,/restockSuggestions/);assert.match(view,/bestSellers/);assert.match(view,/worstSellers/);
assert.doesNotMatch(view,/Dana Talangan Owner|Pendapatan Kotor|Periksa pencatatan transfer payroll/);
assert.match(ui,/\.dash-expense-table tbody tr\{display:grid/);
const route=fs.readFileSync(path.join(__dirname,'../src/routes/admin.js'),'utf8');
assert.match(route,/dashboardExpenseDetails\(db, from, to, payrollCash\)/);
assert.match(route,/totalUtilities, utilitiesNet, expenseRows/);
console.log('PASS dashboard expense detail: 6 original KPIs and original dashboard sections, exact ledger reconciliation, cash+QRIS, credit, payroll dedup, date filter, escape and mobile layout');
