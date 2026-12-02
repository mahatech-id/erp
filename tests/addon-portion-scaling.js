// Regression: master Add On formula = per 6pcs, transaction stores actual
// ingredient snapshot. Stock, QRIS settlement, VOID, HPP and price use it.
// Mock database only; does not write to Supabase.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const portions = require('../src/services/addon-portions');
const report = require('../src/services/reporting');

function near(a, b, msg) { assert.ok(Math.abs(a-b) < 1e-9, `${msg}: ${a} != ${b}`); }
assert.equal(portions.menuPiecesPerUnit({ name: 'Dimsum 6pcs', pcs_per_unit: 6 }), 6);
assert.equal(portions.menuPiecesPerUnit({ name: 'Dimsum 4pcs', pcs_per_unit: 0 }), 4);
assert.equal(portions.menuPiecesPerUnit({ name: 'Mentai Original', pcs_per_unit: 4 }), 4);
assert.equal(portions.menuPiecesPerUnit({ name: 'Dimsum Satuan', pcs_per_unit: 0 }), 1);
assert.equal(portions.menuPiecesPerUnit({ name: 'Ekado', pcs_per_unit: 4 }), 4);
assert.equal(portions.menuPiecesPerUnit({ name: 'Non-portion', pcs_per_unit: 0 }), 6);
near(portions.scaledAddonQuantityPerUnit(1, {name:'Dimsum 4pcs'}), 4/6, '4pcs mozzarella');
near(portions.scaledAddonQuantityPerUnit(15, {name:'Dimsum 4pcs'}, 'FIXED'), 15, '4pcs chili oil fixed');
near(portions.scaledAddonQuantityPerUnit(0.015, {name:'Dimsum 6pcs'}, 'FIXED'), 0.015, '6pcs sauce in kg');
near(portions.scaledAddonQuantityPerUnit(6, {name:'Dimsum 4pcs'}, 'PER_PCS'), 4, 'Nori 4g for 4pcs');
near(portions.scaledAddonQuantityPerUnit(6, {name:'Dimsum Satuan'}, 'PER_PCS'), 1, 'Nori 1g for 1pc');
near(portions.scaledAddonQuantityPerUnit(1, {name:'Dimsum Satuan'}), 1/6, 'single pcs');
assert.throws(() => portions.scaledAddonQuantityPerUnit(0, {name:'Dimsum 6pcs'}), /lebih besar dari 0/);

