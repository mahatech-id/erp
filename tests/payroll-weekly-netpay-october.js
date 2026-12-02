const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const source = path.resolve(__dirname,'../src/services/payroll.js');
const row=(date,check_in,check_out,late_minutes=0)=>({date,check_in,check_out,late_minutes,status:late_minutes?'LATE':'PRESENT'});
const shifts=[
  row('2026-09-29','13:34:00','22:45:00',4),row('2026-09-30','13:15:00','22:27:00'),
  row('2026-10-01','12:35:00','23:00:00'),row('2026-10-02','14:00:00','23:00:00',30),
  row('2026-10-03','13:13:00','22:27:00'),row('2026-10-04','14:09:00','21:00:00',39),
  row('2026-10-06','14:06:00','22:46:00',36),row('2026-10-07','15:00:00','21:00:00',90),
  row('2026-10-08','14:24:00','22:00:00',54),row('2026-10-09','15:18:00','23:46:00',108),
  row('2026-10-10','13:17:00','23:36:00'),row('2026-10-11','14:32:00','22:04:00',62),
  row('2026-10-21','15:38:46','22:47:50',128),row('2026-10-22','16:30:00','21:51:33',180),
  row('2026-10-24','14:37:29','22:38:58',67),row('2026-10-25','14:30:00','23:04:59',60),
  row('2026-10-26','14:30:05','22:47:36',60),row('2026-10-27','15:06:35','21:38:48',96),
  row('2026-10-28','15:00:00','23:59:00',90),row('2026-10-29','14:59:37','22:39:23',89),
];
const utilities=[
  {id:1001,date:'2026-10-06',category:'Tunjangan',description:'UM & Transport Iki Minggu 1',type:'DEBIT',amount:120000,payroll_kind:'TUNJANGAN',payroll_id:null},
  {id:1002,date:'2026-10-18',category:'Tunjangan',description:'UM & Transport Iki Minggu 2',type:'DEBIT',amount:120000,payroll_kind:'TUNJANGAN',payroll_id:null},
  {id:1003,date:'2026-10-31',category:'Kasbon Keluar',description:'Kasbon Oktober Iki (total disesuaikan)',type:'DEBIT',amount:752000,payroll_kind:'KASBON',payroll_id:null},
];
let injectedAdjustment=null;
const db={transaction:fn=>fn,prepare(sql){return {
  get(){
      if (sql.includes('FROM payroll_manual_adjustments')) return sql.includes('late_carry') ? {late_carry:0}:injectedAdjustment;
    if(sql.includes('FROM employees')) return {id:2,name:'IKI',base_salary:50000,meal_rate:10000,transport_rate:10000,overtime_rate:5000};
    if(sql.includes('FROM users'))return null;
    if(sql.includes('FROM payroll p')&&sql.includes('NOT EXISTS'))return null;
    throw new Error('Unknown get: '+sql);
  },
  all(...args){
    if(sql.includes('FROM attendance'))return shifts.filter(x=>x.date>=args[1]&&x.date<=args[2]);
    if(sql.includes('FROM payroll_utility_settlements'))return [];
    if(sql.includes('SELECT id, period_start, period_end FROM payroll'))return [];
    if(sql.includes('FROM utilities'))return utilities.filter(x=>x.date<=(args.length===2?args[1]:args[2]));
    throw new Error('Unknown all: '+sql);
  },
  run(){throw Error('No writes expected');},
};}};
const m=new Module(source,module);m.filename=source;m.paths=Module._nodeModulePaths(path.dirname(source));
const native=Module.createRequire(source);
m.require=id=>id==='../db'?{db,getSetting:k=>({MINIMUM_WORK_HOURS_PER_DAY:'8',MINIMUM_OVERTIME_MINUTES:'60',OVERTIME_RATE_PER_HOUR:'5000',BONUS_THRESHOLD_PCS:'0',BONUS_AMOUNT:'0'})[k]}:
  id==='./audit'?{logAudit(){}}:native(id);
m._compile(fs.readFileSync(source,'utf8'),source);
const r=m.exports.computePayrollForEmployee({employeeId:2,periodStart:'2026-10-01',periodEnd:'2026-10-31'});
assert.equal(r.workedDays,18);
assert.equal(r.mealTotal,200000);
assert.equal(r.transportTotal,200000);
assert.equal(r.weeklyAllowance.weeklyTotal,400000);
assert.deepEqual(r.weeklyAllowance.weeks.map(w=>w.days),[6,6,0,8]);
assert.deepEqual(r.weeklyAllowance.weeks.map(w=>w.paid),[120000,120000,0,0]);
assert.equal(r.weeklyAllowance.variance,0);
assert.equal(r.weeklyAllowance.remainingWeekly,160000);
assert.equal(r.baseTotal,900000);
assert.equal(r.overtimeTotal,25000);
assert.equal(r.lateDeductionTotal,160833);
assert.equal(r.utilitiesDeductionTotal,992000);
assert.equal(r.netPay,172167);
assert.equal(r.weeklyAllowance.priorMonthDates.length,2);
assert.deepEqual(r.weeklyAllowance.priorMonthDates,['2026-09-29','2026-09-30']);
assert.deepEqual(r.utilityDeductionItems.filter(x=>x.payrollKind==='TUNJANGAN').map(x=>x.amount),[120000,120000]);
assert.equal(utilities.length,3);
const hashes=r.utilitiesSourceHash;
// If attendance from previous month changes, the pending payroll is stale.
shifts[0].check_in=null;
const recalculated=m.exports.computePayrollForEmployee({employeeId:2,periodStart:'2026-10-01',periodEnd:'2026-10-31'});
assert.equal(recalculated.netPay,152167);
assert.notEqual(recalculated.utilitiesSourceHash,hashes);
// Integration: an explicit NON-CASH adjustment changes all payroll amounts,
// but the original October Utilities stay unchanged and are not duplicated.
shifts[0].check_in='13:34:00';
injectedAdjustment={overtime_extra_amount:20000,late_correction_amount:35833,
  late_deferred_amount:62500,kasbon_deferred_amount:376000,
  reason:'Rekonsiliasi IKI Oktober'};
const manual=m.exports.computePayrollForEmployee({employeeId:2,periodStart:'2026-10-01',periodEnd:'2026-10-31'});
assert.equal(manual.netPay,666500);
assert.equal(manual.overtimeTotal,45000);
assert.equal(manual.lateDeductionTotal,62500);
assert.equal(manual.utilitiesDeductionTotal,616000);
assert.equal(manual.deferredUtilityDebt,376000);
assert.equal(manual.utilitiesByKind.KASBON,376000);
assert.equal(manual.weeklyAllowance.weeklyTotal,400000);
assert.equal(manual.utilityDeductionItems.filter(x=>x.id!==null).length,3);
assert.equal(manual.utilityDeductionItems.filter(x=>x.type==='DITUNDA').length,1);
assert.notEqual(manual.utilitiesSourceHash, hashes);
console.log('PASS October IKI: weekly Rp400.000 + penyesuaian non-kas = Rp666.500, tidak menambah transaksi Utilities.');
console.log('PASS October 2026 weekly netpay Rp172.167; 20 eligible dates, 18 salary days, not duplicate Utilities; stale approval rejected');
