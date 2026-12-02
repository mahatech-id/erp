const { db, getSetting } = require('../db');
const { logAudit } = require('./audit');
const { createHash } = require('node:crypto');
const { actualWorkedMinutes, creditedWorkMinutes, calculateOvertimeMinutes } = require('./attendance-time');
const { utilityLedger, capUtilitySettlement, KINDS } = require('./payroll-utilities');
const { externalSalaryPayments } = require('./payroll-external-payments');
const { weeklyAllowanceStatement } = require('./payroll-weekly-allowance');
const {debtStatement}=require('./payroll-presentation');
const { readManualAdjustment, adjustedEarnings, deferKasbon } = require('./payroll-manual-adjustments');

/** Total pcs dimsum sold by an employee (cashier) on one date — only menu with category = 'Dimsum' counts toward bonus. */
function dimsumPcsForDate(employeeUserId, date) {
  const rows = db.prepare(`
    SELECT ti.quantity, m.pcs_per_unit
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN menu m ON m.id = ti.menu_id
    WHERE t.cashier_id = ? AND t.date = ? AND t.payment_status = 'PAID' AND m.category = 'Dimsum'`).all(employeeUserId, date);
  return rows.reduce((sum, r) => sum + r.quantity * r.pcs_per_unit, 0);
}

/** Per-day breakdown is the single calculation contract for payroll, payslip and corrections. */
function attendanceSummaryForPeriod(employeeId, periodStart, periodEnd) {
  const attendanceRows = db.prepare(`SELECT * FROM attendance WHERE employee_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC`)
    .all(employeeId, periodStart, periodEnd);
  const configuredHours = Number(getSetting('MINIMUM_WORK_HOURS_PER_DAY') || 8);
  const dailyNormalMinutes = (Number.isFinite(configuredHours) && configuredHours > 0 ? configuredHours : 8) * 60;
  const overtimeMinimum = Number(getSetting('MINIMUM_OVERTIME_MINUTES') || 60);
  const dailyBreakdown = attendanceRows.filter(a => a.check_in).map(a => {
    const actualMinutes = actualWorkedMinutes(a.check_in, a.check_out) ?? 0;
    const lateMinutes = Math.max(0, Number(a.late_minutes || 0));
    const creditedMinutes = creditedWorkMinutes({ checkInTime: a.check_in, checkOutTime: a.check_out, lateMinutes });
    const regularMinutes = Math.min(dailyNormalMinutes, creditedMinutes);
    const overtimeEligibleMinutes = Math.max(0, creditedMinutes - dailyNormalMinutes);
    const overtimePaidMinutes = calculateOvertimeMinutes({
      checkInTime: a.check_in, checkOutTime: a.check_out, lateMinutes,
      minimumWorkMinutes: dailyNormalMinutes, minimumOvertimeMinutes: overtimeMinimum,
    });
    return { date: a.date, checkIn: a.check_in, checkOut: a.check_out,
      actualMinutes, lateMinutes, creditedMinutes, regularMinutes,
      overtimeEligibleMinutes, overtimePaidMinutes, status: a.status,
    };
  });
  return {
    attendanceRows, dailyBreakdown, dailyNormalMinutes,
    workedDays: dailyBreakdown.length,
    totalLateMinutes: dailyBreakdown.reduce((n, r) => n + r.lateMinutes, 0),
    totalActualMinutes: dailyBreakdown.reduce((n, r) => n + r.actualMinutes, 0),
    totalCreditedMinutes: dailyBreakdown.reduce((n, r) => n + r.creditedMinutes, 0),
    totalRegularMinutes: dailyBreakdown.reduce((n, r) => n + r.regularMinutes, 0),
    totalWorkMinutes: dailyBreakdown.reduce((n, r) => n + r.regularMinutes, 0),
    totalOvertimeMinutes: dailyBreakdown.reduce((n, r) => n + r.overtimeEligibleMinutes, 0),
    overtimePaidMinutes: dailyBreakdown.reduce((n, r) => n + r.overtimePaidMinutes, 0),
  };
}

function employeeUtilityItems(employeeId, periodStart, periodEnd) {
  return utilityLedger(db, employeeId, periodStart, periodEnd).utilityDeductionItems;
}
function employeeUtilitiesDeduction(employeeId, periodStart, periodEnd) {
  return utilityLedger(db, employeeId, periodStart, periodEnd).utilitiesDeductionTotal;
}

