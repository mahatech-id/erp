'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const vm=require('node:vm');
const {bindSql}=require('../src/db/sql-bind');
const root=path.resolve(__dirname,'..');
const owners=[{id:1,code:'BOY',name:'Boy',equity_percent:50},{id:2,code:'YOGO',name:'Yogo',equity_percent:50}];
let entries=[{id:1,owner_id:1,entry_type:'ADVANCE',amount:300000,entry_date:'2026-11-01'},
 {id:2,owner_id:1,entry_type:'CAPITAL',amount:200000,entry_date:'2026-11-01'},
 {id:3,owner_id:2,entry_type:'LOAN',amount:150000,entry_date:'2026-11-01'},
 {id:4,owner_id:1,entry_type:'ADVANCE_REPAYMENT',related_entry_id:1,amount:50000,entry_date:'2026-11-02'}];
let batches=[],items=[],audit=[],utilities=[],next=10;
const statements=[];
function add(e){e.id=next++;entries.push(e);return{lastInsertRowid:e.id};}
function total(rs){return rs.reduce((n,e)=>n+Number(e.amount),0);}
function bound(sql,args){const v=bindSql(sql,args);const indices=[...v.sql.matchAll(/\$(\d+)/g)].map(m=>Number(m[1]));assert.equal(Math.max(0,...indices),v.values.length,sql);statements.push(sql);}
const db={transaction(fn){return (...args)=>{const snap=JSON.stringify({entries,batches,items,audit,utilities,next});try{return fn(...args);}catch(e){({entries,batches,items,audit,utilities,next}=JSON.parse(snap));throw e;}};},prepare(sql){return{
 get(...a){bound(sql,a);
  if(sql.startsWith('WITH obligations'))return {n:5};
  if(sql.includes('FROM business_owners WHERE id='))return owners.find(o=>o.id==a[0]);
  if(sql.includes('FROM owner_financial_entries WHERE id='))return entries.find(e=>e.id==a[0]);
  if(sql.includes('WHERE related_entry_id='))return {total:total(entries.filter(e=>e.related_entry_id==a[0]))};
  if(sql.includes('FROM owner_profit_batch_items i JOIN owner_profit_batches')){const i=items.find(i=>i.id==a[0]);const b=i&&batches.find(b=>b.id==i.batch_id);return b&&{...i,distribution_date:b.distribution_date,period_label:b.period_label};}
  if(sql.includes("AND entry_type='PROFIT_PAYOUT'"))return {total:total(entries.filter(e=>e.profit_batch_id==a[0]&&e.owner_id==a[1]&&e.entry_type==='PROFIT_PAYOUT'))};
  throw Error('Unexpected GET: '+sql);
 },all(...a){bound(sql,a);
  if(sql.startsWith('WITH obligations'))return [{id:1,row_kind:'ENTRY',entry_type:'ADVANCE',paid_amount:50000,paid_date:'2026-11-02',remaining:250000}];
  if(sql.includes('FROM business_owners'))return owners;
  if(sql.includes('GROUP BY owner_id,entry_type')){const groups=new Map();for(const e of entries){const key=e.owner_id+':'+e.entry_type;const g=groups.get(key)||{owner_id:e.owner_id,entry_type:e.entry_type,total:0};g.total+=e.amount;groups.set(key,g);}return [...groups.values()];}
  if(sql.includes("entry_type='LOAN'"))return entries.filter(e=>e.entry_type==='LOAN'&&(!a.length||e.owner_id==a[0]));
  throw Error('Unexpected ALL: '+sql);
 },run(...a){bound(sql,a);
  if(sql.includes('INSERT INTO utilities')){const id=next++;utilities.push({id,date:a[0],description:a[1],amount:a[2],restock_event_id:a[4]});return {lastInsertRowid:id};}
  if(sql.includes('UPDATE owner_financial_entries SET utility_id')){entries.find(e=>e.id==a[1]).utility_id=a[0];return {changes:1};}
  if(sql.includes('INSERT INTO owner_profit_batches')){if(batches.some(b=>b.period_label===a[1]))throw Error('Duplicate period');const id=next++;batches.push({id,distribution_date:a[0],period_label:a[1]});return{lastInsertRowid:id};}
  if(sql.includes('INSERT INTO owner_profit_batch_items')){items.push({id:next++,batch_id:a[0],owner_id:a[1],gross_share:a[2],loan_offset:a[3],net_payout:a[4]});return {lastInsertRowid:items.at(-1).id};}
  if(sql.includes('INSERT INTO owner_financial_entries')){
   if(sql.includes("'LOAN_PROFIT_OFFSET'"))return add({owner_id:a[0],entry_date:a[1],entry_type:'LOAN_PROFIT_OFFSET',amount:a[2],description:a[3],related_entry_id:a[4],profit_batch_id:a[5]});
   if(sql.includes("'PROFIT_PAYOUT'"))return add({owner_id:a[0],entry_date:a[1],entry_type:'PROFIT_PAYOUT',amount:a[2],description:a[3],profit_batch_id:a[4]});
   return add({owner_id:a[0],entry_date:a[1],entry_type:a[2],amount:a[3],description:a[4],related_entry_id:a[5]});
  }
  throw Error('Unexpected WRITE: '+sql);
 }
};}};
const filename=path.join(root,'src/services/owner-finance.js');
const mod=new Module(filename,module);mod.filename=filename;mod.require=id=>id==='../db'?{db}:id==='./audit'?{logAudit:d=>audit.push(d)}:require(id);mod._compile(fs.readFileSync(filename,'utf8'),filename);
const f=mod.exports;
const payload=(amount,remaining,date='2026-11-14')=>({amount,date,expectedRemaining:remaining,paymentConfirmed:true});
const list=f.listObligations({ownerId:1,type:'ADVANCE',page:1,pageSize:10});assert.equal(list.total,5);assert.equal(list.entries[0].paid_amount,50000);
assert(statements.some(s=>s.includes("x.entry_type='LOAN_PROFIT_OFFSET'")&&s.includes('jsonb_agg')&&s.includes('UNION ALL')));
assert.throws(()=>f.listObligations({type:'unknown'}),/Tipe filter/);
assert.throws(()=>f.payEntry(1,{...payload(100000,250000),paymentConfirmed:false},9),/Konfirmasi/);
assert.throws(()=>f.payEntry(1,payload(100000,250000,'2026-02-30'),9),/Tanggal/);
assert.throws(()=>f.payEntry(1,payload(100000,250000,'2026-10-31'),9),/sebelum/);
assert.throws(()=>f.payEntry(1,payload(250001,250000),9),/melebihi/);
const partial=f.payEntry(1,payload(100000,250000),9);assert.equal(partial.entry_type,'ADVANCE_REPAYMENT');assert.equal(partial.related_entry_id,1);assert.equal(f.outstanding(1).remaining,150000);
assert.throws(()=>f.payEntry(1,payload(100000,250000),9),/berubah/); // same stale request, even if amount is within current balance
assert.equal(f.outstanding(1).remaining,150000);
f.payEntry(1,payload(150000,150000),9);assert.equal(f.outstanding(1).remaining,0);
assert.throws(()=>f.payEntry(1,payload(1,0),9),/melebihi/);
assert.equal(f.payEntry(2,payload(200000,200000),9).entry_type,'CAPITAL_RETURN');
assert.equal(f.payEntry(3,payload(50000,150000),9).entry_type,'LOAN_REPAYMENT');
assert.throws(()=>f.payEntry(partial.id,payload(1,100000),9),/transaksi asal/);
const approval={date:'2026-11-14',periodLabel:'November 2026',grossProfit:600000,reserve:10000,note:'Laba siap dibagikan',capitalRecoveredConfirmed:true,cashConfirmed:true,allocationConfirmed:true};
assert.throws(()=>f.approveProfitBatch({...approval,allocationConfirmed:false},9),/konfirmasi/i);
const batch=f.approveProfitBatch(approval,9);assert.equal(batch.transferRecorded,false);assert.equal(entries.filter(e=>e.entry_type==='PROFIT_PAYOUT').length,0);assert.equal(f.outstanding(3).remaining,0);
assert.equal(items[0].net_payout,300000);assert.equal(items[1].net_payout,200000);assert.equal(items[1].loan_offset,100000);
assert.throws(()=>f.approveProfitBatch(approval,9),/Duplicate/);assert.equal(batches.length,1);
const boy=items[0];const initial=f.payProfitItem(boy.id,payload(100000,300000),9);assert.equal(initial.profit_batch_id,batch.batchId);assert.equal(f.ownerSummary().owners[0].profitPayout,100000);
assert.throws(()=>f.payProfitItem(boy.id,payload(100000,300000),9),/berubah/);
assert.throws(()=>f.payProfitItem(boy.id,payload(200001,200000),9),/melebihi/);
f.payProfitItem(boy.id,payload(200000,200000),9);f.payProfitItem(items[1].id,payload(200000,200000),9);
assert.equal(f.ownerSummary().totals.profitPayout,500000);assert.equal(entries.filter(e=>e.entry_type==='LOAN_PROFIT_OFFSET').length,1);
const legacy=f.recordProfitBatch({...approval,periodLabel:'Pembayaran historis lain',grossProfit:100000,transferConfirmed:true},9);assert.equal(legacy.transferRecorded,true);assert.equal(f.ownerSummary().totals.profitPayout,600000);
assert.throws(()=>f.payProfitItem(items.at(-1).id,payload(1,0),9),/melebihi/);
assert(!statements.some(s=>/INSERT INTO utilities|UPDATE utilities/.test(s)),'Legacy entries do not create duplicate Utilities expense');
// New integrated restock: reimbursements stay in Utilities for audit, excluded from Dashboard.
const restockRoot=add({owner_id:2,entry_type:'ADVANCE',amount:360000,entry_date:'2026-11-13',restock_event_id:33}).lastInsertRowid;
const payment=f.payEntry(restockRoot,payload(100000,360000),9);
assert.equal(utilities.length,1);assert.equal(utilities[0].amount,100000);assert.equal(utilities[0].restock_event_id,33);assert.equal(payment.utility_id,utilities[0].id);
assert.throws(()=>f.payEntry(restockRoot,payload(100000,360000),9),/berubah/);
assert.equal(utilities.length,1);
f.payEntry(restockRoot,payload(260000,260000),9);assert.equal(utilities.length,2);assert.equal(total(utilities),360000);assert.equal(f.outstanding(restockRoot).remaining,0);
assert.throws(()=>f.payEntry(restockRoot,payload(1,0),9),/melebihi/);assert.equal(utilities.length,2);
const {dashboardExpenseDetails}=require('../src/services/dashboard-expenses');
const d=dashboardExpenseDetails({prepare:()=>({all:()=>utilities.map(u=>({...u,type:'DEBIT',category:'Pengembalian Dana Talangan'}))})},'2026-11-14','2026-11-14',{entries:[]});
assert.equal(d.utilitiesNet,0);assert.equal(d.rows.length,0);

