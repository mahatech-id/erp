const express = require('express');
// Export the Router immediately, before loading services that may have circular imports.
const router = express.Router();
module.exports = router;
const { db, getSetting } = require('../db');
const { requirePermission } = require('../middleware/rbac');
const { createTransaction, updateQrisStatus, voidTransaction, normalizeTransactionDate } = require('../services/pos');
const { parseCsv } = require('../services/csv');
const { sendSingleSheetXlsx, readExcelRows, sendTemplateXlsx } = require('../services/excel');
const { logAudit } = require('../services/audit');
const qris = require('../services/qris');
const { syncFromProvider, settle } = require('../services/qris-sync');
const { resolveBulkPayment } = require('../services/bulk-pricing');
const { normalizeTransactionStatus, normalizeTransactionStatuses, paymentStatusWhere } = require('../services/payment-status');


const POS_STOCK_POLICY_VERSION = '20261118-sale-negative-v2';
router.post('/checkout', requirePermission('pos.use'), (req, res) => {
  res.setHeader('X-POS-Stock-Policy', POS_STOCK_POLICY_VERSION);
  const { items, payment, discount, idempotencyKey } = req.body;
  try {
    const { transaction, idempotent } = createTransaction({
      items, payment, discount, idempotencyKey,
      cashierId: req.session.userId,
      allowNegativeStock: true,
    });
    res.json({ transaction, idempotent });
  } catch (e) {
    console.error('[pos/checkout]', { stockPolicy: POS_STOCK_POLICY_VERSION, code: e.code || 'CHECKOUT_FAILED', message: e.message });
    if (e.code === 'INSUFFICIENT_STOCK') return res.status(409).json({ error: e.message, code: e.code, shortages: e.shortages });
    if (e.code === 'INSUFFICIENT_PAYMENT') return res.status(400).json({ error: e.message, code: e.code });
    res.status(400).json({ error: e.message });
  }
});

// Admin: manual transaction entry, optionally back-dated or future-dated
router.post('/manual', requirePermission('transactions.manual'), (req, res) => {
  const { items, payment, discount, idempotencyKey, transactionDate, transactionTime } = req.body;
  try {
    // The selected manual-sale date is authoritative for BOTH transactions.date
    // and the TRX-YYYYMMDD sequence. Do not substitute the server entry date.
    const manualDate = transactionDate == null || String(transactionDate).trim() === ''
      ? undefined
      : normalizeTransactionDate(transactionDate);
    const { transaction } = createTransaction({
      items, payment, discount, idempotencyKey, type: 'MANUAL',
      // Manual input is a real stock-bearing sale; historically the UI
      // permitted backdated sales even when present-day stock is negative.
      allowNegativeStock: true,
      cashierId: req.session.userId,
      transactionDate: manualDate, transactionTime,
    });
    res.json(transaction);
  } catch (e) {
    if (e.code === 'INSUFFICIENT_PAYMENT') return res.status(400).json({ error: e.message, code: e.code });
    res.status(400).json({ error: e.message });
  }
});

router.get('/manual/bulk/template.xlsx', requirePermission('transactions.manual'), async (req, res) => {
  try {
    await sendTemplateXlsx(res, 'template_bulk_transaksi_manual.xlsx', 'Transaksi Manual', [
      { header: 'date', key: 'date', width: 14 }, { header: 'time', key: 'time', width: 12 },
      { header: 'menu_name', key: 'menu_name', width: 30 }, { header: 'quantity', key: 'quantity', width: 12 },
      { header: 'variants', key: 'variants', width: 32 },
      { header: 'addons', key: 'addons', width: 38 }, { header: 'addon_prices', key: 'addon_prices', width: 38 },
      { header: 'payment_method', key: 'payment_method', width: 16 }, { header: 'paid_amount', key: 'paid_amount', width: 16 },
      { header: 'net_revenue', key: 'net_revenue', width: 18 }, { header: 'merchant', key: 'merchant', width: 18 },
      { header: 'notes', key: 'notes', width: 30 }
    ]);
  } catch (e) { res.status(500).json({ error: 'Gagal membuat template: ' + e.message }); }
});