function bonusEvidence(employeeId,userIdForSales,attendanceRows) {
  const bonusThreshold = Number(getSetting('BONUS_THRESHOLD_PCS'));
  const bonusAmount = Number(getSetting('BONUS_AMOUNT'));
  if (!userIdForSales) {
    const user = db.prepare('SELECT id FROM users WHERE employee_id = ? ORDER BY id LIMIT 1').get(employeeId);
    userIdForSales = user && user.id;
  }
  let bonusTotal = 0;
  const bonusDays = [];
  for (const a of attendanceRows) {
    const pcs = userIdForSales ? dimsumPcsForDate(userIdForSales, a.date) : 0;
    if (bonusThreshold > 0 && pcs >= bonusThreshold) {
      bonusTotal += bonusAmount;
      bonusDays.push({ date: a.date, pcs });
    }
  }
  return {bonusTotal,bonusDays,bonusThreshold,bonusAmount};
}

function computePayrollForEmployee({ employeeId, userIdForSales, periodStart, periodEnd }) {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(employeeId);
  if (!employee) throw new Error('Employee tidak ditemukan.');
  const summary = attendanceSummaryForPeriod(employeeId, periodStart, periodEnd);
  const { attendanceRows, dailyBreakdown, workedDays, dailyNormalMinutes } = summary;
  const baseDaily = Number(employee.base_salary || 0);
  const baseTotal = baseDaily * workedDays; // nominal gapok full before credited-hour adjustment
  const gapokEarned = dailyBreakdown.reduce((sum, a) => sum + baseDaily * a.regularMinutes / dailyNormalMinutes, 0);
  // This is the SINGLE adjustment against gross gapok: missing work time + lateness.
  // Never subtract lateness a second time from credited wages.
  const computedLateDeductionTotal = Math.round(Math.max(0, baseTotal - gapokEarned));
  const manualAdjustment = readManualAdjustment(db, employeeId, periodStart, periodEnd);
  // Weekly allowance belongs to the PAYOUT month, including qualifying days
  // from the previous month's unfinished week. Not tied to credited minutes.
  // The same month closing date is used for both adjacent months, preventing
  // Sep 29-30 and Oct 27-31 from being claimed by two payroll periods.
  const ledger = utilityLedger(db, employeeId, periodStart, periodEnd);
  const monthlyMeal = Number(employee.meal_rate || 0) * workedDays;
  const monthlyTransport = Number(employee.transport_rate || 0) * workedDays;
  const weeklyAllowance = weeklyAllowanceStatement({
    db, employeeId, periodStart, periodEnd,
    mealRate:employee.meal_rate, transportRate:employee.transport_rate,
    bookedMealTotal:monthlyMeal, bookedTransportTotal:monthlyTransport,
    utilityItems:ledger.utilityDeductionItems,
  });
  const mealTotal = weeklyAllowance
    ? weeklyAllowance.weeks.reduce((n,w)=>n+Number(w.meal||0),0) : monthlyMeal;
  const transportTotal = weeklyAllowance
    ? weeklyAllowance.weeks.reduce((n,w)=>n+Number(w.transport||0),0) : monthlyTransport;
  if (weeklyAllowance) {
    weeklyAllowance.bookedTotal = mealTotal + transportTotal;
    weeklyAllowance.variance = 0;
    weeklyAllowance.remainingWeekly = weeklyAllowance.weeklyTotal - weeklyAllowance.prepaidTotal;
  }
  const overtimeRatePerHour = Number(employee.overtime_rate || getSetting('OVERTIME_RATE_PER_HOUR') || 0);
  const computedOvertimeTotal = dailyBreakdown.reduce((sum, a) => sum + (a.overtimePaidMinutes / 60) * overtimeRatePerHour, 0);
  const { overtimeTotal, lateDeductionTotal } = adjustedEarnings({
    overtimeComputed:computedOvertimeTotal, lateComputed:computedLateDeductionTotal,
    adjustment:manualAdjustment,
  });
  const {bonusTotal,bonusDays,bonusThreshold,bonusAmount}=bonusEvidence(employeeId,userIdForSales,attendanceRows);
  const grossEarned = baseTotal + mealTotal + transportTotal + bonusTotal + overtimeTotal - lateDeductionTotal;
  const utilitySummary = deferKasbon(capUtilitySettlement(ledger, grossEarned),
    manualAdjustment.kasbonDeferred, periodEnd);
  const { utilityDeductionItems, utilitiesDeductionTotal } = utilitySummary;
  const netPay = grossEarned - utilitiesDeductionTotal;
  const externalPayments = externalSalaryPayments(db, employeeId, periodStart, periodEnd);
  const utilitiesSourceHash = createHash('sha256').update(JSON.stringify({
    items:utilitySummary.utilityDeductionItems, byKind:utilitySummary.byKind,
    deferred:utilitySummary.deferredUtilityDebt, externalPayments, manualAdjustment,
    // Prior-month attendance may affect this month's weekly allowance. A
    // stale payroll must be rejected even if a summary total happens to match.
    weeklyDates:weeklyAllowance?.weeks?.map(w=>({from:w.from,to:w.to,dates:w.dates,meal:w.meal,transport:w.transport})) || [],
  })).digest('hex');
  return {
    employeeId, periodStart, periodEnd, workedDays, baseTotal, gapokEarned,
    mealTotal, transportTotal, bonusTotal, overtimeTotal, lateDeductionTotal,
    utilitiesDeductionTotal, utilityDeductionItems, utilitiesByKind:utilitySummary.byKind,
    utilityDebitTotal:utilitySummary.utilityDebitTotal, utilityCreditTotal:utilitySummary.utilityCreditTotal,
    deferredUtilityDebt:utilitySummary.deferredUtilityDebt,
    // For user-facing explanation only. Never an actual cash/Utilities entry.
    tunjanganExcessCredit:utilitySummary.tunjanganExcessCredit,
    unprocessedPriorUtilities:utilitySummary.unprocessedPrior,
    unprocessedPriorUtilitiesTotal:utilitySummary.unprocessedPriorTotal, utilitiesSourceHash,
    netPay, externalPayments, bonusDays, bonusThreshold, bonusAmount, weeklyAllowance, debtStatement:debtStatement(ledger,utilitySummary), ...summary,
    manualAdjustment, computedOvertimeTotal, computedLateDeductionTotal,
    totalOvertimeMinutes: summary.totalOvertimeMinutes,
    overtimePaidMinutes: summary.overtimePaidMinutes,
    lateDeductionRatePerMinute: baseDaily / dailyNormalMinutes,
    overtimeRatePerHour,
  };
}

