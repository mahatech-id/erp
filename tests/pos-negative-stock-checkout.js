'use strict';
// Exercise real route, POS service, inventory service and grouped restock service.
// Only database, date library, and unrelated route dependencies are simulated.
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const root = path.resolve(__dirname,'../src');
let state;
function reset(stock) { state={stock:[{id:1,name:'Dimsum',unit:'pcs',current_stock:stock,active:1},{id:2,name:'Saus',unit:'g',current_stock:0,active:1},{id:3,name:'Mozzarella',unit:'pcs',current_stock:0,active:1}],trx:[],items:[],addons:[],moves:[],restocks:[],restockItems:[],utilities:[],advances:[],audit:[]}; }
reset(6);
const db={transaction(fn){return ()=>{const snapshot=structuredClone(state);try{return fn();}catch(e){state=snapshot;throw e;}};},prepare(sql){const q=sql.replace(/\s+/g,' ').trim();return {
 get(...a){
  if(q.includes('FROM menu WHERE id'))return {id:1,name:'Dimsum 4pcs',price:15000,active:1,pcs_per_unit:4};
  if(q.includes('FROM recipes WHERE'))return {id:1};
  if(q.includes('FROM addons a JOIN'))return {id:1,name:'Mozzarella',price:2000,inventory_item_id:3,quantity_per_addon:1,unit:'pcs',scale_mode:'PER_PCS'};
  if(q.includes('FROM inventory_items WHERE lower'))return state.stock.find(x=>x.name.toLowerCase()===a[0].toLowerCase());
  if(q.includes('FROM inventory_items WHERE id'))return state.stock.find(x=>x.id===a[0]);
  if(q.includes('FROM transactions WHERE idempotency_key'))return state.trx.find(x=>x.idempotency_key===a[0]);
  if(q.includes('AS last_seq'))return {last_seq:state.trx.length};
  if(q.includes('FROM transactions WHERE id ='))return state.trx.find(x=>x.id===a[0]);
  if(q.includes('FROM stock_movements WHERE reference_id='))return state.moves.filter(x=>x.reference_id===a[0] && x.inventory_item_id===a[1] && x.type==='PURCHASE').at(-1);
  if(q.includes('FROM business_owners'))return {id:1};
  throw Error('GET '+q);
 },
 all(...a){
  if(q.includes('FROM recipe_items ri'))return [{inventory_item_id:1,item_name:'Dimsum',quantity:4},{inventory_item_id:2,item_name:'Saus',quantity:15}];
  if(q.includes('FROM transaction_items WHERE transaction_id'))return state.items.filter(x=>x.transaction_id===a[0]);
  if(q.includes('FROM transaction_item_addons WHERE transaction_item_id'))return state.addons.filter(x=>x.transaction_item_id===a[0] && x.inventory_item_id!=null);
  if(q.includes('FROM stock_movements WHERE reference_id')){const grouped={};for(const m of state.moves.filter(x=>x.reference_id===a[0]))grouped[m.inventory_item_id]=(grouped[m.inventory_item_id]||0)+m.quantity;return Object.entries(grouped).filter(([,v])=>v<0).map(([k,v])=>({inventory_item_id:Number(k),net_quantity:v}));}
  throw Error('ALL '+q);
 },
 run(...a){
  const insert=(key,obj)=>{const id=state[key].length+1;state[key].push({...obj,id});return {lastInsertRowid:id,changes:1};};
  if(q.startsWith('INSERT INTO transactions '))return insert('trx',a[0]);
  if(q.startsWith('INSERT INTO transaction_items '))return insert('items',a[0]);
  if(q.startsWith('INSERT INTO transaction_item_addons ')){const [transaction_item_id,addon_id,addon_name,quantity,unit_price,inventory_item_id,quantity_per_addon,unit]=a;return insert('addons',{transaction_item_id,addon_id,addon_name,quantity,unit_price,inventory_item_id,quantity_per_addon,unit});}
  if(q.startsWith('UPDATE inventory_items SET current_stock')){state.stock.find(x=>x.id===a[1]).current_stock=a[0];return {changes:1};}
  if(q.startsWith('INSERT INTO stock_movements'))return insert('moves',a[0]);
  if(q.startsWith('UPDATE transactions SET qris_paid_at'))return {changes:1};
  if(q.startsWith('UPDATE transactions SET payment_status')){const t=state.trx.find(x=>x.id===a.at(-1));if(!t)return {changes:0};if(q.includes("payment_status = 'PENDING'")&&t.payment_status!=='PENDING')return {changes:0};t.payment_status=a[0];return {changes:1};}
  if(q.startsWith('INSERT INTO restock_events'))return insert('restocks',{args:a});
  if(q.startsWith('INSERT INTO restock_event_items'))return insert('restockItems',{args:a});
  if(q.startsWith('INSERT INTO utilities'))return insert('utilities',{args:a});
  if(q.startsWith('INSERT INTO owner_financial_entries'))return insert('advances',{args:a});
  throw Error('RUN '+q);
 }
};}};
let checkout;const router={};for(const method of ['get','post','put','delete','patch','use'])router[method]=(url,...handlers)=>{if(method==='post'&&url==='/checkout')checkout=handlers.at(-1);return router;};
const original=Module._load;
let pos,inventory,restock;
try {Module._load=function(request,parent,isMain){
 if(parent?.filename.startsWith(root+path.sep)){
  if(request==='express')return {Router:()=>router};
  if(request==='dayjs')return ()=>({format:f=>f==='YYYY-MM-DD'?'2026-11-18':'12:00:00'});
  if(request==='../db')return {db,getSetting:()=>null};
  if(request==='./audit'||request==='../services/audit')return {logAudit:x=>state.audit.push(x)};
  if(request==='../middleware/rbac')return {requirePermission:()=>()=>{}};
  if(parent.filename.endsWith('/routes/pos.js')&&request.startsWith('../services/')&&!request.endsWith('/pos'))return {};
 }
 return original.apply(this,arguments);
};
 require('../src/routes/pos');pos=require('../src/services/pos');inventory=require('../src/services/inventory');restock=require('../src/services/restocks');
}finally{Module._load=original;}
const item={menu_id:1,quantity:1,variants:[{name:'Dimsum',quantity:4}],addons:[{addon_id:1,quantity:1}]};
function pay(method,key,items=[item,item]){let code=200,body,version;const res={setHeader(k,v){if(k==='X-POS-Stock-Policy')version=v;},status(n){code=n;return this;},json(x){body=x;return this;}};checkout({body:{items,payment:{method,paid_amount:34000},idempotencyKey:key},session:{userId:2}},res);assert.equal(code,200,JSON.stringify(body));assert.equal(version,'20261118-sale-negative-v2');return body.transaction;}
const stock=()=>state.stock[0].current_stock;
function buy(funding){return restock.createRestockEvent({supplier:'Test',funding_source:funding,funding_owner_id:1,items:[{inventory_item_id:1,quantity:200,unit_cost:1050}]},2);}
const a=pay('CASH','cash-1');assert.equal(a.payment_status,'PAID');assert.equal(stock(),-2);assert.equal(state.stock[1].current_stock,-30);assert.ok(state.stock[2].current_stock<0);assert.equal(state.moves.filter(m=>m.inventory_item_id===1).length,2);assert.equal(pay('CASH','cash-1').id,a.id);assert.equal(stock(),-2);buy('BUSINESS');assert.equal(stock(),198);
reset(3);const q=pay('QRIS','qris-1');assert.equal(q.payment_status,'PENDING');assert.equal(stock(),3);assert.equal(state.moves.length,0);pos.updateQrisStatus({transactionId:q.id,status:'PAID',actorId:2});assert.equal(stock(),-5);assert.throws(()=>pos.updateQrisStatus({transactionId:q.id,status:'PAID',actorId:2}),/difinalisasi/);assert.equal(stock(),-5);buy('OWNER_ADVANCE');assert.equal(stock(),195);assert.equal(state.advances.length,1);assert.equal(state.utilities.length,0);pos.voidTransaction({transactionId:q.id,actorId:2});assert.equal(stock(),203);pos.voidTransaction({transactionId:q.id,actorId:2});assert.equal(stock(),203);
reset(0);const canceled=pay('QRIS','qris-cancel');pos.updateQrisStatus({transactionId:canceled.id,status:'CANCELED',actorId:2});assert.equal(stock(),0);assert.equal(state.moves.length,0);
reset(0);inventory.applyStockChange({inventoryItemId:1,type:'SALE',quantity:-5,actorId:2,allowNegative:false});assert.equal(stock(),-5);buy('BUSINESS');assert.equal(stock(),195);assert.equal(state.audit.filter(x=>x.action==='ALLOW_NEGATIVE_STOCK').length,1);
console.log('PASS actual checkout handler + POS + ledger + restock services (mock DB): CASH 6-8=-2; QRIS 3-8=-5 then +200=195; recipe/add-on deficits, duplicate checkout, cancellation and VOID.');
