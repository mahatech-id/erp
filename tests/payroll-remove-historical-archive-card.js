// Regression: hide old one-click Iki Sept 2026 historical payroll import card, keep regular payroll UI.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
const start=html.indexOf('async function renderPayroll() {');
const end=html.indexOf('async function computePayroll() {',start);
assert.ok(start>=0 && end>start, 'regular payroll rendering and calculation must exist');
const block=html.slice(start,end);
assert.doesNotMatch(block,/Arsip Payroll Historis — Iki September 2026/);
assert.doesNotMatch(html,/Arsipkan Payroll PAID Iki September/);
assert.doesNotMatch(html,/importPayrollIkiSeptember\s*\(/);
assert.match(block,/Hitung Payroll Mingguan/);
assert.match(block,/Riwayat Pembatalan Payroll/);
assert.match(block,/Payslip PDF/);

const view={innerHTML:''};
const ctx=vm.createContext({
  window:{},
  document:{getElementById(id){assert.equal(id,'view');return view;}},
  api:async(method,url)=>{
    assert.equal(method,'GET');
    if(url==='/admin/employees')return [{id:8,name:'Iki'}];
    if(url==='/admin/payroll')return [{id:99,employee_name:'Iki',period_start:'2026-09-01',period_end:'2026-09-30',net_pay:899000,status:'PAID'}];
    if(url==='/admin/payroll/cancellations')return [];
    throw new Error(`Unexpected API ${url}`);
  },
  rupiah:n=>'Rp'+Number(n).toLocaleString('id-ID'),
  escapeHtml:s=>String(s??''),
});
vm.runInContext(block,ctx);
(async()=>{
  await vm.runInContext('renderPayroll()',ctx);
  assert.match(view.innerHTML,/Hitung Payroll Mingguan/);
  assert.match(view.innerHTML,/id="pEmp"/);
  assert.match(view.innerHTML,/Riwayat Pembatalan Payroll/);
  assert.match(view.innerHTML,/\/api\/admin\/payroll\/99\/payslip/);
  assert.match(view.innerHTML,/Rp899\.000/);
  assert.doesNotMatch(view.innerHTML,/Arsip Payroll Historis/);
  assert.doesNotMatch(view.innerHTML,/Arsipkan Payroll PAID/);
  // Old record remains visible in table - UI removal does NOT erase payroll history.
  console.log('PASS historical payroll archive card removed; regular payroll UI, history, and payslip remain.');
})().catch(e=>{console.error(e);process.exitCode=1;});