// One cell uses the same "Nama x Qty, Nama x Qty" syntax as Dimsum variants.
// Prices are explicitly uploaded in IDR per add-on unit, not looked up from master prices.
function parseBulkQuantities(value, label) {
  if (!String(value || '').trim()) return [];
  const result = [];
  for (const part of String(value).split(',')) {
    const match = part.trim().match(/^(.+?)\s*[x×]\s*(\d+)$/i);
    if (!match || !match[1].trim() || Number(match[2]) < 1) throw new Error(`${label}: gunakan format Nama x 1, Nama Lain x 2.`);
    const name = match[1].trim();
    if (result.some(a => a.name.toLowerCase() === name.toLowerCase())) throw new Error(`${label}: nama "${name}" berulang.`);
    result.push({ name, quantity: Number(match[2]) });
  }
  return result;
}
function parseBulkAddonPrices(value) {
  if (!String(value || '').trim()) return new Map();
  const prices = new Map();
  for (const part of String(value).split(',')) {
    const match = part.trim().match(/^(.+?)\s*:\s*(?:Rp\s*)?([\d.]+)$/i);
    if (!match) throw new Error('addon_prices: gunakan format Mozzarella: 3000, Chili Oil: 2000.');
    const name = match[1].trim().toLowerCase();
    const price = Number(match[2].replace(/\./g, ''));
    if (!name || !Number.isSafeInteger(price) || price < 0 || prices.has(name)) throw new Error('addon_prices berisi nama duplikat atau harga tidak valid.');
    prices.set(name, price);
  }
  return prices;
}

// CSV/XLSX rows are not necessarily in transaction-time order. Assign daily
// TRX-YYYYMMDD-NNNN numbers in chronological order for each new import.
// Preserve original file positions for accurate per-row validation errors.
function sortBulkRows(rows) {
  return rows.map((value, index) => ({ value, sourceRow: index + 2, index }))
    .sort((a, b) => {
      const aDate = String(a.value.date || '').trim();
      const bDate = String(b.value.date || '').trim();
      const aTime = String(a.value.time || '').trim();
      const bTime = String(b.value.time || '').trim();
      const aSortable = /^\d{4}-\d{2}-\d{2}$/.test(aDate) && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(aTime);
      const bSortable = /^\d{4}-\d{2}-\d{2}$/.test(bDate) && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(bTime);
      // Unsortable rows keep their position; do not silently rewrite dates.
      if (!aSortable && !bSortable) return a.index - b.index;
      if (!aSortable) return 1;
      if (!bSortable) return -1;
      const as = `${aDate}T${aTime.padStart(5, '0')}`;
      const bs = `${bDate}T${bTime.padStart(5, '0')}`;
      return as.localeCompare(bs) || a.index - b.index;
    });
}

