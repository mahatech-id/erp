'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const pos = fs.readFileSync(path.join(root,'src/routes/pos.js'),'utf8');
const admin = fs.readFileSync(path.join(root,'src/routes/admin.js'),'utf8');
const helper = pos.match(/function sortBulkRows\(rows\) \{[\s\S]*?\n\}/);
assert.ok(helper, 'Bulk importer must sort source rows before assigning transaction numbers');
const sortBulkRows = vm.runInNewContext(helper[0]+'\nsortBulkRows;');
const rows = [
  {date:'2026-10-03',time:'18:00',menu_name:'D'},
  {date:'2026-10-01',time:'15:30',menu_name:'B'},
  {date:'2026-10-01',time:'09:00',menu_name:'A'},
  {date:'2026-10-01',time:'15:30',menu_name:'C'},
  {date:'2026-10-04',time:'08:15',menu_name:'E'},
];
const result = sortBulkRows(rows);
assert.equal(result.map(i => i.value.menu_name).join(','),'A,B,C,D,E');
assert.equal(result.map(i => i.sourceRow).join(','),'4,3,5,2,6');
const bad = sortBulkRows([{date:'invalid',time:'',menu_name:'X'}, {date:'2026-10-02',time:'12:00',menu_name:'Y'}]);
assert.equal(bad[0].value.menu_name,'Y');
assert.equal(bad[1].sourceRow,2);
assert.match(pos,/sortBulkRows\(rows\)\.forEach\(\(\{ value: r, sourceRow \}\)/);
assert.match(pos,/errors\.push\(\{ row: sourceRow, error: e\.message \}\)/);
assert.equal((pos.match(/ORDER BY t\.date DESC, t\.trx_no DESC, t\.id DESC/g)||[]).length,2);
assert.equal((admin.match(/ORDER BY t\.date DESC, t\.trx_no DESC, t\.id DESC/g)||[]).length,2);
for(const page of ['index.html','admin.html']) {
  const html = fs.readFileSync(path.join(root,'public',page),'utf8');
  assert.match(html,/password-toggle\.css\?v=20261028-1/);
  assert.match(html,/password-toggle\.js\?v=20261028-1/);
  assert.match(html,/window\.mahaTogglePasswordVisibility/);
}
const dialog = fs.readFileSync(path.join(root,'public/dialog.js'),'utf8');
assert.match(dialog,/window\.mahaTogglePasswordVisibility/);
const js = fs.readFileSync(path.join(root,'public/password-toggle.js'),'utf8');
assert.match(js,/MutationObserver/);
assert.match(js,/aria-pressed/);
assert.match(js,/aria-label/);
assert.match(js,/input\.type = show \? 'text' : 'password'/);
const css = fs.readFileSync(path.join(root,'public/password-toggle.css'),'utf8');
assert.match(css,/prefers-reduced-motion/);
assert.match(css,/min-height:44px/);
console.log('PASS chronological ordering for new Bulk rows, consistent historical listing and exports, secure animated visibility controls');
