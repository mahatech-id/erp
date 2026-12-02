/**
 * Unified public payment status. CANCELLED is accepted as a legacy DB value,
 * but all new cancellations and API/Excel output use CANCELED.
 * This does NOT change the payment verification rules for QRIS PAID.
 */
function normalizePaymentStatus(status) {
  return status === 'CANCELLED' ? 'CANCELED' : status;
}
function normalizeTransactionStatus(row) {
  if (!row || row.payment_status !== 'CANCELLED') return row;
  return { ...row, payment_status: 'CANCELED' };
}
function normalizeTransactionStatuses(rows) {
  return rows.map(normalizeTransactionStatus);
}
/** Parameterized SQL filter: old rows remain searchable without a database update. */
function paymentStatusWhere(column, status, params) {
  if (!status) return '';
  if (status === 'CANCELED' || status === 'CANCELLED') {
    params.push('CANCELED', 'CANCELLED');
    return ` AND ${column} IN (?, ?)`;
  }
  params.push(status);
  return ` AND ${column} = ?`;
}
module.exports = { normalizePaymentStatus, normalizeTransactionStatus, normalizeTransactionStatuses, paymentStatusWhere };