// Bulk historical sales: QRIS paid_amount denotes actual net merchant receipt;
// CASH paid_amount remains cash tender. net_revenue overrides either method.
// Each CSV/XLSX row creates one separate transaction; no stock movement.
router.post('/manual/bulk', requirePermission('transactions.manual'), async (req, res) => {
  const { csv, xlsxBase64 } = req.body;
  if (!csv && !xlsxBase64) return res.status(400).json({ error: 'File Excel kosong.' });
  let rows;
  try { rows = xlsxBase64 ? await readExcelRows(xlsxBase64) : parseCsv(csv).rows; }
  catch (e) { return res.status(400).json({ error: 'File Excel tidak valid: ' + e.message }); }
  const created = [];
  const errors = [];
  const getMenuByName = db.prepare('SELECT * FROM menu WHERE LOWER(name) = LOWER(?) AND active = 1');
  const getAddonByName = db.prepare('SELECT id FROM addons WHERE LOWER(name) = LOWER(?) ORDER BY active DESC, id LIMIT 1');

  sortBulkRows(rows).forEach(({ value: r, sourceRow }) => {
    try {
      const date = r.date || undefined;
      const time = r.time || undefined;
      const menuName = r.menu_name || r.menu;
      const quantity = Number(r.quantity);
      const method = (r.payment_method || 'CASH').toUpperCase() === 'QRIS' ? 'QRIS' : 'CASH';
      const merchant = String(r.merchant || '').trim();
      if (merchant.length > 64) throw new Error('merchant maksimal 64 karakter.');
      const notes = [r.notes, merchant ? `Merchant: ${merchant}` : ''].filter(Boolean).join(' | ') || undefined;
      if (!menuName || !Number.isFinite(quantity) || quantity <= 0) {
        throw new Error('menu_name dan quantity (>0) wajib diisi.');
      }
      const menu = getMenuByName.get(menuName);
      if (!menu) throw new Error(`Menu "${menuName}" tidak ditemukan/aktif.`);

      const variants = parseBulkQuantities(r.variants, 'variants');
      const addons = parseBulkQuantities(r.addons, 'addons');
      const prices = parseBulkAddonPrices(r.addon_prices);
      if (addons.length !== prices.size || addons.some(a => !prices.has(a.name.toLowerCase()))) {
        throw new Error('Setiap Add On harus memiliki harga per unit di addon_prices (nama harus sama).');
      }
      if (variants.some(v => !['Dimsum', 'Ekado', 'Lumpia'].includes(v.name))) throw new Error('Varian hanya boleh Dimsum, Ekado, atau Lumpia.');
      const bulkAddons = addons.map(a => ({ ...a, price: prices.get(a.name.toLowerCase()), addon_id: getAddonByName.get(a.name)?.id || null }));
      const addonTotal = bulkAddons.reduce((sum, a) => sum + a.price * a.quantity, 0);
      // The master menu price is the OFFLINE list price, not necessarily
      // the actual ShopeeFood/GoFood/GrabFood merchant receipt. QRIS paid_amount
      // (legacy Excel column) is honored as actual net revenue; net_revenue is
      // the explicit override for both QRIS and CASH. CASH paid_amount remains
      // tender cash and is never interpreted as net revenue by itself.
      const { payment, bulkNetRevenue } = resolveBulkPayment({
        method, paidAmount: r.paid_amount, netRevenue: r.net_revenue,
        offlineTotal: menu.price * quantity + addonTotal,
      });
      const { transaction } = createTransaction({
        items: [{ menu_id: menu.id, quantity, notes, variants, bulkAddons }],
        payment, type: 'BULK', cashierId: req.session.userId,
        bulkNetRevenue, transactionDate: date, transactionTime: time,
      });
      created.push(transaction.trx_no);
    } catch (e) {
      errors.push({ row: sourceRow, error: e.message });
    }
  });
  logAudit({ actorId: req.session.userId, action: 'CREATE', module: 'transactions_bulk', newValue: { createdCount: created.length, errorsCount: errors.length } });
  res.json({ createdCount: created.length, errors });
});

// Lightweight cashier overview. Several different customers may have active QRIS
// invoices at once; none is canceled or regenerated when another order is created.
// Include only invoices with a real QR and unexpired provider expiry; expired
// PENDING invoices remain visible in transaction history for reconciliation.
router.get('/qris/pending-active', requirePermission('pos.use'), (req, res) => {
  try {
    const nowIso = new Date().toISOString();
    const records = db.prepare(`SELECT t.id, t.trx_no, t.grand_total, t.qris_expires_at,
        u.username AS cashier_name, COUNT(*) OVER() AS active_count
      FROM transactions t LEFT JOIN users u ON u.id = t.cashier_id
      WHERE t.payment_method = 'QRIS' AND t.payment_status = 'PENDING'
        AND t.qris_contract_id IS NOT NULL
        AND (t.qris_qr_content IS NOT NULL OR t.qris_qr_url IS NOT NULL)
        AND t.qris_expires_at IS NOT NULL AND t.qris_expires_at > ?
      ORDER BY t.qris_expires_at ASC, t.id ASC LIMIT 20`).all(nowIso);
    res.set('Cache-Control', 'private, no-store');
    res.json({ count: Number(records[0]?.active_count || 0),
      rows: records.map(({ active_count, ...r }) => r) });
  } catch (error) {
    console.error('[qris/pending-active]', error);
    res.status(500).json({ error: 'Daftar QRIS aktif belum dapat dimuat.' });
  }
});

