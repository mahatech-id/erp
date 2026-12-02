// Shift-level physical material reconciliation, intentionally READ-ONLY.
// Attendance quantities are counted portions/pieces the staff brings/returns.
// System consumption: recorded SALE variant stock movements take precedence
// for PAID POS/MANUAL transactions. PAID item snapshots provide a READ-ONLY
// fallback if movement rows are absent (e.g. SQL-injected past sales).
// BULK / SQL-injected rows NEVER create stock movements during reporting.
// MANUAL entries may be entered after a shift or by an admin; the transaction's
// BUSINESS DATE (t.date) must still be reconciled, without double attribution.
const { MATERIALS, itemMaterialCounts } = require('./material-sales');

function validateMaterialCounts(value, label = 'Jumlah bahan', { allowAllZero = false } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}: Dimsum, Ekado, dan Lumpia wajib diisi.`);
  }
  const result = {};
  for (const item of MATERIALS) {
    const raw = value[item];
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      throw new Error(`${label}: jumlah ${item} wajib diisi (boleh 0 untuk jenis yang kosong).`);
    }
    const number = Number(raw);
    if (!Number.isSafeInteger(number) || number < 0 || number > 1000000) {
      throw new Error(`${label}: jumlah ${item} harus bilangan bulat 0–1.000.000.`);
    }
    result[item] = number;
  }
  if (!allowAllZero && MATERIALS.every(item => result[item] === 0)) {
    throw new Error(`${label}: ketiga bahan tidak boleh semuanya 0.`);
  }
  return result;
}

function readAttendanceCounts(att, prefix) {
  const result = {};
  for (const item of MATERIALS) {
    const v = att[`${prefix}_${item}`];
    if (v === null || v === undefined || v === '') return null; // old attendance: unknown, NOT zero
    result[item] = Number(v);
  }
  return result;
}

function reconcileAttendanceRow(att, movementRows, sharedCount = 1) {
  const opening = readAttendanceCounts(att, 'check_in');
  const closing = readAttendanceCounts(att, 'check_out');
  const sold = { dimsum: 0, ekado: 0, lumpia: 0 };
  const usageBySource = Object.fromEntries(MATERIALS.map(m => [m, { pos_manual: 0, bulk: 0 }]));
  for (const movement of movementRows) {
    const name = String(movement.name || '').trim().toLowerCase();
    if (Object.hasOwn(sold, name)) {
      const quantity = Number(movement.qty || 0);
      sold[name] += quantity;
      usageBySource[name][movement.type === 'BULK' ? 'bulk' : 'pos_manual'] += quantity;
    }
  }
  const hasOpening = !!opening;
  const hasClosing = !!closing && !!att.check_out;
  const categories = {};
  for (const material of MATERIALS) {
    const expected = opening ? opening[material] - sold[material] : null;
    const difference = expected === null || !hasClosing ? null : closing[material] - expected;
    categories[material] = {
      opening: opening?.[material] ?? null,
      sold: opening ? sold[material] : null,
      system_remaining: expected,
      physical_remaining: closing?.[material] ?? null,
      difference,
      status: !hasOpening ? 'BELUM ADA DATA AWAL' : !hasClosing ? 'BELUM CLOCK OUT' :
        difference === 0 ? 'SESUAI' : 'SELISIH',
    };
  }
  return {
    attendance_id: att.id,
    employee_id: att.employee_id,
    employee_name: att.employee_name,
    date: att.date, check_in: att.check_in, check_out: att.check_out,
    check_in_note: att.check_in_note, check_out_note: att.check_out_note,
    has_opening: hasOpening, has_closing: hasClosing,
    status: !hasOpening ? 'BELUM ADA DATA AWAL' : !hasClosing ? 'BELUM CLOCK OUT' :
      MATERIALS.some(m => categories[m].difference !== 0) ? 'SELISIH' : 'SESUAI',
    shared_attendance_count: sharedCount,
    usage_by_source: usageBySource,
    categories,
  };
}

function isWithinShift(time, shift) {
  if (!time || !shift.check_in) return false;
  // A clock-out may be missing, in which case use the end of the business day.
  // Keep POS attribution based on the cashier AND shift clock times.
  const finish = shift.check_out || '23:59:59';
  // A Clock Out at 00:00:00 (or earlier than Clock In) is next-day midnight.
  // On the same business date, every time after check-in belongs to that shift.
  const start = String(shift.check_in);
  const at = String(time);
  const end = String(finish);
  return end < start ? (at >= start || at <= end) : (at >= start && at <= end);
}

/**
 * Assign a paid sale to at most one attendance row for its BUSINESS DATE.
 * Closing records a stock snapshot, not a financial cut-off: a genuinely
 * missed sale entered after Clock Out still consumes the day's material.
 *
 * Evidence precedence for POS:
 *  1) uniquely matching cashier employee + clock time;
 *  2) exactly one shift for that cashier employee that business date (late entry);
 *  3) for an UNLINKED admin cashier only, a uniquely time-matching shift;
 *  4) for an UNLINKED admin cashier only, the single shift of that date.
 * Do not reassign a linked cashier to another employee or duplicate a sale
 * when several candidate shifts remain. These rules also apply to POS item
 * fallback rows (the movement ledger always takes precedence for quantity).
 *
 * MANUAL/BULK may be entered retrospectively by an admin, and use the existing
 * unique-day/unique-time rule if a cashier/time match cannot identify a shift.
 */
function attributeMovement(movement, shifts) {
  const dayShifts = shifts.filter(s => s.date === movement.date);
  if (!dayShifts.length) return null;
  const cashierIsLinked = movement.cashier_employee_id != null;
  const employeeShifts = cashierIsLinked && movement.type !== 'BULK'
    ? dayShifts.filter(s => String(s.employee_id) === String(movement.cashier_employee_id))
    : [];
  const actorMatches = employeeShifts.filter(s => isWithinShift(movement.time, s));
  if (actorMatches.length === 1) return actorMatches[0];
  if (actorMatches.length > 1) return null; // Overlapping shifts of same employee.

  if (movement.type === 'POS') {
    // Late POS entries, including staff entries AFTER Clock Out, are sales of
    // t.date. When the cashier is linked, never attribute to another employee.
    if (cashierIsLinked) return employeeShifts.length === 1 ? employeeShifts[0] : null;
    const timeMatches = dayShifts.filter(s => isWithinShift(movement.time, s));
    if (timeMatches.length === 1) return timeMatches[0];
    if (timeMatches.length > 1) return null;
    return dayShifts.length === 1 ? dayShifts[0] : null;
  }

  if (movement.type !== 'MANUAL' && movement.type !== 'BULK') return null;
  // On retrospective Manual/Bulk transactions, cashier is often the uploader.
  // In a multiple-shift day do not guess the seller when no matching clock time.
  if (dayShifts.length === 1) return dayShifts[0];
  const timeMatches = dayShifts.filter(s => isWithinShift(movement.time, s));
  return timeMatches.length === 1 ? timeMatches[0] : null;
}

// Retain SQLSTATE and the exact failing stage in server logs, without logging
// personal attendance data or query parameters.
function reportRead(stage, read) {
  try { return read(); } catch (error) {
    error.reconciliationStage = stage;
    throw error;
  }
}
function getShiftMaterialReconciliation(db, from, to) {
  const attendance = reportRead('attendance', () => db.prepare(`SELECT a.*, e.name AS employee_name
    FROM attendance a JOIN employees e ON e.id = a.employee_id
    WHERE a.date BETWEEN ? AND ? AND a.check_in IS NOT NULL
    ORDER BY a.date DESC, a.check_in, a.id`).all(from, to));
  if (!attendance.length) return [];

  // Query the business date, not stock_movements.created_at: backdated MANUAL
  // creates its stock ledger NOW but belongs to the chosen historical date.
  // POS/MANUAL: actual variant movements. BULK: sold variants derived from
  // saved PAID transaction items, strictly for sales reconciliation, never stock.
  const movements = reportRead('sale_movements', () => db.prepare(`SELECT t.id AS transaction_id, t.trx_no, t.date, t.time, t.type,
        u.employee_id AS cashier_employee_id, ii.name, COALESCE(SUM(-sm.quantity),0) AS qty
      FROM stock_movements sm
      JOIN inventory_items ii ON ii.id = sm.inventory_item_id
      JOIN transactions t ON t.trx_no = sm.reference_id
      LEFT JOIN users u ON u.id = t.cashier_id
      WHERE t.date BETWEEN ? AND ?
        AND t.payment_status = 'PAID' AND t.type IN ('POS','MANUAL')
        AND sm.type = 'SALE' AND sm.quantity < 0
        AND sm.note LIKE 'Varian terjual:%'
        AND LOWER(TRIM(ii.name)) IN ('dimsum','ekado','lumpia')
      GROUP BY t.id,t.trx_no,t.date,t.time,t.type,u.employee_id,ii.name
      ORDER BY t.date,t.id,ii.name`).all(from, to));

  // Read PAID item snapshots for all transaction types: a direct SQL import
  // may have type POS or MANUAL yet lack SALE movements. Ledger counts take
  // priority PER transaction+material: never count item and movement twice.
  // BULK is always represented by sales items, never inventory movements.
  const paidItems = reportRead('paid_items', () => db.prepare(`SELECT t.id AS transaction_id, t.trx_no, t.date, t.time, t.type,
        u.employee_id AS cashier_employee_id, ti.quantity, ti.notes,
        m.name, m.category, m.pcs_per_unit
      FROM transactions t JOIN transaction_items ti ON ti.transaction_id = t.id
      JOIN menu m ON m.id = ti.menu_id
      LEFT JOIN users u ON u.id = t.cashier_id
      WHERE t.date BETWEEN ? AND ? AND t.payment_status = 'PAID'
      ORDER BY t.date,t.id,ti.id`).all(from, to));
  const ledgerMaterials = new Set(movements.map(row =>
    `${row.transaction_id}/${String(row.name || '').trim().toLowerCase()}`));
  const itemTotals = new Map();
  const unresolvedItems = new Map();
  for (const item of paidItems) {
    const parsed = itemMaterialCounts(item);
    if (!parsed.resolved) {
      // Do not invent the material type; show an audit warning instead.
      const date = String(item.date);
      if (!unresolvedItems.has(date)) unresolvedItems.set(date, new Set());
      // A movement may still cover this item, but a missing variant remains
      // worth reviewing rather than silently treating it as zero.
      unresolvedItems.get(date).add(`${item.type}:${item.trx_no}`);
      continue;
    }
    for (const material of MATERIALS) {
      const qty = Number(parsed.counts[material] || 0);
      if (qty <= 0) continue;
      if (item.type !== 'BULK' && ledgerMaterials.has(`${item.transaction_id}/${material}`)) continue;
      const key = `${item.transaction_id}/${material}`;
      if (!itemTotals.has(key)) itemTotals.set(key, { transaction_id:item.transaction_id,
        trx_no:item.trx_no,date:item.date,time:item.time,type:item.type,
        cashier_employee_id:item.cashier_employee_id,name:material,qty:0,
        from_item_fallback:true });
      itemTotals.get(key).qty += qty;
    }
  }
  const itemPieces = [...itemTotals.values()];

  const dailyCount = {};
  const assigned = new Map();
  const unattributed = new Map();
  for (const shift of attendance) dailyCount[shift.date] = (dailyCount[shift.date] || 0) + 1;
  for (const movement of [...movements, ...itemPieces]) {
    const shift = attributeMovement(movement, attendance);
    if (shift) {
      const key = String(shift.id);
      if (!assigned.has(key)) assigned.set(key, []);
      assigned.get(key).push(movement);
    } else { 
      // Ambiguous historical transactions must not disappear silently.
      const key = String(movement.date);
      if (!unattributed.has(key)) unattributed.set(key, []);
      unattributed.get(key).push({ trx_no: movement.trx_no, type: movement.type, material: String(movement.name), qty: Number(movement.qty || 0) });
    }
  }
  return attendance.map(shift => ({
    ...reconcileAttendanceRow(shift, assigned.get(String(shift.id)) || [], dailyCount[shift.date]),
    unattributed_manual: (unattributed.get(String(shift.date)) || []).filter(m => m.type === 'MANUAL'),
    unattributed_bulk: (unattributed.get(String(shift.date)) || []).filter(m => m.type === 'BULK'),
    unresolved_bulk: [...(unresolvedItems.get(String(shift.date)) || [])].filter(x => x.startsWith('BULK:')).map(x => x.slice(5)),
    unresolved_sales: [...(unresolvedItems.get(String(shift.date)) || [])].filter(x => !x.startsWith('BULK:')),
    unattributed_sales: (unattributed.get(String(shift.date)) || []).filter(m => m.type !== 'MANUAL' && m.type !== 'BULK'),
  }));
}

// Inventory is a global ledger, not a separate quantity to add to shift stock.
// Closed shifts use their actual Clock Out (WIB); past unclosed rows use end
// of their business day; a live shift uses the current inventory balance.
function inventoryCutoff(shift, now = new Date()) {
  const date = String(shift.date || '');
  const today = new Date(now.getTime() + 7*3600000).toISOString().slice(0,10);
  const time = value => /^\d{2}:\d{2}(?::\d{2})?$/.test(String(value || '')) ? (String(value).length===5 ? `${value}:00` : String(value)) : null;
  const start = time(shift.check_in), end = time(shift.check_out);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { cutoff:null, live:false, invalid:true };
  if (!end && date === today) return { cutoff:now.toISOString(), live:true };
  let cutoff = new Date(`${date}T${end || '23:59:59' }+07:00`);
  if (start && end && end < start) cutoff = new Date(cutoff.getTime()+86400000);
  if (!Number.isFinite(cutoff.getTime()) || cutoff > now) return { cutoff:null, live:false, invalid:true };
  return { cutoff:cutoff.toISOString(), live:false };
}

function attachInventoryBalances(db, shifts, now = new Date()) {
  if (!shifts.length) return shifts;
  const requests = shifts.map(shift => ({ attendance_id:String(shift.attendance_id), ...inventoryCutoff(shift,now) }));
  // No backdating of the actual ledger: stock movements are ordered by posting
  // timestamp, including late Manual, QRIS settlement, restock, and VOID.
  // A historical balance with no prior movement is UNKNOWN, never today's stock.
  const query = `WITH cuts AS (
    SELECT * FROM jsonb_to_recordset(?::jsonb) AS c(attendance_id text, cutoff timestamptz, live boolean, invalid boolean)
  ), materials AS (SELECT unnest(ARRAY['dimsum','ekado','lumpia']) AS material)
  SELECT c.attendance_id, m.material,
    CASE WHEN c.live THEN i.current_stock ELSE history.after_stock END AS total_stock
  FROM cuts c CROSS JOIN materials m
  LEFT JOIN LATERAL (SELECT id,current_stock FROM inventory_items
    WHERE LOWER(TRIM(name))=m.material AND active=1 ORDER BY id LIMIT 1) i ON true
  LEFT JOIN LATERAL (SELECT sm.after_stock FROM stock_movements sm
    WHERE sm.inventory_item_id=i.id AND sm.created_at::timestamptz <= c.cutoff
    ORDER BY sm.created_at::timestamptz DESC, sm.id DESC LIMIT 1) history ON NOT c.live
  WHERE NOT COALESCE(c.invalid,false)`;
  let balances;
  let inventoryWarning = null;
  try {
    balances = db.prepare(query).all(JSON.stringify(requests));
  } catch (error) {
    console.warn('[reports/material-reconciliation] inventory_history', { code:error.code, message:error.message });
    // A malformed legacy timestamp can abort the entire lateral lookup. On
    // PG16+ validate each timestamp before casting. A material with ANY
    // unorderable movement has an unknown historical balance, not zero and
    // not today's balance. Never silently skip a potentially relevant row.
    if (['22007','22008','22P02'].includes(error.code)) {
      try {
        const guarded = query.replace('sm.created_at::timestamptz <= c.cutoff',
          `CASE WHEN pg_input_is_valid(sm.created_at::text, 'timestamp with time zone')
            THEN sm.created_at::timestamptz <= c.cutoff ELSE false END
          AND NOT EXISTS (SELECT 1 FROM stock_movements bad
            WHERE bad.inventory_item_id=i.id AND (bad.created_at IS NULL OR
              NOT pg_input_is_valid(bad.created_at::text, 'timestamp with time zone')))`)
          .replace('ORDER BY sm.created_at::timestamptz DESC',
            `ORDER BY CASE WHEN pg_input_is_valid(sm.created_at::text, 'timestamp with time zone')
              THEN sm.created_at::timestamptz END DESC`);
        balances = db.prepare(guarded).all(JSON.stringify(requests));
        inventoryWarning = 'Riwayat stok memiliki tanggal tidak valid; saldo historis yang tidak dapat dipastikan ditandai kosong.';
      } catch (fallbackError) {
        console.warn('[reports/material-reconciliation] guarded_history', {code:fallbackError.code,message:fallbackError.message});
      }
    }
    if (!balances) {
      balances = [];
      inventoryWarning = 'Saldo Inventory historis tidak dapat dimuat. Total Stock dan Estimasi Stok Cadangan yang belum terverifikasi ditandai kosong; perhitungan pemakaian bahan tetap tersedia.';
      // Optional current balance only for genuinely live shifts, never use
      // current stock as a substitute for historical stock.
      if (requests.some(c=>c.live && !c.invalid) && !/timeout/i.test(error.message || '')) {
        try {
          const current = db.prepare(`SELECT DISTINCT ON (LOWER(TRIM(name))) LOWER(TRIM(name)) AS material, current_stock AS total_stock
            FROM inventory_items WHERE active=1 AND LOWER(TRIM(name)) IN ('dimsum','ekado','lumpia')
            ORDER BY LOWER(TRIM(name)), id`).all();
          balances = requests.filter(c=>c.live && !c.invalid).flatMap(c=>current.map(r=>({...r,attendance_id:c.attendance_id})));
        } catch (currentError) {
          console.warn('[reports/material-reconciliation] current_inventory', {code:currentError.code,message:currentError.message});
        }
      }
    }
  }
  const mapped = new Map(balances.map(r=>[`${r.attendance_id}/${r.material}`,r.total_stock]));
  const cuts = new Map(requests.map(r=>[r.attendance_id,r]));
  return shifts.map(shift => {
    const cut = cuts.get(String(shift.attendance_id));
    const ambiguous = shift.shared_attendance_count !== 1 ||
      ['unattributed_manual','unattributed_bulk','unattributed_sales','unresolved_bulk','unresolved_sales'].some(key=>shift[key]?.length);
    const categories = Object.fromEntries(MATERIALS.map(material=>{
      const row = shift.categories[material];
      const raw = mapped.get(`${shift.attendance_id}/${material}`);
      const total = raw == null || !Number.isFinite(Number(raw)) ? null : Number(raw);
      // A shared/multiple shift allocation is not known, nor is stock reserve
      // meaningful when sold counts are incomplete or the shift has no opening.
      const reserve = total === null || row.system_remaining == null || ambiguous
        ? null : total - row.system_remaining;
      return [material,{...row,total_stock:total,estimated_reserve:reserve}];
    }));
    const hasVerifiedStock = MATERIALS.some(m=>categories[m].total_stock !== null);
    return {...shift,categories,inventory_as_of:hasVerifiedStock?cut.cutoff:null,
      inventory_basis:cut.invalid || !hasVerifiedStock?'UNAVAILABLE':cut.live?'CURRENT':'LEDGER_AT_CUTOFF',
      ...(inventoryWarning ? {inventory_warning:inventoryWarning} : {})};
  });
}

module.exports = { MATERIALS, validateMaterialCounts, readAttendanceCounts, reconcileAttendanceRow,
  isWithinShift, attributeMovement, getShiftMaterialReconciliation, inventoryCutoff, attachInventoryBalances };
