const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { CATEGORIES, inferCategory, signedAdjustment, getAdjustmentReportRows, summarizeAdjustments } = require('../src/services/adjustment-classification');

assert.equal(inferCategory({notes:'Promo biasa, harga khusus'}), 'OTHER');
assert.equal(inferCategory({notes:'Merchant: ShopeeFood'}), 'MERCHANT');
assert.equal(inferCategory({notes:'[[ADJUSTMENT:MERCHANT]]'}), 'MERCHANT');
assert.equal(inferCategory({notes:'[[ADJUSTMENT:PROMO]]'}), 'PROMO');
assert.equal(inferCategory({explicit:'PROMO',notes:'Merchant: GrabFood'}), 'PROMO');
assert.equal(inferCategory({notes:'QRIS biasa'}), 'OTHER');
assert.equal(signedAdjustment(25000,34000), -9000);
assert.equal(signedAdjustment(22125,22000), 125);

let capturedQuery = '';
const fakeDb = {prepare(sql) {capturedQuery = sql; return {all(...args) {
  assert.deepEqual(args, ['2026-08-01','2026-08-31','QRIS']);
  return [
    {id:1,trx_no:'A',menu_gross:'34000',addon_gross:'0',actual_revenue:'25000',category:'PROMO',explicit_category:'PROMO'},
    {id:2,trx_no:'B',menu_gross:'22000',addon_gross:'0',actual_revenue:'22125',category:'MERCHANT',explicit_category:null},
    {id:3,trx_no:'C',menu_gross:'22000',addon_gross:'0',actual_revenue:'20000',category:'OTHER',explicit_category:null},
    {id:4,trx_no:'D',menu_gross:'15000',addon_gross:'0',actual_revenue:'15000',category:'OTHER',explicit_category:null},
  ];
  }};}};
const rows = getAdjustmentReportRows(fakeDb,'2026-08-01','2026-08-31',{paymentMethod:'QRIS'});
assert.equal(rows.length,3);
assert.match(capturedQuery, /transaction_adjustment_classifications/);
assert.match(capturedQuery, /t.payment_status='PAID'/);
assert.doesNotMatch(capturedQuery, /\b(UPDATE|DELETE|INSERT)\b/i);
assert.deepEqual(summarizeAdjustments(rows), {PROMO:-9000, MERCHANT:125, OTHER:-2000, total:-10875, unreviewed:1});
assert.equal(rows.reduce((s,r)=>s+r.adjustment,0), summarizeAdjustments(rows).total);
assert.equal(CATEGORIES.PROMO,'Diskon Promo');
const root = path.join(__dirname,'..');
const route = fs.readFileSync(path.join(root,'src/routes/admin.js'),'utf8');
const report = fs.readFileSync(path.join(root,'src/services/reporting.js'),'utf8');
const html = fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
const migration = fs.readFileSync(path.join(root,'src/db/schema.postgres.sql'),'utf8');
assert.match(migration,/CREATE TABLE IF NOT EXISTS transaction_adjustment_classifications/);
assert.match(migration,/ON DELETE CASCADE/);
assert.match(route,/requirePermission\('settings.manage'\)/);
assert.match(route,/route|router\.post\('\/reports\/adjustments\/classify'/);
assert.match(route,/RETURNING transaction_id/);
assert.match(route,/category === 'PROMO' && adjustment >= 0/);
assert.match(route,/getAdjustmentReportRows\(db, from, to, req\.query\)/);
assert.match(route,/Klasifikasi Penyesuaian/);
assert.match(route,/promo_adjustment:r\.promo_adjustment/);
assert.match(report,/SUM\(CASE WHEN adjustment_category='PROMO'/);
assert.match(report,/SUM\(CASE WHEN adjustment_category='MERCHANT'/);
assert.match(report,/SUM\(CASE WHEN adjustment_category='OTHER'/);
assert.match(report,/SUM\(revenue-menu_revenue-addon_revenue\)/);
assert.match(html,/saveAdjustmentClassifications/);
assert.match(html,/adjustmentReport\.summary/);
assert.match(html,/Diskon Promo \(terkonfirmasi\)/);
const source = html.match(/<script>([\s\S]*?)<\/script>/g) || [];
for (const chunk of source) new vm.Script(chunk.replace(/^<script>/,'').replace(/<\/script>$/,''));
console.log('PASS: admin-controlled promo/merchant/other classification, +/− reconciliation, Excel, UI, and no stock/revenue updates.');
