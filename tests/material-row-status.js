const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {reconcileAttendanceRow} = require('../src/services/stock-reconciliation');
const att = {
  id: 1, employee_id: 3, employee_name: 'Iki', date: '2026-10-24',
  check_in: '14:37:29', check_out: '22:38:58',
  check_in_dimsum: 200, check_in_ekado: 0, check_in_lumpia: 0,
  check_out_dimsum: 75, check_out_ekado: 0, check_out_lumpia: 0,
};
const shift = reconcileAttendanceRow(att, [{name:'Dimsum', qty:115}]);
assert.equal(shift.status, 'SELISIH', 'overall shift has a Dimsum discrepancy');
assert.equal(shift.categories.dimsum.difference, -10);
assert.equal(shift.categories.dimsum.status, 'SELISIH');
for(const m of ['ekado', 'lumpia']) {
  assert.equal(shift.categories[m].difference, 0);
  assert.equal(shift.categories[m].status, 'SESUAI', `${m} 0/0/0/0 must show SESUAI`);
}
const allMatch = reconcileAttendanceRow({...att,check_out_dimsum:85}, [{name:'Dimsum',qty:115}]);
assert.equal(allMatch.status, 'SESUAI');
for(const m of ['dimsum','ekado','lumpia']) assert.equal(allMatch.categories[m].status, 'SESUAI');
const incomplete = reconcileAttendanceRow({...att,check_out: null},[]);
for(const m of ['dimsum','ekado','lumpia']) assert.equal(incomplete.categories[m].status, 'BELUM CLOCK OUT');
const missingIn = reconcileAttendanceRow({...att,check_in_dimsum: null},[]);
for(const m of ['dimsum','ekado','lumpia']) assert.equal(missingIn.categories[m].status, 'BELUM ADA DATA AWAL');
const source = fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
const backend = fs.readFileSync(path.join(__dirname,'../src/routes/admin.js'),'utf8');
assert.match(source,/escapeHtml\(m\.status\)/, 'HTML must show per-material status');
assert.match(backend,/status: shift\.categories\[material\]\.status/, 'Excel must show per-material status');
assert.match(source,/Qty Tanpa Data HPP = Add On yang tetap tidak bisa dihitung/);
console.log('PASS material-by-material status for screen and Excel, zero quantities, missing data, and HPP help.');