const savePayroll = db.transaction((result, actorId) => {
  if (!result || !result.employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(String(result.periodStart)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(result.periodEnd)) || result.periodStart > result.periodEnd) {
    throw new Error('Pegawai atau periode payroll tidak valid.');
  }
  const source = db.prepare('SELECT id FROM employees WHERE id = ? FOR UPDATE').get(result.employeeId);
  if (!source) throw new Error('Karyawan tidak ditemukan.');
  const active = db.prepare(`SELECT id FROM payroll WHERE employee_id = ?
    AND period_start <= ? AND period_end >= ? AND status <> 'CANCELED' LIMIT 1`)
    .get(result.employeeId, result.periodEnd, result.periodStart);
  if (active) throw new Error('Periode bertumpang tindih dengan Payroll aktif. Batalkan payroll sebelumnya sebelum Generate ulang.');
  const later = db.prepare(`SELECT id FROM payroll WHERE employee_id = ? AND status = 'PAID'
    AND period_start > ? LIMIT 1`).get(result.employeeId, result.periodEnd);
  if (later) throw new Error(`Tidak boleh membuat payroll mundur sebelum Payroll PAID #${later.id}. Batalkan dan rekonsiliasi periode sesudahnya dahulu.`);
  result = computePayrollForEmployee({ employeeId: result.employeeId, periodStart: result.periodStart, periodEnd: result.periodEnd });
  const info = db.prepare(`INSERT INTO payroll
    (employee_id, period_start, period_end, base_total, meal_total, transport_total, bonus_total, overtime_total, late_deduction_total, utilities_deduction_total, utilities_source_hash, net_pay, status)
    VALUES (@employee_id,@period_start,@period_end,@base_total,@meal_total,@transport_total,@bonus_total,@overtime_total,@late_deduction_total,@utilities_deduction_total,@utilities_source_hash,@net_pay,'PENDING_APPROVAL')`)
    .run({
      employee_id: result.employeeId, period_start: result.periodStart, period_end: result.periodEnd,
      base_total: result.baseTotal, meal_total: result.mealTotal, transport_total: result.transportTotal,
      bonus_total: result.bonusTotal, overtime_total: result.overtimeTotal, late_deduction_total: result.lateDeductionTotal,
      utilities_deduction_total: result.utilitiesDeductionTotal || 0,
      utilities_source_hash: result.utilitiesSourceHash,
      net_pay: result.netPay,
    });
  logAudit({ actorId, action: 'CREATE', module: 'payroll', recordId: info.lastInsertRowid, newValue: result });
  return db.prepare('SELECT * FROM payroll WHERE id = ?').get(info.lastInsertRowid);
});

