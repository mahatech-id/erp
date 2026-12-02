const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const attendanceSource = fs.readFileSync(path.join(root, 'src/services/attendance.js'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'public/admin.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'src/db/diagnostics/20261028_fix_historical_overtime_8h.sql'), 'utf8');
assert.doesNotMatch(admin, /Hitung Ulang OT|recalculateAttendanceOvertime/,
  'Admin must not include a manual overtime recalculate action');
assert.match(attendanceSource, /function refreshUnpaidPayrollForAttendance\(/);
assert.match(attendanceSource, /refreshUnpaidPayrollForAttendance\(employeeId, date\)/);
assert.match(attendanceSource, /refreshUnpaidPayrollForAttendance\(before\.employee_id, date\)/);
assert.match(sql, /BEGIN;/);
assert.match(sql, /COMMIT;/);
assert.match(sql, /status NOT IN \('PAID','CANCELED'\)/);
assert.match(sql, /a\.overtime_minutes IS DISTINCT FROM c\.new_ot/);
assert.doesNotMatch(sql, /(?:TRUNCATE|DROP TABLE|DELETE FROM)\s+(?:public\.)?(?:attendance|payroll)/i);

let row = { id:90, employee_id:3, date:'2026-10-25', check_in:'15:01:53', check_out:'23:04:59',
  check_in_dimsum:95, check_in_ekado:0, check_in_lumpia:0,
  check_out_dimsum:3, check_out_ekado:0, check_out_lumpia:0,
  late_minutes:91, overtime_minutes:60, status:'LATE' };
let payroll = { id:100, employee_id:3, period_start:'2026-10-20',period_end:'2026-10-26',status:'PENDING_APPROVAL',
  overtime_total:5000, late_deduction_total:0, net_pay:80000 };
let payrollWrites = 0;
const db = { prepare(statement) {
  return {
    get() {
      if (statement.includes('FROM attendance WHERE id = ?') || statement.includes('FROM attendance WHERE employee_id = ? AND date = ?')) return {...row};
      if (statement.includes('FROM schedules')) return null;
      if (statement.includes('FROM users')) return {id:4};
      throw new Error('Unexpected get: ' + statement);
    },
    all() {
      if (statement.includes('FROM payroll WHERE')) return [payroll].filter(p => p.status !== 'PAID');
      throw new Error('Unexpected all: ' + statement);
    },
    run(...args) {
      if (statement.startsWith('UPDATE attendance SET')) {
        if (statement.includes('SET\n')) { // manual entry
          row.check_in = args[0] || row.check_in;
          row.check_out = args[1] || row.check_out;
          row.late_minutes = args.at(-4);
          row.overtime_minutes = args.at(-3);
          row.status = args.at(-2);
        } else {
          const fields = statement.match(/SET ([\s\S]+?) WHERE id = \?/)[1].split(',').map(x=>x.trim().split(' = ')[0]);
          fields.forEach((field,i) => { row[field] = args[i]; });
        }
        return {changes:1};
      }
      if (statement.startsWith('UPDATE payroll SET')) {
        payroll.overtime_total=args[4]; payroll.late_deduction_total=args[5]; payroll.net_pay=args[7]; payrollWrites++;
        return {changes:1};
      }
      throw new Error('Unexpected run: '+statement);
    },
  };
}};
const serviceFile = path.join(root, 'src/services/attendance.js');
const isolated = new Module(serviceFile, module);
isolated.filename=serviceFile;
isolated.paths=Module._nodeModulePaths(path.dirname(serviceFile));
const nativeRequire=Module.createRequire(serviceFile);
isolated.require = function(name) {
  if (name === '../db') return { db, getSetting(k) {
    return { MINIMUM_WORK_HOURS_PER_DAY:'8',MINIMUM_OVERTIME_MINUTES:'60',CLOCK_IN_TIME:'13:30' }[k];
  }};
  if (name === './audit') return {logAudit(){}};
  if (name === './payroll') return {computePayrollForEmployee() {
    return {baseTotal:75000,mealTotal:0,transportTotal:0,bonusTotal:0,utilitiesDeductionTotal:0, overtimeTotal:row.overtime_minutes*(5000/60),lateDeductionTotal:0,netPay:75000+row.overtime_minutes*(5000/60)};
  }};
  if (name === 'dayjs') return (value) => ({day:()=>0, isValid:()=>true});
  return nativeRequire(name);
};
isolated._compile(attendanceSource,serviceFile);
const { correctAttendance, manualEntry } = isolated.exports;
// Even correcting physical materials only must repair a historical OT value.
correctAttendance({attendanceId:90,patch:{check_out_dimsum:2},actorId:1});
assert.equal(row.overtime_minutes,0);
assert.equal(row.late_minutes,91);
assert.equal(row.check_out_dimsum,2);
assert.equal(payroll.overtime_total,0);
assert.equal(payroll.net_pay,75000);
assert.equal(payrollWrites,1);
// A time correction to 9h is not overtime when arrival is 91 minutes late.
correctAttendance({attendanceId:90,patch:{check_out:'00:01:53'},actorId:1});
assert.equal(row.overtime_minutes,0);
assert.equal(payroll.overtime_total,0);
assert.equal(payrollWrites,2);
// PAID payroll must never be modified, but corrected attendance is still saved.
payroll.status='PAID';
correctAttendance({attendanceId:90,patch:{check_out:'23:04:59'},actorId:1});
assert.equal(row.overtime_minutes,0);
assert.equal(payrollWrites,2);
// Manual entry uses the same auto-refresh helper; fresh unpaid periods update.
payroll.status='PENDING_APPROVAL';
manualEntry({employeeId:3,date:'2026-10-25',checkIn:'14:00:00',checkOut:'23:00:00',actorId:1});
assert.equal(row.overtime_minutes,0);
assert.equal(payrollWrites,3);
console.log('PASS no manual OT button; Admin material/time correction and manual entry auto-update unpaid payroll, protect PAID payroll.');
