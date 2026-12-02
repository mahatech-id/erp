// Regression: POS and Input Manual consume inventory; Bulk Upload and direct
// SQL imports never do. VOID only reverses inventory movements really recorded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const routeSrc = fs.readFileSync(path.join(__dirname, '../src/routes/pos.js'), 'utf8');
const manualRoute = routeSrc.slice(routeSrc.indexOf("router.post('/manual'"), routeSrc.indexOf("router.get('/manual/bulk/template.xlsx'"));
const bulkRoute = routeSrc.slice(routeSrc.indexOf("router.post('/manual/bulk'"), routeSrc.indexOf("router.post('/qris-callback'"));
assert.match(manualRoute, /type: 'MANUAL'/);
assert.match(manualRoute, /allowNegativeStock: true/);
assert.match(bulkRoute, /type: 'BULK'/);
assert.doesNotMatch(bulkRoute, /allowNegativeStock: true/);

const operations = [];
const rows = { transactions: [], items: [], addons: [], movements: [] };
let sequence = 0;
let recipe = { id: 25 };
const menu = { id: 1, name: 'Dimsum 4pcs', price: 15000, active: 1 };
const addon = { id: 5, name: 'Mozzarella', price: 2000, inventory_item_id: 8, quantity_per_addon: 1, unit: 'pcs', active: 1 };
function record(args, kind) {
  operations.push({ kind, ...args });
  if (['deductRecipe','saleStock'].includes(kind)) assert.equal(args.allowNegative, true, 'every sale movement permits deficit');
  if (['deductRecipe', 'restoreRecipe'].includes(kind)) {
    rows.movements.push({ inventory_item_id: 11, type:kind === 'deductRecipe'?'SALE':'RETURN',
      quantity: (kind === 'deductRecipe'?-2:2)*args.qtySold, reference_id:args.referenceId });
  }
  if (['saleStock', 'returnStock'].includes(kind)) {
    rows.movements.push({ inventory_item_id:args.inventoryItemId, type:args.type,
      quantity:args.quantity, reference_id:args.referenceId });
  }
}
const fakeDb = {
  prepare(sql) {
    return {
      get(...args) {
        if (/FROM menu WHERE id/.test(sql)) return menu;
        if (/FROM addons a JOIN menu_addons/.test(sql)) return addon;
        if (/FROM transactions WHERE idempotency_key/.test(sql)) return rows.transactions.find(t => t.idempotency_key === args[0]);
        if (/last_seq/.test(sql)) return { last_seq: sequence };
        if (/FROM transactions WHERE id =/.test(sql)) return rows.transactions.find(t => t.id === args[0]);
        if (/FROM inventory_items WHERE lower/.test(sql)) return { id: 4, current_stock: -50 };
        if (/SELECT id FROM transaction_item_addons/.test(sql)) return rows.addons.find(a => a.transaction_item_id === args[0] && a.inventory_item_id != null);
        throw Error(`Unexpected get query: ${sql}`);
      },
      all(...args) {
        if (/FROM transaction_items WHERE transaction_id/.test(sql)) return rows.items.filter(i => i.transaction_id === args[0]);
        if (/FROM transaction_item_addons WHERE transaction_item_id/.test(sql)) return rows.addons.filter(a => a.transaction_item_id === args[0] && a.inventory_item_id != null);
        if (/FROM stock_movements WHERE reference_id/.test(sql)) {
          const matching = rows.movements.filter(m => m.reference_id === args[0]);
          const aggregated = new Map();
          for (const m of matching) aggregated.set(m.inventory_item_id, (aggregated.get(m.inventory_item_id)||0) + m.quantity);
          return [...aggregated].filter(([,n]) => n < -0.000000001).map(([inventory_item_id,net_quantity])=>({inventory_item_id,net_quantity}));
        }
        throw Error(`Unexpected all query: ${sql}`);
      },
      run(...args) {
        if (/INSERT INTO transactions/.test(sql)) {
          sequence++;
          const t = { ...args[0], id: rows.transactions.length + 1 };
          rows.transactions.push(t);
          return { lastInsertRowid: t.id };
        }
        if (/INSERT INTO transaction_items/.test(sql)) {
          const t = { ...args[0], id: rows.items.length + 1 };
          rows.items.push(t);
          return { lastInsertRowid: t.id };
        }
        if (/INSERT INTO transaction_item_addons/.test(sql)) {
          const [transaction_item_id, addon_id, addon_name, quantity, unit_price, inventory_item_id, quantity_per_addon, unit] = args;
          const a = { id: rows.addons.length + 1, transaction_item_id, addon_id, addon_name, quantity, unit_price, inventory_item_id, quantity_per_addon, unit };
          rows.addons.push(a);
          return { lastInsertRowid: a.id };
        }
        if (/UPDATE transactions SET qris_paid_at/.test(sql)) return {changes:1};
        if (/UPDATE transactions SET payment_status/.test(sql)) {
          const [status, referenceOrId, maybeId] = args;
          const id = maybeId === undefined ? referenceOrId : maybeId;
          const trx = rows.transactions.find(t => t.id === id);
          assert.ok(trx);
          trx.payment_status = status;
          return { changes:1 };
        }
        throw Error(`Unexpected run query: ${sql}`);
      }
    };
  },
  transaction(fn) { return fn; }
};
const src = fs.readFileSync(path.join(__dirname, '../src/services/pos.js'), 'utf8');
const sandbox = {
  module: { exports: {} }, exports: {}, console, Date,
  require(name) {
    if (name === '../db') return { db: fakeDb, getSetting(){} };
    if(name==='../db/branch-context') return {branchSchema:()=> 'public'};
    if (name === 'dayjs') return () => ({ format(fmt) { return fmt === 'YYYY-MM-DD' ? '2026-08-18' : '11:30:00'; } });
    if (name === './audit') return { logAudit(){} };
    if (name === './addon-portions') return require('../src/services/addon-portions');
    if (name === './inventory') return {
      getActiveRecipe() { record({}, 'lookupRecipe'); return recipe; },
      checkSufficientStock() { record({}, 'checkStock'); return []; },
      deductForSale(args) { record(args, 'deductRecipe'); },
      restoreForVoid(args) { record(args, 'restoreRecipe'); },
      applyStockChange(args) { record(args, args.type === 'SALE' ? 'saleStock' : 'returnStock'); }
    };
    throw Error(`Unexpected import ${name}`);
  }
};
vm.runInNewContext(src, sandbox, { filename:'pos.js' });
const { createTransaction, updateQrisStatus, voidTransaction } = sandbox.module.exports;