/** Never approve or pay an outdated payroll amount after Utilities or attendance change. */
function assertPayrollMatchesCurrent(row) {
  const current = computePayrollForEmployee({
    employeeId: row.employee_id, periodStart: row.period_start, periodEnd: row.period_end,
  });
  if (row.utilities_source_hash && row.utilities_source_hash !== current.utilitiesSourceHash) {
    throw new Error('Rincian/saldo Utilities berubah dari saat payroll disimpan. Batalkan lalu Generate ulang.');
  }
  for (const [column, key] of [
    ['base_total', 'baseTotal'], ['meal_total', 'mealTotal'],
    ['transport_total', 'transportTotal'], ['bonus_total', 'bonusTotal'],
    ['overtime_total', 'overtimeTotal'], ['late_deduction_total', 'lateDeductionTotal'],
    ['utilities_deduction_total', 'utilitiesDeductionTotal'], ['net_pay', 'netPay'],
  ]) {
    if (Math.abs(Number(row[column] || 0) - Number(current[key] || 0)) > 0.51) {
      throw new Error('Nominal payroll sudah berubah dari formula/data terbaru. Batalkan payroll lama, lalu Hitung dan Simpan ulang.');
    }
  }
  return current;
}

const approvePayroll = db.transaction(({ payrollId, actorId }) => {
  const row = db.prepare('SELECT * FROM payroll WHERE id = ? FOR UPDATE').get(payrollId);
  if (!row) throw new Error('Payroll tidak ditemukan.');
  if (row.status !== 'PENDING_APPROVAL') throw new Error('Hanya Payroll PENDING_APPROVAL yang dapat di-approve. Payroll CANCELED tidak bisa diaktifkan kembali.');
  assertPayrollMatchesCurrent(row);
  db.prepare(`UPDATE payroll SET status = 'APPROVED', approved_by = ? WHERE id = ? AND status = 'PENDING_APPROVAL'`).run(actorId, payrollId);
  logAudit({ actorId, action: 'APPROVE', module: 'payroll', recordId: payrollId, oldValue: { status: row.status }, newValue: { status: 'APPROVED' } });
  return db.prepare('SELECT * FROM payroll WHERE id = ?').get(payrollId);
});

