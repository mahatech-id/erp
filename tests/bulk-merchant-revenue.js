// Regression: historical merchant settlement amounts must not be reset to offline menu prices.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseBulkRupiah, resolveBulkPayment } = require('../src/services/bulk-pricing');
const { getPaidSales } = require('../src/services/reporting');

assert.equal(parseBulkRupiah('22.125','paid_amount'),22125);
assert.equal(parseBulkRupiah('Rp 22.125','paid_amount'),22125);
assert.equal(parseBulkRupiah('22,125','paid_amount'),22125);
assert.equal(parseBulkRupiah(22125,'paid_amount'),22125);
for (const bad of ['22.12','22.125,0','-125','22abc','Infinity']) assert.throws(()=>parseBulkRupiah(bad,'paid_amount'));
let r = resolveBulkPayment({method:'QRIS',paidAmount:'22.125',offlineTotal:22000});
assert.equal(r.bulkNetRevenue,22125);
assert.equal(r.payment.paid_amount,22125);
r = resolveBulkPayment({method:'QRIS',offlineTotal:22000});
assert.equal(r.bulkNetRevenue,null);
assert.equal(r.payment.paid_amount,22000);
r = resolveBulkPayment({method:'QRIS',paidAmount:18000,netRevenue:17500,offlineTotal:22000});
assert.equal(r.bulkNetRevenue,17500);
assert.equal(r.payment.paid_amount,17500);
r = resolveBulkPayment({method:'CASH',paidAmount:'30.000',offlineTotal:22000});
assert.equal(r.bulkNetRevenue,null); // cash tender NEVER overrides revenue
assert.equal(r.payment.paid_amount,30000);
r = resolveBulkPayment({method:'CASH',paidAmount:'30.000',netRevenue:'21.000',offlineTotal:22000});
assert.equal(r.bulkNetRevenue,21000);
assert.equal(r.payment.paid_amount,30000);
assert.throws(()=>resolveBulkPayment({method:'CASH',paidAmount:18000,netRevenue:21000,offlineTotal:22000}),/kurang/);

// Simulate the real /pos/manual/bulk route, including QRIS and CASH rows.
const handlers = new Map();
const router = new Proxy({}, {get(_target,method) {
  return (route,...args)=>{handlers.set(`${String(method).toUpperCase()} ${route}`,args.at(-1));return router;};
}});
const captured=[];
const merchantRows=[
  {date:'2026-10-24',menu_name:'Dimsum 6pcs',quantity:'1',payment_method:'QRIS',paid_amount:'22.125',merchant:'ShopeeFood'},
  {date:'2026-10-24',menu_name:'Dimsum 6pcs',quantity:'1',payment_method:'QRIS',net_revenue:'21.350',merchant:'GoFood'},
  {date:'2026-10-24',menu_name:'Dimsum 6pcs',quantity:'1',payment_method:'CASH',paid_amount:'30.000'},
  {date:'2026-10-24',menu_name:'Dimsum 6pcs',quantity:'1',payment_method:'CASH',paid_amount:'30.000',net_revenue:'20.500',merchant:'GrabFood'},
  {date:'2026-10-24',menu_name:'Dimsum 6pcs',quantity:'1',payment_method:'QRIS',paid_amount:'22.12'},
];
const sqlDb={prepare(sql) {return {get() {
  if(sql.includes('FROM menu')) return {id:1,name:'Dimsum 6pcs',price:22000,active:1};
  if(sql.includes('FROM addons')) return undefined;
  throw Error('Unexpected bulk SQL '+sql);
}}}};
const routeSource=fs.readFileSync(path.join(__dirname,'../src/routes/pos.js'),'utf8');
const routeModule={exports:{}};
vm.runInNewContext(routeSource, {module:routeModule,exports:routeModule.exports,Buffer,console,
  require(name) {
    if(name==='express') return {Router:()=>router};
    if(name==='../db') return {db:sqlDb,getSetting(){}};
    if(name==='../middleware/rbac') return {requirePermission(){return (_req,_res,next)=>next?.()}};
    if(name==='../services/pos') return {createTransaction(args){captured.push(args);return {transaction:{trx_no:`TRX-${captured.length}`}};},normalizeTransactionDate:x=>x};
    if(name==='../services/csv') return {parseCsv(){return {rows:merchantRows}}};
    if(name==='../services/excel') return {sendSingleSheetXlsx(){},readExcelRows(){},sendTemplateXlsx(){}};
    if(name==='../services/audit') return {logAudit(){}};
    if(name==='../services/qris') return {};
    if(name==='../services/qris-sync') return {syncFromProvider(){},settle(){}};
    if(name==='../services/bulk-pricing') return require('../src/services/bulk-pricing');
    if(name==='../services/payment-status') return require('../src/services/payment-status');
    throw Error('Unexpected import '+name);
  },
},{filename:'pos-route.js'});
const bulkHandler=handlers.get('POST /manual/bulk');
assert.equal(typeof bulkHandler,'function');
let response;
bulkHandler({body:{csv:'stub'},session:{userId:2}}, {json(value){response=value;return this;},status(){return this;}});
assert.equal(response.createdCount,4);
assert.equal(response.errors.length,1);
assert.equal(response.errors[0].row,6);
assert.equal(captured[0].type,'BULK');
assert.equal(captured[0].bulkNetRevenue,22125);
assert.equal(captured[0].payment.paid_amount,22125);
assert.match(captured[0].items[0].notes,/Merchant: ShopeeFood/);
assert.equal(captured[1].bulkNetRevenue,21350);
assert.equal(captured[2].bulkNetRevenue,null);
assert.equal(captured[2].payment.paid_amount,30000);
assert.equal(captured[3].bulkNetRevenue,20500);

