const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const pos = fs.readFileSync(path.join(root, 'src/routes/pos.js'), 'utf8');
const adminRoute = fs.readFileSync(path.join(root, 'src/routes/admin.js'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'public/admin.html'), 'utf8');
const staff = fs.readFileSync(path.join(root, 'public/staff.html'), 'utf8');
const { buildUtilitiesQuery, sumUtilities } = require('../src/services/utilities-filters');

// Frontend must render as real columns (matching Admin Reports) from the same list API.
assert.match(pos, /router\.get\('\/transactions', requirePermission\('transactions\.view'\)/);
const trxListSql = pos.split("router.get('/transactions',")[1].split("router.get('/transactions/export'")[0];
assert.match(trxListSql, /STRING_AGG\(COALESCE\(m\.name/);
assert.match(trxListSql, /ti\.transaction_id = t\.id/); // one summary per transaction, no fanout
assert.match(trxListSql, /AS menu_summary/);
assert.match(trxListSql, /ORDER BY t\.date DESC, t\.trx_no DESC, t\.id DESC LIMIT 500/);
for (const page of [admin, staff]) {
  assert.match(page, /<th>Kasir<\/th><th>Menu Dibeli<\/th><th>Total<\/th><th>Pembayaran<\/th><th>Status<\/th>/);
  assert.match(page, /escapeHtml\(t\.menu_summary \|\| '-'\)/);
  assert.match(page, /onclick="showTrxDetail\(\$\{t\.id\}\)"/);
  const scripts = [...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  for (const [, src] of scripts) new vm.Script(src);
}
assert.match(admin, /onclick="event\.stopPropagation\(\);voidTrx\(\$\{t\.id\}\)"/);
assert.match(admin, /\['PAID','PENDING'\]\.includes\(t\.payment_status\)/);
assert.doesNotMatch(staff.split('async function renderRiwayat()')[1].split('function applyRiwayatFilters()')[0], /voidTrx\(/);

// Filters use placeholders; employee/no-employee and uncategorized are distinct.
const f = buildUtilitiesQuery({from:'2026-10-01',to:'2026-10-31', category:'Kasbon',type:'DEBIT',employeeId:'7'});
assert.deepEqual(f.params,['2026-10-01','2026-10-31','Kasbon','DEBIT','7']);
assert.match(f.sql, /u\.date >= \?/);
assert.match(f.sql, /u\.date <= \?/);
assert.match(f.sql, /u\.category = \?/);
assert.match(f.sql, /u\.employee_id = \?/);
assert.match(f.sql, /u\.type = \?/);
assert.match(f.sql, /ORDER BY u\.date DESC, u\.id DESC/);
assert.deepEqual(buildUtilitiesQuery({}).params,[]);
assert.deepEqual(buildUtilitiesQuery({from:'2026-10-24'}).params,['2026-10-24']);
assert.deepEqual(buildUtilitiesQuery({to:'2026-10-24'}).params,['2026-10-24']);
assert.match(buildUtilitiesQuery({employeeId:'none'}).sql,/u\.employee_id IS NULL/);
assert.match(buildUtilitiesQuery({category:'__UNCATEGORIZED__'}).sql,/u\.category IS NULL OR TRIM\(u\.category\) = ''/);
for (const filters of [{from:'2026-10-31',to:'2026-10-01'},{type:'OTHER'},{employeeId:'1 OR 1=1'},{to:'not-a-date'}]) {
  assert.throws(()=>buildUtilitiesQuery(filters));
}
const injected = buildUtilitiesQuery({category:"Kasbon' OR 1=1 --"});
assert.equal(injected.params[0],"Kasbon' OR 1=1 --");
assert.ok(!injected.sql.includes('OR 1=1'));
assert.deepEqual(sumUtilities([{type:'DEBIT',amount:'100000'},{type:'KREDIT',amount:'25000'},{type:'DEBIT',amount:5000}]),
  {debit:105000,kredit:25000,net:80000});
assert.deepEqual(sumUtilities([{type:'KREDIT',amount:2000}]),{debit:0,kredit:2000,net:-2000});
assert.deepEqual(sumUtilities([]),{debit:0,kredit:0,net:0});

assert.match(adminRoute, /router\.get\('\/utilities\/categories', requirePermission\('utilities\.view'\)/);
assert.match(adminRoute, /buildUtilitiesQuery\(req\.query\)/);
assert.match(adminRoute, /db\.prepare\(sql\)\.all\(\.\.\.params\)/);
for(const token of ['utFilterFrom','utFilterTo','utFilterCategory','utFilterType','utFilterEmployee','Terapkan Filter','Reset Filter']){
  assert.ok(admin.includes(token),`Utilities missing ${token}`);
}
assert.match(admin, /const net = debit - kredit/);
assert.match(admin, /TOTAL UTILITIES \(DEBIT − KREDIT\)/);
assert.match(admin,/Daftar Utilities \(\$\{items\.length\} entry sesuai filter\)/);
assert.match(admin,/function resetUtilityFilters\(/);
assert.match(admin, /for \(const \[key, value\] of Object\.entries\(utListFilters\)\)/);
assert.doesNotMatch(admin, /\/admin\/utilities\?from=2000-01-01&to=2100-01-01/);
console.log('PASS Admin/Staff transaction columns, Admin-only VOID, exact utility filter SQL, net totals, and inline script syntax.');
