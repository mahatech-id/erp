const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { getShiftMaterialReconciliation } = require('../src/services/stock-reconciliation');

// End-to-end service contract with an isolated in-memory mock, not production Supabase.
const serviceFile = path.join(__dirname, '../src/services/attendance.js');
let row = {
  id: 90, employee_id: 3, employee_name: 'Karyawan Contoh', date: '2026-10-25',
  check_in: '13:00:00', check_out: '21:00:00', late_minutes: 0,
  overtime_minutes: 0, status: 'PRESENT',
  check_in_dimsum: 100, check_in_ekado: 0, check_in_lumpia: 0,
  check_out_dimsum: 39, check_out_ekado: 0, check_out_lumpia: 0,
};
const audit = [], updates = [], executedSql = [];
let lastReconciliationArgs;
const movements = [{ name: 'Dimsum', qty: 60, transaction_id:1, trx_no:'TRX-20261025-0001',
  date:'2026-10-25', time:'18:00:00', type:'POS', cashier_employee_id:3 }];
const db = { prepare(sql) {
  executedSql.push(sql);
  return {
    get() {
      if (sql.includes('FROM attendance WHERE id')) return { ...row };
      if (sql.includes('FROM schedules')) return null;
      if (sql.includes('FROM users')) return null;
      throw Error('Unexpected get: ' + sql);
    },
    all(...args) {
      if (sql.includes('FROM payroll')) return [];
      if (sql.includes('FROM attendance a')) return [{ ...row }];
      if (sql.includes('FROM transactions t JOIN transaction_items ti')) return [];
      if (sql.includes('FROM stock_movements')) {
        lastReconciliationArgs = args;
        return movements;
      }
      throw Error('Unexpected all: ' + sql);
    },
    run(...values) {
      if (!sql.startsWith('UPDATE attendance SET')) throw Error('Unexpected mutation: ' + sql);
      const columns = sql.match(/SET ([\s\S]+?) WHERE id = \?/)[1].split(',').map(x=>x.trim().split(' = ')[0]);
      assert.equal(columns.length, values.length - 1);
      assert.equal(Number(values.at(-1)), row.id);
      columns.forEach((col,i) => { row[col] = values[i]; });
      updates.push({ columns, values });
      return { changes: 1 };
    },
  };
}};
const nativeRequire = Module.createRequire(serviceFile);
const isolated = new Module(serviceFile, module);
isolated.filename = serviceFile;
isolated.paths = Module._nodeModulePaths(path.dirname(serviceFile));
isolated.require = function(request) {
  if (request === '../db') return { db, getSetting(key) {
    return { CLOSING_TIME:'22:00', MINIMUM_OVERTIME_MINUTES:60, CLOCK_IN_TIME:'13:30' }[key];
  }};
  if (request === 'dayjs') return () => ({ day: () => 0 });
  if (request === './audit') return { logAudit: e => audit.push(e) };
  if (request === './payroll') return { computePayrollForEmployee: () => {throw Error('No unpaid payroll expected');} };
  return nativeRequire(request);
};
isolated._compile(fs.readFileSync(serviceFile, 'utf8'), serviceFile);
const { correctAttendance } = isolated.exports;
const correct = patch => correctAttendance({ attendanceId:row.id, patch, actorId:1 });
const summary = () => getShiftMaterialReconciliation(db, '2026-10-25', '2026-10-25')[0];

assert.equal(summary().categories.dimsum.system_remaining, 40);
assert.equal(summary().categories.dimsum.difference, -1);
// Change opening, preserving zeros. Reports recompute on next GET (no cache).
correct({ check_in_dimsum:105 });
assert.equal(row.check_in_dimsum, 105);
assert.equal(summary().categories.dimsum.system_remaining, 45);
assert.equal(summary().categories.dimsum.difference, -6);
// Change closing, preserving zero on the other two materials.
correct({ check_out_dimsum:45, check_out_ekado:0 });
assert.equal(summary().categories.dimsum.physical_remaining, 45);
assert.equal(summary().categories.dimsum.difference, 0);
assert.equal(summary().status, 'SESUAI');
assert.deepEqual(lastReconciliationArgs, ['2026-10-25','2026-10-25']);
assert.equal(audit.length, 2);
assert.equal(audit[0].oldValue.check_in_dimsum, 100);
assert.equal(audit[0].newValue.check_in_dimsum, 105);
assert.equal(audit[1].newValue.check_out_dimsum, 45);

