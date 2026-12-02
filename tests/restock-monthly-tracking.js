'use strict';
// Test real restock service with a transactional fake DB; no Supabase credentials are required.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'src/services/restocks.js'),'utf8');
const inventorySource=fs.readFileSync(path.join(root,'src/routes/inventory.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
const schema=fs.readFileSync(path.join(root,'src/db/schema.postgres.sql'),'utf8');
const migration=fs.readFileSync(path.join(root,'src/db/migrations/20261113_restock_history_monthly.sql'),'utf8');
let items=[{id:1,name:'Dimsum',unit:'pcs',active:1,current_stock:20},
  {id:2,name:'Saus Mentai',unit:'g',active:1,current_stock:100},
  {id:3,name:'Tidak aktif',unit:'pcs',active:0,current_stock:30}];
let events=[];let lines=[];let movements=[];let audit=[];let expenses=[];let advances=[];let failFinance=false;
let eventId=0;let lineId=0;let movementId=0;
const clone=o=>JSON.parse(JSON.stringify(o));
const db={
  transaction(fn){return (...args)=>{
    const before=clone({items,events,lines,movements,audit,expenses,advances,eventId,lineId,movementId});
    try{return fn(...args);}catch(e){
      ({items,events,lines,movements,audit,expenses,advances,eventId,lineId,movementId}=before);throw e;
    }
  };},
  prepare(sql){return {
    get(...args){
      if (/FROM business_owners/.test(sql))return args[0]===1?{id:1}:undefined;
      if (/FROM restock_events WHERE request_key/.test(sql))return events.find(e=>e.request_key===args[0]&&e.created_by===args[1]);
      if (/FROM inventory_items.*FOR UPDATE/.test(sql))return items.find(i=>i.id===Number(args[0]));
      if (/FROM stock_movements/.test(sql))return movements.slice().reverse().find(m=>m.reference_id===args[0]&&m.inventory_item_id===args[1]&&m.type==='PURCHASE');
      if (/COUNT\(DISTINCT r\.id\)/.test(sql))return {
        restock_count:events.length,item_types:new Set(lines.map(i=>i.inventory_item_id)).size,
        quantity_lines:lines.length,known_cost:lines.reduce((n,i)=>n+(i.unit_cost===null?0:i.unit_cost*i.quantity),0),
        unpriced_lines:lines.filter(i=>i.unit_cost===null).length,
      };
      throw Error('Unexpected get query '+sql);
    },
    run(...args){
      if (/INSERT INTO restock_events/.test(sql)){
        const id=++eventId;events.push({id,purchased_on:args[0],supplier:args[1],note:args[2],source:args[3],created_by:args[4],funding_source:args[5],funding_owner_id:args[6],request_key:args[7],request_fingerprint:args[8]});
        return {lastInsertRowid:id};
      }
      if (/INSERT INTO restock_event_items/.test(sql)){
        lines.push({id:++lineId,restock_event_id:args[0],inventory_item_id:args[1],item_name:args[2],unit:args[3],quantity:args[4],unit_cost:args[5],stock_movement_id:args[6]});
        return {lastInsertRowid:lineId};
      }
      if (/INSERT INTO utilities/.test(sql)) {if(failFinance)throw Error('Simulasi gagal pencatatan kas');expenses.push({date:args[0],amount:args[2],event:args[4]});return {lastInsertRowid:expenses.length};}
      if (/INSERT INTO owner_financial_entries/.test(sql)) {advances.push({owner:args[0],date:args[1],amount:args[2],event:args[5]});return {lastInsertRowid:advances.length};}
      throw Error('Unexpected run query '+sql);
    },
    all(...args){
      const month=args[0]?.slice?.(0,7);
      if (/COUNT\(ri\.id\)::integer AS item_count/.test(sql))return events.filter(e=>e.purchased_on.startsWith(month)).map(e=>{
        const ls=lines.filter(i=>i.restock_event_id===e.id);
        return {...e,created_by_name:'Admin',item_count:ls.length,
          known_cost:ls.reduce((n,i)=>n+(i.unit_cost===null?0:i.unit_cost*i.quantity),0),unpriced_lines:ls.filter(i=>i.unit_cost===null).length};
      }).reverse();
      if (/SELECT ri\.restock_event_id/.test(sql))return lines.filter(i=>events.some(e=>e.id===i.restock_event_id&&e.purchased_on.startsWith(month))).map(i=>({...i,subtotal:i.unit_cost===null?null:i.quantity*i.unit_cost}));
      if (/COUNT\(DISTINCT ri\.restock_event_id\)/.test(sql))return [...new Set(lines.map(i=>i.inventory_item_id))].map(id=>{
        const a=lines.filter(i=>i.inventory_item_id===id);
        return {inventory_item_id:id,item_name:a[0].item_name,unit:a[0].unit,restock_times:new Set(a.map(i=>i.restock_event_id)).size,
          quantity_added:a.reduce((n,i)=>n+i.quantity,0),known_cost:a.reduce((n,i)=>n+(i.unit_cost===null?0:i.quantity*i.unit_cost),0),unpriced_lines:a.filter(i=>i.unit_cost===null).length};
      });
      if (/TO_CHAR\(purchased_on/.test(sql))return [{month:'2026-11',restock_count:events.length}];
      if (/FROM stock_movements sm/.test(sql))return [];
      throw Error('Unexpected all query '+sql);
    },
  };},
};
const applyStockChange=({inventoryItemId,type,quantity,referenceId,allowNegative})=>{
  assert.equal(type,'PURCHASE');assert.equal(allowNegative,true);
  const i=items.find(row=>row.id===Number(inventoryItemId));
  const before=i.current_stock;
  i.current_stock+=quantity;
  movements.push({id:++movementId,inventory_item_id:i.id,reference_id:referenceId,type,quantity});
  return {before,after:i.current_stock};
};
const mod={exports:{}};
vm.runInNewContext(source,{module:mod,exports:mod.exports,require:name=>{
  if(name==='../db')return {db};
  if(name==='node:crypto')return require('node:crypto');
  if(name==='./inventory')return {applyStockChange};
  if(name==='./audit')return {logAudit:e=>audit.push(e)};
  throw Error('Unexpected require '+name);
},Intl,Date,Number,Map,Set,Error,String,Array,console});
const service=mod.exports;
assert.equal(service.validDate('2026-11-13'),true);
assert.equal(service.validDate('2026-02-30'),false);
assert.throws(()=>service.validateRestock({purchased_on:'2026-11-13',items:[{inventory_item_id:1,quantity:0}]}),/lebih dari 0/);
assert.throws(()=>service.validateRestock({purchased_on:'2026-11-13',items:[{inventory_item_id:1,quantity:2},{inventory_item_id:1,quantity:3}]}),/sama/);
assert.throws(()=>service.validateRestock({purchased_on:'2026-11-13',items:[{inventory_item_id:1,quantity:2,unit_cost:-5}]}),/tidak valid/);
assert.throws(()=>service.createRestockEvent({purchased_on:'2026-11-13',funding_source:'BUSINESS',items:[{inventory_item_id:1,quantity:2,unit_cost:10},{inventory_item_id:3,quantity:2,unit_cost:10}]},1),/tidak aktif/);
assert.equal(items[0].current_stock,20);
const first=service.createRestockEvent({purchased_on:'2026-11-13',supplier:'Supplier A',funding_source:'BUSINESS',request_key:'test-restock-unique-1',items:[
  {inventory_item_id:1,quantity:20,unit_cost:1800},{inventory_item_id:2,quantity:50,unit_cost:10}
]},1);
assert.equal(first.eventId,1);
assert.equal(items[0].current_stock,40);
assert.equal(items[1].current_stock,150);
assert.equal(events.length,1,'Multiple ingredients = one purchase');
assert.equal(movements.length,2,'Each ingredient has its own stock movement');
assert.equal(movements[0].reference_id,'restock:1');
assert.equal(movements[1].reference_id,'restock:1');
const second=service.createRestockEvent({purchased_on:'2026-11-13',funding_source:'OWNER_ADVANCE',funding_owner_id:1,items:[
  {inventory_item_id:1,quantity:5,unit_cost:2000}
]},1);
assert.equal(second.eventId,2);
assert.equal(items[0].current_stock,45);
const report=service.restockReport('2026-11');
assert.equal(report.summary.restock_count,2,'Two shopping trips in one month');
assert.equal(report.summary.quantity_lines,3);
assert.equal(report.summary.unpriced_lines,0);
assert.equal(report.summary.known_cost,46500);
assert.equal(report.by_item.find(i=>i.inventory_item_id===1).restock_times,2);
assert.equal(report.by_item.find(i=>i.inventory_item_id===2).restock_times,1);
assert.equal(report.events[0].items.length,1);
assert.equal(report.events[1].items.length,2);
assert.equal(audit.length,4);
assert.equal(expenses.length,1);assert.equal(expenses[0].amount,36500);
assert.equal(advances.length,1);assert.equal(advances[0].amount,10000);assert.equal(advances[0].owner,1);
assert.equal(service.createRestockEvent({purchased_on:'2026-11-13',supplier:'Supplier A',funding_source:'BUSINESS',request_key:'test-restock-unique-1',items:[{inventory_item_id:1,quantity:20,unit_cost:1800},{inventory_item_id:2,quantity:50,unit_cost:10}]},1).alreadySaved,true);
assert.throws(()=>service.createRestockEvent({purchased_on:'2026-11-13',funding_source:'BUSINESS',request_key:'test-restock-unique-1',items:[{inventory_item_id:1,quantity:1,unit_cost:1}]},1),/data berbeda/);
assert.equal(items[0].current_stock,45);assert.equal(expenses.length,1);
assert.throws(()=>service.createRestockEvent({purchased_on:'2026-11-13',funding_source:'OWNER_ADVANCE',funding_owner_id:99,items:[{inventory_item_id:1,quantity:1,unit_cost:10}]},1),/Owner tidak ditemukan/);
assert.throws(()=>service.createRestockEvent({purchased_on:'2026-11-13',funding_source:'BUSINESS',items:[{inventory_item_id:1,quantity:1}]},1),/Harga beli/);
failFinance=true;assert.throws(()=>service.createRestockEvent({purchased_on:'2026-11-13',funding_source:'BUSINESS',items:[{inventory_item_id:1,quantity:3,unit_cost:10}]},1),/Simulasi gagal/);
assert.equal(items[0].current_stock,45);assert.equal(events.length,2);assert.equal(movements.length,3);assert.equal(expenses.length,1);
// Partial purchases are valid even if the resulting balance stays negative.
failFinance=false;items[0].current_stock=-50;
service.createRestockEvent({purchased_on:'2026-11-13',funding_source:'BUSINESS',items:[{inventory_item_id:1,quantity:20,unit_cost:10}]},1);
assert.equal(items[0].current_stock,-30);assert.equal(expenses.length,2);
service.createRestockEvent({purchased_on:'2026-11-13',funding_source:'OWNER_ADVANCE',funding_owner_id:1,items:[{inventory_item_id:1,quantity:40,unit_cost:10}]},1);
assert.equal(items[0].current_stock,10);assert.equal(expenses.length,2);assert.equal(advances.length,2);
assert.match(migration,/ENABLE ROW LEVEL SECURITY/);
assert.match(schema,/CREATE TABLE IF NOT EXISTS public\.restock_events/);
assert.match(inventorySource,/router\.post\('\/restock\/events'/);
assert.match(inventorySource,/router\.get\('\/restock\/report'/);
assert.match(inventorySource,/createRestockEvent\(\{.*req\.body/s);
assert.match(html,/data-tab="restocks"/);
assert.match(html,/Simpan Restock & Tambah Stok/);
assert.match(html,/restocks: renderRestocks/);
assert.match(source,/INSERT INTO utilities/);assert.match(source,/INSERT INTO owner_financial_entries/);
assert.doesNotMatch(inventorySource,/INSERT INTO utilities|UPDATE utilities/);
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length,1);new vm.Script(scripts[0][1]);
console.log('PASS: grouped restock count, positive stock movements, supplier/cost, monthly report, rollback, UI, RLS, no Utilities double entry');
