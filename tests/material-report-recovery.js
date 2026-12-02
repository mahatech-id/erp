'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { getShiftMaterialReconciliation, attachInventoryBalances } = require('../src/services/stock-reconciliation');
const now = new Date('2026-11-15T22:00:00+07:00');
const shift = {attendance_id:1,date:'2026-11-14',check_in:'13:30',check_out:'22:00',shared_attendance_count:1,categories:{dimsum:{sold:15,system_remaining:85,physical_remaining:83,difference:-2},ekado:{system_remaining:0},lumpia:{system_remaining:0}}};
const live = {...shift,attendance_id:2,date:'2026-11-15',check_out:null};
const fail = (code,message='simulated database error') => Object.assign(new Error(message),{code});
const queries=[];
const savedWarn=console.warn; console.warn=()=>{};
try {
  const fallbackDb={prepare(sql){queries.push(sql);return {all(){
    assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE)\b/i);
    if(sql.includes('pg_input_is_valid'))return [{attendance_id:'1',material:'ekado',total_stock:12},{attendance_id:'2',material:'dimsum',total_stock:100}];
    throw fail('22007');
  }};}};
  const [past,current]=attachInventoryBalances(fallbackDb,[shift,live],now);
  assert.equal(past.categories.dimsum.sold,15);assert.equal(past.categories.dimsum.difference,-2);
  assert.equal(past.categories.dimsum.total_stock,null);assert.equal(past.categories.dimsum.estimated_reserve,null);
  assert.equal(past.categories.ekado.total_stock,12);assert.equal(current.categories.dimsum.total_stock,100);
  assert.ok(past.inventory_warning);assert.match(queries[1],/NOT EXISTS \(SELECT 1 FROM stock_movements bad/);
  const genericDb={prepare(sql){return {all(){
    if(sql.includes('SELECT DISTINCT ON'))return [{material:'dimsum',total_stock:-3}];
    throw fail('42703');
  }};}};
  const [a,b]=attachInventoryBalances(genericDb,[shift,live],now);
  assert.equal(a.categories.dimsum.total_stock,null);assert.equal(a.inventory_basis,'UNAVAILABLE');assert.equal(a.inventory_as_of,null);
  assert.equal(b.categories.dimsum.total_stock,-3);assert.equal(b.inventory_basis,'CURRENT');
  assert.equal(a.categories.dimsum.system_remaining,85);assert.ok(a.inventory_warning);
  let count=0;
  const timeoutDb={prepare(){count++;return {all(){throw fail('57014','query timeout');}};}};
  assert.equal(attachInventoryBalances(timeoutDb,[live],now)[0].categories.dimsum.total_stock,null);assert.equal(count,1);
  assert.throws(()=>getShiftMaterialReconciliation({prepare(){return {all(){throw fail('42703');}};}},'2026-11-01','2026-11-15'), e=>e.reconciliationStage==='attendance'&&e.code==='42703');
} finally {console.warn=savedWarn;}
const html=fs.readFileSync('public/admin.html','utf8');
const route=fs.readFileSync('src/routes/admin.js','utf8');
assert.match(route,/reconciliationFailed\) reconciliationExcelRows\.push/);
assert.match(route,/shift\.inventory_warning \|\| ''/);
assert.match(html,/inventoryWarningHtml/);
assert.match(html,/reconciliationReport\.failed/);
// Run the actual browser report function in isolation with a failing material endpoint.
const start=html.indexOf('async function loadReports()');
const end=html.indexOf('\nasync function ',start+1);
const code=html.slice(start,end);
const result={innerHTML:''};
const responses={sales:[],products:[],transactions:{rows:[],summary:{}},profit:{rows:[],summary:{},monthlySummary:[]},addons:[]};
const ctx={currentReportQuery:()=>({from:'2026-11-01',to:'2026-11-15',query:new URLSearchParams()}),document:{getElementById:()=>result},api:async(_method,url)=>{const endpoint=url.match(/reports\/([^?]+)/)[1];if(endpoint==='material-reconciliation')throw Error('Gagal memuat rekonsiliasi bahan.');return responses[endpoint];},rupiah:n=>'Rp'+(n||0),escapeHtml:String,formatAdjustmentRupiah:String,materialReconciliationHtml:()=>{throw Error('should not render missing data');},console};
(async()=>{await vm.runInNewContext(code+'\nloadReports()',ctx); assert.match(result.innerHTML,/Rekonsiliasi bahan belum tersedia/);assert.match(result.innerHTML,/Ringkasan Bulanan/);console.log('PASS material report recovery: guarded timestamps, unknown stock, live balance, timeout, stage logging, Excel warnings and independent report UI.');})().catch(e=>{console.error(e);process.exitCode=1;});