const menus = {
  1: {id:1,name:'Dimsum 6pcs',pcs_per_unit:6,price:22000,active:1},
  2: {id:2,name:'Dimsum 4pcs',pcs_per_unit:4,price:15000,active:1},
  3: {id:3,name:'Dimsum Satuan',pcs_per_unit:0,price:4000,active:1},
  4: {id:4,name:'Mentai Original',pcs_per_unit:4,price:20000,active:1},
};
const addons = {
  11: {id:11,name:'Mozzarella',price:2000,quantity_per_addon:1,unit:'porsi',inventory_item_id:101,active:1},
  12: {id:12,name:'Chili Oil',price:3000,quantity_per_addon:15,scale_mode:'FIXED',unit:'g',inventory_item_id:102,active:1},
  13: {id:13,name:'Saus Pedas',price:2000,quantity_per_addon:0.015,scale_mode:'FIXED',unit:'kg',inventory_item_id:103,active:1},
  14: {id:14,name:'Nori',price:2000,quantity_per_addon:6,scale_mode:'PER_PCS',unit:'g',inventory_item_id:104,active:1},
};
const rows = {transactions:[],items:[],addons:[],movements:[]};
const db = {
  prepare(sql) {
    return {
      get(...args) {
        if (sql.includes('FROM menu WHERE id')) return menus[args[0]];
        if (sql.includes('FROM addons a JOIN menu_addons')) return addons[args[0]];
        if (sql.includes('FROM transactions WHERE idempotency_key')) return undefined;
        if (sql.includes('last_seq')) return {last_seq:rows.transactions.length};
        if (sql.includes('FROM transactions WHERE id')) return rows.transactions.find(t=>t.id === args[0]);
        if (sql.includes('FROM inventory_items WHERE lower')) return {id:109,current_stock:100000};
        if (sql.includes('SELECT id FROM transaction_item_addons')) return rows.addons.find(a=>a.transaction_item_id===args[0] && a.inventory_item_id != null);
        throw Error(`Unexpected SQL get ${sql}`);
      },
      all(...args) {
        if (sql.includes('FROM transaction_item_addons WHERE transaction_item_id')) return rows.addons.filter(a=>a.transaction_item_id===args[0] && a.inventory_item_id != null);
        if (sql.includes('FROM transaction_items WHERE transaction_id')) return rows.items.filter(i=>i.transaction_id===args[0]);
        if (sql.includes('FROM stock_movements WHERE reference_id')) {
          const sums=new Map();
          for (const m of rows.movements.filter(m=>m.reference_id===args[0])) sums.set(m.inventory_item_id,(sums.get(m.inventory_item_id)||0)+m.quantity);
          return [...sums].filter(([,v])=>v < -1e-9).map(([inventory_item_id,net_quantity])=>({inventory_item_id,net_quantity}));
        }
        throw Error(`Unexpected SQL all ${sql}`);
      },
      run(...args) {
        if (sql.startsWith('INSERT INTO transactions')) {
          const entry={...args[0],id:rows.transactions.length+1}; rows.transactions.push(entry); return {lastInsertRowid:entry.id};
        }
        if (sql.startsWith('INSERT INTO transaction_items')) {
          const entry={...args[0],id:rows.items.length+1}; rows.items.push(entry); return {lastInsertRowid:entry.id};
        }
        if (sql.startsWith('INSERT INTO transaction_item_addons')) {
          const keys=['transaction_item_id','addon_id','addon_name','quantity','unit_price','inventory_item_id','quantity_per_addon','unit'];
          const entry=Object.fromEntries(keys.map((key,i)=>[key,args[i]])); entry.id=rows.addons.length+1;
          rows.addons.push(entry); return {lastInsertRowid:entry.id};
        }
        if (/UPDATE transactions SET qris_paid_at/.test(sql)) return {changes:1};
        if (sql.includes('UPDATE transactions SET payment_status')) {
          const entry=rows.transactions.find(t=>t.id === args[args.length-1]); entry.payment_status=args[0]; return {changes:1};
        }
        throw Error(`Unexpected SQL run ${sql}`);
      }
    };
  },
  transaction(fn) { return fn; }
};
const source = fs.readFileSync(path.join(__dirname,'../src/services/pos.js'),'utf8');
const sandbox = {
  module:{exports:{}},exports:{},console,Date,
  require(name) {
    if (name==='../db') return {db,getSetting(){}};
    if(name==='../db/branch-context') return {branchSchema:()=> 'public'};
    if (name==='dayjs') return () => ({format(f){return f==='YYYY-MM-DD'?'2026-10-25':'17:00:00';}});
    if (name==='./addon-portions') return portions;
    if (name==='./audit') return {logAudit(){}};
    if (name==='./inventory') return {
      getActiveRecipe(){return {id:1};}, checkSufficientStock(){return [];},
      deductForSale(){},restoreForVoid(){},
      applyStockChange(args){rows.movements.push({reference_id:args.referenceId,inventory_item_id:args.inventoryItemId,quantity:args.quantity,type:args.type});}
    };
    throw Error(`Unexpected dependency ${name}`);
  }
};
vm.runInNewContext(source,sandbox,{filename:'src/services/pos.js'});
const {createTransaction,updateQrisStatus,voidTransaction}=sandbox.module.exports;
function checkout({menuId=1, menuQty=1, addonId=11, addonQty=1, type='POS', qris=false, variants=[], bulkAddons=[]}={}) {
  const res=createTransaction({
    items:[{menu_id:menuId,quantity:menuQty,addons:bulkAddons.length?[]:[{addon_id:addonId,quantity:addonQty}],bulkAddons,variants}],
    payment:{method:qris?'QRIS':'CASH',status:qris?'PENDING':'PAID',paid_amount:200000},cashierId:2,
    type,allowNegativeStock:type==='MANUAL'
  }).transaction;
  const item=rows.items.find(i=>i.transaction_id===res.id);
  return {transaction:res,item,addon:rows.addons.find(a=>a.transaction_item_id===item.id)};
}
function addonMovement(trx,inventoryId=101) {
  return rows.movements.filter(m=>m.reference_id===trx.trx_no && m.inventory_item_id===inventoryId).reduce((s,m)=>s+m.quantity,0);
}
const six=checkout();
near(six.addon.quantity_per_addon,1,'6pcs snapshot');
near(addonMovement(six.transaction),-1,'6pcs paid stock');
assert.equal(six.transaction.grand_total,24000,'6pcs invoice unchanged');

const four=checkout({menuId:2});
near(four.addon.quantity_per_addon,4/6,'4pcs snapshot');
near(addonMovement(four.transaction),-4/6,'4pcs paid stock');
assert.equal(four.transaction.grand_total,17000,'4pcs addon price not scaled');

const multiple=checkout({menuId:2,menuQty:2,addonQty:2});
assert.equal(multiple.addon.quantity,4,'2 menus × 2 addons charged');
near(addonMovement(multiple.transaction),-4*4/6,'multiple 4pcs stock');
assert.equal(multiple.transaction.grand_total,38000,'addon price remains 2000 × 4');

const single=checkout({menuId:3,menuQty:3,variants:[{name:'Dimsum',quantity:3}]});
assert.equal(single.addon.quantity,3,'Satuan menu quantity distributes selected addon per pcs');
near(single.addon.quantity_per_addon,1/6,'Satuan snapshot');
near(addonMovement(single.transaction),-0.5,'three singles total half portion');
assert.equal(single.transaction.grand_total,18000,'Satuan addon price unchanged');