// Exercise UI with actual JS, fake API/modal transport; test valid payment vs cancel.
(async()=>{
 const source=fs.readFileSync(path.join(root,'public/profit-sharing.js'),'utf8');
 const calls=[],view={innerHTML:''};let confirm=true;
 const ctx=vm.createContext({window:{},document:{getElementById:()=>view},encodeURIComponent,api:async(method,url,data)=>{calls.push({method,url,data});if(url.endsWith('/summary'))return{owners:[],totals:{}};if(url.includes('/obligations?'))return{entries:[{id:1,row_kind:'ENTRY',owner_name:'Boy',entry_type:'ADVANCE',entry_date:'2026-11-01',description:'Talangan',amount:300000,remaining:250000,paid_amount:50000,paid_date:'2026-11-02',payment_history:[{id:4,date:'2026-11-02',amount:50000,type:'ADVANCE_REPAYMENT',description:'Bayar'}]}],page:1,pageSize:10,total:1};return{};},promptDialog:async()=>({amount:'100000',date:'2026-11-14'}),confirmDialog:async()=>confirm,alertDialog:async()=>{},jakartaISODate:()=> '2026-11-14'});
 vm.runInContext(source,ctx);await vm.runInContext('renderProfitSharing()',ctx);
 assert.match(view.innerHTML,/Nominal Dibayarkan/);assert.match(view.innerHTML,/Tanggal Dibayarkan/);assert.match(view.innerHTML,/profitPay\(0\)/);assert.match(view.innerHTML,/Riwayat \(1\)/);assert(!/Upload Bulk CSV|Unduh Template/.test(view.innerHTML));
 await vm.runInContext('profitPay(0)',ctx);const call=calls.find(c=>c.method==='POST');assert.equal(call.url,'/admin/profit-sharing/entries/1/pay');assert.equal(call.data.expectedRemaining,250000);assert.equal(call.data.paymentConfirmed,true);
 confirm=false;await vm.runInContext('profitPay(0)',ctx);assert.equal(calls.filter(c=>c.method==='POST').length,1);
 assert.match(vm.runInContext("profitPayAction({remaining:0,row_kind:'ENTRY'},0)",ctx),/Lunas/);
 console.log('PASS Profit Sharing per-row payments: cash/installments, dates, no overpay or stale duplicate, profit approval vs actual transfers, legacy paid batches, mobile UI, legacy no duplicate Utilities, integrated restock reimbursement.');
})().catch(e=>{console.error(e);process.exitCode=1;});
