const { db, getSetting } = require('../db');
const dayjs = require('dayjs');
// Date validation and transaction sequence are kept in this existing service,
// so Render does not need a separately deployed transaction-number module.
function normalizeTransactionDate(value, fallback) {
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  const date = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error('Tanggal transaksi harus menggunakan format YYYY-MM-DD (contoh: 2026-08-15).');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const actual = new Date(Date.UTC(year, month - 1, day));
  if (actual.getUTCFullYear() !== year || actual.getUTCMonth() + 1 !== month || actual.getUTCDate() !== day) {
    throw new Error(`Tanggal transaksi "${date}" tidak valid.`);
  }
  return date;
}

function nextTrxNo(db, transactionDate) {
  const dayKey = transactionDate.replace(/-/g, '');
  const schema=require('../db/branch-context').branchSchema();
  // Preserve legacy/main prefix and its existing test contracts. Secondary
  // branch prefixes always include the canonical, registry-validated code.
  const code=schema==='public'?'MHD-001':db.prepare('SELECT code FROM public.maha_branches WHERE schema_name=? AND active=TRUE').get(schema)?.code;
  if(!code)throw Error('Cabang transaksi tidak terdaftar');
  const prefix = schema==='public'?`TRX-${dayKey}-`:`TRX-${code}-${dayKey}-`;
  // Secondary branches serialize numbering within a DB transaction;
  // the original main-branch numbering is preserved for compatibility.
  if(schema!=='public')db.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(prefix);
  // MAX, not COUNT: deleted/imported gaps must not cause duplicate numbers.
  const result = db.prepare(`SELECT COALESCE(MAX(CAST(SUBSTRING(trx_no FROM '[0-9]+$') AS BIGINT)), 0) AS last_seq
    FROM transactions WHERE trx_no LIKE ?`).get(`${prefix}%`);
  const seq = Number(result?.last_seq || 0) + 1;
  if (!Number.isSafeInteger(seq)) throw new Error('Nomor urut transaksi melewati batas aman.');
  return `${prefix}${String(seq).padStart(4, '0')}`;
}
const { getActiveRecipe, deductForSale, applyStockChange } = require('./inventory');
const { logAudit } = require('./audit');
const { scaledAddonQuantityPerUnit, assertStandardAddonFormula } = require('./addon-portions');


const insertTrx = db.prepare(`INSERT INTO transactions
  (trx_no, date, time, cashier_id, subtotal, discount, grand_total, payment_method,
   paid_amount, change_amount, qris_reference, payment_status, type, manual_entry, idempotency_key)
  VALUES (@trx_no,@date,@time,@cashier_id,@subtotal,@discount,@grand_total,@payment_method,
   @paid_amount,@change_amount,@qris_reference,@payment_status,@type,@manual_entry,@idempotency_key)`);

const insertItem = db.prepare(`INSERT INTO transaction_items
  (transaction_id, menu_id, recipe_id, quantity, price, notes)
  VALUES (@transaction_id,@menu_id,@recipe_id,@quantity,@price,@notes)`);

const getMenu = db.prepare('SELECT * FROM menu WHERE id = ?');
const getTrxByIdem = db.prepare('SELECT * FROM transactions WHERE idempotency_key = ?');
const insertTrxAddon = db.prepare(`INSERT INTO transaction_item_addons (transaction_item_id, addon_id, addon_name, quantity, unit_price, inventory_item_id, quantity_per_addon, unit) VALUES (?,?,?,?,?,?,?,?)`);
function deductItemAddons(itemId, referenceId, actorId, allowNegative = false) {
  for (const a of db.prepare('SELECT * FROM transaction_item_addons WHERE transaction_item_id=? AND inventory_item_id IS NOT NULL').all(itemId)) applyStockChange({ inventoryItemId:a.inventory_item_id, type:'SALE', quantity:-(a.quantity*a.quantity_per_addon), referenceId, note:`Add On ${a.addon_name} x${a.quantity}`, actorId, allowNegative });
}
function parseVariants(notes) {
  const match = String(notes || '').match(/\[\[VARIANTS:([^\]]+)\]\]/);
  if (!match) return { variants: [], notes: notes || null };
  try { return { variants: JSON.parse(decodeURIComponent(match[1])), notes: String(notes).replace(match[0], '').trim() || null }; }
  catch { return { variants: [], notes: notes || null }; }
}
function getVariantInventory(name) {
  return db.prepare('SELECT * FROM inventory_items WHERE lower(trim(name)) = lower(?) AND active = 1 ORDER BY id LIMIT 1').get(name);
}
function deductVariants(variants, referenceId, actorId, allowNegative = false) {
  for (const v of variants || []) {
    const qty = Number(v.quantity || 0); if (!Number.isInteger(qty) || qty < 1) continue;
    const inv = getVariantInventory(v.name);
    if (!inv) throw new Error(`Item stok varian \"${v.name}\" belum tersedia di menu Stock.`);
    applyStockChange({ inventoryItemId: inv.id, type:'SALE', quantity:-qty, referenceId, note:`Varian terjual: ${v.name} x${qty}`, actorId, allowNegative });
  }
}