const chili=checkout({menuId:2,addonId:12,type:'MANUAL'});
near(chili.addon.quantity_per_addon,15,'Chili Oil fixed 15g');
near(addonMovement(chili.transaction,102),-15,'Manual 4pcs Chili Oil stock');
const sauce=checkout({menuId:2,addonId:13,type:'MANUAL'});
near(sauce.addon.quantity_per_addon,0.015,'4pcs sauce fixed 0.015kg =15g');
near(addonMovement(sauce.transaction,103),-0.015,'4pcs Saus Pedas fixed stock');
const noriFour=checkout({menuId:2,addonId:14});
near(noriFour.addon.quantity_per_addon,4,'Nori 4 grams 4pcs');
near(addonMovement(noriFour.transaction,104),-4,'Nori 4grams stock');
const noriSix=checkout({menuId:1,addonId:14});
near(noriSix.addon.quantity_per_addon,6,'Nori 6 grams 6pcs');
const noriSingle=checkout({menuId:3,menuQty:3,addonId:14,variants:[{name:'Dimsum',quantity:3}]});
near(noriSingle.addon.quantity,3,'Single purchased 3 addons');
near(addonMovement(noriSingle.transaction,104),-3,'Nori 3g for 3 pcs');
assert.equal(chili.transaction.grand_total,18000);

const pending=checkout({menuId:2,qris:true});
near(addonMovement(pending.transaction),0,'QRIS pending no deduction');
updateQrisStatus({transactionId:pending.transaction.id,status:'PAID',actorId:2});
near(addonMovement(pending.transaction),-4/6,'QRIS paid uses saved snapshot');
const beforeVoid = rows.movements.length;
// Editing the master formula MUST NOT rewrite existing transaction usage.
addons[11].quantity_per_addon=100;
voidTransaction({transactionId:pending.transaction.id,actorId:2,reason:'test'});
near(addonMovement(pending.transaction),0,'QRIS VOID returns exactly the saved snapshot');
assert.ok(rows.movements.length>beforeVoid,'VOID emits RETURN movement');
voidTransaction({transactionId:pending.transaction.id,actorId:2});
near(addonMovement(pending.transaction),0,'Second VOID idempotent');
near(four.addon.quantity_per_addon,4/6,'Old snapshots remain untouched after formula edit');

const bulk=checkout({type:'BULK',bulkAddons:[{addon_id:11,name:'Mozzarella',quantity:1,price:2000}]});
assert.equal(bulk.addon.inventory_item_id,null,'Bulk has no inventory link');
assert.equal(bulk.addon.quantity_per_addon,0,'Bulk has no stock formula');
near(addonMovement(bulk.transaction),0,'Bulk creates no stock movements');
assert.equal(bulk.transaction.grand_total,24000);
voidTransaction({transactionId:bulk.transaction.id,actorId:2});
near(addonMovement(bulk.transaction),0,'Bulk VOID does not restore inventory');

// Report SQL must prefer the saved snapshot for POS/Manual, and only fall
// back to Master formula for imported historical rows without a snapshot.
const src=fs.readFileSync(path.join(__dirname,'../src/services/reporting.js'),'utf8');
assert.match(src,/addonCostCTE\(\)/);
const reportSource=fs.readFileSync(path.join(__dirname,'../src/services/reporting.js'),'utf8');
assert.match(reportSource,/a\.inventory_item_id IS NOT NULL AND a\.quantity_per_addon > 0/);
assert.match(reportSource,/cost_quantity_per_addon/);
// Unit-price example: mozzarella full portion HPP = Rp2.890.
near(four.addon.quantity*four.addon.quantity_per_addon*2890,2890*4/6,'4pcs HPP proportional');
near(six.addon.quantity*six.addon.quantity_per_addon*2890,2890,'6pcs HPP baseline');
console.log('PASS Add On 6pcs/4pcs/Satuan, all types, multi-quantity, snapshot HPP, Cash/Manual/QRIS/VOID/Bulk and unchanged selling prices.');

assert.match(reportSource, /master\.scale_mode='FIXED'/, 'Historic master fallback respects FIXED');
assert.match(reportSource, /MIN\(am\.scale_mode\) AS scale_mode/, 'Historical fallback reads master mode');
assert.throws(()=>portions.assertStandardAddonUnit({name:'Nori',unit:'pcs'}), /gram/, 'Do not treat Nori stock pieces as grams');
portions.assertStandardAddonFormula({name:'Nori',unit:'g',quantity_per_addon:6,scale_mode:'PER_PCS'});
portions.assertStandardAddonFormula({name:'Chili Oil',unit:'g',quantity_per_addon:15,scale_mode:'FIXED'});
portions.assertStandardAddonFormula({name:'Saus Pedas',unit:'kg',quantity_per_addon:0.015,scale_mode:'FIXED'});
assert.throws(()=>portions.assertStandardAddonFormula({name:'Chili Oil',unit:'g',quantity_per_addon:15,scale_mode:'PER_PCS'}), /wajib/, 'reject old scaling');
assert.throws(()=>portions.assertStandardAddonFormula({name:'Nori',unit:'g',quantity_per_addon:1,scale_mode:'PER_PCS'}), /wajib/, 'reject old one gram per 6pcs');
