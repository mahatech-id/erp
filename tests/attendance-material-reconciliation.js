const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { validateMaterialCounts, readAttendanceCounts, reconcileAttendanceRow,
  getShiftMaterialReconciliation } = require('../src/services/stock-reconciliation');

assert.deepEqual(validateMaterialCounts({ dimsum:'30', ekado:0, lumpia:0 }), { dimsum:30, ekado:0, lumpia:0 });
const allZero = { dimsum:0, ekado:0, lumpia:0 };
assert.deepEqual(validateMaterialCounts(allZero, 'Sisa Bahan Hari Ini', {allowAllZero:true}), allZero);
assert.throws(() => validateMaterialCounts(allZero, 'Jumlah Bahan Hari Ini'), /tidak boleh semuanya 0/);
for (const invalidClose of [
  {dimsum:'',ekado:0,lumpia:0}, {dimsum:-1,ekado:0,lumpia:0},
  {dimsum:0.5,ekado:0,lumpia:0}, {dimsum:0,ekado:undefined,lumpia:0},
]) assert.throws(() => validateMaterialCounts(invalidClose, 'Sisa Bahan', {allowAllZero:true}), /wajib|harus|diisi/);
// Acceptance criteria: one material may be positive while the other two are exactly zero.
for (const accepted of [
  { dimsum:100, ekado:0, lumpia:0 },
  { dimsum:0, ekado:20, lumpia:0 },
  { dimsum:0, ekado:0, lumpia:15 },
  { dimsum:10, ekado:0, lumpia:2 },
]) assert.deepEqual(validateMaterialCounts(accepted), accepted);
for (const invalid of [null, {}, {dimsum:0,ekado:0,lumpia:0},
  {dimsum:'',ekado:2,lumpia:0}, {dimsum:-1,ekado:1,lumpia:0},
  {dimsum:1.1,ekado:0,lumpia:0}, {dimsum:'NaN',ekado:1,lumpia:0}]) {
  assert.throws(() => validateMaterialCounts(invalid), /wajib|tidak boleh|harus|diisi/);
}
const shift = {
  id:99, employee_id:7,employee_name:'Karyawan A',date:'2026-10-24',
  check_in:'14:00:00',check_out:'21:00:00',check_in_dimsum:30,check_in_ekado:10,
  check_in_lumpia:2,check_out_dimsum:23,check_out_ekado:7,check_out_lumpia:2,
};
const movements = [{name:'Dimsum',qty:6},{name:'Ekado',qty:3}];
const result = reconcileAttendanceRow(shift,movements);
assert.equal(result.status,'SELISIH');
assert.deepEqual(result.categories.dimsum, { opening:30, sold:6, system_remaining:24,
  physical_remaining:23, difference:-1, status:'SELISIH' });
assert.equal(result.categories.ekado.difference,0);
assert.equal(result.categories.lumpia.difference,0);
assert.equal(reconcileAttendanceRow({...shift,check_out:null},movements).status,'BELUM CLOCK OUT');
assert.equal(reconcileAttendanceRow({...shift,check_in_dimsum:null},movements).status,'BELUM ADA DATA AWAL');
assert.equal(readAttendanceCounts({...shift,check_in_dimsum:null},'check_in'),null,
  'legacy null must never be interpreted as physical zero');

const queries = [];
const fakeDb = { prepare(sql) {queries.push(sql); return { all(...params) {
  if (sql.includes('FROM attendance a')) {assert.deepEqual(params,['2026-10-24','2026-10-24']);return [shift];}
  if (sql.includes('FROM transactions t JOIN transaction_items ti')) {assert.deepEqual(params,['2026-10-24','2026-10-24']);return [];}
  assert.deepEqual(params,['2026-10-24','2026-10-24']);
  return movements.map((m,i) => ({...m, transaction_id:i+1,
    trx_no:`TRX-20261024-000${i+1}`, date:'2026-10-24',time:'18:00:00',
    type:'POS', cashier_employee_id:7 }));
}};}};
const reconcile = getShiftMaterialReconciliation(fakeDb,'2026-10-24','2026-10-24');
assert.equal(reconcile[0].categories.dimsum.difference,-1);
assert.match(queries[1],/sm\.note LIKE 'Varian terjual:%'/);
assert.match(queries[1],/t\.type IN \('POS','MANUAL'\)/);
assert.match(queries[1],/t\.payment_status = 'PAID'/);
assert.match(queries[1],/LEFT JOIN users u ON u\.id = t\.cashier_id/);
assert.match(queries[1],/sm\.quantity < 0/);
assert.doesNotMatch(queries.join('\n'),/\b(?:UPDATE|INSERT|DELETE)\b/);