// Verify that createTransaction itself persists the explicit Bulk QRIS override
// and leaves ordinary POS/Manual logic and inventory policy untouched.
const movementEvents=[];
const transactions=[],items=[];
let nextId=0;
const fakeDb={
  prepare(sql){return {
    get(...args){
      if(sql.includes('FROM menu WHERE id')) return {id:1,name:'Dimsum 6pcs',price:22000,active:1};
      if(sql.includes('FROM transactions WHERE idempotency_key')) return null;
      if(sql.includes('FROM transactions WHERE id =')) return transactions.find(t=>t.id===args[0]);
      if(sql.includes('last_seq')) return {last_seq:nextId};
      throw Error('Unexpected get SQL '+sql);
    },
    run(...args){
      if(sql.includes('INSERT INTO transactions')) {
        const t={id:++nextId,...args[0]};transactions.push(t);return {lastInsertRowid:t.id};
      }
      if(sql.includes('INSERT INTO transaction_items')) {items.push(args[0]);return {lastInsertRowid:items.length};}
      if(sql.includes('INSERT INTO transaction_item_addons')) return {lastInsertRowid:1};
      throw Error('Unexpected run SQL '+sql);
    },
    all(){return [];},
  };},
  transaction(fn){return fn;}
};
const posSource=fs.readFileSync(path.join(__dirname,'../src/services/pos.js'),'utf8');
const posModule={exports:{}};
vm.runInNewContext(posSource,{module:posModule,exports:posModule.exports,console,Date,
  require(name){
    if(name==='../db') return {db:fakeDb,getSetting(){}};
    if(name==='../db/branch-context') return {branchSchema:()=> 'public'};
    if(name==='dayjs') return ()=>({format:fmt=>fmt==='YYYY-MM-DD'?'2026-10-24':'19:30:00'});
    if(name==='./audit') return {logAudit(){}};
    if(name==='./addon-portions') return require('../src/services/addon-portions');
    if(name==='./inventory') return {
      getActiveRecipe(){movementEvents.push('recipe-lookup');return {id:1};},
      checkSufficientStock(){movementEvents.push('stock-check');return [];},
      deductForSale(){movementEvents.push('sale');},
      restoreForVoid(){movementEvents.push('return');},
      applyStockChange(){movementEvents.push('stock-change');},
    };
    throw Error('Unexpected service import '+name);
  }
},{filename:'pos-service.js'});
const create=posModule.exports.createTransaction;
const bulk=create({type:'BULK',cashierId:2,items:[{menu_id:1,quantity:1}],payment:{method:'QRIS',status:'PAID',paid_amount:22125},bulkNetRevenue:22125}).transaction;
assert.equal(bulk.grand_total,22125);
assert.equal(bulk.subtotal,22000);
assert.equal(bulk.paid_amount,22125);
assert.equal(bulk.payment_status,'PAID');
assert.equal(movementEvents.length,0,'Bulk must not touch inventory even when payout differs');
assert.equal(items[0].price,22000,'Master list price remains unchanged');
const defaultBulk=create({type:'BULK',cashierId:2,items:[{menu_id:1,quantity:1}],payment:{method:'QRIS',status:'PAID'}}).transaction;
assert.equal(defaultBulk.grand_total,22000);
const cash=create({type:'BULK',cashierId:2,items:[{menu_id:1,quantity:1}],payment:{method:'CASH',status:'PAID',paid_amount:30000}}).transaction;
assert.equal(cash.grand_total,22000);
assert.equal(cash.change_amount,8000);
assert.throws(()=>create({type:'MANUAL',cashierId:2,items:[{menu_id:1,quantity:1}],payment:{method:'QRIS',status:'PAID'},bulkNetRevenue:22125}),/hanya boleh/);
assert.throws(()=>create({type:'POS',cashierId:2,items:[{menu_id:1,quantity:1}],payment:{method:'QRIS',status:'PAID'},bulkNetRevenue:22125}),/hanya boleh/);
// Paid reporting uses transactions.grand_total, including the merchant premium.
const summary=getPaidSales({prepare(sql){assert.match(sql,/SUM\(t\.grand_total\)/);return {get:()=>({revenue:22125,count:1})};}},'2026-10-24','2026-10-24');
assert.equal(summary.revenue,22125);
const adminHtml=fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
const staffHtml=fs.readFileSync(path.join(__dirname,'../public/staff.html'),'utf8');
assert.match(adminHtml,/Penyesuaian pendapatan merchant/);
assert.match(staffHtml,/Penyesuaian pendapatan merchant/);
assert.match(routeSource,/net_revenue.*merchant/);
console.log('PASS Bulk merchant Rp22.125 QRIS/GoFood/GrabFood, cash tender, error validation, grand_total, reporting and zero stock movement.');
