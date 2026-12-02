// Rupiah-only historical import pricing. Do not use floating-point decimals
// for paid_amount/net_revenue: Rp22.125 means twenty-two thousand one hundred
// twenty-five Rupiah, not twenty-two point one-two-five Rupiah.
function parseBulkRupiah(value, field) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  let raw = String(value).trim().replace(/^Rp\s*/i, '').replace(/\s+/g, '');
  // Accept integers and properly grouped thousands (22.125 / 22,125).
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(raw)) raw = raw.replace(/[.,]/g, '');
  if (!/^\d+$/.test(raw)) throw new Error(`${field} harus nominal Rupiah bulat, contoh 22125 atau 22.125.`);
  const amount = Number(raw);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error(`${field} tidak valid.`);
  return amount;
}

function resolveBulkPayment({ method, paidAmount, netRevenue, offlineTotal }) {
  if (!['CASH', 'QRIS'].includes(method)) throw new Error('Metode pembayaran Bulk tidak valid.');
  if (!Number.isSafeInteger(offlineTotal) || offlineTotal < 0) throw new Error('Harga menu atau Add On harus berupa Rupiah bulat.');
  const uploadedPaid = parseBulkRupiah(paidAmount, 'paid_amount');
  const explicitNet = parseBulkRupiah(netRevenue, 'net_revenue');
  // QRIS paid_amount historically was ignored. For merchants, it must
  // represent the real transfer/settlement when present.
  const bulkNetRevenue = explicitNet ?? (method === 'QRIS' ? uploadedPaid : null);
  const actualTotal = bulkNetRevenue ?? offlineTotal;
  const payment = { method, status: 'PAID' };
  if (method === 'CASH') {
    payment.paid_amount = uploadedPaid ?? actualTotal;
    if (payment.paid_amount < actualTotal) throw new Error(`paid_amount (${payment.paid_amount}) kurang dari pendapatan aktual (${actualTotal}).`);
  } else {
    payment.paid_amount = actualTotal;
  }
  return { payment, bulkNetRevenue };
}

module.exports = { parseBulkRupiah, resolveBulkPayment };
