const assert=require('node:assert/strict');
const fs=require('node:fs');
const {adjustedEarnings,deferKasbon,readManualAdjustment}=require('../src/services/payroll-manual-adjustments');
const adjustment={overtimeExtra:20000,lateCorrection:35833,lateDeferred:62500,kasbonDeferred:376000,lateCarryIn:0};
const earned=adjustedEarnings({overtimeComputed:25000,lateComputed:160833,adjustment});
assert.equal(earned.overtimeTotal,45000);
assert.equal(earned.lateDeductionTotal,62500);
const ledger={byKind:{KASBON:752000,TUNJANGAN:240000,MINES:0,LAINNYA:0},
 utilityDeductionItems:[{amount:752000,type:'DEBIT'},{amount:240000,type:'DEBIT'}],
 utilitiesDeductionTotal:992000,deferredUtilityDebt:0,utilityDebitTotal:992000,utilityCreditTotal:0};
const deferred=deferKasbon(ledger,adjustment.kasbonDeferred,'2026-10-31');
assert.equal(deferred.utilitiesDeductionTotal,616000);
assert.equal(deferred.byKind.KASBON,376000);
assert.equal(deferred.deferredUtilityDebt,376000);
assert.equal(deferred.utilityCreditTotal,0);
assert.equal(deferred.utilityDeductionItems.filter(i=>i.type==='DITUNDA').length,1);
const net=900000+400000+earned.overtimeTotal-earned.lateDeductionTotal-deferred.utilitiesDeductionTotal;
assert.equal(net,666500);
assert.throws(()=>deferKasbon(ledger,752001,'2026-10-31'),/Kasbon/);
assert.throws(()=>adjustedEarnings({overtimeComputed:0,lateComputed:20000,adjustment}),/Koreksi/);
const fakeDb={prepare(sql){return {get(...args){
 if(sql.includes('SELECT overtime_extra_amount')) return {overtime_extra_amount:20000,late_correction_amount:35833,late_deferred_amount:62500,kasbon_deferred_amount:376000};
 if(sql.includes('late_carry')) return {late_carry:62500};
 throw Error('unexpected SQL '+sql);
}}}};
const data=readManualAdjustment(fakeDb,2,'2026-11-01','2026-11-30');
assert.equal(data.lateCarryIn,62500);
const old=fs.readFileSync(require.resolve('../src/services/payroll'),'utf8');
assert(old.includes('manualAdjustment.kasbonDeferred'));
assert(old.includes('manualAdjustment, computedOvertimeTotal, computedLateDeductionTotal'));
const schema=fs.readFileSync(require.resolve('../src/db/schema.postgres.sql'),'utf8');
assert(schema.includes('payroll_manual_adjustments'));
const migration=fs.readFileSync(require.resolve('../src/db/migrations/20261112_iki_oct_payroll_non_cash_adjustments.sql'),'utf8');
assert(migration.includes('THP target 666500'));
console.log('PASS payroll manual non-kas Oktober Rp666.500 dan cicilan November.');
