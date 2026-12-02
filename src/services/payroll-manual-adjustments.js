/**
 * Explicit one-off, NON-CASH payroll adjustments. Never insert a fake Utilities
 * DEBIT/KREDIT: the Utilities ledger must continue to represent real cash.
 * The November carry of an October late deduction is applied only after the
 * October payroll has actually been marked PAID.
 */
const EMPTY = Object.freeze({
  overtimeExtra:0, lateCorrection:0, lateDeferred:0,
  kasbonDeferred:0, lateCarryIn:0, note:''
});
function previousMonthEnd(periodStart) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(periodStart))) return null;
  const d = new Date(`${periodStart}T00:00:00.000Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0,10);
}
function readManualAdjustment(db, employeeId, periodStart, periodEnd) {
  let row, prior;
  try {
    row = db.prepare(`SELECT overtime_extra_amount, late_correction_amount,
      late_deferred_amount, kasbon_deferred_amount, reason
      FROM payroll_manual_adjustments
      WHERE employee_id=? AND period_start=? AND period_end=?`)
      .get(employeeId,periodStart,periodEnd);
    const prevEnd=previousMonthEnd(periodStart);
    prior=prevEnd ? db.prepare(`SELECT COALESCE(SUM(a.late_deferred_amount
        - COALESCE((to_jsonb(a)->>'late_carry_reclassified_to_kasbon')::numeric,0)),0) AS late_carry
      FROM payroll_manual_adjustments a
      JOIN payroll p ON p.employee_id=a.employee_id
        AND p.period_start=a.period_start AND p.period_end=a.period_end
        AND p.status='PAID'
      WHERE a.employee_id=? AND a.period_end=?`)
      .get(employeeId,prevEnd) : null;
  } catch(error) {
    // Existing deployments without the migration must keep ordinary payroll
    // operational. SQL injection must precede using manual adjustments.
    if(error.code==='42P01' && /payroll_manual_adjustments/i.test(String(error.message))) {
      return {...EMPTY};
    }
    throw error;
  }
  const value=(raw)=>{
    const n=Number(raw||0);
    if(!Number.isFinite(n)||n<0) throw new Error('Nilai penyesuaian payroll manual tidak valid.');
    return n;
  };
  return {
    overtimeExtra:value(row?.overtime_extra_amount),
    lateCorrection:value(row?.late_correction_amount),
    lateDeferred:value(row?.late_deferred_amount),
    kasbonDeferred:value(row?.kasbon_deferred_amount),
    lateCarryIn:value(prior?.late_carry), note:String(row?.reason||''),
  };
}
function adjustedEarnings({overtimeComputed,lateComputed,adjustment}) {
  const overtime=Number(overtimeComputed||0)+adjustment.overtimeExtra;
  if(adjustment.lateCorrection>Number(lateComputed||0)+0.01) {
    throw new Error('Koreksi terlambat melebihi potongan keterlambatan formula.');
  }
  const lateAfterCorrection=Number(lateComputed||0)-adjustment.lateCorrection;
  if(adjustment.lateDeferred>lateAfterCorrection+0.01) {
    throw new Error('Penangguhan denda terlambat melebihi saldo yang tersedia.');
  }
  return {
    overtimeTotal:overtime,
    lateDeductionTotal:lateAfterCorrection-adjustment.lateDeferred+adjustment.lateCarryIn,
    lateAfterCorrection,
  };
}
function deferKasbon(ledger, amount, periodEnd) {
  amount=Number(amount||0);
  if(!amount) return ledger;
  if(!Number.isFinite(amount)||amount<0||amount>Number(ledger.byKind.KASBON||0)+0.01) {
    throw new Error('Kasbon yang ditangguhkan melebihi saldo Kasbon yang dapat dipotong.');
  }
  const byKind={...ledger.byKind,KASBON:ledger.byKind.KASBON-amount};
  const utilityDeductionItems=[...ledger.utilityDeductionItems,{
    id:null,date:periodEnd,category:'Cicilan Kasbon ditunda',
    description:'Cicilan berikutnya; penyesuaian non-kas, bukan pengembalian atau pembayaran baru',
    type:'DITUNDA',payrollKind:'KASBON',amount:-amount,
  }];
  const utilitiesDeductionTotal=ledger.utilitiesDeductionTotal-amount;
  const detail=utilityDeductionItems.reduce((n,i)=>n+Number(i.amount||0),0);
  if(Math.abs(detail-utilitiesDeductionTotal)>0.01) throw new Error('Rincian penangguhan Kasbon tidak seimbang.');
  return {...ledger,byKind,utilityDeductionItems,utilitiesDeductionTotal,
    deferredUtilityDebt:ledger.deferredUtilityDebt+amount};
}
module.exports={readManualAdjustment,adjustedEarnings,deferKasbon,previousMonthEnd};
