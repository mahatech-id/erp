const assert = require('node:assert/strict');
const fs = require('node:fs');
const {bindSql} = require('../src/db/sql-bind');
const {utilityLedger,capUtilitySettlement} = require('../src/services/payroll-utilities');
const {readManualAdjustment,adjustedEarnings} = require('../src/services/payroll-manual-adjustments');
const {weeklyAllowanceStatement} = require('../src/services/payroll-weekly-allowance');
let octoberPaid=true, novemberPaid=false, converted=62500;
const october={id:28,period_start:'2026-10-01',period_end:'2026-10-31'};
const november={id:29,period_start:'2026-11-01',period_end:'2026-11-30'};
const cash=[{id:1,date:'2026-10-08',type:'DEBIT',amount:752000,payroll_kind:'KASBON'},
 {id:2,date:'2026-10-18',type:'DEBIT',amount:240000,payroll_kind:'TUNJANGAN'},
 {id:3,date:'2026-11-10',type:'DEBIT',amount:60000,payroll_kind:'TUNJANGAN',description:'UM Transport Iki'},
 {id:4,date:'2026-11-10',type:'DEBIT',amount:97000,payroll_kind:'TUNJANGAN',description:'UM'},
 {id:5,date:'2026-11-15',type:'KREDIT',amount:97000,payroll_kind:'TUNJANGAN',related_utility_id:4}];
const attendance=['2026-11-01','2026-11-03','2026-11-06','2026-11-08','2026-11-09','2026-11-10','2026-11-12','2026-11-14'].map(date=>({date,check_in:'13:30:00'}));
const db={prepare(sql){return {
 get(...args){
  if(sql.includes('SELECT p.id FROM payroll p'))return null;
  if(sql.includes('AS late_carry')){
   assert.match(sql,/a\.late_deferred_amount\s*- COALESCE/); assert.match(sql,/late_carry_reclassified_to_kasbon/);
   return {late_carry:octoberPaid&&args[1]==='2026-10-31'?62500-converted:0};
  }
  if(sql.includes('SELECT overtime_extra_amount'))return args[1]==='2026-10-01'?{overtime_extra_amount:20000,late_correction_amount:35833,late_deferred_amount:62500,kasbon_deferred_amount:376000}:null;
  throw Error(sql);
 },
 all(...args){
  if(sql.includes('FROM utilities WHERE employee_id'))return cash.filter(u=>u.date<=args[1]);
  if(sql.includes('SELECT id, period_start, period_end FROM payroll'))return [octoberPaid?october:null,novemberPaid?november:null].filter(x=>x&&x.period_end<args[1]);
  if(sql.includes('FROM payroll_utility_settlements')){
   assert.equal(args.length,4); assert.deepEqual(args.slice(2),args.slice(0,2));
   assert.match(bindSql(sql,args).sql,/p\.period_end < \$4/);assert.match(sql,/TRUE AS is_carry_reclassification/);
   const a=[];
   if(octoberPaid&&october.period_end<args[1]){
    a.push({payroll_kind:'KASBON',amount_signed:376000,is_carry_reclassification:false});
    a.push({payroll_kind:'TUNJANGAN',amount_signed:240000,is_carry_reclassification:false});
    if(converted)a.push({payroll_kind:'KASBON',amount_signed:converted,is_carry_reclassification:true});
   }
   if(novemberPaid&&november.period_end<args[1])a.push({payroll_kind:'KASBON',amount_signed:256979,is_carry_reclassification:false});
   return a;
  }
  if(sql.includes('FROM attendance'))return attendance;
  throw Error(sql);
 }
};}};
const prior=readManualAdjustment(db,1,'2026-10-01','2026-10-31');
assert.equal(prior.lateDeferred,62500);assert.equal(prior.kasbonDeferred,376000);
assert.equal(adjustedEarnings({overtimeComputed:25000,lateComputed:160833,adjustment:prior}).lateDeductionTotal,62500);
const cur=readManualAdjustment(db,1,'2026-11-01','2026-11-15');
assert.equal(cur.lateCarryIn,0);assert.equal(adjustedEarnings({overtimeComputed:0,lateComputed:243021,adjustment:cur}).lateDeductionTotal,243021);
let ledger=utilityLedger(db,1,'2026-11-01','2026-11-15');
assert.equal(ledger.opening.KASBON,438500);assert.equal(ledger.byKind.TUNJANGAN,60000);
assert.equal(ledger.utilitiesDeductionTotal,498500);
const weekly=weeklyAllowanceStatement({db,employeeId:1,periodStart:'2026-11-01',periodEnd:'2026-11-15',mealRate:10000,transportRate:10000,bookedMealTotal:80000,bookedTransportTotal:80000,utilityItems:ledger.utilityDeductionItems});
assert.equal(weekly.weeklyTotal,160000);assert.equal(weekly.prepaidGross,157000);assert.equal(weekly.refundTotal,97000);assert.equal(weekly.prepaidTotal,60000);assert.equal(weekly.remainingWeekly,100000);assert.equal(weekly.unallocatedRefund,0);assert.equal(weekly.weeks.find(w=>w.number===1).paid,60000);assert.equal(weekly.weeks.find(w=>w.number===2).paid,0);
const capped=capUtilitySettlement(ledger,316979);
assert.equal(capped.byKind.KASBON,256979);assert.equal(capped.byKind.TUNJANGAN,60000);assert.equal(capped.deferredUtilityDebt,181521);assert.equal(capped.utilitiesDeductionTotal,316979);assert.equal(316979-capped.utilitiesDeductionTotal,0);
novemberPaid=true;assert.equal(utilityLedger(db,1,'2026-12-01','2026-12-31').opening.KASBON,181521,'Reclassification is carried once; paid settlement reduces it');
novemberPaid=false;converted=0;assert.equal(utilityLedger(db,1,'2026-11-01','2026-11-15').opening.KASBON,376000);assert.equal(readManualAdjustment(db,1,'2026-11-01','2026-11-15').lateCarryIn,62500);
converted=62500;octoberPaid=false;assert.equal(utilityLedger(db,1,'2026-11-01','2026-11-15').opening.KASBON,0);assert.equal(readManualAdjustment(db,1,'2026-11-01','2026-11-15').lateCarryIn,0);
const unlinked=weeklyAllowanceStatement({db,employeeId:1,periodStart:'2026-11-01',periodEnd:'2026-11-15',mealRate:10000,transportRate:10000,utilityItems:[{date:'2026-11-10',type:'DEBIT',payrollKind:'TUNJANGAN',amount:60000},{date:'2026-11-15',type:'KREDIT',payrollKind:'TUNJANGAN',amount:-10000}]});
assert.equal(unlinked.prepaidTotal,50000);assert.equal(unlinked.unallocatedRefund,10000);assert.equal(unlinked.weeks.find(w=>w.number===1).paid,60000,'unlinked refund must not be assigned to an arbitrary week');
const migration=fs.readFileSync(require.resolve('../src/db/diagnostics/20261115_iki_carry_reclassification_GUARDED.sql'),'utf8');assert.match(migration,/WHERE id=28 FOR UPDATE/);assert.doesNotMatch(migration,/UPDATE public\.payroll\s+SET|UPDATE public\.payroll_utility_settlements|INSERT INTO public\.utilities\s*\(/);
console.log('PASS Iki: opening KASBON 438500, no prior late charge, net prepaid 60000, deferred 181521, historical settlement preserved.');
