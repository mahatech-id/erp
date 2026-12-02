'use strict';
const { db } = require('../db');
const { createHash } = require('node:crypto');
const { applyStockChange } = require('./inventory');
const { logAudit } = require('./audit');

function todayJakarta() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const value = key => parts.find(p => p.type === key).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function validateRestock(input) {
  const date = input.purchased_on || todayJakarta();
  if (!validDate(date)) throw new Error('Tanggal restock harus YYYY-MM-DD yang valid.');
  if (date > todayJakarta()) throw new Error('Tanggal restock tidak boleh di masa depan.');
  const supplier = String(input.supplier || '').trim();
  const note = String(input.note || '').trim();
  if (supplier.length > 120 || note.length > 500) throw new Error('Nama pemasok/catatan terlalu panjang.');
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 100) {
    throw new Error('Restock harus memiliki 1–100 bahan.');
  }
  const seen = new Set();
  const items = input.items.map((item, index) => {
    const id = Number(item.inventory_item_id);
    const quantity = Number(item.quantity);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`Bahan baris ${index+1} tidak valid.`);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e8) {
      throw new Error(`Qty restock baris ${index+1} harus lebih dari 0.`);
    }
    if (seen.has(id)) throw new Error('Bahan yang sama hanya boleh muncul sekali dalam satu pembelian.');
    seen.add(id);
    const isUnpriced = item.unit_cost === null || item.unit_cost === undefined || item.unit_cost === '';
    const unitCost = isUnpriced ? null : Number(item.unit_cost);
    if (!isUnpriced && (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 1e12)) {
      throw new Error(`Harga beli per satuan baris ${index+1} tidak valid.`);
    }
    return { id, quantity, unitCost };
  });
  const funding = input.funding_source;
  if (!['BUSINESS','OWNER_ADVANCE'].includes(funding)) throw new Error('Pilih sumber dana restock: kas penjualan atau Dana Talangan Owner.');
  const ownerId = funding === 'OWNER_ADVANCE' ? Number(input.funding_owner_id) : null;
  if (funding === 'OWNER_ADVANCE' && (!Number.isSafeInteger(ownerId) || ownerId <= 0)) throw new Error('Pilih Owner yang membayar.');
  if (items.some(i=>i.unitCost===null || Math.abs(i.unitCost*100-Math.round(i.unitCost*100))>0.00001)) throw new Error('Harga beli setiap bahan wajib diisi, maksimal 2 desimal.');
  const amount = Math.round(items.reduce((sum,i)=>sum+i.quantity*i.unitCost,0));
  if (!Number.isSafeInteger(amount) || amount<=0 || amount>1e12) throw new Error('Total pembelian harus positif, maksimum Rp1 triliun.');
  const requestKey=String(input.request_key||'');
  if (requestKey && !/^[a-zA-Z0-9-]{16,100}$/.test(requestKey)) throw new Error('ID permintaan restock tidak valid.');
  const fingerprint=createHash('sha256').update(JSON.stringify({date,supplier,note,items:[...items].sort((a,b)=>a.id-b.id),funding,ownerId})).digest('hex');
  return { date, supplier, note, items, funding, ownerId, amount, requestKey, fingerprint };
}
function createRestockEvent(input, actorId, source='ADMIN') {
  const v = validateRestock(input || {});
  if (!['ADMIN', 'LEGACY_CONFIRM', 'QUICK_PURCHASE'].includes(source)) throw new Error('Sumber restock tidak valid.');
  // All stock movements and the grouped purchase event must commit or roll back together.
  return db.transaction(() => {
    if (v.requestKey) {
      const prior=db.prepare('SELECT id, request_fingerprint FROM restock_events WHERE request_key=? AND created_by=?').get(v.requestKey,actorId);
      if(prior) {if(prior.request_fingerprint!==v.fingerprint)throw new Error('Permintaan restock ini sudah tersimpan dengan data berbeda. Periksa riwayat sebelum membuat pembelian baru.');return {ok:true,eventId:Number(prior.id),alreadySaved:true};}
    }
    if (v.ownerId && !db.prepare('SELECT id FROM business_owners WHERE id=?').get(v.ownerId)) throw new Error('Owner tidak ditemukan.');
    // Acquire row locks in consistent order so simultaneous restocks cannot overwrite balances.
    const locked = new Map();
    for (const id of v.items.map(it=>it.id).sort((a,b)=>a-b)) {
      const row = db.prepare('SELECT id, name, unit, active FROM inventory_items WHERE id = ? FOR UPDATE').get(id);
      if (!row || Number(row.active) !== 1) throw new Error(`Bahan #${id} tidak tersedia atau tidak aktif.`);
      locked.set(id,row);
    }
    const material = v.items.map(it => ({...it,row:locked.get(it.id)}));
    const event = db.prepare(`INSERT INTO restock_events
      (purchased_on,supplier,note,source,created_by,funding_source,funding_owner_id,request_key,request_fingerprint) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(v.date,v.supplier||null,v.note||null,source,actorId||null,v.funding,v.ownerId,v.requestKey||null,v.requestKey?v.fingerprint:null);
    const eventId = Number(event.lastInsertRowid);
    if (!Number.isSafeInteger(eventId) || eventId <= 0) throw new Error('Gagal membuat nomor restock.');
    const results = material.map(it => {
      const result = applyStockChange({
        inventoryItemId: it.id, type: 'PURCHASE', quantity: it.quantity,
        referenceId: `restock:${eventId}`, note: `Pembelian/restock #${eventId}${v.note ? ' - '+v.note : ''}`,
        actorId, allowNegative: true,
      });
      const movement = db.prepare(`SELECT id FROM stock_movements
        WHERE reference_id=? AND inventory_item_id=? AND type='PURCHASE'
        ORDER BY id DESC LIMIT 1`).get(`restock:${eventId}`,it.id);
      if (!movement) throw new Error('Stock movement restock tidak ditemukan.');
      db.prepare(`INSERT INTO restock_event_items
        (restock_event_id,inventory_item_id,item_name,unit,quantity,unit_cost,stock_movement_id)
        VALUES (?,?,?,?,?,?,?)`).run(eventId,it.id,it.row.name,it.row.unit,it.quantity,it.unitCost,movement.id);
      return { inventory_item_id: it.id, name:it.row.name, quantity:it.quantity, ...result };
    });
    const description=`Restock #${eventId}: ${material.map(i=>i.row.name).join(', ')}`.slice(0,500);
    if(v.funding==='BUSINESS') {
      const u=db.prepare(`INSERT INTO utilities (date,description,category,type,amount,created_by,payroll_kind,funding_source,restock_event_id)
        VALUES (?,?,'Restock','DEBIT',?,?,'NON_PAYROLL','BUSINESS',?)`).run(v.date,description,v.amount,actorId,eventId);
      logAudit({actorId,action:'CREATE',module:'utilities',recordId:u.lastInsertRowid,newValue:{restock_event_id:eventId,amount:v.amount}});
    } else {
      const a=db.prepare(`INSERT INTO owner_financial_entries (owner_id,entry_date,entry_type,amount,description,created_by,restock_event_id)
        VALUES (?,?,'ADVANCE',?,?,?,?)`).run(v.ownerId,v.date,v.amount,description,actorId,eventId);
      logAudit({actorId,action:'CREATE',module:'owner_finance',recordId:a.lastInsertRowid,newValue:{restock_event_id:eventId,amount:v.amount,ownerId:v.ownerId}});
    }
    logAudit({ actorId, action:'CREATE', module:'restock', recordId:eventId,
      newValue:{ purchased_on:v.date, supplier:v.supplier, items:v.items, note:v.note, source, funding_source:v.funding, funding_owner_id:v.ownerId, amount:v.amount } });
    return { ok:true, eventId, results, funding_source:v.funding, amount:v.amount };
  })();
}