const baseItem = { menu_id: 1, quantity: 1, variants: [{name:'Dimsum',quantity:4}], addons: [{addon_id:5,quantity:1}] };
function transact(type, method='CASH', extra={}) {
  return createTransaction({
    items: [baseItem], type, payment: { method, status:method === 'CASH' ? 'PAID' : 'PENDING', paid_amount:40000 },
    cashierId: 2, allowNegativeStock: type === 'MANUAL', ...extra
  }).transaction;
}
const manualStart = operations.length;
const manual = transact('MANUAL');
assert.ok(operations.length > manualStart, 'Manual must check/deduct inventory');
assert.equal(manual.manual_entry, 1);
assert.ok(rows.movements.some(m => m.reference_id === manual.trx_no && m.quantity < 0), 'Manual creates SALE movements');
let manualItem = rows.items.find(i => i.transaction_id === manual.id);
assert.equal(manualItem.recipe_id, recipe.id, 'Manual must pin stock recipe');
assert.equal(rows.addons.find(a => a.transaction_item_id === manualItem.id).inventory_item_id, addon.inventory_item_id);
const beforeManualVoid = rows.movements.length;
voidTransaction({transactionId: manual.id, actorId: 2, reason:'Void manual'});
assert.ok(rows.movements.length > beforeManualVoid, 'Voiding stock-bearing Manual must restore stock');
const manualBalance = rows.movements.filter(m=>m.reference_id===manual.trx_no).reduce((s,m)=>s+m.quantity,0);
assert.ok(Math.abs(manualBalance) < 1e-9, 'Manual VOID fully offsets fractional movements');
const beforeSecondVoid = rows.movements.length;
voidTransaction({transactionId: manual.id, actorId: 2});
assert.equal(rows.movements.length, beforeSecondVoid, 'Repeated VOID never double-restocks');

// Bulk Upload gets its own persistent type and keeps manual_entry=1 for reporting.
const beforeBulk = operations.length;
const bulk = createTransaction({ items:[{ menu_id:1, quantity:1, variants:[{name:'Ekado',quantity:4}],bulkAddons:[{ name:'Chili Oil',quantity:1,price:2000,addon_id:5 }] }], type:'BULK', payment:{method:'CASH',status:'PAID',paid_amount:40000}, cashierId:2 }).transaction;
assert.equal(operations.length, beforeBulk, 'Bulk Upload does not even read/check inventory');
assert.equal(bulk.type,'BULK');
assert.equal(bulk.manual_entry,1);
const bulkItem = rows.items.find(i => i.transaction_id === bulk.id);
assert.equal(bulkItem.recipe_id, null);
assert.equal(rows.addons.find(a => a.transaction_item_id === bulkItem.id).inventory_item_id, null);
voidTransaction({transactionId: bulk.id, actorId: 2});
assert.equal(operations.length, beforeBulk, 'Voiding Bulk must not restore inventory');
assert.equal(rows.movements.filter(m => m.reference_id === bulk.trx_no).length,0);

