const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root,'src/services/payroll.js'),'utf8');
let payroll = {id:9,employee_id:3,period_start:'2026-10-01',period_end:'2026-10-31',status:'PAID',net_pay:150000};
let utilities = [
  {id:101,employee_id:3,date:'2026-10-08',type:'DEBIT',amount:100000,description:'Kasbon'},
  {id:102,employee_id:3,date:'2026-10-28',type:'DEBIT',amount:22000,description:'Mines'},
  {id:103,employee_id:3,date:'2026-10-29',type:'KREDIT',amount:10000,description:'Pelunasan langsung'},
  {id:104,employee_id:3,date:'2026-10-29',type:'KREDIT',amount:122000,payroll_id:9,description:'Otomatis Payroll'},
];
let cancellations=[];
let audits=[];
const db={transaction(fn){return (...args)=>fn(...args);},prepare(sql){return {
  get(...args){
    if(sql.includes('FROM payroll WHERE id = ? FOR UPDATE')) return payroll && String(payroll.id)===String(args[0]) ? {...payroll} : null;
    if(sql.includes('FROM payroll WHERE employee_id = ?') && sql.includes('period_start > ?')) return null;
    if(sql.includes('FROM payroll_snapshots WHERE payroll_id = ?')) return {payload:{payrollId:9,netPay:150000},paid_at:'2026-10-30T00:00:00Z'};
    throw Error('Unexpected GET '+sql);
  },
  all(...args){if(sql.includes('FROM utilities WHERE payroll_id = ? FOR UPDATE')) return utilities.filter(x=>String(x.payroll_id)===String(args[0])).map(x=>({...x}));
    throw Error('Unexpected ALL '+sql);},
  run(...args){
    if(sql.includes('INSERT INTO payroll_cancellations')) {cancellations.push({payrollId:args[0],actor:args[1],status:args[2],netPay:args[3],transfer:args[5],reason:args[6],archived:JSON.parse(args[7]),credit:args[8]?JSON.parse(args[8]):null});return {changes:1};}
    if(sql.includes('DELETE FROM utilities WHERE payroll_id = ?')) {utilities=utilities.filter(x=>String(x.payroll_id)!==String(args[0]));return {changes:1};}
    if(sql.includes("UPDATE payroll SET status = 'CANCELED'")) {payroll.status='CANCELED';return {changes:1};}
    throw Error('Unexpected RUN '+sql);
  }
};}};
const file=path.join(root,'src/services/payroll.js');
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
const native=Module.createRequire(file);
m.require=name=>name==='../db'?{db,getSetting(){}}:name==='./audit'?{logAudit(x){audits.push(x);}}:native(name);
m._compile(source,file);
assert.throws(()=>m.exports.cancelPayroll({payrollId:9,actorId:1,reason:'Edit',transferStatus:'BELUM_TRANSFER'}),/Alasan pembatalan/);
assert.throws(()=>m.exports.cancelPayroll({payrollId:9,actorId:1,reason:'Koreksi mines'}),/Konfirmasi apakah/);
let result=m.exports.cancelPayroll({payrollId:9,actorId:1,reason:'Kasbon sebelumnya salah nilai',transferStatus:'SUDAH_TRANSFER'});
assert.equal(result.status,'CANCELED');
assert.equal(result.bankTransferNotReversed,true);
assert.equal(payroll.status,'CANCELED');
assert.deepEqual(utilities.map(x=>x.id),[101,102,103], 'manual cash entries and debts must survive cancel');
assert.equal(cancellations.length,1);
assert.equal(cancellations[0].credit.id,104,'linked recovery credit retained in permanent history');
assert.equal(cancellations[0].transfer,'SUDAH_TRANSFER');
assert.equal(audits[0].action,'CANCEL');
assert.throws(()=>m.exports.cancelPayroll({payrollId:9,actorId:1,reason:'Batalkan berulang',transferStatus:'SUDAH_TRANSFER'}),/sudah dibatalkan/);
assert.equal(cancellations.length,1);
const archive=m.exports.payslipDataForPayroll(payroll);
assert.equal(archive.netPay,150000,'historical snapshot remains after cancellation');
assert.equal(archive.status,'CANCELED');

// Static contract for Utilities API, editing, audit and UI.
const routes=fs.readFileSync(path.join(root,'src/routes/admin.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
const attendance=fs.readFileSync(path.join(root,'src/services/attendance.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'src/db/diagnostics/20261031_payroll_cancellation_utility_edit.sql'),'utf8');
assert.match(routes,/router\.post\('\/payroll\/:id\/cancel'/);
assert.match(routes,/router\.put\('\/utilities\/:id'/);
assert.match(routes,/assertUtilityEditableForPayroll\(before\.employee_id, before\.date\)/);
assert.match(routes,/assertUtilityEditableForPayroll\(normalized\.employeeId, normalized\.date\)/);
assert.match(routes,/INSERT INTO utilities_edit_history/);
assert.match(routes,/refreshUnpaidPayrollForAttendance\(before\.employee_id, before\.date\)/);
assert.match(routes,/refreshUnpaidPayrollForAttendance\(after\.employee_id, after\.date\)/);
assert.match(html,/onclick="editUtility\(\$\{u\.id\}\)"/);
assert.match(html,/async function cancelPayrollRow\(id, status\)/);
assert.match(html,/SUDAH_TRANSFER/);
assert.match(attendance,/status NOT IN \('PAID','CANCELED'\)/);
assert.match(migration,/CREATE TABLE IF NOT EXISTS payroll_cancellations/);
assert.match(migration,/CREATE TABLE IF NOT EXISTS utilities_edit_history/);
assert.doesNotMatch(migration,/\b(?:DELETE FROM|DROP TABLE|TRUNCATE)\b/i);
console.log('PASS payroll cancellation PAID (restore auto credit, keep real transfers and snapshot, immutable audit), Utilities Edit rules and migration');
