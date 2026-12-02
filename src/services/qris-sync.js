/**
 * Reconciles local QRIS transactions against QRIS Interactive mutation data.
 * There is intentionally NO Winpay/SpeedCash API call in this file.
 */
const { db, getSetting } = require('../db');
const qrisInteractive = require('./qris-interactive');
const { updateQrisStatus } = require('./pos');
const { logAudit } = require('./audit');

function getTrx(id) { return db.prepare('SELECT * FROM transactions WHERE id = ?').get(id); }
function sameAmount(providerValue, expected) {
  const a = Number(providerValue);
  return Number.isFinite(a) && Math.round(a) === Math.round(Number(expected));
}

function settle(trxId, { status, referenceNo, amount, actorId = null, source, providerVerified = false }) {
  if (status === 'CANCELLED') status = 'CANCELED';
  const trx = getTrx(trxId);
  if (!trx) return trx;
  const latePayment = status === 'PAID' && ['CANCELED', 'CANCELLED'].includes(trx.payment_status) && providerVerified;
  if (trx.payment_status !== 'PENDING' && !latePayment) return trx;
  if (status === 'PAID') {
    if (amount !== undefined && amount !== null && !sameAmount(amount, trx.grand_total)) {
      logAudit({ actorId, action: 'UPDATE', module: 'qris_amount_mismatch', recordId: trx.id,
        newValue: { source, expected: trx.grand_total, providerAmount: amount, referenceNo } });
      return trx;
    }
    try {
      const updated = updateQrisStatus({ transactionId: trx.id, status: 'PAID', qrisReference: referenceNo || null, actorId, allowCanceledRecovery: latePayment });
      logAudit({ actorId, action: 'UPDATE', module: latePayment ? 'qris_paid_after_cancel' : 'qris_paid', recordId: trx.id, newValue: { source, referenceNo } });
      return updated;
    } catch { return getTrx(trxId); }
  }
  if (status === 'FAILED' || status === 'CANCELED') {
    try { return updateQrisStatus({ transactionId: trx.id, status, qrisReference: referenceNo || null, actorId }); }
    catch { return getTrx(trxId); }
  }
  return trx;
}

async function syncFromProvider(trxId, { actorId = null, source = 'poll' } = {}) {
  const trx = getTrx(trxId);
  if (!trx || !['PENDING','CANCELED','CANCELLED'].includes(trx.payment_status) || trx.payment_method !== 'QRIS') return { transaction: trx, provider: null };
  if (!trx.qris_qr_content) return { transaction: trx, provider: null };

  let result = null;
  // Provider-generated dynamic invoice: verify this exact invoice/refNo, never match
  // a different transaction merely because it has the same amount.
  if (trx.qris_contract_id && trx.qris_reference && trx.qris_merchant_mid) {
    // Immutable invoice-origin merchant prevents wrong-branch/rotated-MID checks.
    const checked = await qrisInteractive.checkAppInvoicePayment(trx.qris_contract_id, trx.qris_reference, trx.qris_merchant_mid);
    if (checked?.paid && String(checked.invoiceId) === String(trx.qris_contract_id)
        && sameAmount(checked.amount, trx.grand_total) && checked.referenceNo) {
      result = { rrn: checked.referenceNo, invoice_id: checked.invoiceId, amount: checked.amount,
        transaction_id: checked.referenceNo, status: 'success', raw: checked.raw };
    } else {
      // A timeout or an unknown response is NOT evidence the invoice is unpaid.
      // Allow CANCELED only after the QR expired, a grace period elapsed, and the
      // provider explicitly reports this exact invoice as unpaid/expired.
      const expiredAt = Date.parse(trx.qris_expires_at || '');
      const providerData = checked?.raw?.data || {};
      const explicitUnpaid = ['unpaid', 'expired'].includes(String(
        providerData.qris_status || providerData.payment_status || providerData.paymentStatus || providerData.status || ''
      ).toLowerCase());
      const confirmedInvoice = checked?.raw?.data?.invoiceId || checked?.raw?.data?.invoice_id || checked?.raw?.data?.invid;
      const identityMatches = confirmedInvoice && String(confirmedInvoice) === String(trx.qris_contract_id);
      if (trx.payment_status === 'PENDING' && Number.isFinite(expiredAt)
          && Date.now() >= expiredAt + 2 * 60000 && explicitUnpaid && identityMatches) {
        const canceled = settle(trx.id, { status: 'CANCELED', actorId, source: 'provider-confirmed-expiry' });
        logAudit({ actorId, action: 'UPDATE', module: 'qris_expired_unpaid', recordId: trx.id,
          newValue: { source, invoiceId: trx.qris_contract_id, expiresAt: trx.qris_expires_at } });
        return { transaction: canceled, provider: checked.raw };
      }
      return { transaction: trx, provider: checked ? checked.raw : null };
    }
  } else {
    // Never settle by amount/time alone: two customers can pay the same amount.
    // Historic QRIS without a provider invoice *or origin MID* needs manual verification.
    return { transaction: trx, provider: null };
  }
  if (result) {
    const referenceNo = result.rrn || result.invoice_id || result.transaction_id || trx.trx_no;
    // Never let the same provider mutation settle two POS transactions.
    const claimed = db.prepare(`SELECT id FROM transactions
      WHERE payment_status = 'PAID' AND qris_reference = ? AND id <> ? LIMIT 1`).get(String(referenceNo), trx.id);
    if (claimed) return { transaction: trx, provider: null };
    const transaction = settle(trx.id, {
      status: 'PAID',
      referenceNo: String(referenceNo),
      amount: result.amount,
      actorId,
      source,
      providerVerified: true,
    });
    return { transaction, provider: result };
  }
  return { transaction: trx, provider: null };
}

let reconcilerRunning = false;
async function reconcilePendingQris() {
  if (reconcilerRunning) return;
  reconcilerRunning = true;
  try {
    if (!getSetting('QRIS_INTERACTIVE_APP_EMAIL')) return;
    const rows = db.prepare(`SELECT id, qris_expires_at FROM transactions
      WHERE payment_method = 'QRIS'
        AND qris_qr_content IS NOT NULL
        AND ((payment_status = 'PENDING' AND created_at::timestamptz >= NOW() - INTERVAL '1 day')
          OR (payment_status IN ('CANCELED','CANCELLED') AND created_at::timestamptz >= NOW() - INTERVAL '3 days'))`).all();
    for (const row of rows) {
      try {
        await syncFromProvider(row.id, { source: 'reconciler' });
        // Expiry is NOT proof that the invoice was unpaid. Keep PENDING
        // until provider confirms, including late-settled payments.
      } catch (e) {
        logAudit({ actorId: null, action: 'UPDATE', module: 'qris_reconcile_error', recordId: row.id, newValue: { message: e.message } });
      }
    }
  } finally { reconcilerRunning = false; }
}

function startQrisReconciler() {
  const seconds = Math.max(10, Number(getSetting('QRIS_RECONCILE_SECONDS')) || 20);
  const timer = setInterval(() => { reconcilePendingQris().catch(() => {}); }, seconds * 1000);
  timer.unref();
  return timer;
}

module.exports = { settle, syncFromProvider, reconcilePendingQris, startQrisReconciler, sameAmount };