// Legacy endpoint is NOT an authenticated payment-provider webhook. A cashier or
// client must never be able to mark a QRIS invoice PAID by submitting JSON.
router.post('/qris-callback', requirePermission('pos.use'), (_req, res) => {
  res.status(403).json({ error: 'Status QRIS hanya dapat diubah setelah verifikasi langsung ke provider.' });
});

// ---- QRIS dynamic QR (local Static -> Dynamic) ----
// Generate a dynamic QR for an existing PENDING QRIS transaction — the amount is baked into
// the QR itself, so the customer never types a nominal manually. The QR (url/content,
// contractId, expiry) is stored on the transaction: calling this again while the QR is
// still valid returns the SAME locally generated QR instead of rebuilding it.
router.post('/:id/qris/generate', requirePermission('pos.use'), async (req, res) => {
  const trx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(req.params.id);
  if (!trx) return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
  if (trx.payment_method !== 'QRIS') return res.status(400).json({ error: 'Transaksi ini bukan QRIS.' });
  if (trx.payment_status !== 'PENDING') return res.status(400).json({ error: 'QR hanya bisa dibuat untuk transaksi yang masih PENDING.' });
  try {
    const merchantName = getSetting('QRIS_MERCHANT_NAME');
    if (trx.qris_contract_id && (trx.qris_qr_url || trx.qris_qr_content) && trx.qris_expires_at) {
      const msLeft = new Date(trx.qris_expires_at).getTime() - Date.now();
      if (msLeft > 5000) {
        return res.json({ qrUrl: trx.qris_qr_url, qrContent: trx.qris_qr_content,
          expiresInSeconds: Math.floor(msLeft / 1000), merchantName:trx.qris_merchant_name || merchantName, reused: true });
      }
      return res.status(409).json({ error: 'QR sudah kadaluarsa. Buat transaksi baru.', code: 'QRIS_EXPIRED' });
    }
    const result = await qris.generateQr({ amount: trx.grand_total, partnerReferenceNo: trx.trx_no });
    const saved = db.prepare(`UPDATE transactions SET qris_contract_id = ?, qris_qr_url = ?, qris_qr_content = ?, qris_expires_at = ?,
        qris_reference = COALESCE(?, qris_reference),
        qris_merchant_mid = ?, qris_merchant_name = ?
        WHERE id = ? AND payment_status = 'PENDING' AND qris_contract_id IS NULL`)
      .run(result.invoiceId || result.contractId, result.qrUrl, result.qrContent, result.expiresAtIso, result.refNo || result.contractId,
        result.merchantId || null, result.merchantName || merchantName, trx.id);
    if (saved.changes === 0) {
      const current = db.prepare('SELECT * FROM transactions WHERE id = ?').get(trx.id);
      if (current?.payment_status === 'PAID') return res.status(409).json({ error: 'Pembayaran sudah berhasil.' });
      if (current?.qris_contract_id && current?.qris_qr_content) return res.json({ qrUrl: current.qris_qr_url, qrContent: current.qris_qr_content,
        expiresInSeconds: Math.max(0, Math.floor((new Date(current.qris_expires_at).getTime() - Date.now()) / 1000)), merchantName:current.qris_merchant_name || merchantName, reused: true });
      return res.status(409).json({ error: 'Status QRIS berubah. Periksa riwayat transaksi.' });
    }
    logAudit({ actorId: req.session.userId, action: 'CREATE', module: 'qris_generate', recordId: trx.id, newValue: { trxNo: trx.trx_no, contractId: result.contractId } });
    res.json({ qrUrl: result.qrUrl, qrContent: result.qrContent, expiresInSeconds: result.expiresInSeconds, merchantName: result.merchantName || merchantName, invoiceId: result.invoiceId, refNo: result.refNo });
  } catch (e) {
    res.status(e.code === 'QRIS_NOT_CONFIGURED' || e.code === 'QRIS_INTERACTIVE_NOT_CONFIGURED' ? 409 : 502).json({ error: e.message, code: e.code, providerResponse: e.providerResponse });
  }
});

