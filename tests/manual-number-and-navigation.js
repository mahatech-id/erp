// Regression for manual backdated entry, per-date transaction numbers and touch nav.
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

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const routes = read('src/routes/pos.js');
const service = read('src/services/pos.js');
const admin = read('public/admin.html');
const staff = read('public/staff.html');
const js = read('public/modern.js');
const css = read('public/modern.css');
assert.match(routes, /router\.post\('\/manual',[\s\S]*?const manualDate = transactionDate[\s\S]*?normalizeTransactionDate\(transactionDate\)/);
assert.match(routes, /router\.post\('\/manual',[\s\S]*?transactionDate: manualDate, transactionTime/);
assert.match(routes, /router\.post\('\/manual\/bulk',[\s\S]*?transactionDate: date, transactionTime: time/);
assert.match(service, /const dateStr = normalizeTransactionDate\(transactionDate, now\.format\('YYYY-MM-DD'\)\)/);
assert.match(service, /const trxNo = nextTrxNo\(db, dateStr\)/);
assert.match(service, /trx_no: trxNo,\s*date: dateStr/);
assert.match(admin, /name: 'transactionDate'[\s\S]*?type: 'date'/);
assert.match(admin, /api\('POST','\/pos\/manual', \{ items, payment, transactionDate: form\.transactionDate/);
assert.equal(normalizeTransactionDate('2026-08-15'), '2026-08-15');
const seen = [];
const fakeDb = { prepare() { return { get(p) { seen.push(p); return {last_seq: p === 'TRX-20260815-%' ? 7 : 2}; }}; }};
assert.equal(nextTrxNo(fakeDb, '2026-08-15'), 'TRX-20260815-0008');
assert.equal(nextTrxNo(fakeDb, '2026-10-23'), 'TRX-20261023-0003');
assert.deepEqual(seen, ['TRX-20260815-%','TRX-20261023-%']);
for (const tab of ['home','kasir','riwayat','absen','jadwal','profile']) {
  assert.match(staff, new RegExp(`class="nav-icon"[\\s\\S]*?data-tab="${tab}"|data-tab="${tab}"[\\s\\S]*?class="nav-icon"`));
}
assert.match(staff, /class="nav staff-bottom-nav"/);
assert.match(staff, /aria-current', 'page'/);
assert.doesNotMatch(js, /revealSelectedStaffTab/);
assert.match(css, /\.staff-bottom-nav\s*\{[\s\S]*?grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
assert.match(css, /\.staff-bottom-nav a\s*\{[\s\S]*?min-width:0/);
assert.match(css, /\.app\.wide \.sidebar a\s*\{[\s\S]*?min-height:48px/);
for (const name of ['admin.html','staff.html','index.html']) {
 assert.match(read('public/'+name), /modern\.css\?v=(?:20261023-4|20261029-multi-pending-1)/);
}
console.log('PASS manual date drives transaction number and responsive, non-scrollable mobile nav contract.');
