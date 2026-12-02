/**
 * Utilities is a REAL cash ledger. Payroll settlement is a different, internal ledger.
 * Payroll deductions start with entries in the selected period. Only verified
 * unpaid remainders from earlier PAID payrolls may be carried forward. Prior
 * months that have not been finalized remain attributable to their month.
 * No synthetic cash credit.
 */
const KINDS = ['KASBON', 'MINES', 'TUNJANGAN', 'LAINNYA'];
const KIND_LABELS = { KASBON:'Kasbon', MINES:'Mines', TUNJANGAN:'UM & Transport', LAINNYA:'Utilities lainnya' };
const {utilityKind:classifyUtility, isAllowanceOffset} = require('./allowance-offsets');
function validatePayrollKind(kind, type, category, description, employeeId) {
  const selected = String(kind || 'AUTO').toUpperCase();
  if (!['AUTO','NON_PAYROLL',...KINDS].includes(selected)) throw new Error('Klasifikasi payroll Utilities tidak valid.');
  if (!employeeId && selected !== 'AUTO' && selected !== 'NON_PAYROLL') throw new Error('Pilih pegawai untuk Utilities terkait payroll.');
  // Do not automatically treat an unidentified cash receipt as a payroll refund.
  if (employeeId && type === 'KREDIT' && selected === 'AUTO' &&
      classifyUtility({ category, description }) === 'LAINNYA') {
    throw new Error('KREDIT pegawai harus memilih jenis: KASBON, MINES, TUNJANGAN, LAINNYA atau NON_PAYROLL.');
  }
  return selected;
}
function utilityLedger(db, employeeId, periodStart, periodEnd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(periodStart)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(periodEnd)) || periodStart > periodEnd) {
    throw new Error('Periode Utilities tidak valid.');
  }
  // Refuse recalculation against a paid payroll which has not been backfilled.
  // Without this guard historical employee loans might be deducted twice.
  const missing = db.prepare(`SELECT p.id FROM payroll p
    WHERE p.employee_id = ? AND p.status = 'PAID' AND p.period_end < ?
      AND ABS(p.utilities_deduction_total) > 0.01
      AND NOT EXISTS (SELECT 1 FROM payroll_utility_settlements ps WHERE ps.payroll_id = p.id)
    LIMIT 1`).get(employeeId, periodStart);
  if (missing) throw new Error(`Payroll PAID historis #${missing.id} belum direkonsiliasi. Jalankan migrasi Utilities sebelum Generate ulang.`);
  const cashEntries = db.prepare(`SELECT id, date, category, description, type, amount, payroll_kind, payroll_id, related_utility_id, employee_id
      FROM utilities WHERE employee_id = ? AND date <= ? AND payroll_id IS NULL
      ORDER BY date, id`).all(employeeId, periodEnd);
  // Only completed (PAID) payroll periods may contribute a deferred balance.
  // A charge belonging to an unprocessed August payroll must stay in August,
  // NOT appear in September just because the August payroll has not been paid yet.
  const paidPeriods = db.prepare(`SELECT id, period_start, period_end FROM payroll
      WHERE employee_id = ? AND status = 'PAID' AND period_end < ?
      ORDER BY period_start, id`).all(employeeId, periodStart);
  // Reclassified deferred late charges are an explicit NON-CASH opening debt,
  // not a new Utilities DEBIT or a reversal of an actual historical settlement.
  // Include the original charge once for every later period; later PAID KASBON
  // settlements subtract from it, so any unpaid part survives into future months.
  const priorPaid = db.prepare(`SELECT ps.payroll_kind, ps.amount_signed, p.period_end,
      FALSE AS is_carry_reclassification
      FROM payroll_utility_settlements ps JOIN payroll p ON p.id = ps.payroll_id
      WHERE p.employee_id = ? AND p.status = 'PAID' AND p.period_end < ?
      UNION ALL
      SELECT 'KASBON' AS payroll_kind,
        COALESCE((to_jsonb(a)->>'late_carry_reclassified_to_kasbon')::numeric,0) AS amount_signed,
        p.period_end, TRUE AS is_carry_reclassification
      FROM payroll_manual_adjustments a JOIN payroll p ON p.employee_id=a.employee_id
        AND p.period_start=a.period_start AND p.period_end=a.period_end
      WHERE p.employee_id = ? AND p.status='PAID' AND p.period_end < ?
        AND COALESCE((to_jsonb(a)->>'late_carry_reclassified_to_kasbon')::numeric,0)>0`)
        .all(employeeId, periodStart, employeeId, periodStart);
  const byKind = Object.fromEntries(KINDS.map(kind=>[kind,0]));
  const opening = Object.fromEntries(KINDS.map(kind=>[kind,0]));
  const unprocessedPrior = Object.fromEntries(KINDS.map(kind=>[kind,0]));
  const items = [];
  const cashMap = new Map(cashEntries.map(u=>[String(u.id),u]));
  // A debt that is still waiting for its original month's payroll is not a
  // carry-forward. True deferred balances after a PAID payroll are carried.
  const belongsToPaidPeriod = date => paidPeriods.some(p => p.period_start <= date && date <= p.period_end);
  for (const u of cashEntries) {
    // A back-referenced KREDIT repays that specific charge, not an unrelated
    // "LAINNYA" balance. Legacy unlinked credits require manual audit.
    const source = u.type==='KREDIT' && u.related_utility_id != null ? cashMap.get(String(u.related_utility_id)) : null;
    const offset = isAllowanceOffset(u, source);
    if (offset && u.date < periodStart && belongsToPaidPeriod(u.date)) {
      // Prior PAID settlements use a snapshot. Older cross-linked credits
      // require reconciliation before their debt classification can change.
      const period=paidPeriods.find(p=>p.period_start<=u.date && u.date<=p.period_end);
      const saved=db.prepare('SELECT payload FROM payroll_snapshots WHERE payroll_id = ?').get(period.id);
      let snapshot=saved?.payload; if(typeof snapshot==='string') snapshot=JSON.parse(snapshot);
      if (!snapshot?.utilityDeductionItems?.some(i=>i.allowanceOffset===true && String(i.id)===String(u.id)))
        throw new Error(`KREDIT Tunjangan #${u.id} terkait Payroll PAID #${period.id} perlu audit settlement historis sebelum menghitung saldo baru.`);
    }
    const kind = offset || (source && u.payroll_kind==='AUTO') ? classifyUtility(source) : classifyUtility(u);
    if (!KINDS.includes(kind)) continue;
    // Weekly meal/transport already paid in prior months is not a new salary
    // debt in the current period. The current month's prepaid allowance is
    // reconciled only with its own month.
    if (kind==='TUNJANGAN' && u.date < periodStart) continue;
    const value = Number(u.amount || 0) * (u.type === 'KREDIT' ? -1 : 1);
    if (!Number.isFinite(value)) throw new Error(`Utilities #${u.id}: nominal tidak valid.`);
    if (u.date < periodStart) {
      if (belongsToPaidPeriod(u.date)) opening[kind] += value;
      else unprocessedPrior[kind] += value;
    } else {
      byKind[kind] += value;
      items.push({ id:u.id, date:u.date, category:u.category, description:u.description,
        type:u.type, payrollKind:kind, amount:value,
        ...(offset ? {allowanceOffset:true} : {}),
        ...(u.related_utility_id != null ? {relatedUtilityId:u.related_utility_id} : {}) });
      if (offset) {
        // Two calculation legs, one physical Utilities entry. The debt is
        // reduced and the same allowance is treated as already settled.
        byKind.TUNJANGAN += -value;
        items.push({id:null, offsetUtilityId:u.id, date:u.date, category:'Tunjangan',
          description:u.description, type:'PENYELESAIAN_TUNJANGAN', payrollKind:'TUNJANGAN',
          amount:-value, settledDebtKind:kind, relatedUtilityId:u.related_utility_id});
      }
    }
  }
  for (const paid of priorPaid) {
    const kind = paid.payroll_kind;
    if (kind === 'TUNJANGAN') continue; // previously prepaid monthly allowance is never a future debt or credit
    if (!KINDS.includes(kind)) throw new Error(`Jenis penyelesaian payroll historis tidak dikenali: ${kind}`);
    opening[kind] += (paid.is_carry_reclassification === true ? 1 : -1) * Number(paid.amount_signed || 0);
  }
  for (const kind of KINDS) byKind[kind] += opening[kind];
  // A TUNJANGAN KREDIT records REAL money returned by the employee. If that
  // refund exceeds prepaid meal/transport allowance for the payroll month,
  // the excess is NOT extra wages and must not increase Net Pay (or offset an
  // unrelated KASBON/MINES debt). Keep the original DEBIT and KREDIT lines
  // intact for audit; append a NON-CASH calculation-only balancing item.
  const nonCashAllowance = items.filter(u=>u.type==='PENYELESAIAN_TUNJANGAN').reduce((n,u)=>n+u.amount,0);
  const tunjanganExcessCredit = Math.max(0, nonCashAllowance-byKind.TUNJANGAN);
  if (tunjanganExcessCredit > 0.001) {
    byKind.TUNJANGAN = nonCashAllowance;
    items.push({
      id:null, date:periodEnd, category:'Penyesuaian payroll non-kas',
      description:'Kelebihan KREDIT Tunjangan tidak menambah gaji atau mengurangi utang lain; uang pengembalian tetap tercatat di Utilities.',
      type:'PENYESUAIAN_NON_KAS', payrollKind:'TUNJANGAN',
      amount:tunjanganExcessCredit,
    });
  }
  // Show only the unsettled remainder from completed previous payrolls,
  // never charges reserved for earlier months that have not been paid yet.
  const openingItems = KINDS.filter(kind=>Math.abs(opening[kind]) > 0.001).map(kind=>({
    id:null, date:periodStart, category:KIND_LABELS[kind],
    description:'Saldo belum diselesaikan dari periode sebelumnya',
    type:'SALDO', payrollKind:kind, amount:opening[kind],
  }));
  const utilityDeductionItems = [...openingItems, ...items];
  const utilitiesDeductionTotal = KINDS.reduce((n,kind)=>n+byKind[kind],0);
  const itemTotal = utilityDeductionItems.reduce((n,u)=>n+Number(u.amount||0),0);
  if (Math.abs(itemTotal - utilitiesDeductionTotal) > 0.01) {
    throw new Error('Ledger Utilities tidak seimbang; periksa periode payroll dan penyelesaian historis.');
  }
  return { byKind, opening, unprocessedPrior,
    unprocessedPriorTotal:KINDS.reduce((n,k)=>n+unprocessedPrior[k],0),
    utilityDeductionItems, utilitiesDeductionTotal,
    // Exclude calculation-only adjustments from actual cash DEBIT/KREDIT totals.
    utilityDebitTotal:utilityDeductionItems.filter(u=>u.amount>0 && u.type!=='PENYESUAIAN_NON_KAS' && u.type!=='PENYELESAIAN_TUNJANGAN').reduce((n,u)=>n+u.amount,0),
    utilityCreditTotal:utilityDeductionItems.filter(u=>u.amount<0 && u.type!=='PENYESUAIAN_NON_KAS' && !u.allowanceOffset).reduce((n,u)=>n-u.amount,0),
    tunjanganExcessCredit };
}
/** Never treat an unpaid loan as repaid when earnings are smaller than deductions.
 * Limit payroll settlement to the amount actually offset against earned wages.
 * Any remaining debt is carried to the next period without fake KREDIT.
 */