// Poll QRIS Interactive mutation data. When a matching successful payment is found,
// the local transaction flips to PAID and stock is deducted exactly once.
router.get('/:id/qris/status', requirePermission('pos.use'), async (req, res) => {
  const trx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(req.params.id);
  if (!trx) return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
  if (trx.payment_status !== 'PENDING') return res.json({ transaction: normalizeTransactionStatus(trx), provider: null });
  try {
    // Plain status reads are local. Explicit verify=1 contacts Interactive QRIS
    // for this exact invoice. Active Staff/Admin browsers also verify PENDING
    // invoices after QR is dismissed; Vercel Pro cron is an independent fallback.
    if (req.query.verify !== '1') return res.json({ transaction: normalizeTransactionStatus(trx), provider: null });
    const { transaction, provider } = await syncFromProvider(trx.id, { actorId: req.session.userId, source: 'poll' });
    res.json({ transaction: normalizeTransactionStatus(transaction), provider });
  } catch (e) {
    // Provider hiccup: report the current local state so the cashier UI keeps waiting
    // (the webhook / reconciler may still mark it PAID in the meantime).
    const current = db.prepare('SELECT * FROM transactions WHERE id = ?').get(trx.id);
    if (current.payment_status !== 'PENDING') return res.json({ transaction: normalizeTransactionStatus(current), provider: null });
    res.status(e.code === 'QRIS_NOT_CONFIGURED' || e.code === 'QRIS_INTERACTIVE_NOT_CONFIGURED' ? 409 : 502).json({ error: e.message, code: e.code });
  }
});

// Cancels the local order, NOT the already issued provider invoice. A QR may still
// receive funds after cancellation: background reconciliation restores confirmed
// late payments to PAID and records an audit trail for staff/admin review.
router.post('/:id/qris/cancel', requirePermission('pos.use'), async (req, res) => {
  const trx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(req.params.id);
  if (!trx) return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
  if (trx.payment_method !== 'QRIS') return res.status(400).json({ error: 'Transaksi ini bukan QRIS.' });
  if (trx.payment_status !== 'PENDING') return res.json(normalizeTransactionStatus(trx)); // PAID wins; cancellation is idempotent

  // Check with the real provider immediately before cancellation, never accept
  // any client-submitted payment state. Unknown status cannot be called unpaid.
  if (trx.qris_contract_id && trx.qris_qr_content) {
    try {
      const { transaction } = await syncFromProvider(trx.id, { actorId: req.session.userId, source: 'cancel-check' });
      if (transaction && transaction.payment_status !== 'PENDING') return res.json(normalizeTransactionStatus(transaction));
    } catch (e) {
      return res.status(503).json({ error: 'Provider QRIS belum dapat dihubungi. Pembatalan belum diproses; status tetap PENDING.' });
    }
  }
  const canceled = settle(trx.id, { status: 'CANCELED', actorId: req.session.userId, source: 'cashier-cancel' });
  res.json(canceled);
});