function buildPayslipData(payrollRow) {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(payrollRow.employee_id);
  const summary = attendanceSummaryForPeriod(payrollRow.employee_id, payrollRow.period_start, payrollRow.period_end);
  const manualAdjustment=readManualAdjustment(db,payrollRow.employee_id,payrollRow.period_start,payrollRow.period_end);
  const rawLedger=utilityLedger(db, payrollRow.employee_id, payrollRow.period_start, payrollRow.period_end);
  const ledger = deferKasbon(capUtilitySettlement(rawLedger,
    ['base_total','meal_total','transport_total','bonus_total','overtime_total'].reduce((n,k)=>n+Number(payrollRow[k]||0),0)
     - Number(payrollRow.late_deduction_total||0)),manualAdjustment.kasbonDeferred,payrollRow.period_end);
  const { utilityDeductionItems } = ledger;
  return {
    payslipFormatVersion: 3, debtStatement:debtStatement(rawLedger,ledger),
    payrollId: payrollRow.id, employeeName: employee ? employee.name : 'Karyawan',
    periodStart: payrollRow.period_start, periodEnd: payrollRow.period_end,
    status: payrollRow.status, ...summary, manualAdjustment,
    ...(Number(payrollRow.bonus_total||0)>0 ? (()=>{const {bonusDays,bonusThreshold,bonusAmount}=bonusEvidence(payrollRow.employee_id,null,summary.attendanceRows);return {bonusDays,bonusThreshold,bonusAmount};})() : {}),
    computedOvertimeTotal:Number(payrollRow.overtime_total||0)-manualAdjustment.overtimeExtra,
    computedLateDeductionTotal:Number(payrollRow.late_deduction_total||0)+manualAdjustment.lateCorrection+manualAdjustment.lateDeferred-manualAdjustment.lateCarryIn,
    baseTotal: Number(payrollRow.base_total || 0), mealTotal: Number(payrollRow.meal_total || 0),
    transportTotal: Number(payrollRow.transport_total || 0), bonusTotal: Number(payrollRow.bonus_total || 0),
    overtimeTotal: Number(payrollRow.overtime_total || 0), lateDeductionTotal: Number(payrollRow.late_deduction_total || 0),
    utilitiesDeductionTotal: Number(payrollRow.utilities_deduction_total || 0),
    netPay: Number(payrollRow.net_pay || 0), utilityDeductionItems,
    utilitiesByKind: ledger.byKind, utilityDebitTotal:ledger.utilityDebitTotal,
    utilityCreditTotal:ledger.utilityCreditTotal, deferredUtilityDebt:ledger.deferredUtilityDebt,
    tunjanganExcessCredit:ledger.tunjanganExcessCredit,
    bankTransferAmount:payrollRow.bank_transfer_amount == null ? null : Number(payrollRow.bank_transfer_amount),
    externalPayments: externalSalaryPayments(db, payrollRow.employee_id, payrollRow.period_start, payrollRow.period_end),
    weeklyAllowance: employee ? weeklyAllowanceStatement({
      db, employeeId:payrollRow.employee_id,periodStart:payrollRow.period_start,periodEnd:payrollRow.period_end,
      mealRate:employee.meal_rate,transportRate:employee.transport_rate,
      bookedMealTotal:Number(payrollRow.meal_total||0),bookedTransportTotal:Number(payrollRow.transport_total||0),
      utilityItems:utilityDeductionItems,
    }) : null,
    baseDailyRate: employee ? Number(employee.base_salary || 0) : null,
    mealDailyRate: employee ? Number(employee.meal_rate || 0) : null,
    transportDailyRate: employee ? Number(employee.transport_rate || 0) : null,
    overtimeRatePerHour: Number(employee?.overtime_rate || getSetting('OVERTIME_RATE_PER_HOUR') || 0),
  };
}
function payslipDataForPayroll(payrollRow) {
  if (payrollRow.status === 'PAID' || payrollRow.status === 'CANCELED') {
    let saved;
    try {
      saved = db.prepare('SELECT payload, paid_at FROM payroll_snapshots WHERE payroll_id = ?').get(payrollRow.id);
    } catch (err) {
      // Older installations may not yet have run the additive snapshot migration.
      // Allow a *clearly labelled legacy* payslip download; do not claim its
      // mutable details are an immutable PAID snapshot.
      if (err.code !== '42P01' || !/payroll_snapshots/i.test(String(err.message || ''))) throw err;
      console.warn('[payslip] payroll_snapshots belum tersedia; gunakan legacy payslip. Jalankan migrasi 20261029.');
    }
    if (saved) {
      const payload = (typeof saved.payload === 'string' ? JSON.parse(saved.payload) : saved.payload);
      return { ...payload, status: payrollRow.status,
        paidAt: payload.historicalImport ? null : saved.paid_at,
        historicalImportedAt: payload.historicalImport ? saved.paid_at : null, isSnapshot: true };
    }
    if (payrollRow.status === 'CANCELED') throw new Error('Payroll dibatalkan dan tidak mempunyai arsip Payslip PAID.');
    return { ...buildPayslipData(payrollRow), payslipFormatVersion:undefined, legacyWithoutSnapshot: true };
  }
  return buildPayslipData(payrollRow);
}

// Old canceled PAID payrolls keep their real bank-transfer amount, not a fictional refund.
function previousBankTransfers(employeeId, periodStart, periodEnd) {
  const list = db.prepare(`SELECT c.prior_net_pay, c.prior_transfer_amount
    FROM payroll_cancellations c JOIN payroll p ON p.id = c.payroll_id
    WHERE p.employee_id = ? AND p.period_start = ? AND p.period_end = ?
      AND c.transfer_status = 'SUDAH_TRANSFER'`).all(employeeId, periodStart, periodEnd);
  return list.reduce((n, c) => n + Number(c.prior_transfer_amount == null ? c.prior_net_pay : c.prior_transfer_amount), 0);
}