// A correction with 100 / 0 / 0 is valid; zero is not considered "empty".
correct({ check_in_dimsum:100, check_in_ekado:0, check_in_lumpia:0 });
assert.equal(row.check_in_dimsum, 100);
const previousWrites = updates.length, previousAudit = audit.length;
for (const invalid of [
  {check_in_dimsum:0}, // would result in all three zero
  {check_in_dimsum:-1},
  {check_in_dimsum:1.5},
  {check_in_dimsum:''},
]) assert.throws(() => correct(invalid), /wajib|semuanya 0|harus|diisi/);
assert.equal(updates.length, previousWrites, 'invalid corrections cannot write');
assert.equal(audit.length, previousAudit, 'invalid corrections cannot audit as successful');
// All zeros at the end of a shift are a valid physical count, including Admin corrections.
correct({check_out_dimsum:0, check_out_ekado:0, check_out_lumpia:0});
assert.deepEqual([row.check_out_dimsum,row.check_out_ekado,row.check_out_lumpia],[0,0,0]);
assert.equal(summary().categories.dimsum.physical_remaining,0);
assert.equal(summary().categories.dimsum.difference,-40);
assert.equal(updates.length, previousWrites + 1);
// At least one opening quantity must remain > 0 even after Admin correction.
assert.throws(() => correct({check_in_dimsum:0, check_in_ekado:0, check_in_lumpia:0}), /semuanya 0/);

// Missing historical data may be supplied as one complete group (and zeros allowed).
row.check_out_dimsum = null; row.check_out_ekado = null; row.check_out_lumpia = null;
assert.throws(()=>correct({check_out_dimsum:2}), /wajib diisi/);
correct({ check_out_dimsum:25, check_out_ekado:0, check_out_lumpia:0 });
assert.equal(summary().categories.dimsum.physical_remaining, 25);

// Cannot add material counts to a shift that has no timestamp for that phase.
row.check_out = null;
assert.throws(()=>correct({check_out_dimsum:20}), /jam absensi tercatat/);
correct({check_out:'21:15:00',check_out_dimsum:20});
assert.equal(row.check_out,'21:15:00');
assert.equal(summary().categories.dimsum.physical_remaining, 20);
assert.deepEqual(lastReconciliationArgs,['2026-10-25','2026-10-25']);
assert.ok(executedSql.filter(q => q.includes('UPDATE ')).every(q => q.startsWith('UPDATE attendance SET')),
  'correction must never update inventory or stock movement');

const admin = fs.readFileSync(path.join(__dirname, '../public/admin.html'),'utf8');
const report = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'),'utf8');
assert.match(admin, /attendanceCorrectionRows = rows/);
assert.match(admin, /Jumlah Bahan \(In\)/);
assert.match(admin, /Sisa Bahan \(Out\)/);
assert.match(admin, /\/attendance\/\$\{id\}\/correct/);
assert.match(admin, /phase === 'check_in' && numbers\.every\(n => n === 0\)/);
assert.match(report, /getShiftMaterialReconciliation\(db, from, to\)/);
assert.match(report, /name: 'Rekonsiliasi Bahan'/);
// Historical row previously gave 60 overtime minutes because it used scheduled end.
// Any ordinary Admin correction recalculates the derived OT without a special button.
row.check_in = '15:01:53';
row.check_out = '23:04:59';
row.overtime_minutes = 60;
const historicalCorrection = correct({ check_out_dimsum: row.check_out_dimsum });
assert.equal(historicalCorrection.overtime_minutes, 0,
  '8h03m06s worked must recalculate legacy 60-minute OT to 0');
assert.equal(row.check_in, '15:01:53');
assert.equal(row.check_out, '23:04:59');
assert.doesNotMatch(admin, /function recalculateAttendanceOvertime\(id\)/);
assert.doesNotMatch(admin, /Hitung Ulang OT/);
console.log('PASS admin corrections of In/Out materials, historical overtime recalculation, and no stock mutation.');
