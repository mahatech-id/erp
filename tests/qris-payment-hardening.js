// Offline-only regression for QRIS invoice verification and safe pending state.
// Does not access provider, Supabase or real user accounts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const src = read('src/services/qris-sync.js');
const routes = read('src/routes/pos.js');
const pos = read('src/services/pos.js');
const api = read('public/api.js');
const staff = read('public/staff.html');
let trx = { id: 20, payment_status: 'PENDING', payment_method: 'QRIS', type: 'POS',
  qris_contract_id: 'INV-20', qris_reference: 'REF-20', qris_merchant_mid: 'MID-1', qris_qr_content: 'EMV', grand_total: 22000 };
let providerValue;
let providerCalls = 0;
let settled = 0;
const db = { prepare(sql) { return {
  get(...values) {
    if (sql.includes('SELECT * FROM transactions WHERE id =')) return trx;
    if (sql.includes('SELECT id FROM transactions')) return undefined;
    throw new Error('Unexpected SQL get: ' + sql);
  },
  all() { return []; },
  run() { throw new Error('Unexpected SQL run'); },
}; } };
const mockProvider = {
  async checkAppInvoicePayment(inv, ref, merchantId) {
    assert.equal(merchantId, 'MID-1', 'Invoice must be verified with its original merchant, not current branch setting');
    providerCalls++;
    assert.equal(inv, 'INV-20');
    assert.equal(ref, 'REF-20');
    return providerValue;
  },
  async findSuccessfulPayment() { throw new Error('Amount-only matching is forbidden'); },
};
const context = { module:{ exports:{} }, exports:{}, console, Date,
  require(name) {
    if (name === '../db') return {db, getSetting:()=>'merchant'};
    if (name === './qris-interactive') return mockProvider;
    if (name === './pos') return {updateQrisStatus({status}) { settled++; trx = {...trx,payment_status:status}; return trx; }};
    if (name === './audit') return {logAudit(){}};
    throw new Error('Unexpected module: ' + name);
  },
};
vm.runInNewContext(src, context, {filename:'qris-sync.js'});
const {syncFromProvider} = context.module.exports;
(async () => {
  providerValue = {paid:false, invoiceId:'INV-20', amount:22000, referenceNo:'RRN-A'};
  assert.equal((await syncFromProvider(20)).transaction.payment_status, 'PENDING');
  providerValue = {paid:true, invoiceId:'INV-WRONG', amount:22000, referenceNo:'RRN-A'};
  assert.equal((await syncFromProvider(20)).transaction.payment_status, 'PENDING');
  providerValue = {paid:true, invoiceId:'INV-20', amount:21000, referenceNo:'RRN-A'};
  assert.equal((await syncFromProvider(20)).transaction.payment_status, 'PENDING');
  providerValue = {paid:true, invoiceId:'INV-20', amount:22000, referenceNo:''};
  assert.equal((await syncFromProvider(20)).transaction.payment_status, 'PENDING');
  assert.equal(settled, 0);
  trx.qris_contract_id = null;
  assert.equal((await syncFromProvider(20)).transaction.payment_status, 'PENDING');
  assert.equal(providerCalls, 4, 'Legacy amount-only QRIS must not be auto-settled');
  trx.qris_contract_id = 'INV-20';
  trx.qris_merchant_mid = '';
  assert.equal((await syncFromProvider(20)).transaction.payment_status, 'PENDING');
  assert.equal(providerCalls, 4, 'Missing immutable merchant ID must fail closed');
  trx.qris_merchant_mid = 'MID-1';
  providerValue = {paid:true, invoiceId:'INV-20', amount:22000, referenceNo:'RRN-REAL'};
  assert.equal((await syncFromProvider(20)).transaction.payment_status, 'PAID');
  assert.equal(settled, 1);
  assert.equal((await syncFromProvider(20)).transaction.payment_status, 'PAID');
  assert.equal(settled, 1, 'Already paid must not re-settle stock');
  assert.match(routes, /router\.post\('\/qris-callback'[\s\S]*?res\.status\(403\)/);
  assert.match(pos, /type === 'POS' && payment\.method === 'QRIS'[\s\S]*?'PENDING'/);
  assert.match(pos, /WHERE id = \? AND payment_status = 'PENDING'/);
  assert.match(pos, /qris_paid_at = CURRENT_TIMESTAMP/);
  assert.match(routes, /qris_contract_id && trx\.qris_qr_content/);
  assert.doesNotMatch(src, /findSuccessfulPayment\(/);
  assert.doesNotMatch(api, /setInterval\(async/);
  assert.doesNotMatch(api, /secondsLeft <= 0[\s\S]{0,120}\/qris\/cancel/);
  assert.match(api, /e\.status === 401/);
  assert.match(api, /id="qrisCancelButton"/);
  assert.match(api, /window\.cancelQrisPayment = async/);
  assert.match(api, /Tutup QR · Tetap PENDING/);
  assert.doesNotMatch(api, /checkQrisPaymentNow/);
  assert.match(staff, /Lihat QRIS/);
  assert.match(staff, /pendingCheckoutKey/);
  console.log('PASS QRIS: no client PAID, exact invoice+amount+reference, pending on provider unknown, single settlement, staff recovery');
})().catch(e=>{console.error(e);process.exit(1)});