// Existing SQL imports were stored as MANUAL but had no movement; do not restock.
const sqlImport = { id: rows.transactions.length+1, trx_no:'TRX-20260801-0999', type:'MANUAL', manual_entry:1, payment_status:'PAID' };
rows.transactions.push(sqlImport);
rows.items.push({id:rows.items.length+1,transaction_id:sqlImport.id,recipe_id:null,quantity:1,notes:'Import dari SQL'});
const beforeSqlVoid = rows.movements.length;
voidTransaction({transactionId:sqlImport.id,actorId:2});
assert.equal(rows.movements.length,beforeSqlVoid,'VOID of SQL import must not invent stock returns');

// Previous version created manual PENDING without stock references. Do not
// suddenly deduct those during QRIS confirmation after upgrading.
const legacyManualPending = { id:rows.transactions.length+1,trx_no:'TRX-20260801-1000',type:'MANUAL',manual_entry:1,payment_status:'PENDING' };
rows.transactions.push(legacyManualPending);
rows.items.push({id:rows.items.length+1,transaction_id:legacyManualPending.id,recipe_id:null,quantity:1,notes:'[[VARIANTS:%5B%7B%22name%22%3A%22Dimsum%22%2C%22quantity%22%3A4%7D%5D]]'});
const beforeLegacy = rows.movements.length;
updateQrisStatus({transactionId:legacyManualPending.id,status:'PAID',actorId:2});
assert.equal(rows.movements.length,beforeLegacy,'Old no-stock PENDING Manual stays non-stock');

// Previous restore script may have added MANUAL_RESTORE positive movements.
// A later VOID must not restore them a second time.
const restoredImport = { id:rows.transactions.length+1,trx_no:'TRX-20260801-1001',type:'MANUAL',manual_entry:1,payment_status:'PAID' };
rows.transactions.push(restoredImport);
rows.movements.push({inventory_item_id:11,type:'SALE',quantity:-3,reference_id:restoredImport.trx_no});
rows.movements.push({inventory_item_id:11,type:'MANUAL_RESTORE',quantity:3,reference_id:restoredImport.trx_no});
const beforeRestored = rows.movements.length;
voidTransaction({transactionId:restoredImport.id,actorId:2});
assert.equal(rows.movements.length,beforeRestored,'Already recovered movement must not restore twice');

const manualPending = transact('MANUAL','QRIS');
const beforeManualQris = rows.movements.length;
updateQrisStatus({transactionId:manualPending.id,status:'PAID',actorId:2});
assert.ok(rows.movements.length > beforeManualQris,'Manual QRIS settlement deducts inventory when confirmed');
const beforeManualPendingVoid = rows.movements.length;
voidTransaction({transactionId:manualPending.id,actorId:2});
assert.ok(rows.movements.length > beforeManualPendingVoid,'VOID confirmed Manual QRIS restores inventory');

const pos = transact('POS');
assert.equal(pos.manual_entry, 0);
assert.ok(rows.movements.some(m=>m.reference_id===pos.trx_no && m.quantity<0));
const posItem = rows.items.find(i => i.transaction_id === pos.id);
assert.equal(posItem.recipe_id, recipe.id);
assert.equal(rows.addons.find(a => a.transaction_item_id === posItem.id).inventory_item_id, addon.inventory_item_id);
const beforePosVoid = operations.length;
voidTransaction({transactionId: pos.id, actorId: 2});
assert.ok(operations.length > beforePosVoid);
assert.ok(operations.some(op => op.kind === 'returnStock'), 'POS void restores recorded ledger');
assert.ok(Math.abs(rows.movements.filter(m=>m.reference_id===pos.trx_no).reduce((n,m)=>n+m.quantity,0))<1e-9);
const repeatPosVoid=rows.movements.length;
voidTransaction({transactionId:pos.id,actorId:2});
assert.equal(rows.movements.length,repeatPosVoid);
const pendingPos = transact('POS','QRIS');
const beforeQrPaid = rows.movements.length;
updateQrisStatus({transactionId: pendingPos.id, status:'PAID', actorId:2});
assert.ok(rows.movements.length > beforeQrPaid, 'POS QRIS settlement still deducts stock');

// A new recipe-less manual QRIS sale still has a stock-tracked variant snapshot.
recipe=null;
const justVariant=createTransaction({items:[{...baseItem,addons:[]}],type:'MANUAL',payment:{method:'QRIS',status:'PENDING'},cashierId:2}).transaction;
assert.equal(rows.movements.filter(m=>m.reference_id===justVariant.trx_no).length,0);
updateQrisStatus({transactionId:justVariant.id,status:'PAID',actorId:2});
assert.equal(rows.movements.filter(m=>m.reference_id===justVariant.trx_no).reduce((sum,m)=>sum+m.quantity,0),-4);
assert.throws(() => createTransaction({ items:[{...baseItem,bulkAddons:[{name:'Other',quantity:1,price:2000}]}],
  type:'MANUAL',payment:{method:'CASH',status:'PAID',paid_amount:40000},cashierId:2 }), /bulkAddons hanya boleh/);
console.log('PASS stock policy: POS & Input Manual deduct and VOID restore; Bulk & SQL Import are no-stock; legacy corrections safe.');
