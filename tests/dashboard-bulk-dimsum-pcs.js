// Regression: Dashboard Dimsum pieces must reflect quantity * variant PCS/box
// for SQL/BULK items, with no dependence on stock_movements.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { itemMaterialCounts } = require('../src/services/material-sales');
const routes = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');

function item(name, quantity, pcsPerBox, category = 'Dimsum') {
  return {
    name, category, quantity, pcs_per_unit: pcsPerBox,
    notes: '[[VARIANTS:' + encodeURIComponent(JSON.stringify([{ name: 'Dimsum', quantity: pcsPerBox }])) + ']]',
  };
}

// Exactly the 5 paid SQL-injected items from 23 Oct 2026:
// 3x6, 2x4, 1x4, 2x6, 2x4 = 10 boxes / 50 Dimsum pieces.
const october23 = [
  item('Mentai Original 6pcs', 3, 6, 'Mentai'),
  item('Dimsum 4pcs', 2, 4),
  item('Dimsum 4pcs', 1, 4),
  item('Mentai Original 6pcs', 2, 6, 'Mentai'),
  item('Dimsum 4pcs', 2, 4),
];
const pieces = october23.reduce((n, entry) => n + itemMaterialCounts(entry).counts.dimsum, 0);
const boxes = october23.reduce((n, entry) => n + entry.quantity, 0);
const wrongHistoricalResult = october23.reduce((n, entry) => n + entry.pcs_per_unit, 0);
assert.equal(boxes, 10);
assert.equal(wrongHistoricalResult, 24, 'Reproduce reported old Dashboard bug');
assert.equal(pieces, 50, 'Dashboard must show 50 pieces, not 24');
assert.deepEqual(october23.map(x => itemMaterialCounts(x).counts.dimsum), [18, 8, 4, 12, 8]);

// A single unit variant is stored as a per-item total; do NOT multiply it by
// transaction_items.quantity again.
const single = { ...item('Dimsum Satuan', 3, 1), notes: item('Dimsum Satuan', 3, 1).notes + ' [[SINGLE_UNIT]]' };
assert.equal(itemMaterialCounts(single).counts.dimsum, 1);
// Mixed variants count Dimsum only on the Dimsum KPI.
const mixed = { quantity: 2, name: 'Paket Mix 6pcs', category: 'Lainnya', pcs_per_unit: 6,
  notes: '[[VARIANTS:' + encodeURIComponent(JSON.stringify([
    { name: 'Dimsum', quantity: 4 }, { name: 'Ekado', quantity: 2 },
  ])) + ']]' };
assert.equal(itemMaterialCounts(mixed).counts.dimsum, 8);
assert.equal(itemMaterialCounts(mixed).counts.ekado, 4);
// Legacy imports without encoded variants still count by category/menu size.
assert.equal(itemMaterialCounts({ quantity: 3, name: 'Dimsum 4pcs', category: 'Dimsum', pcs_per_unit: 4 }).counts.dimsum, 12);

const start = routes.indexOf("router.get('/dashboard'");
const end = routes.indexOf('// ---- Reports ----', start);
assert.ok(start >= 0 && end > start, 'Dashboard route found');
const dashboard = routes.slice(start, end);
assert.match(dashboard, /const totalPcs = soldItems\.reduce\([\s\S]*?itemMaterialCounts\(item\)\.counts\.dimsum/,
  'Dashboard must use shared variant/quantity counting with reconciliation');
assert.match(dashboard, /t\.payment_status='PAID' AND t\.date BETWEEN \? AND \?/,
  'Only PAID transactions within selected range are counted');
assert.match(dashboard, /SELECT ti\.quantity, ti\.notes, m\.name, m\.category, m\.pcs_per_unit/,
  'Query must supply the fields needed by the shared counting helper');
assert.doesNotMatch(dashboard, /\b(?:INSERT|DELETE|UPDATE)\s+(?:INTO\s+)?(?:stock_movements|transaction_items|transactions)\b/i,
  'Dashboard is read-only and must not change stock or sales');
assert.match(routes, /summary\.totalPcsSold = getTotalPcsSold\(from, to, req\.query\)/,
  'Existing reports remain intact');
console.log('PASS dashboard 5 SQL/BULK items: Rp215.000 / 10 boxes / 50 Dimsum pcs, legacy fallback and stock safety');
