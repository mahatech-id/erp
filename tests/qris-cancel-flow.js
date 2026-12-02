// Offline tests for QRIS cancel semantics; no payment provider or production DB.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const routeSrc = read('src/routes/pos.js');
const syncSrc = read('src/services/qris-sync.js');
const posSrc = read('src/services/pos.js');
const ui = read('public/api.js');
let trx;
let provider;
let providerError;
let checked = 0;
let changed = 0;
let updatedArgs = [];
let cancelled = 0;
function reset() {
  trx = { id: 9, trx_no: 'TRX-20261028-0099', payment_status: 'PENDING',
    payment_method: 'QRIS', grand_total: 22000, qris_qr_content:'QR-9',
    qris_contract_id:'INVOICE-9', qris_reference:'REF-9', qris_merchant_mid:'MID-1', type:'POS' };
  provider = { paid:false };
  providerError = null;
  checked = 0;
  changed = 0;
  cancelled = 0;
  updatedArgs = [];
}
const db = { prepare(sql) { return {
  get() {
    if (sql.includes('SELECT * FROM transactions WHERE id =')) return trx;
    if (sql.includes('SELECT id FROM transactions')) return undefined;
    throw new Error('Unexpected SQL: ' + sql);
  },
  all() {return [];},
  run() {throw Error('No DB mutations expected outside mocked transition');},
}; }};
const mockProvider = { async checkAppInvoicePayment(invoice, ref) {
  checked++;
  assert.equal(invoice, 'INVOICE-9');
  assert.equal(ref, 'REF-9');
  if (providerError) throw providerError;
  return provider;
}};
const mockUpdate = args => {
  updatedArgs.push(args);
  // Match intended behavior: only pending -> terminal, or verified canceled -> PAID.
  if (trx.payment_status !== 'PENDING' && !(args.status === 'PAID' && args.allowCanceledRecovery && ['CANCELED','CANCELLED'].includes(trx.payment_status))) throw Error('unsafe transition');
  changed++;
  trx = {...trx, payment_status:args.status};
  return trx;
};
const syncContext = { module:{exports:{}}, exports:{}, console,
  require(name) {
    if (name === '../db') return {db,getSetting:()=> 'merchant'};
    if (name === './qris-interactive') return mockProvider;
    if (name === './pos') return {updateQrisStatus:mockUpdate};
    if (name === './audit') return {logAudit(){}};
    throw Error('Unknown mock module: '+name);
  },
};
vm.runInNewContext(syncSrc, syncContext, {filename:'qris-sync.js'});
const sync = syncContext.module.exports;
const start = routeSrc.indexOf("router.post('/:id/qris/cancel'");
const end = routeSrc.indexOf("\nrouter.post('/:id/void'", start);
assert(start > 0 && end > start, 'QRIS cancel endpoint located');
let cancelHandler;
const routeContext = {
  router: {post(_path, _permission, handler) {cancelHandler = handler;}},
  requirePermission:() => () => {},
  db,
  syncFromProvider:(...args) => sync.syncFromProvider(...args),
  settle:(id, opts) => { if(opts.status === 'CANCELED') cancelled++; return sync.settle(id, opts); },
  normalizeTransactionStatus:require('../src/services/payment-status').normalizeTransactionStatus,
};
vm.runInNewContext(routeSrc.slice(start,end), routeContext, {filename:'pos-cancel-route.js'});
assert.equal(typeof cancelHandler, 'function');
async function cancel() {
  let result, code = 200;
  const res = { status(n) { code = n;return this; }, json(v) { result = v; return this; }};
  await cancelHandler({params:{id:9}, session:{userId:2}}, res);
  return {code,result};
}
(async() => {
  reset();
  assert.equal((await cancel()).result.payment_status,'CANCELED');
  assert.equal(checked,1, 'Cancel issued invoice requires provider check');
  assert.equal(cancelled,1);
  assert.equal(changed,1);
  assert.equal((await cancel()).result.payment_status,'CANCELED', 'Cancel idempotent');
  assert.equal(changed,1);

  reset();
  provider = {paid:true,invoiceId:'INVOICE-9',amount:22000,referenceNo:'RRN-9'};
  assert.equal((await cancel()).result.payment_status,'PAID', 'Real successful payment wins over cancel');
  assert.equal(cancelled,0);
  assert.equal(changed,1);

  reset();
  providerError = new Error('provider down');
  assert.equal((await cancel()).code,503, 'Unknown provider status must not count as unpaid');
  assert.equal(trx.payment_status,'PENDING');
  assert.equal(cancelled,0);

  reset();
  const bad = [
    {paid:true,invoiceId:'OTHER',amount:22000,referenceNo:'RRN-9'},
    {paid:true,invoiceId:'INVOICE-9',amount:23000,referenceNo:'RRN-9'},
    {paid:true,invoiceId:'INVOICE-9',amount:22000,referenceNo:''},
  ];
  for(const response of bad) {
    provider = response;
    assert.equal((await sync.syncFromProvider(9)).transaction.payment_status,'PENDING');
  }
  assert.equal(changed,0,'Invoice/amount/reference required');

  reset();
  assert.equal((await cancel()).result.payment_status,'CANCELED');
  provider = {paid:true,invoiceId:'INVOICE-9',amount:22000,referenceNo:'RRN-LATE'};
  assert.equal((await sync.syncFromProvider(9)).transaction.payment_status,'PAID', 'Late real payment must reconcile');
  assert.equal(updatedArgs[1].allowCanceledRecovery,true,'Recovery is explicitly provider verified');
  assert.equal((await sync.syncFromProvider(9)).transaction.payment_status,'PAID');
  assert.equal(changed,2,'CANCELED -> PAID only once');

  reset();
  trx = {...trx,payment_status:'CANCELED'};
  assert.equal((await sync.syncFromProvider(9)).transaction.payment_status,'CANCELED', 'Unpaid cancelled remains cancelled');

  assert.match(posSrc,/payment_status IN \('CANCELED','CANCELLED'\)/);
  assert.match(posSrc,/allowCanceledRecovery: false|allowCanceledRecovery = false/);
  assert.match(posSrc,/WHERE id = \? AND payment_status = 'PENDING'/);
  assert.match(syncSrc,/payment_status IN \('CANCELED','CANCELLED'\)/);
  assert.match(ui, /id="qrisCancelButton"[\s\S]*?onclick="cancelQrisPayment\(\)">Batalkan Transaksi/);
  assert.match(ui, /window\.cancelQrisPayment = async/);
  assert.match(ui, /api\('POST', `\/pos\/\$\{transactionId\}\/qris\/cancel`/);
  assert.doesNotMatch(ui,/onclick="checkQrisPaymentNow\(\)"/);
  assert.doesNotMatch(ui,/>Tutup \(tetap PENDING\)</);
  assert.match(ui,/pollTimeout = setTimeout\(checkPayment, 3000\)/);
  assert.match(ui,/pollTimeout = setTimeout\(checkPayment, 5000\)/);
  console.log('PASS QRIS cancel: UI auto poll, CANCELED, unknown status stays PENDING, genuine PAID wins, late paid recovery once');
})().catch(err=>{console.error(err);process.exitCode=1;});