function capUtilitySettlement(ledger, earned) {
  const available=Math.max(0, Number(earned || 0));
  const byKind={...ledger.byKind};
  const raw=ledger.utilitiesDeductionTotal;
  const deferred=Math.max(0, raw-available);
  if (deferred > 0.001) {
    let outstanding=deferred;
    for (const kind of ['KASBON','MINES','LAINNYA','TUNJANGAN']) {
      const reducible=Math.max(0,byKind[kind]);
      const deduction=Math.min(reducible,outstanding);
      byKind[kind]-=deduction;
      outstanding-=deduction;
      if (outstanding < 0.001) break;
    }
    if (outstanding > 0.01) throw new Error('Penundaan potongan tidak seimbang.');
  }
  const utilityDeductionItems = [...ledger.utilityDeductionItems];
  if (deferred > 0.001) utilityDeductionItems.push({id:null,date:'-',category:'Saldo tertunda',
    description:'Sisa tagihan BELUM dipotong, dibawa ke periode berikutnya',type:'DITUNDA',
    payrollKind:'LAINNYA',amount:-deferred});
  const utilitiesDeductionTotal=KINDS.reduce((n,k)=>n+byKind[k],0);
  return {...ledger, byKind, utilitiesDeductionTotal, utilityDeductionItems, deferredUtilityDebt:deferred};
}
module.exports={ KINDS, KIND_LABELS, classifyUtility, validatePayrollKind, utilityLedger, capUtilitySettlement };