router.post('/:id/void', requirePermission('transactions.void'), (req, res) => {
  try {
    res.json(voidTransaction({ transactionId: req.params.id, actorId: req.session.userId, reason: req.body.reason }));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Staff and admin can view shared transaction history. Supports date / from+to, payment_method, payment_status, cashierId.
// Returns { rows, summary: { count, totalRevenue } } — totalRevenue sums grand_total of PAID rows only.
router.get('/transactions', requirePermission('transactions.view'), (req, res) => {
  const { date, from, to, cashierId, paymentMethod, paymentStatus } = req.query;
  const perms = db.prepare(`SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`)
    .all(req.session.roleId).map(r => r.code);
  const isAdminLike = perms.includes('transactions.manual');

  let sql = `SELECT t.*, u.username as cashier_name,
    (SELECT STRING_AGG(COALESCE(m.name, 'Menu #' || ti.menu_id::text) || ' x' || ti.quantity::text, ', ' ORDER BY ti.id)
       FROM transaction_items ti LEFT JOIN menu m ON m.id = ti.menu_id
       WHERE ti.transaction_id = t.id) AS menu_summary
    FROM transactions t LEFT JOIN users u ON u.id = t.cashier_id WHERE 1=1`;
  const params = [];
  if (date) { sql += ' AND t.date = ?'; params.push(date); }
  if (from && to) { sql += ' AND t.date BETWEEN ? AND ?'; params.push(from, to); }
  if (paymentMethod) { sql += ' AND t.payment_method = ?'; params.push(paymentMethod); }
  sql += paymentStatusWhere('t.payment_status', paymentStatus, params);
  if (cashierId) { sql += ' AND t.cashier_id = ?'; params.push(cashierId); }
  sql += ' ORDER BY t.date DESC, t.trx_no DESC, t.id DESC LIMIT 500';
  const rows = normalizeTransactionStatuses(db.prepare(sql).all(...params));
  const totalRevenue = rows.filter(r => r.payment_status === 'PAID').reduce((s, r) => s + r.grand_total, 0);
  res.json({ rows, summary: { count: rows.length, totalRevenue } });
});

// Export transactions to .xlsx — respects same visibility rule and filters as GET /transactions
// (must be declared BEFORE /transactions/:id so Express doesn't treat "export" as an :id)
router.get('/transactions/export', requirePermission('transactions.view'), async (req, res) => {
  try {
  const { date, from, to, cashierId, paymentMethod, paymentStatus } = req.query;
  const perms = db.prepare(`SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`)
    .all(req.session.roleId).map(r => r.code);
  const isAdminLike = perms.includes('transactions.manual');

  let sql = `SELECT t.trx_no, t.date, t.time, u.username as cashier_name, t.payment_method, t.payment_status, t.type,
      STRING_AGG(m.name || ' x' || ti.quantity::text, ', ' ORDER BY ti.id) as menu_summary,
      t.subtotal, t.discount, t.grand_total, t.paid_amount, t.change_amount
    FROM transactions t
    LEFT JOIN users u ON u.id = t.cashier_id
    LEFT JOIN transaction_items ti ON ti.transaction_id = t.id
    LEFT JOIN menu m ON m.id = ti.menu_id
    WHERE 1=1`;
  const params = [];
  if (date) { sql += ' AND t.date = ?'; params.push(date); }
  if (from && to) { sql += ' AND t.date BETWEEN ? AND ?'; params.push(from, to); }
  if (paymentMethod) { sql += ' AND t.payment_method = ?'; params.push(paymentMethod); }
  sql += paymentStatusWhere('t.payment_status', paymentStatus, params);
  if (cashierId) { sql += ' AND t.cashier_id = ?'; params.push(cashierId); }
  sql += ' GROUP BY t.id, u.username ORDER BY t.date DESC, t.trx_no DESC, t.id DESC';
  const rows = normalizeTransactionStatuses(db.prepare(sql).all(...params));
  const totalRevenue = rows.filter(r => r.payment_status === 'PAID').reduce((s, r) => s + r.grand_total, 0);
  rows.push({
    trx_no: '', date: '', time: '', cashier_name: '', payment_method: '', payment_status: '', type: '',
    menu_summary: 'TOTAL PENDAPATAN (PAID)', subtotal: '', discount: '', grand_total: totalRevenue, paid_amount: '', change_amount: '',
  });

    await sendSingleSheetXlsx(res, `transactions-${date || (from + '_to_' + to) || 'all'}.xlsx`, 'Transactions', [
      { header: 'No Transaksi', key: 'trx_no', width: 20 },
      { header: 'Tanggal', key: 'date', width: 14 },
      { header: 'Waktu', key: 'time', width: 12 },
      { header: 'Kasir', key: 'cashier_name', width: 16 },
      { header: 'Menu Dibeli', key: 'menu_summary', width: 40 },
      { header: 'Subtotal', key: 'subtotal', width: 14 },
      { header: 'Diskon', key: 'discount', width: 12 },
      { header: 'Total', key: 'grand_total', width: 14 },
      { header: 'Dibayar', key: 'paid_amount', width: 14 },
      { header: 'Kembalian', key: 'change_amount', width: 14 },
      { header: 'Metode Bayar', key: 'payment_method', width: 14 },
      { header: 'Status', key: 'payment_status', width: 12 },
      { header: 'Tipe', key: 'type', width: 10 },
    ], rows);
  } catch (e) {
    console.error('[transactions/export]', e);
    if (!res.headersSent) res.status(500).json({ error: 'Gagal membuat file Excel. Periksa log server untuk detail.' });
  }
});

router.get('/transactions/:id/receipt', requirePermission('transactions.view'), (req,res)=>{
 const html=require('../services/receipt').receiptHtml(req.params.id,req.branch);if(!html)return res.status(404).json({error:'Tidak ditemukan.'});res.set('Cache-Control','private, no-store').type('html').send(html);
});
router.get('/transactions/:id', requirePermission('transactions.view'), (req, res) => {
  const trx = db.prepare(`SELECT t.*, u.username as cashier_name FROM transactions t
    LEFT JOIN users u ON u.id = t.cashier_id WHERE t.id = ?`).get(req.params.id);
  if (!trx) return res.status(404).json({ error: 'Tidak ditemukan.' });
  const perms = db.prepare(`SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`)
    .all(req.session.roleId).map(r => r.code);
  const isAdminLike = perms.includes('transactions.manual');
  const items = db.prepare(`SELECT ti.*, m.name as menu_name FROM transaction_items ti
    JOIN menu m ON m.id = ti.menu_id WHERE ti.transaction_id = ?`).all(req.params.id);
  const itemsWithAddons = items.map(item => ({ ...item, addons: db.prepare('SELECT * FROM transaction_item_addons WHERE transaction_item_id=? ORDER BY addon_name').all(item.id) }));
  res.json({ ...normalizeTransactionStatus(trx), items: itemsWithAddons });
});

router.get('/menu-active', requirePermission('pos.use'), (req, res) => {
  // One SQL round-trip for menus and add-ons instead of one per menu (N+1).
  const rows = db.prepare(`SELECT m.*, a.id AS _addon_id, a.name AS _addon_name,
    a.price AS _addon_price, a.quantity_per_addon AS _addon_quantity_per_addon,
    a.unit AS _addon_unit, a.inventory_item_id AS _addon_inventory_item_id
    FROM menu m LEFT JOIN menu_addons ma ON ma.menu_id = m.id
    LEFT JOIN addons a ON a.id = ma.addon_id AND a.active = 1
    WHERE m.active = 1 ORDER BY m.category, m.name, a.name`).all();
  const menus = new Map();
  for (const row of rows) {
    const key = String(row.id);
    if (!menus.has(key)) {
      const menu = { ...row, addons: [] };
      for (const column of Object.keys(menu)) if (column.startsWith('_addon_')) delete menu[column];
      menus.set(key, menu);
    }
    if (row._addon_id != null) menus.get(key).addons.push({
      id: row._addon_id, name: row._addon_name, price: row._addon_price,
      quantity_per_addon: row._addon_quantity_per_addon, unit: row._addon_unit,
      inventory_item_id: row._addon_inventory_item_id,
    });
  }
  res.set('Cache-Control', 'private, no-store');
  res.json([...menus.values()]);
});

// Cashier list for transaction history filter (available to staff and admin)
router.get('/cashiers', requirePermission('transactions.view'), (req, res) => {
  const perms = db.prepare(`SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`)
    .all(req.session.roleId).map(r => r.code);
  res.json(db.prepare(`SELECT DISTINCT u.id, u.username FROM users u
    JOIN transactions t ON t.cashier_id = u.id ORDER BY u.username`).all());
});
