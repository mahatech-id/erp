// Resilient row-level computation for historic Add Ons when an advanced PostgreSQL
// aggregate fails. Read-only: no mutation of inventory, transactions or snapshots.
// This fallback intentionally uses simple SELECT statements rather than LATERAL
// aggregates, and keeps the same paid transaction / recipe / master priorities.
const { paidScope, getPaidSales } = require('./reporting');

function numeric(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function money(value) { return Math.round((numeric(value) + Number.EPSILON) * 100) / 100; }
function portionRatio(menu) {
  const name = String(menu.name || '').toLowerCase();
  if (/dimsum\s+satuan/.test(name)) return 1 / 6;
  const match = name.match(/(\d+)\s*pcs?/);
  if (match) return Number(match[1]) / 6;
  if (numeric(menu.pcs_per_unit) > 0) return numeric(menu.pcs_per_unit) / 6;
  return 1;
}
function calculate(db, from, to, filters = {}) {
  const scope = paidScope(from, to, filters);
  const source = db.prepare(`SELECT t.id AS transaction_id, t.date, t.grand_total,
      ti.id AS item_id, ti.menu_id, ti.quantity, ti.price, ti.notes,
      m.name, m.pcs_per_unit
    FROM transaction_items ti
    JOIN transactions t ON t.id=ti.transaction_id
    JOIN menu m ON m.id=ti.menu_id
    WHERE ${scope.sql}
    ORDER BY t.id, ti.id`).all(...scope.params);
  const costRows = db.prepare(`WITH latest_recipe AS (
      SELECT DISTINCT ON (menu_id) menu_id, id FROM recipes
      WHERE active=1 ORDER BY menu_id, version DESC
    )
    SELECT lr.menu_id, COALESCE(SUM(ri.quantity * COALESCE(ii.unit_price,0)),0) AS unit_hpp
    FROM latest_recipe lr
    LEFT JOIN recipe_items ri ON ri.recipe_id=lr.id
    LEFT JOIN inventory_items ii ON ii.id=ri.inventory_item_id
    GROUP BY lr.menu_id`).all();
  const recipeCost = new Map(costRows.map(x => [String(x.menu_id), numeric(x.unit_hpp)]));
  const masters = db.prepare(`SELECT am.id, am.name, am.inventory_item_id,
      am.quantity_per_addon, am.scale_mode, ii.unit AS inventory_unit,
      ii.unit_price AS inventory_cost
    FROM addons am JOIN inventory_items ii ON ii.id=am.inventory_item_id`).all();
  const byId = new Map(masters.map(a => [String(a.id), a]));
  const byName = new Map();
  for (const a of masters) {
    const key = String(a.name || '').trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(a);
  }
  const addonRows = db.prepare(`SELECT a.transaction_item_id, a.addon_id,
      a.addon_name, a.quantity, a.unit_price, a.inventory_item_id,
      a.quantity_per_addon, ii.unit_price AS snapshot_cost
    FROM transaction_item_addons a
    JOIN transaction_items ti ON ti.id=a.transaction_item_id
    JOIN transactions t ON t.id=ti.transaction_id
    LEFT JOIN inventory_items ii ON ii.id=a.inventory_item_id
    WHERE ${scope.sql}`).all(...scope.params);
  const addonsByItem = new Map();
  for (const a of addonRows) {
    const key = String(a.transaction_item_id);
    if (!addonsByItem.has(key)) addonsByItem.set(key, []);
    addonsByItem.get(key).push(a);
  }
  const rows = [];
  const addonSummary = new Map();
  const trxRows = new Map();
  for (const item of source) {
    const qty = numeric(item.quantity);
    const menuRevenue = qty * numeric(item.price);
    const ratio = portionRatio(item);
    const adds = addonsByItem.get(String(item.item_id)) || [];
    let addonRevenue = 0, addonHpp = 0, unpriced = 0, masterQty = 0;
    for (const a of adds) {
      const aq = numeric(a.quantity);
      const selling = aq * numeric(a.unit_price);
      addonRevenue += selling;
      const master = a.addon_id != null ? byId.get(String(a.addon_id)) :
        ((byName.get(String(a.addon_name || '').trim().toLowerCase()) || []).length === 1 ?
          byName.get(String(a.addon_name || '').trim().toLowerCase())[0] : null);
      const hasSnapshot = a.inventory_item_id != null && numeric(a.quantity_per_addon) > 0;
      const legacySpecial = ['nori','chili oil','saus pedas'].includes(String(a.addon_name || '').trim().toLowerCase());
      const validMasterUnit = ['g','kg'].includes(String(master?.inventory_unit || '').trim().toLowerCase());
      const usableMaster = master && numeric(master.quantity_per_addon) > 0 && (!legacySpecial || validMasterUnit);
      const formula = hasSnapshot ? numeric(a.quantity_per_addon) :
        usableMaster ? numeric(master.quantity_per_addon) * (master.scale_mode === 'FIXED' ? 1 : ratio) : 0;
      const cost = hasSnapshot ? numeric(a.snapshot_cost) : usableMaster ? numeric(master.inventory_cost) : 0;
      const priced = formula > 0 && cost > 0;
      const hpp = priced ? aq * formula * cost : 0;
      addonHpp += hpp;
      if (!priced) unpriced += aq;
      else if (!hasSnapshot) masterQty += aq;
      const key = String(a.addon_name);
      if (!addonSummary.has(key)) addonSummary.set(key, {
        name: key, qty: 0, gross_revenue: 0, estimated_hpp: 0,
        unpriced_qty: 0, master_estimate_qty: 0,
      });
      const sum = addonSummary.get(key);
      sum.qty += aq; sum.gross_revenue += selling; sum.estimated_hpp += hpp;
      sum.unpriced_qty += priced ? 0 : aq;
      sum.master_estimate_qty += priced && !hasSnapshot ? aq : 0;
    }
    const itemNotes = String(item.notes || '');
    const record = {
      item_id: item.item_id, transaction_id: item.transaction_id, date: item.date,
      grand_total: numeric(item.grand_total), menu_id: item.menu_id, name: item.name,
      qty, menu_revenue: menuRevenue, addon_revenue: addonRevenue,
      unit_hpp: recipeCost.get(String(item.menu_id)) || 0,
      menu_hpp: qty * (recipeCost.get(String(item.menu_id)) || 0),
      addon_hpp: addonHpp, unpriced_addon_qty: unpriced,
      master_estimate_addon_qty: masterQty,
    };
    rows.push(record);
    const k = String(item.transaction_id);
    if (!trxRows.has(k)) trxRows.set(k, []);
    trxRows.get(k).push({ record, notes: itemNotes });
  }
  for (const [id, items] of trxRows) {
    const gross = items.reduce((s, x) => s + x.record.menu_revenue + x.record.addon_revenue, 0);
    const total = items[0].record.grand_total;
    let allocated = 0;
    items.forEach((item, i) => {
      const r = item.record;
      const revenue = i === items.length - 1 ? money(total - allocated) :
        money(gross ? (r.menu_revenue + r.addon_revenue) * total / gross : total / items.length);
      r.revenue = revenue;
      r.adjustment = revenue - r.menu_revenue - r.addon_revenue;
      allocated += revenue;
    });
  }
  return { rows, addons: [...addonSummary.values()] };
}
function getMenuReportRows(db, from, to, filters = {}) {
  const data = calculate(db, from, to, filters);
  const menus = new Map();
  for (const r of data.rows) {
    const key = String(r.menu_id);
    if (!menus.has(key)) menus.set(key, {menu_id:r.menu_id,name:r.name,
      qty:0, menu_revenue:0, addon_revenue:0, adjustment:0,
      revenue:0,unit_hpp:0,menu_hpp:0,addon_hpp:0,total_hpp:0,gross_profit:0,
      unpriced_addon_qty:0,master_estimate_addon_qty:0});
    const m = menus.get(key);
    m.qty += r.qty; m.menu_revenue += r.menu_revenue; m.addon_revenue += r.addon_revenue;
    m.revenue += r.revenue;
    m.adjustment += r.adjustment;
    m.unit_hpp = r.unit_hpp; m.menu_hpp += r.menu_hpp; m.addon_hpp += r.addon_hpp;
    m.total_hpp += r.menu_hpp + r.addon_hpp;
    m.gross_profit += r.revenue - r.menu_hpp - r.addon_hpp;
    m.unpriced_addon_qty += r.unpriced_addon_qty;
    m.master_estimate_addon_qty += r.master_estimate_addon_qty;
  }
  const out = [...menus.values()].sort((a,b)=>b.revenue-a.revenue);
  const total = getPaidSales(db,from,to,filters).revenue;
  const assigned = out.reduce((s,r)=>s+r.revenue,0);
  const orphan = money(total - assigned);
  if (Math.abs(orphan) > .009) out.push({menu_id:null,name:'Penjualan tanpa rincian item (periksa data)',qty:0,
    menu_revenue:0,addon_revenue:0,adjustment:orphan,revenue:orphan,unit_hpp:0,menu_hpp:0,addon_hpp:0,total_hpp:0,
    gross_profit:orphan,unpriced_addon_qty:0,master_estimate_addon_qty:0,unallocated:true});
  return out;
}
function getMonthlyHpp(db, from, to, filters = {}) {
  const months = new Map();
  for (const r of calculate(db,from,to,filters).rows) {
    const month=String(r.date).slice(0,7);
    if (!months.has(month)) months.set(month, {month,hpp:0,unpriced_addon_qty:0,master_estimate_addon_qty:0});
    const m=months.get(month);
    m.hpp += r.menu_hpp+r.addon_hpp;
    m.unpriced_addon_qty += r.unpriced_addon_qty;
    m.master_estimate_addon_qty += r.master_estimate_addon_qty;
  }
  return [...months.values()].sort((a,b)=>a.month.localeCompare(b.month));
}
function getAddonReportRows(db,from,to,filters={}) {
  return calculate(db,from,to,filters).addons.sort((a,b)=>b.gross_revenue-a.gross_revenue);
}
module.exports = {calculate,getMenuReportRows,getMonthlyHpp,getAddonReportRows};