/**
 * Create + pay a transaction atomically.
 * items: [{ menu_id, quantity, notes }]
 * payment: { method: 'CASH'|'QRIS', paid_amount?, qris_reference?, status? }
 * transactionDate/transactionTime: optional override (for MANUAL back/forward-dated entries).
 * POS and Manual always record stock consumption, even below zero.
 * Rejects CASH payment if paid_amount is less than grand total.
 */
function createTransaction({ items, payment, cashierId, type = 'POS', discount = 0, idempotencyKey, transactionDate, transactionTime, bulkNetRevenue }) {
  // POS and Input Manual are stock-bearing sales. Excel Bulk Upload is
  // historical ingestion and must NEVER mutate inventory or stock_movements.
  if (!['POS', 'MANUAL', 'BULK'].includes(type)) throw new Error('Tipe transaksi tidak valid.');
  const trackInventory = type === 'POS' || type === 'MANUAL';
  // Net settlement overrides apply exclusively to historical Bulk Upload.
  // They NEVER change the master menu price or a live POS/Manual checkout.
  if (bulkNetRevenue !== undefined && bulkNetRevenue !== null) {
    if (type !== 'BULK') throw new Error('net_revenue hanya boleh untuk Bulk Upload.');
    if (!Number.isSafeInteger(bulkNetRevenue) || bulkNetRevenue < 0) {
      throw new Error('net_revenue harus angka Rupiah bulat dan tidak negatif.');
    }
  }
  if (idempotencyKey) {
    const existing = getTrxByIdem.get(idempotencyKey);
    if (existing) return { transaction: existing, idempotent: true };
  }
  if (!items || !items.length) throw new Error('Transaksi harus memiliki minimal 1 item.');

  const run = db.transaction(() => {
    // Resolve recipe + price for each item, pinned at sale time (recipe versioning)
    const resolved = items.map(it => {
      const menu = getMenu.get(it.menu_id);
      if (!menu || !menu.active) throw new Error(`Menu ${it.menu_id} tidak tersedia.`);
      // Bulk imports intentionally have no stock recipe link; manual and POS do.
      const recipe = trackInventory ? getActiveRecipe(menu.id) : null;
      const quantity = Number(it.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Quantity menu harus berupa bilangan bulat minimal 1.');
      const requested = Array.isArray(it.addons) ? it.addons : [];
      const addons = requested.filter(a => Number(a.quantity) > 0).map(a => {
        const q = Number(a.quantity); if (!Number.isInteger(q) || q < 1 || q > 4) throw new Error('Qty setiap Add On maksimal 4.');
        const addon = db.prepare(`SELECT a.* FROM addons a JOIN menu_addons ma ON ma.addon_id=a.id WHERE a.id=? AND ma.menu_id=? AND a.active=1`).get(a.addon_id, menu.id);
        if (!addon) throw new Error(`Add On tidak tersedia untuk menu ${menu.name}.`);
        assertStandardAddonFormula(addon);
        // Snapshot ACTUAL ingredient per sold Add On: a master formula is for
        // 6pcs, while this line may contain a 4pcs / 6pcs / single-pcs menu.
        // This immutable snapshot drives PAID, QRIS confirmation, VOID and HPP.
        // Historical Bulk imports still have no inventory linkage/movement.
        return { ...addon, quantity: q,
          inventory_item_id: trackInventory ? addon.inventory_item_id : null,
          quantity_per_addon: trackInventory ? scaledAddonQuantityPerUnit(addon.quantity_per_addon, menu, addon.scale_mode || 'PER_PCS') : 0 };
      });
      // Bulk-import add-ons have independent uploaded prices and quantities.
      // inventory_item_id is deliberately NULL: neither sale nor void generates addon stock movement.
      if (type !== 'BULK' && Array.isArray(it.bulkAddons) && it.bulkAddons.length) {
        throw new Error('bulkAddons hanya boleh digunakan untuk Bulk Upload.');
      }
      const bulkAddons = type === 'BULK' && Array.isArray(it.bulkAddons) ? it.bulkAddons.map(a => ({
        id: a.addon_id || null, name: String(a.name), quantity: Number(a.quantity),
        price: Number(a.price), inventory_item_id: null, quantity_per_addon: 0, unit: 'pcs', bulk: true,
      })) : [];
      if (bulkAddons.some(a => !a.name.trim() || !Number.isSafeInteger(a.quantity) || a.quantity < 1 || !Number.isSafeInteger(a.price) || a.price < 0)) {
        throw new Error('Nama, qty, atau harga Add On bulk tidak valid.');
      }
      // All ingredient consumption, including sauces and packaging, is controlled only by the active Recipes BOM.
      // Add Ons are deducted only when the cashier explicitly selects them.
      const allAddons = addons;
      const variants = Array.isArray(it.variants) ? it.variants.filter(v => Number(v.quantity) > 0).map(v => ({ name: String(v.name || ''), quantity: Number(v.quantity) })) : [];
      if (variants.some(v => !['Dimsum','Ekado','Lumpia'].includes(v.name) || !Number.isInteger(v.quantity) || v.quantity < 1)) throw new Error('Pilihan varian Dimsum/Ekado/Lumpia tidak valid.');
      const isSingleMenu = /dimsum satuan/i.test(menu.name);
      if (isSingleMenu && variants.reduce((sum, v) => sum + v.quantity, 0) !== quantity) throw new Error('Total varian Dimsum/Ekado/Lumpia harus sama dengan quantity Dimsum Satuan.');
      // Verify the variant master exists even while QRIS is PENDING. Quantity
      // availability is deliberately NOT a checkout requirement.
      if (trackInventory) for (const v of variants) {
        if (!getVariantInventory(v.name)) throw new Error(`Item stok varian "${v.name}" belum tersedia di menu Stock.`);
      }
      const stockMarker = type === 'MANUAL' && !recipe && variants.length && !allAddons.some(a=>a.inventory_item_id != null) ? ' [[STOCK_TRACKED]]' : '';
      const cleanNotes = it.notes || null;
      const savedNotes = `${variants.length ? `[[VARIANTS:${encodeURIComponent(JSON.stringify(variants))}]]` : ''}${isSingleMenu ? ' [[SINGLE_UNIT]]' : ''}${stockMarker}${cleanNotes ? ` ${cleanNotes}` : ''}`.trim() || null;
      return { menu, recipe, quantity, notes: savedNotes, addons: allAddons.concat(bulkAddons), variants };
    });

    const subtotal = resolved.reduce((s, r) => s + r.menu.price * r.quantity + r.addons.reduce((a,x)=>a+x.price*x.quantity*(x.bulk ? 1 : r.quantity),0), 0);
    if (type === 'BULK' && discount) throw new Error('Bulk Upload menggunakan net_revenue untuk penyesuaian harga, bukan discount.');
    const grandTotal = type === 'BULK' && bulkNetRevenue != null
      ? bulkNetRevenue : subtotal - (discount || 0);
    // Live QRIS checkout must NEVER trust a client-supplied payment.status.
    const status = type === 'POS' && payment.method === 'QRIS'
      ? 'PENDING' : (payment.status || (payment.method === 'CASH' ? 'PAID' : 'PENDING')); 

    // Cash payment validation: paid amount must cover the grand total
    if (payment.method === 'CASH' && status === 'PAID') {
      const paid = Number(payment.paid_amount);
      if (!Number.isFinite(paid) || paid < grandTotal) {
        const err = new Error(`Nominal cash (${paid || 0}) tidak boleh kurang dari total tagihan (${grandTotal}).`);
        err.code = 'INSUFFICIENT_PAYMENT';
        throw err;
      }
    }

    const now = dayjs();
    const dateStr = normalizeTransactionDate(transactionDate, now.format('YYYY-MM-DD'));
    const trxNo = nextTrxNo(db, dateStr);
    const timeStr = transactionTime || now.format('HH:mm:ss');
    const info = insertTrx.run({
      trx_no: trxNo,
      date: dateStr,
      time: timeStr,
      cashier_id: cashierId || null,
      subtotal, discount: discount || 0, grand_total: grandTotal,
      payment_method: payment.method,
      paid_amount: payment.paid_amount ?? null,
      change_amount: payment.method === 'CASH' ? (payment.paid_amount - grandTotal) : null,
      qris_reference: payment.qris_reference || null,
      payment_status: status,
      type,
      manual_entry: type === 'POS' ? 0 : 1,
      idempotency_key: idempotencyKey || null,
    });
    const trxId = info.lastInsertRowid;

    for (const r of resolved) {
      const itemInfo = insertItem.run({
        transaction_id: trxId, menu_id: r.menu.id, recipe_id: r.recipe ? r.recipe.id : null,
        quantity: r.quantity, price: r.menu.price, notes: r.notes,
      });
      const trxItemId = itemInfo.lastInsertRowid;
      for (const a of r.addons) insertTrxAddon.run(trxItemId, a.id, a.name, a.quantity * (a.bulk ? 1 : r.quantity), a.price, a.inventory_item_id, a.quantity_per_addon, a.unit);
      // Only POS and Input Manual consume stock; Bulk imports never do.
      if (trackInventory && status === 'PAID' && r.recipe) {
        deductForSale({ recipeId: r.recipe.id, qtySold: r.quantity, referenceId: trxNo, actorId: cashierId, allowNegative: true });
      }
      if (trackInventory && status === 'PAID') {
        deductVariants(r.variants.map(v => ({...v, quantity: v.quantity * (/dimsum satuan/i.test(r.menu.name) ? 1 : r.quantity)})), trxNo, cashierId, true);
      }
      if (trackInventory && status === 'PAID') deductItemAddons(trxItemId, trxNo, cashierId, true);
    }

    logAudit({ actorId: cashierId, action: 'CREATE', module: 'transactions', recordId: trxId, newValue: { trxNo, grandTotal, status } });
    return db.prepare('SELECT * FROM transactions WHERE id = ?').get(trxId);
  });

  const transaction = run();
  return { transaction, idempotent: false };
}

/**
 * Transition QRIS status atomically. A late, provider-VERIFIED payment may recover
 * a locally cancelled invoice to PAID: cancelling POS cannot void a QR already
 * issued by the provider. No browser endpoint may set allowCanceledRecovery.
 */
function updateQrisStatus({ transactionId, status, qrisReference, actorId, allowCanceledRecovery = false }) {
  if (status === 'CANCELLED') status = 'CANCELED';
  const trx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(transactionId);
  if (!trx) throw new Error('Transaksi tidak ditemukan.');
  const latePayment = status === 'PAID' && allowCanceledRecovery &&
    ['CANCELED', 'CANCELLED'].includes(trx.payment_status);
  if (trx.payment_status !== 'PENDING' && !latePayment) throw new Error('Transaksi ini sudah difinalisasi.');

  const run = db.transaction(() => {
    // PENDING -> CANCELED / PAID races against payment verification. Only one wins.
    // Recovery is permitted ONLY after exact-invoice verification by qris-sync.
    const updated = latePayment
      ? db.prepare(`UPDATE transactions SET payment_status = ?, qris_reference = COALESCE(?, qris_reference)
          WHERE id = ? AND payment_status IN ('CANCELED','CANCELLED')`).run(status, qrisReference, transactionId)
      : db.prepare(`UPDATE transactions SET payment_status = ?, qris_reference = COALESCE(?, qris_reference)
          WHERE id = ? AND payment_status = 'PENDING'`).run(status, qrisReference, transactionId);
    if (!updated.changes) throw new Error('Transaksi sudah difinalisasi oleh permintaan lain.');
    if (status === 'PAID' && (trx.type === 'POS' || trx.type === 'MANUAL')) {
      const items = db.prepare('SELECT * FROM transaction_items WHERE transaction_id = ?').all(transactionId);
      // Manual rows imported directly by SQL / created by older no-stock versions
      // have no recipe or inventory-linked add-ons. Do not suddenly deduct their
      // variant stock when a pending historical QRIS transaction is finalized.
      const manualHasStockSnapshot = trx.type !== 'MANUAL' || items.some(it =>
        it.recipe_id || String(it.notes||'').includes('[[STOCK_TRACKED]]') || db.prepare('SELECT id FROM transaction_item_addons WHERE transaction_item_id=? AND inventory_item_id IS NOT NULL LIMIT 1').get(it.id));
      if (manualHasStockSnapshot) for (const it of items) {
        if (it.recipe_id) deductForSale({ recipeId: it.recipe_id, qtySold: it.quantity, referenceId: trx.trx_no, actorId, allowNegative: true });
        deductVariants(parseVariants(it.notes).variants.map(v => ({...v, quantity: v.quantity * (String(it.notes||'').includes('[[SINGLE_UNIT]]') ? 1 : it.quantity)})), trx.trx_no, actorId, true);
        // Add-ons use the existing snapshot, not current master values.
        for (const a of db.prepare('SELECT * FROM transaction_item_addons WHERE transaction_item_id=? AND inventory_item_id IS NOT NULL').all(it.id)) {
          applyStockChange({ inventoryItemId:a.inventory_item_id, type:'SALE', quantity:-(a.quantity*a.quantity_per_addon), referenceId:trx.trx_no, note:`Add On ${a.addon_name} x${a.quantity}`, actorId, allowNegative:true });
        }
      }
    }
    if (status === 'PAID') db.prepare('UPDATE transactions SET qris_paid_at = CURRENT_TIMESTAMP WHERE id = ?').run(transactionId);
    logAudit({ actorId, action: 'UPDATE', module: 'transactions', recordId: transactionId, oldValue: { status: trx.payment_status }, newValue: { status } });
  });
  run();
  return db.prepare('SELECT * FROM transactions WHERE id = ?').get(transactionId);
}

/** Restore only the outstanding movements actually recorded for this sale. */
function voidTransaction({ transactionId, actorId, reason }) {
  return db.transaction(() => {
    const trx = db.prepare('SELECT * FROM transactions WHERE id = ? FOR UPDATE').get(transactionId);
    if (!trx) throw new Error('Transaksi tidak ditemukan.');
    if (trx.payment_status === 'VOID') return trx;
    if (!['PAID', 'PENDING'].includes(trx.payment_status)) throw new Error('Hanya transaksi PAID atau PENDING yang dapat di-void.');
    const previousStatus = trx.payment_status;
    if (previousStatus === 'PAID' && ['POS','MANUAL'].includes(trx.type)) {
      const deltas = db.prepare(`SELECT inventory_item_id, SUM(quantity) AS net_quantity
        FROM stock_movements WHERE reference_id=?
        GROUP BY inventory_item_id HAVING SUM(quantity) < -0.000000001
        ORDER BY inventory_item_id`).all(trx.trx_no);
      for (const delta of deltas) {
        applyStockChange({ inventoryItemId:delta.inventory_item_id, type:'RETURN',
          quantity:-Number(delta.net_quantity), referenceId:trx.trx_no,
          note:'VOID: restore recorded net stock deductions', actorId, allowNegative:true });
      }
    }
    db.prepare('UPDATE transactions SET payment_status = ? WHERE id = ?').run('VOID', transactionId);
    logAudit({ actorId, action: 'VOID', module: 'transactions', recordId: transactionId, oldValue: { status: previousStatus }, newValue: { status: 'VOID', reason } });
    return db.prepare('SELECT * FROM transactions WHERE id = ?').get(transactionId);
  })();
}

module.exports = { createTransaction, updateQrisStatus, voidTransaction, normalizeTransactionDate, nextTrxNo };