const markPaid = db.transaction(({ payrollId, actorId, transferConfirmed, transferAmount }) => {
  if (transferConfirmed !== true) throw new Error('Konfirmasi transfer bank wajib sebelum Mark Paid.');
  // Same lock order as allowance entry: employee first, then payroll row.
  const candidate=db.prepare('SELECT * FROM payroll WHERE id = ?').get(payrollId);
  if(!candidate)throw new Error('Payroll tidak ditemukan.');
  db.prepare('SELECT * FROM employees WHERE id = ? FOR UPDATE').get(candidate.employee_id);
  const row = db.prepare('SELECT * FROM payroll WHERE id = ? FOR UPDATE').get(payrollId);
  if (!row) throw new Error('Payroll tidak ditemukan.');
  if (row.status !== 'APPROVED') throw new Error('Payroll harus di-approve dahulu.');
  const current = assertPayrollMatchesCurrent(row);
  const transferBefore = previousBankTransfers(row.employee_id, row.period_start, row.period_end);
  const externalPayments = externalSalaryPayments(db, row.employee_id, row.period_start, row.period_end);
  const due = Number(row.net_pay) - transferBefore - externalPayments.netPaid;
  const amount = Number(transferAmount);
  if (transferAmount === undefined || transferAmount === null || !Number.isFinite(amount) || amount < 0 || Math.abs(amount - Math.max(0, due)) > 0.51) {
    throw new Error(`Nominal transfer tidak cocok. Sisa transfer yang diperlukan Rp${Math.round(Math.max(0,due)).toLocaleString('id-ID')}.`);
  }
  const snapshot = buildPayslipData(row);
  const detailTotal = snapshot.utilityDeductionItems.reduce((n, item) => n + Number(item.amount || 0), 0);
  if (Math.abs(detailTotal - Number(row.utilities_deduction_total || 0)) > 0.01) {
    throw new Error('Rincian Utilities berubah sejak payroll disimpan. Hitung ulang sebelum Mark Paid.');
  }
  db.prepare(`INSERT INTO payroll_snapshots (payroll_id, payload, paid_at)
    VALUES (?, ?::jsonb, NOW()) ON CONFLICT (payroll_id) DO NOTHING`)
    .run(payrollId, JSON.stringify({ ...snapshot, status:'PAID', snapshotVersion:3,
      bonusDays:current.bonusDays, bonusThreshold:current.bonusThreshold, bonusAmount:current.bonusAmount,
      bankTransferAmount:amount, previousBankTransfers:transferBefore,
      externalPayments, transferDifference:due }));
  for (const kind of KINDS) {
    const signed = Number(current.utilitiesByKind[kind] || 0);
    if (Math.abs(signed) < 0.001) continue;
    db.prepare(`INSERT INTO payroll_utility_settlements
      (payroll_id, employee_id, payroll_kind, amount_signed, period_start, period_end)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (payroll_id, payroll_kind) DO NOTHING`)
      .run(payrollId, row.employee_id, kind, signed, row.period_start, row.period_end);
  }
  db.prepare(`UPDATE payroll SET status = 'PAID', bank_transfer_amount = ? WHERE id = ?`)
    .run(amount, payrollId);
  // IMPORTANT: a deduction is INTERNAL settlement, never a Utilities KREDIT cash receipt.
  logAudit({ actorId, action:'UPDATE', module:'payroll', recordId:payrollId,
    oldValue:{status:'APPROVED'}, newValue:{status:'PAID', utilitiesSettlement:current.utilitiesByKind,
      noUtilityCashCredit:true, bankTransferAmount:amount, previousBankTransfers:transferBefore, externalPayments} });
  return db.prepare('SELECT * FROM payroll WHERE id = ?').get(payrollId);
});

/** Admin cancellation rolls back ONLY app-generated settlement rows, never external bank transfers.
 * Preserve original payroll/snapshot and permanent cancellation record for audit/regeneration.
 */
