const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = name => fs.readFileSync(path.join(root, name), 'utf8');
const {
  normalizePaymentStatus, normalizeTransactionStatus,
  normalizeTransactionStatuses, paymentStatusWhere,
} = require('../src/services/payment-status');

assert.equal(normalizePaymentStatus('CANCELLED'), 'CANCELED');
for (const status of ['PAID','PENDING','VOID','FAILED','CANCELED']) assert.equal(normalizePaymentStatus(status),status);
assert.deepEqual(normalizeTransactionStatus({id:22,payment_status:'CANCELLED'}),{id:22,payment_status:'CANCELED'});
assert.equal(normalizeTransactionStatus(null), null);
assert.deepEqual(normalizeTransactionStatuses([{id:1,payment_status:'CANCELLED'},{id:2,payment_status:'PAID'}]).map(r=>r.payment_status), ['CANCELED','PAID']);
const params = ['2026-10-01'];
assert.equal(paymentStatusWhere('t.payment_status','CANCELED',params),' AND t.payment_status IN (?, ?)');
assert.deepEqual(params,['2026-10-01','CANCELED','CANCELLED']);
const oldParams=[];
assert.equal(paymentStatusWhere('t.payment_status','CANCELLED',oldParams),' AND t.payment_status IN (?, ?)');
assert.deepEqual(oldParams,['CANCELED','CANCELLED']);
const other=[];
assert.equal(paymentStatusWhere('t.payment_status','PAID',other),' AND t.payment_status = ?');
assert.deepEqual(other,['PAID']);
assert.equal(paymentStatusWhere('t.payment_status','',other),'');

const pos = source('src/routes/pos.js');
const adminRoute = source('src/routes/admin.js');
const sync = source('src/services/qris-sync.js');
const posService = source('src/services/pos.js');
const admin = source('public/admin.html');
const staff = source('public/staff.html');
const sql = source('src/db/diagnostics/20261028_normalize_legacy_cancelled.sql');

assert.equal((pos.match(/paymentStatusWhere\('t\.payment_status'/g) || []).length,2,'POS list + export filter legacy');
assert.equal((adminRoute.match(/paymentStatusWhere\('t\.payment_status'/g) || []).length,2,'Admin reports + export legacy');
assert.equal((pos.match(/normalizeTransactionStatuses\(db\.prepare\(sql\)\.all/g)||[]).length,2,'POS list and export standardize output');
assert.equal((adminRoute.match(/normalizeTransactionStatuses\(db\.prepare/g)||[]).length,2,'Admin report list and export standardize output');
assert.match(pos,/res\.json\(\{ \.\.\.normalizeTransactionStatus\(trx\), items:/);
assert.match(sync,/if \(status === 'CANCELLED'\) status = 'CANCELED';/);
assert.match(posService,/if \(status === 'CANCELLED'\) status = 'CANCELED';/);
assert.match(sync,/\['CANCELED', 'CANCELLED'\]\.includes\(trx\.payment_status\) && providerVerified/);
assert.match(sync,/sameAmount\(checked\.amount, trx\.grand_total\) && checked\.referenceNo/);
assert.match(posService,/payment_status IN \('CANCELED','CANCELLED'\)/);
for (const page of [admin,staff]) {
  assert.match(page,/<option value="CANCELED"/);
  assert.doesNotMatch(page,/<option value="CANCELLED"/);
}
assert.doesNotMatch(admin,/CANCELLED \(lama\)/);
assert.match(sql,/UPDATE public\.transactions\s+SET payment_status = 'CANCELED'\s+WHERE payment_status = 'CANCELLED'/);
assert.doesNotMatch(sql,/\b(?:DELETE|TRUNCATE|DROP)\s+(?:FROM|TABLE)/i);
assert.doesNotMatch(sql,/SET payment_status = 'PAID'/);
console.log('PASS CANCELED status canonicalization, legacy filters, UI and Excel, QRIS settlement, historical SQL scope');