function restockReport(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('Bulan restock harus YYYY-MM.');
  }
  const from = `${month}-01`;
  const to = new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,10);
  const events = db.prepare(`
    SELECT r.id,r.purchased_on::text AS purchased_on,r.supplier,r.note,r.source,r.created_at,r.funding_source,r.funding_owner_id,
      (SELECT name FROM business_owners WHERE id=r.funding_owner_id) AS funding_owner_name,
      COALESCE(u.username,'-') AS created_by_name,
      COUNT(ri.id)::integer AS item_count,
      COALESCE(SUM(ri.quantity * ri.unit_cost),0) AS known_cost,
      COUNT(*) FILTER (WHERE ri.unit_cost IS NULL)::integer AS unpriced_lines
    FROM restock_events r
    JOIN restock_event_items ri ON ri.restock_event_id=r.id
    LEFT JOIN users u ON u.id=r.created_by
    WHERE r.purchased_on >= ? AND r.purchased_on < ?
    GROUP BY r.id,u.username ORDER BY r.purchased_on DESC,r.id DESC
    LIMIT 500`).all(from,to);
  const totals = db.prepare(`
    SELECT COUNT(DISTINCT r.id)::integer AS restock_count,
      COUNT(DISTINCT ri.inventory_item_id)::integer AS item_types,
      COUNT(ri.id)::integer AS quantity_lines,
      COALESCE(SUM(ri.quantity * ri.unit_cost),0) AS known_cost,
      COUNT(*) FILTER (WHERE ri.unit_cost IS NULL)::integer AS unpriced_lines
    FROM restock_events r JOIN restock_event_items ri ON ri.restock_event_id=r.id
    WHERE r.purchased_on >= ? AND r.purchased_on < ?`).get(from,to);
  const eventIds = events.map(r=>Number(r.id));
  const rows = eventIds.length ? db.prepare(`
    SELECT ri.restock_event_id,ri.inventory_item_id,ri.item_name,ri.unit,ri.quantity,ri.unit_cost,
      (ri.quantity * ri.unit_cost) AS subtotal
    FROM restock_event_items ri JOIN restock_events r ON r.id=ri.restock_event_id
    WHERE r.purchased_on >= ? AND r.purchased_on < ?
    ORDER BY r.purchased_on DESC, r.id DESC,ri.id`).all(from,to) : [];
  const byItem = db.prepare(`
    SELECT ri.inventory_item_id,ri.item_name,ri.unit,
      COUNT(DISTINCT ri.restock_event_id)::integer AS restock_times,
      SUM(ri.quantity) AS quantity_added,
      COALESCE(SUM(ri.quantity * ri.unit_cost),0) AS known_cost,
      COUNT(*) FILTER (WHERE ri.unit_cost IS NULL)::integer AS unpriced_lines
    FROM restock_event_items ri JOIN restock_events r ON r.id=ri.restock_event_id
    WHERE r.purchased_on >= ? AND r.purchased_on < ?
    GROUP BY ri.inventory_item_id,ri.item_name,ri.unit
    ORDER BY restock_times DESC,quantity_added DESC,ri.item_name`).all(from,to);
  // Old PURCHASE movements had no grouped event ID. Their rows are visible separately,
  // but cannot honestly be counted as distinct shopping trips.
  const monthlyTrend = db.prepare(`
    SELECT TO_CHAR(purchased_on,'YYYY-MM') AS month, COUNT(*)::integer AS restock_count
    FROM restock_events
    GROUP BY TO_CHAR(purchased_on,'YYYY-MM') ORDER BY month DESC LIMIT 24`).all();
  const legacy = db.prepare(`
    SELECT sm.id,sm.inventory_item_id,i.name AS item_name,i.unit,sm.quantity,
      sm.created_at,sm.note
    FROM stock_movements sm JOIN inventory_items i ON i.id=sm.inventory_item_id
    LEFT JOIN restock_event_items ri ON ri.stock_movement_id=sm.id
    WHERE sm.type='PURCHASE' AND sm.quantity>0 AND ri.id IS NULL
      AND LEFT(sm.created_at,7)=?
    ORDER BY sm.created_at DESC,sm.id DESC LIMIT 500`).all(month);
  const linesByEvent = new Map();
  for (const line of rows) {
    const id = Number(line.restock_event_id);
    if (!linesByEvent.has(id)) linesByEvent.set(id,[]);
    linesByEvent.get(id).push(line);
  }
  const completeEvents = events.map(e => ({...e,items:linesByEvent.get(Number(e.id)) || []}));
  return { month, summary:{
    restock_count:Number(totals.restock_count||0), item_types:Number(totals.item_types||0),
    quantity_lines:Number(totals.quantity_lines||0),
    known_cost:Number(totals.known_cost||0),
    unpriced_lines:Number(totals.unpriced_lines||0),
    legacy_purchase_movements:legacy.length,
    has_more_events:Number(totals.restock_count||0)>events.length, has_more_legacy:legacy.length===500,
  },monthly_trend:monthlyTrend,by_item:byItem,events:completeEvents,legacy_purchase_movements:legacy};
}
module.exports = { todayJakarta, validDate, validateRestock, createRestockEvent, restockReport };
