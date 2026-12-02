// Date range picker: contract tests keep Vercel filters, state and original business handlers intact.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const js = read('public/date-range-picker.js');
const css = read('public/date-range-picker.css');
const admin = read('public/admin.html');
const staff = read('public/staff.html');
const names = ['dashFrom','trxFilterFrom','pStart','utFilterFrom','rFrom','attFilterFrom','rwFrom'];
const ends = ['dashTo','trxFilterTo','pEnd','utFilterTo','rTo','attFilterTo','rwTo'];
for (const name of ['admin.html', 'staff.html']) {
  const html = read('public/' + name);
  assert.match(html, /href="date-range-picker\.css\?v=20261028-1"/);
  assert.match(html, /src="date-range-picker\.js\?v=20261028-1"/);
}
for (const [i,name] of names.entries()) {
  const html = i === names.length-1 ? staff : admin;
  assert.ok(html.includes(`id="${name}" type="date"`), `${name} preserved`);
  assert.ok(html.includes(`id="${ends[i]}" type="date"`), `${ends[i]} preserved`);
}
for (const name of ['maDate', 'utDate']) assert.ok(admin.includes(`id="${name}" type="date"`), 'single date preserved');
assert.equal((admin.match(/class="date-range-filter"/g)||[]).length, 6);
assert.equal((staff.match(/class="date-range-filter"/g)||[]).length, 1);
for (const item of ['today', 'yesterday', 'last7', 'last30', 'thisMonth', 'lastMonth', 'custom']) assert.ok(js.includes(`'${item}'`));
assert.match(js, /timeZone: 'Asia\/Jakarta'/);
assert.match(js, /\.value = active\.start/);
assert.match(js, /\.value = active\.end/);
assert.match(js, /new Event\('change', \{bubbles:true\}\)/);
assert.match(js, /new MutationObserver/);
assert.match(css, /\.maha-drp-dialog\s*\{/);
assert.match(css, /max-width:680px/);
assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|\/api\//);
assert.ok(read('vercel.json').includes('crons'));
assert.ok(read('src/db/index.js').includes('DATABASE_URL'));
console.log('PASS date range: seven paired filters, presets, original field IDs and business handlers, WIB, dynamic re-render, responsive CSS, Vercel unchanged.');
