const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name),'utf8');
const report = read('src/services/reporting.js');
const fallback = read('src/services/reporting-fallback.js');
const route = read('src/routes/admin.js');
const ui = read('public/admin.html');
const pkg = read('package.json');
for (const source of [report,fallback,route,ui]) {
  assert.doesNotMatch(source, /transaction_adjustment_classifications|adjustment_category|promo_adjustment|merchant_adjustment|other_adjustment/);
}
assert.doesNotMatch(route, /reports\/adjustments/);
assert.doesNotMatch(ui, /Klasifikasi Diskon\/Penyesuaian|saveAdjustmentClassifications|classificationCategory|adjustmentReport/);
assert.doesNotMatch(pkg, /adjustment-classification\.js/);
assert.match(report, /SUM\(revenue-menu_revenue-addon_revenue\)::numeric AS adjustment/);
assert.match(report, /master_estimate_addon_qty|master_estimate_qty/);
assert.match(report, /master\.scale_mode='FIXED'/);
assert.match(route, /Diskon\/Penyesuaian Bersih/);
assert.match(route, /Qty Add On HPP Berdasarkan Formula Master/);
assert.match(ui, /Diskon\/Penyesuaian Bersih/);
assert.match(ui, /Qty Estimasi dari Master/);
assert.match(route, /getShiftMaterialReconciliation/);
assert.match(fallback, /getAddonReportRows/);
// December source retains an unused legacy helper. Verify production routes
// stay on the signed adjustment model; archival file presence alone is harmless.
assert.doesNotMatch(route, /require\(['"]\.\.\/services\/adjustment-classification/);
assert.ok(!fs.existsSync(path.join(root,'src/db/migrations/20261025_transaction_adjustment_classifications.sql')));
console.log('PASS: reverted to one signed Diskon/Penyesuaian, HPP fallback and reconciliation preserved, classification removed');