const cancelPayroll = db.transaction(({ payrollId, actorId, reason, transferStatus }) => {
  const why = String(reason || '').trim();
  if (why.length < 5 || why.length > 500) throw new Error('Alasan pembatalan wajib diisi (5–500 karakter).');
  const row = db.prepare('SELECT * FROM payroll WHERE id = ? FOR UPDATE').get(payrollId);
  if (!row) throw new Error('Payroll tidak ditemukan.');
  if (row.status === 'CANCELED') throw new Error('Payroll ini sudah dibatalkan.');
  // An older PAID settlement may already be included in a newer PAID payroll.
  // Undo them in reverse chronological order, or the newer snapshot becomes invalid.
  if (row.status === 'PAID') {
    const newer = db.prepare(`SELECT id FROM payroll WHERE employee_id = ? AND status = 'PAID'
      AND period_start > ? ORDER BY period_start ASC LIMIT 1`).get(row.employee_id, row.period_end);
    if (newer) throw new Error(`Batalkan Payroll PAID periode lebih baru #${newer.id} terlebih dahulu agar saldo pelunasan tetap konsisten.`);
  }
  const chosen = row.status === 'PAID' ? transferStatus : 'BELUM_TRANSFER';
  if (!['BELUM_TRANSFER','SUDAH_TRANSFER'].includes(chosen)) {
    throw new Error('Konfirmasi apakah gaji PAID sudah benar-benar ditransfer.');
  }
  // A reference to a linked Utilities row can only be an automatic payroll recovery.
  const linkedCredits = db.prepare('SELECT * FROM utilities WHERE payroll_id = ? FOR UPDATE').all(payrollId);
  if (linkedCredits.some(u => u.type !== 'KREDIT' || String(u.employee_id) !== String(row.employee_id))) {
    throw new Error('Ada Utilities terkait payroll yang tidak sesuai. Pembatalan dihentikan untuk audit.');
  }
  if (linkedCredits.length > 1) throw new Error('Ditemukan lebih dari satu KREDIT payroll. Butuh audit manual.');
  db.prepare(`INSERT INTO payroll_cancellations
    (payroll_id, actor_id, previous_status, prior_net_pay, prior_transfer_amount, transfer_status, reason, prior_payroll, reversed_utility_credit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb)`)
    .run(payrollId, actorId || null, row.status, Number(row.net_pay || 0),
      Number(row.bank_transfer_amount == null ? row.net_pay : row.bank_transfer_amount),
      chosen, why, JSON.stringify(row), linkedCredits.length ? JSON.stringify(linkedCredits[0]) : null);
  // Only legacy app-generated fake cash credits may be deleted on cancellation;
  // manual Utilities entries are immutable here, and prior settlements become
  // inactive automatically once the payroll is CANCELED (status-scoped query).
  if (linkedCredits.length) db.prepare('DELETE FROM utilities WHERE payroll_id = ?').run(payrollId);
  db.prepare("UPDATE payroll SET status = 'CANCELED' WHERE id = ? AND status <> 'CANCELED'").run(payrollId);
  logAudit({ actorId, action: 'CANCEL', module: 'payroll', recordId: payrollId,
    oldValue: row, newValue: { status: 'CANCELED', reason: why, transferStatus: chosen,
      removedAutoCreditId: linkedCredits[0]?.id || null } });
  return { ok: true, payrollId: row.id, status: 'CANCELED', transferStatus: chosen,
    oldNetPay: Number(row.net_pay || 0), reversedAutoCredit: linkedCredits.length > 0,
    internalSettlementReleased:true,
    bankTransferNotReversed: chosen === 'SUDAH_TRANSFER' };
});

/** Legacy hard-delete is disabled: preserve finance history through cancelPayroll. */
function deletePayroll() {
  throw new Error('Penghapusan permanen payroll dinonaktifkan. Gunakan Batalkan Payroll dengan alasan agar riwayat tetap tersimpan.');
}

/** Legacy API: archive is retained indefinitely, including prior years. */
function purgeOldYearPayroll() { return 0; }

module.exports = {
  computePayrollForEmployee, savePayroll, approvePayroll, markPaid, cancelPayroll, deletePayroll,
  purgeOldYearPayroll, dimsumPcsForDate, attendanceSummaryForPeriod, employeeUtilitiesDeduction, employeeUtilityItems, buildPayslipData, payslipDataForPayroll,
};
