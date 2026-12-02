'use strict';
const {utilityLedger}=require('./payroll-utilities');
const {weeklyAllowanceStatement}=require('./payroll-weekly-allowance');
const {DEBT_KINDS,utilityKind,offsetDebtKind,sqlKind}=require('./allowance-offsets');
function monthPeriod(date) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('Tanggal pembayaran tidak valid.');
  const d=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date) throw new Error('Tanggal pembayaran tidak valid.');
  return {start:date.slice(0,7)+'-01',end:new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).toISOString().slice(0,10)};
}
function allowanceAvailability(db, employeeId, date) {
  const {start,end}=monthPeriod(date);
  const employee=db.prepare('SELECT * FROM employees WHERE id = ?').get(employeeId);
  if(!employee) throw new Error('Pegawai tidak ditemukan.');
  const ledger=utilityLedger(db,employeeId,start,end);
  const week=weeklyAllowanceStatement({db,employeeId,periodStart:start,periodEnd:end,mealRate:employee.meal_rate,transportRate:employee.transport_rate,utilityItems:ledger.utilityDeductionItems});
  const rate=Number(employee.meal_rate||0)+Number(employee.transport_rate||0);
  const weeks=week.weeks.map(w=>({number:w.number,from:w.from,to:w.to,total:w.total,
    earnedToDate:w.dates.filter(d=>d<=date).length*rate,paid:w.paid,
    remaining:Math.max(0,w.dates.filter(d=>d<=date).length*rate-w.paid)}));
  const totalRemaining=Math.max(0,weeks.reduce((n,w)=>n+w.earnedToDate,0)-week.prepaidTotal);
  // Unallocated legacy payments/refunds: don't assume a week has extra credit.
  return {weeks,ledger,remaining:totalRemaining};
}
// One query for the dropdown, avoiding per-row queries in Vercel's worker.
function listDebitBalances(db,employeeId,date){
  monthPeriod(date);
  return db.prepare(`SELECT d.*,
    COALESCE((SELECT SUM(c.amount) FROM utilities c WHERE c.related_utility_id=d.id AND c.type='KREDIT' AND c.payroll_id IS NULL),0) AS linked_total,
    CASE WHEN ${sqlKind('d')} IN ('KASBON','MINES','LAINNYA') THEN COALESCE((SELECT SUM(GREATEST(ps.amount_signed,0)) FROM payroll_utility_settlements ps JOIN payroll p ON p.id=ps.payroll_id
      WHERE p.employee_id=d.employee_id AND p.status='PAID' AND ps.payroll_kind=${sqlKind('d')} AND p.period_end>=d.date AND p.period_end<=?),0) ELSE 0 END AS prior_settlement
    FROM utilities d WHERE d.employee_id=? AND d.type='DEBIT' AND d.payroll_id IS NULL ORDER BY d.date DESC,d.id DESC`).all(date,employeeId)
    .map(d=>({...d,debt_kind:utilityKind(d),allowance_eligible:!!offsetDebtKind(d),linkedTotal:Number(d.linked_total||0),remaining:Math.max(0,Number(d.amount||0)-Number(d.linked_total||0)-Number(d.prior_settlement||0))}));
}
function sourceAvailable(db, source, date) {
  const linked=db.prepare(`SELECT id,amount FROM utilities WHERE related_utility_id=? AND type='KREDIT' AND payroll_id IS NULL`).all(source.id);
  const linkedTotal=linked.reduce((n,r)=>n+Number(r.amount||0),0);
  const kind=utilityKind(source);
  // Settlement rows are per KIND, not per source debit. For older paid periods,
  // conservatively reserve all relevant settlements; audit is needed if this
  // understates the remainder attributable to this particular source.
  const paid=DEBT_KINDS.includes(kind)?db.prepare(`SELECT COALESCE(SUM(GREATEST(ps.amount_signed,0)),0) AS amount
    FROM payroll_utility_settlements ps JOIN payroll p ON p.id=ps.payroll_id
    WHERE p.employee_id=? AND p.status='PAID' AND ps.payroll_kind=? AND p.period_end>=? AND p.period_end<=?`)
    .get(source.employee_id,kind,source.date,date):null;
  return {linkedTotal,remaining:Math.max(0,Number(source.amount||0)-linkedTotal-Number(paid?.amount||0))};
}
function validateAllowancePayment(db,u,source,body) {
  if(!Number.isSafeInteger(u.amount)||u.amount<=0) throw new Error('Nominal penyelesaian tunjangan harus Rupiah bulat positif.');
  const cash=Number(body.allowance_cash_amount||0);
  if(!Number.isSafeInteger(cash)||cash<0) throw new Error('Nominal transfer aktual tidak valid.');
  if(body.funding_source==='OWNER_ADVANCE') throw new Error('Penyelesaian tunjangan bukan dana talangan Owner.');
  const available=sourceAvailable(db,source,u.date);
  if(body.allowance_expected_linked_total!=null && Number(body.allowance_expected_linked_total)!==available.linkedTotal)
    throw new Error('Saldo tagihan berubah. Muat ulang daftar tagihan sebelum menyimpan.');
  if(u.amount>available.remaining+0.001) throw new Error('Potongan melebihi sisa tagihan yang dapat dipastikan. Jika tagihan historis telah masuk Payroll PAID, audit settlement terlebih dahulu.');
  const availability=allowanceAvailability(db,u.employeeId,u.date);
  const kind=utilityKind(source);
  if(u.amount>Number(availability.ledger.byKind[kind]||0)+0.001) throw new Error('Potongan melebihi saldo utang pegawai yang belum diselesaikan pada periode ini.');
  const requested=body.allowance_week==null||body.allowance_week===''?null:Number(body.allowance_week);
  // For manual legacy imports without an explicit week, validate global balance.
  // Bundled transfers must explicitly select a week so both legs are allocated together.
  if(cash>0&&requested==null) throw new Error('Pilih minggu tunjangan sebelum mencatat transfer sisa.');
  const week=requested!=null?availability.weeks.find(w=>w.number===requested):null;
  if(requested!=null&&!week) throw new Error('Minggu tunjangan tidak valid.');
  const max=week?Math.min(week.remaining,availability.remaining):availability.remaining;
  if(u.amount+cash>max+0.001) throw new Error('Potongan dan transfer melebihi sisa hak tunjangan yang telah diperoleh.');
  return {cash,week,kind};
}
module.exports={monthPeriod,allowanceAvailability,listDebitBalances,sourceAvailable,validateAllowancePayment};