// Execute the real check-in/out attendance service with an isolated fake DB.
// Does not connect to Supabase; the same validation is invoked by API routes.
const attendanceFile = path.join(__dirname,'../src/services/attendance.js');
const capture = { calls: [], row:null };
const fakeAttendanceDb = { transaction(fn) { return fn; }, prepare(sql) { return {
  all(...args) {
    if (sql.includes('FROM payroll WHERE')) return [];
    throw new Error('Unexpected query in fake attendance DB: ' + sql);
  },
  get(...args) {
    if (sql.includes('FROM schedules')) return null;
    if (sql.includes('FROM attendance') || sql.includes('FROM attendance WHERE id=')) return capture.row || null;
    return null;
  },
  run(...args) {
    capture.calls.push({sql,args});
    if (sql.includes('INSERT INTO attendance')) {
      capture.row = {id:1,employee_id:7,date:'2026-10-24',check_in:'14:00:00',
        check_in_dimsum:args[7],check_in_ekado:args[8],check_in_lumpia:args[9]};
    }
    if (sql.includes('UPDATE attendance SET check_out=')) {
      Object.assign(capture.row,{check_out:'21:00:00',
        check_out_dimsum:args[5],check_out_ekado:args[6],check_out_lumpia:args[7]});
    }
    return {changes:1,lastInsertRowid:1};
  },
}; } };
const isolated = new Module(attendanceFile,module);
isolated.filename=attendanceFile;
isolated.paths=Module._nodeModulePaths(path.dirname(attendanceFile));
isolated.require = function(id) {
  if (id === 'dayjs') return () => ({ format: mask => mask === 'YYYY-MM-DD' ? '2026-10-24' : '14:00:00', day: () => 6 });
  if (id === '../db') return {db:fakeAttendanceDb,getSetting(key) {
    return {'ATTENDANCE_RADIUS_METERS':300,'ATTENDANCE_LAT':0,'ATTENDANCE_LNG':0,
      'CLOSING_TIME':'21:00','MINIMUM_OVERTIME_MINUTES':60}[key];
  }};
  if (id === './attendance-time') return require('../src/services/attendance-time');
  if (id === './stock-reconciliation') return require('../src/services/stock-reconciliation');
  if (id === './audit') return {logAudit:()=>{}};
  if (id === './payroll') return {computePayrollForEmployee:()=>({})};
  return module.require(id);
};
isolated._compile(fs.readFileSync(attendanceFile,'utf8'),attendanceFile);
const { checkIn,checkOut } = isolated.exports;
const validPayload = {employeeId:7,actorId:2,lat:0,lng:0,photo:'data:image/jpeg;base64,foo',
  note:'Stock opening',materialCounts:{dimsum:30,ekado:10,lumpia:2}};
assert.throws(()=>checkIn({...validPayload,materialCounts:{dimsum:0,ekado:0,lumpia:0}}),/tidak boleh semuanya 0/);
assert.equal(capture.calls.length,0,'invalid clock-in must not write anything');
assert.throws(()=>checkIn({...validPayload,photo:null}),/Foto check-in/);
checkIn(validPayload);
assert.equal(capture.row.check_in_dimsum,30);
assert.throws(()=>checkOut({...validPayload,materialCounts:{dimsum:'',ekado:0,lumpia:0}}),/wajib diisi/);
assert.equal(capture.calls.length,1,'blank clock-out quantity must not write');
assert.throws(()=>checkOut({...validPayload,photo:null}),/Foto check-out/);
checkOut({...validPayload,materialCounts:allZero});
assert.deepEqual([capture.row.check_out_dimsum,capture.row.check_out_ekado,capture.row.check_out_lumpia],[0,0,0],
  'Clock Out must persist true zero quantities without treating them as missing');
assert.deepEqual(readAttendanceCounts(capture.row,'check_out'), allZero);
const soldOut = reconcileAttendanceRow({ ...shift,check_out_dimsum:0,check_out_ekado:0,check_out_lumpia:0 },movements);
assert.equal(soldOut.categories.dimsum.physical_remaining, 0);
assert.equal(soldOut.categories.dimsum.difference, -24);

// Both real Clock In and Clock Out services must accept e.g. 100 / 0 / 0.
capture.row = null; capture.calls.length = 0;
checkIn({...validPayload, materialCounts:{dimsum:100,ekado:0,lumpia:0}});
assert.deepEqual([capture.row.check_in_dimsum,capture.row.check_in_ekado,capture.row.check_in_lumpia],[100,0,0]);
checkOut({...validPayload, materialCounts:{dimsum:25,ekado:0,lumpia:0}});
assert.deepEqual([capture.row.check_out_dimsum,capture.row.check_out_ekado,capture.row.check_out_lumpia],[25,0,0]);

const projectDir = path.join(__dirname,'..');
const dbIndex = fs.readFileSync(path.join(projectDir,'src/db/bootstrap.js'),'utf8');
const frontend = fs.readFileSync(path.join(projectDir,'public/admin.html'),'utf8');
const staff = fs.readFileSync(path.join(projectDir,'public/staff.html'),'utf8');
const admin = fs.readFileSync(path.join(projectDir,'src/routes/admin.js'),'utf8');
for(const type of ['dimsum','ekado','lumpia']) for(const phase of ['check_in','check_out']) {
  assert.match(dbIndex,new RegExp(`attendance ADD COLUMN IF NOT EXISTS ${phase}_${type}`));
}
assert.ok(staff.includes('submitAttendanceWithCounts'));
assert.ok(staff.includes('stockAttendanceError'));
assert.ok(staff.includes('Contoh valid: Dimsum 100, Ekado 0, Lumpia 0'));
assert.match(staff, /kind === 'in' && Object\.values\(materialCounts\)\.every\(v => v === 0\)/);
assert.match(staff, /Dimsum 0, Ekado 0, dan Lumpia 0 diperbolehkan/); 
assert.ok(staff.includes('materialCounts, expenses }'));
assert.ok(frontend.includes('materialReconciliationHtml(reconciliationReport.rows || [])'));
assert.ok(frontend.includes('attendanceStockLabel'));
assert.ok(admin.includes("'/reports/material-reconciliation'"));
assert.ok(admin.includes("{ name: 'Rekonsiliasi Bahan'"));
console.log('PASS mandatory Clock In/Out counts, photo, persistence, PAID stock movement reconciliation, admin reporting and export.');
