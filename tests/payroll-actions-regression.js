const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const root = path.resolve(__dirname, '..');
const servicePath = path.join(root, 'src/services/payroll.js');

let row = {
  id: 501, employee_id: 17, period_start: '2026-10-01', period_end: '2026-10-31',
  base_total: 0, meal_total: 0, transport_total: 0, bonus_total: 0,
  overtime_total: 0, late_deduction_total: 0, utilities_deduction_total: 0,
  net_pay: 0, status: 'PENDING_APPROVAL',
};
let debits = [];
let snapshots = [];
let updates = 0;
let audits = [];
const db = {
  transaction(fn) { return (...args) => fn(...args); },
  prepare(sql) { return {
    get(...args) {
      if (sql.includes('FROM payroll_manual_adjustments')) return sql.includes('late_carry') ? {late_carry:0}:null;
      if (sql.includes('FROM payroll WHERE id = ?')) return row && String(args[0]) === String(row.id) ? {...row} : null;
      if (sql.includes('SELECT * FROM employees WHERE id = ?')) return {id: 17, name: 'Iki', base_salary: 100000, meal_rate: 10000, transport_rate: 10000, overtime_rate: 5000};
      if (sql.includes('SELECT id FROM users WHERE employee_id = ?')) return null;
      if (sql.includes('FROM payroll p') && sql.includes('NOT EXISTS')) return null;
      throw Error('Unexpected get ' + sql);
    },
    all() {
      if (sql.includes('FROM attendance')) return [];
      if (sql.includes('FROM utilities')) return debits.slice();
      if (sql.includes('FROM payroll_utility_settlements')) return [];
      if (sql.includes('SELECT id, period_start, period_end FROM payroll')) return [];
      if (sql.includes('FROM payroll_cancellations')) return [];
      throw Error('Unexpected all ' + sql);
    },
    run(...args) {
      if (sql.includes("SET status = 'APPROVED'")) { row.status = 'APPROVED'; updates++; return {changes:1}; }
      if (sql.includes('INSERT INTO payroll_snapshots')) { snapshots.push(JSON.parse(args[1])); return {changes:1}; }
      if (sql.includes("UPDATE payroll SET status = 'PAID'")) { row.status = 'PAID'; updates++; return {changes:1}; }
      if (sql.includes('INSERT INTO payroll_utility_settlements')) return {changes:1};
      throw Error('Unexpected run ' + sql);
    },
  }; },
};
const m = new Module(servicePath, module);
m.filename = servicePath;
m.paths = Module._nodeModulePaths(path.dirname(servicePath));
const native = Module.createRequire(servicePath);
m.require = name => name === '../db' ? {db, getSetting: () => null} : name === './audit' ? {logAudit: x => audits.push(x)} : native(name);
m._compile(fs.readFileSync(servicePath, 'utf8'), servicePath);

// Stale payroll must never be approved (e.g. Utilities changed before approval).
row.net_pay = 1000;
assert.throws(() => m.exports.approvePayroll({payrollId:501,actorId:1}), /Nominal payroll sudah berubah/);
assert.equal(row.status, 'PENDING_APPROVAL');
assert.equal(updates, 0);
row.net_pay = 0;
row.utilities_source_hash = m.exports.computePayrollForEmployee({employeeId:17,periodStart:row.period_start,periodEnd:row.period_end}).utilitiesSourceHash;
assert.equal(m.exports.approvePayroll({payrollId:501,actorId:1}).status, 'APPROVED');
assert.equal(audits[0].action, 'APPROVE');
assert.throws(() => m.exports.approvePayroll({payrollId:501,actorId:1}), /PENDING_APPROVAL/);
assert.throws(() => m.exports.markPaid({payrollId:501,actorId:1}), /Konfirmasi transfer bank wajib/);
assert.equal(row.status, 'APPROVED');
assert.equal(snapshots.length, 0);
debits = [{id:1,date:'2026-10-20',category:'Kasbon',description:'Kasbon Iki',amount:20000}];
assert.throws(() => m.exports.markPaid({payrollId:501,actorId:1,transferConfirmed:true}), /Rincian\/saldo Utilities berubah|Nominal payroll sudah berubah/);
assert.equal(row.status, 'APPROVED');
debits = [];
assert.equal(m.exports.markPaid({payrollId:501,actorId:1,transferConfirmed:true,transferAmount:0}).status, 'PAID');
assert.equal(snapshots.length, 1);
assert.equal(audits.at(-1).newValue.status, 'PAID');
assert.throws(() => m.exports.markPaid({payrollId:501,actorId:1,transferConfirmed:true}), /di-approve dahulu/);

const html = fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
const routes = fs.readFileSync(path.join(root,'src/routes/admin.js'),'utf8');
assert.match(html, /Hapus \/ Batalkan<\/button>/);
assert.match(html, /onclick="cancelPayrollRow\(\$\{p.id\},'\$\{p.status\}'\)"/);
assert.match(html, /Sudah diverifikasi dari mutasi bank/);
assert.match(html, /transferConfirmed: true, transferAmount/);
assert.match(html, /async function cancelPayrollRow\(id, status\)/);
assert.match(html, /if \(status==='PAID'\) fields.push/);
assert.match(routes, /router\.delete\('\/payroll\/:id'[\s\S]*?cancelPayroll\(/);
assert.doesNotMatch(routes, /Hapus permanen payroll tidak tersedia/);
assert.match(routes, /transferAmount: req\.body\?\.transferAmount/);
console.log('PASS approve staleness, Paid transfer proof, no double Paid, and legacy Hapus -> audited CANCELED route/UI.');
