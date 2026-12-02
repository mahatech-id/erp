const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const file = path.resolve(__dirname, '../src/services/payroll.js');
const employee = {id:3,base_salary:100000,meal_rate:10000,transport_rate:10000,overtime_rate:5000,name:'Iki'};
const shifts = [{employee_id:3,date:'2026-10-29',check_in:'13:45:00',check_out:'23:15:00',late_minutes:15,status:'LATE'}];
const utilities = [
  {id:1,date:'2026-10-29',category:'Kasbon Karyawan',description:'Pinjaman',amount:50000},
  {id:2,date:'2026-10-29',category:'Keperluan',description:'Penggantian kemasan',amount:15000},
];
const settings = {
  MINIMUM_WORK_HOURS_PER_DAY:'8', MINIMUM_OVERTIME_MINUTES:'60', OVERTIME_RATE_PER_HOUR:'5000',
  BONUS_THRESHOLD_PCS:'150', BONUS_AMOUNT:'25000', LATE_DEDUCTION_METHOD:'PER_MINUTE',
};
let storedPayroll = null, snapshot = null, paidCount=0;
const db = {transaction:fn=>fn, prepare(sql){return {
  get() {
      if (sql.includes('FROM payroll_manual_adjustments')) return sql.includes('late_carry') ? {late_carry:0}:null;
    if (sql.includes('FROM employees')) return {...employee};
    if (sql.includes('FROM payroll WHERE id = ?')) return storedPayroll ? {...storedPayroll} : null;
    if (sql.includes('FROM payroll_snapshots WHERE payroll_id = ?')) return snapshot ? {payload:snapshot,paid_at:'2026-10-29T10:00:00+07:00'} : null;
    if (sql.includes('FROM users')) return {id:5};
    if (sql.includes('FROM payroll p') && sql.includes('NOT EXISTS')) return null;
    throw Error('Unexpected get '+sql);
  },
  run(...args){
    if (sql.includes('INSERT INTO payroll_snapshots')) { snapshot=JSON.parse(args[1]);return {changes:1}; }
    if (sql.includes('INSERT INTO payroll_utility_settlements')) return {changes:1};
    if (sql.includes("UPDATE payroll SET status = 'PAID'")) {storedPayroll.status='PAID'; paidCount++;return {changes:1};}
    if (sql.includes('INSERT INTO utilities')) return {changes:1};
    throw Error('Unexpected run '+sql);
  },
  all(){
    if (sql.includes('FROM attendance')) return shifts.map(x=>({...x}));
    if (sql.includes('FROM utilities')) return utilities.map(x=>({...x, type:'DEBIT'}));
    if (sql.includes('FROM payroll_utility_settlements')) return [];
    if (sql.includes('SELECT id, period_start, period_end FROM payroll')) return [];
    if (sql.includes('FROM payroll_cancellations')) return [];
    if (sql.includes('FROM transaction_items')) return [];
    throw Error('Unexpected all '+sql);
  },
};}};
const m = new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
const native=Module.createRequire(file);
m.require = name => name === '../db' ? {db,getSetting:k=>settings[k]} : name === './audit' ? {logAudit(){}} : native(name);
m._compile(fs.readFileSync(file,'utf8'),file);
const calculate=(periodStart='2026-10-29',periodEnd=periodStart)=>m.exports.computePayrollForEmployee({employeeId:3,periodStart,periodEnd});
let x=calculate();
assert.equal(x.totalActualMinutes,570);
assert.equal(x.totalLateMinutes,15);
assert.equal(x.totalCreditedMinutes,555);
assert.equal(x.totalRegularMinutes,480);
assert.equal(x.totalOvertimeMinutes,75);
assert.equal(x.overtimePaidMinutes,60);
assert.equal(x.baseTotal,100000);
assert.equal(x.lateDeductionTotal,0);
assert.equal(x.overtimeTotal,5000);
assert.equal(x.utilitiesDeductionTotal,65000);
assert.equal(x.netPay,60000);
assert.deepEqual(x.utilityDeductionItems.map(i=>i.description),['Pinjaman','Penggantian kemasan']);
shifts[0].check_out='21:45:00'; // 8h actual - 15m late = 7h45m credited
x=calculate();
assert.equal(x.totalCreditedMinutes,465);
assert.equal(x.totalOvertimeMinutes,0);
assert.equal(x.lateDeductionTotal,3125);
assert.equal(x.netPay,100000+10000+10000-3125-65000);
shifts[0]={employee_id:3,date:'2026-10-25',check_in:'15:01:53',check_out:'23:04:59',late_minutes:91,status:'LATE'};
x=calculate();
assert.equal(x.totalActualMinutes,483);
assert.equal(x.totalCreditedMinutes,392);
assert.equal(x.totalRegularMinutes,392);
assert.equal(x.overtimePaidMinutes,0);
assert.equal(x.lateDeductionTotal,Math.round(100000-100000*392/480));
shifts[0].check_out=null;
x=calculate();assert.equal(x.totalActualMinutes,0);assert.equal(x.totalCreditedMinutes,0);assert.equal(x.lateDeductionTotal,100000);
// REGRESI 22 Okt 2026: hadir meski jam diakui 0 => makan & transport penuh.
// 18:01:15-21:51:33 = 230 menit (floor), telat 271 menit => diakui 0.
const savedUtilities = utilities.splice(0);
shifts[0]={employee_id:3,date:'2026-10-22',check_in:'18:01:15',check_out:'21:51:33',late_minutes:271,status:'LATE'};
x=calculate('2026-10-22');
assert.equal(x.workedDays,1, 'Clock In tetap dihitung hadir sekalipun diakui 0 menit');
assert.equal(x.totalActualMinutes,230);
assert.equal(x.totalLateMinutes,271);
assert.equal(x.totalCreditedMinutes,0);
assert.equal(x.totalRegularMinutes,0);
assert.equal(x.overtimePaidMinutes,0);
assert.equal(x.lateDeductionTotal,100000);
assert.equal(x.mealTotal,10000, 'Uang makan tidak hangus karena keterlambatan');
assert.equal(x.transportTotal,10000, 'Transport tidak hangus karena keterlambatan');
assert.equal(x.netPay,20000, 'Net pay menyertakan uang makan dan transport');
// Pastikan juga tunjangan mengalikan total HARI hadir, bukan jam diakui.
shifts.push({employee_id:3,date:'2026-10-21',check_in:'15:38:46',check_out:'22:47:50',late_minutes:128,status:'LATE'});
x=calculate('2026-10-21','2026-10-22');
assert.equal(x.workedDays,2);
assert.equal(x.mealTotal,20000);
assert.equal(x.transportTotal,20000);
shifts.splice(1,1);
utilities.push(...savedUtilities);
// Mark Paid must save immutable snapshot, retain full Kasbon/Utilities breakdown.
shifts[0]={employee_id:3,date:'2026-10-29',check_in:'13:45:00',check_out:'23:15:00',late_minutes:15,status:'LATE'};
x=calculate();
storedPayroll={id:41,employee_id:3,period_start:'2026-10-29',period_end:'2026-10-29',
  base_total:x.baseTotal,meal_total:x.mealTotal,transport_total:x.transportTotal,bonus_total:x.bonusTotal,
  overtime_total:x.overtimeTotal,late_deduction_total:x.lateDeductionTotal,utilities_deduction_total:x.utilitiesDeductionTotal,
  net_pay:x.netPay,status:'APPROVED'};
assert.throws(()=>m.exports.markPaid({payrollId:41,actorId:2}),/Konfirmasi transfer bank wajib/);
const paid=m.exports.markPaid({payrollId:41,actorId:2,transferConfirmed:true,transferAmount:60000});
assert.equal(paid.status,'PAID');assert.equal(paidCount,1);assert.equal(snapshot.utilityDeductionItems.length,2);
assert.equal(snapshot.dailyBreakdown[0].creditedMinutes,555);
shifts[0].check_out='21:45:00';utilities.splice(0,1);
const old=m.exports.payslipDataForPayroll(storedPayroll);
assert.equal(old.totalCreditedMinutes,555,'paid payslip must not mutate when attendance is corrected');
assert.equal(old.utilitiesDeductionTotal,65000,'paid payslip must preserve old totals');
assert.equal(old.utilityDeductionItems.length,2,'paid payslip must preserve each utility item');
assert.equal(old.netPay,60000);
console.log('PASS payroll credited-time full/prorated gapok, overtime 60m from 75m, late policy, utility items, incomplete attendance.');
