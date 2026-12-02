// Regression: bulk backdated transaction IDs and responsive Admin/Staff fields.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// Load the pure functions from the actual POS service without opening a DB connection.
const vm = require('node:vm');
const serviceSourceForFunctions = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/services/pos.js'), 'utf8');
const helperStart = serviceSourceForFunctions.indexOf('function normalizeTransactionDate(');
const helperEnd = serviceSourceForFunctions.indexOf("const { getActiveRecipe", helperStart);
assert.ok(helperStart > -1 && helperEnd > helperStart, 'Transaction date helpers must be embedded in pos.js');
const { normalizeTransactionDate, nextTrxNo } = vm.runInNewContext(
  serviceSourceForFunctions.slice(helperStart, helperEnd) + '\n({normalizeTransactionDate, nextTrxNo})',
  { require(moduleName) { if (moduleName === '../db/branch-context') return {branchSchema:()=> 'public'}; throw Error('Unexpected import '+moduleName); } }
);


assert.equal(normalizeTransactionDate('2026-08-15', '2026-10-23'), '2026-08-15');
assert.equal(normalizeTransactionDate('', '2026-10-23'), '2026-10-23');
assert.equal(normalizeTransactionDate('2026-08-16', '2026-10-23'), '2026-08-16');
for (const bad of ['15/08/2026', '2026-02-30', '2026-13-01', '2026-08-00', 'abc']) {
  assert.throws(() => normalizeTransactionDate(bad, '2026-10-23'), /tanggal|Tanggal/);
}
// Mock the persistence query: dates must have independent sequences; imported dates
// already containing transactions must not restart at 0001.
const latest = { 'TRX-20260815-%': 2, 'TRX-20260816-%': 0, 'TRX-20261023-%': 11 };
const called = [];
const fakeDb = { prepare(sql) {
  assert.match(sql, /MAX\(CAST\(SUBSTRING\(trx_no/);
  assert.match(sql, /WHERE trx_no LIKE \?/);
  return { get(prefix) { called.push(prefix); return { last_seq: latest[prefix] || 0 }; } };
} };
assert.equal(nextTrxNo(fakeDb, '2026-08-15'), 'TRX-20260815-0003');
assert.equal(nextTrxNo(fakeDb, '2026-08-16'), 'TRX-20260816-0001');
assert.equal(nextTrxNo(fakeDb, '2026-10-23'), 'TRX-20261023-0012');
assert.deepEqual(called, ['TRX-20260815-%','TRX-20260816-%','TRX-20261023-%']);

const service = fs.readFileSync(path.join(__dirname, '..', 'src/services/pos.js'), 'utf8');
assert.match(service, /normalizeTransactionDate\(transactionDate, now\.format\('YYYY-MM-DD'\)\)/);
assert.match(service, /nextTrxNo\(db, dateStr\)/);
const bulk = fs.readFileSync(path.join(__dirname, '..', 'src/routes/pos.js'), 'utf8');
assert.match(bulk, /transactionDate: date, transactionTime: time/);
const css = fs.readFileSync(path.join(__dirname, '..', 'public/modern.css'), 'utf8');
assert.match(css, /\.date-range-filter\s*\{\s*display:grid/);
assert.match(css, /grid-template-columns:minmax\(0,1fr\)/);
assert.match(css, /input\[type="date"\]::-webkit-date-and-time-value/);
for (const view of ['admin.html','staff.html']) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', view), 'utf8');
  assert.match(html, /modern\.css\?v=(?:20261023-4|20261029-multi-pending-1)/);
  assert.match(html, /class="date-range-filter"/);
}
console.log('PASS backdated bulk numbering, per-date sequencing, date validation, and mobile responsive CSS contract.');
