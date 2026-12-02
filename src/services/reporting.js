// Paid-sales reporting: menu, add-on snapshots, signed adjustments and estimated HPP (positive = bonus revenue, negative = discount).
// Keeps all report endpoints / exports on one source of truth (transactions.grand_total).
// NO inventory updates are performed here.

function paidScope(from, to, filters = {}) {
  const params = [from, to];
  let sql = "t.payment_status='PAID' AND t.date BETWEEN ? AND ?";
  if (filters.paymentMethod) { sql += ' AND t.payment_method=?'; params.push(filters.paymentMethod); }
  if (filters.cashierId) { sql += ' AND t.cashier_id=?'; params.push(filters.cashierId); }
  if (filters.paymentStatus && filters.paymentStatus !== 'PAID') sql += ' AND 1=0';
  return { sql, params };
}

// PER_PCS addons use a 6-piece master base (4pcs=4/6, single=1/6).
// FIXED addons consume master base exactly per addon, independent of pcs. For POS/Manual the
// addon quantity stored on transaction_item_addons is ALREADY the total
// sold quantity, so NEVER multiply it by transaction_items.quantity again.
// This formula must remain aligned with services/addon-portions.js.
const menuPortionRatioSql = `CASE
  WHEN LOWER(m.name) ~ 'dimsum[[:space:]]+satuan' THEN 1::numeric / 6
  WHEN SUBSTRING(LOWER(m.name) FROM '([0-9]+)[[:space:]]*pcs?') IS NOT NULL
    THEN SUBSTRING(LOWER(m.name) FROM '([0-9]+)[[:space:]]*pcs?')::numeric / 6
  WHEN m.pcs_per_unit > 0 THEN m.pcs_per_unit::numeric / 6
  ELSE 1::numeric END`;

// Master Add On is only a *reporting fallback*: never update historical rows
// and never create stock_movements or inventory changes. Use actual immutable
// transaction snapshots when available, then match one unique master Add On
// by id (preferred) or case-insensitive name (legacy SQL/Bulk imports).
// A missing/ambiguous match, invalid takaran or missing current cost is still
// counted as "Qty Tanpa Data HPP", never silently assigned a zero HPP.
function addonCostCTE() {
  return `addon_cost_lines AS (
    SELECT a.transaction_item_id, a.addon_name, a.quantity, a.unit_price,
      CASE WHEN a.inventory_item_id IS NOT NULL AND a.quantity_per_addon > 0
        THEN a.inventory_item_id
        WHEN LOWER(BTRIM(a.addon_name)) IN ('nori','chili oil','saus pedas') AND LOWER(BTRIM(master.inventory_unit)) NOT IN ('g','kg') THEN NULL
        ELSE master.inventory_item_id END AS cost_inventory_item_id,
      CASE WHEN a.inventory_item_id IS NOT NULL AND a.quantity_per_addon > 0
        THEN a.quantity_per_addon::numeric
        WHEN master.inventory_item_id IS NOT NULL AND master.quantity_per_addon > 0
          AND (LOWER(BTRIM(a.addon_name)) NOT IN ('nori','chili oil','saus pedas') OR LOWER(BTRIM(master.inventory_unit)) IN ('g','kg'))
          THEN master.quantity_per_addon::numeric * (CASE WHEN master.scale_mode='FIXED' THEN 1::numeric ELSE (${menuPortionRatioSql}) END)
        ELSE NULL END AS cost_quantity_per_addon,
      CASE WHEN a.inventory_item_id IS NOT NULL AND a.quantity_per_addon > 0 THEN 'SNAPSHOT'
        WHEN master.inventory_item_id IS NOT NULL AND master.quantity_per_addon > 0
          AND (LOWER(BTRIM(a.addon_name)) NOT IN ('nori','chili oil','saus pedas') OR LOWER(BTRIM(master.inventory_unit)) IN ('g','kg'))
          THEN 'MASTER_ESTIMATE'
        ELSE 'UNPRICED' END AS cost_source
    FROM transaction_item_addons a
    JOIN transaction_items ti ON ti.id=a.transaction_item_id
    JOIN menu m ON m.id=ti.menu_id
    LEFT JOIN LATERAL (
      SELECT MIN(am.inventory_item_id) AS inventory_item_id,
        MIN(am.quantity_per_addon) AS quantity_per_addon,
        MIN(am.scale_mode) AS scale_mode,
        MIN(ii_master.unit) AS inventory_unit
      FROM addons am
      JOIN inventory_items ii_master ON ii_master.id=am.inventory_item_id
      WHERE (a.addon_id IS NOT NULL AND am.id=a.addon_id)
         OR (a.addon_id IS NULL AND LOWER(BTRIM(am.name))=LOWER(BTRIM(a.addon_name)))
      HAVING COUNT(*)=1
    ) master ON TRUE
  )`;
}

function addonHppSql(alias = 'a', inventory = 'ii') {
  const usable = `${alias}.cost_inventory_item_id IS NOT NULL AND ${alias}.cost_quantity_per_addon > 0 AND ${inventory}.unit_price > 0`;
  return {
    hpp: `CASE WHEN ${usable} THEN ${alias}.quantity*${alias}.cost_quantity_per_addon*${inventory}.unit_price ELSE 0 END`,
    unpriced: `CASE WHEN ${usable} THEN 0 ELSE ${alias}.quantity END`,
    estimatedFromMaster: `CASE WHEN ${usable} AND ${alias}.cost_source='MASTER_ESTIMATE' THEN ${alias}.quantity ELSE 0 END`,
  };
}

// Pre-aggregate Add Ons before joining them to menu lines. Directly joining
// raw Add On rows to menu/recipe rows would duplicate menu HPP and quantities.
function allocatedItemCTE(where) {
  const cost = addonHppSql();
  return `WITH latest_recipe AS (
    SELECT DISTINCT ON (menu_id) menu_id,id FROM recipes
    WHERE active=1 ORDER BY menu_id,version DESC
  ), recipe_cost AS (
    SELECT lr.menu_id, COALESCE(SUM(ri.quantity*COALESCE(ii.unit_price,0)),0)::numeric AS unit_hpp
    FROM latest_recipe lr LEFT JOIN recipe_items ri ON ri.recipe_id=lr.id
    LEFT JOIN inventory_items ii ON ii.id=ri.inventory_item_id GROUP BY lr.menu_id
  ), ${addonCostCTE()}, addon_line AS (
    SELECT a.transaction_item_id,
      COALESCE(SUM(a.quantity*a.unit_price),0)::numeric AS addon_revenue,
      COALESCE(SUM(${cost.hpp}),0)::numeric AS addon_hpp,
      COALESCE(SUM(${cost.unpriced}),0)::numeric AS unpriced_addon_qty,
      COALESCE(SUM(${cost.estimatedFromMaster}),0)::numeric AS master_estimate_addon_qty
    FROM addon_cost_lines a
    LEFT JOIN inventory_items ii ON ii.id=a.cost_inventory_item_id
    GROUP BY a.transaction_item_id
  ), base_lines AS (
    SELECT ti.id AS item_id,t.id AS transaction_id,t.date,t.grand_total::numeric AS grand_total,
      m.id AS menu_id,m.name,ti.quantity::numeric AS qty,
      (ti.quantity*ti.price)::numeric AS menu_revenue,
      COALESCE(a.addon_revenue,0) AS addon_revenue,
      COALESCE(rc.unit_hpp,0) AS unit_hpp,
      (ti.quantity*COALESCE(rc.unit_hpp,0))::numeric AS menu_hpp,
      COALESCE(a.addon_hpp,0) AS addon_hpp,
      COALESCE(a.unpriced_addon_qty,0) AS unpriced_addon_qty,
      COALESCE(a.master_estimate_addon_qty,0) AS master_estimate_addon_qty
    FROM transaction_items ti JOIN transactions t ON t.id=ti.transaction_id
    JOIN menu m ON m.id=ti.menu_id
    LEFT JOIN recipe_cost rc ON rc.menu_id=m.id
    LEFT JOIN addon_line a ON a.transaction_item_id=ti.id
    WHERE ${where}
  ), weighted AS (
    SELECT *,
      SUM(menu_revenue+addon_revenue) OVER(PARTITION BY transaction_id) AS gross_transaction,
      COUNT(*) OVER(PARTITION BY transaction_id) AS line_count
    FROM base_lines
  ), provisional AS (
    SELECT *, ROUND(CASE WHEN gross_transaction<>0
      THEN (menu_revenue+addon_revenue)*grand_total/gross_transaction
      ELSE grand_total/line_count END,2) AS provisional_revenue
    FROM weighted
  ), allocated AS (
    SELECT *, CASE WHEN ROW_NUMBER() OVER(PARTITION BY transaction_id ORDER BY item_id DESC)=1
      THEN grand_total - SUM(provisional_revenue) OVER(PARTITION BY transaction_id) + provisional_revenue
      ELSE provisional_revenue END AS revenue
    FROM provisional
  )`;
}

function getPaidSales(db, from, to, filters = {}) {
  const scope = paidScope(from, to, filters);
  const result = db.prepare(`SELECT COALESCE(SUM(t.grand_total),0) AS revenue, COUNT(*)::int AS count
    FROM transactions t WHERE ${scope.sql}`).get(...scope.params);
  return { revenue: Number(result?.revenue || 0), count: Number(result?.count || 0) };
}

function getMenuReportRows(db, from, to, filters = {}) {
  try { return getMenuReportRowsSql(db, from, to, filters); } catch (error) {
    console.warn('[reporting/menu] SQL aggregation failed; switching to read-only row fallback:', error.code || 'NO_CODE', error.message);
    return require('./reporting-fallback').getMenuReportRows(db, from, to, filters);
  }
}
function getMenuReportRowsSql(db, from, to, filters = {}) {
  const scope = paidScope(from, to, filters);
  const rows = db.prepare(`${allocatedItemCTE(scope.sql)}
    SELECT menu_id,name,SUM(qty)::numeric AS qty,
      SUM(menu_revenue)::numeric AS menu_revenue,
      SUM(addon_revenue)::numeric AS addon_revenue,
      SUM(revenue-menu_revenue-addon_revenue)::numeric AS adjustment,
      SUM(revenue)::numeric AS revenue,
      MAX(unit_hpp)::numeric AS unit_hpp,
      SUM(menu_hpp)::numeric AS menu_hpp,
      SUM(addon_hpp)::numeric AS addon_hpp,
      SUM(menu_hpp+addon_hpp)::numeric AS total_hpp,
      SUM(revenue-menu_hpp-addon_hpp)::numeric AS gross_profit,
      SUM(unpriced_addon_qty)::numeric AS unpriced_addon_qty,
      SUM(master_estimate_addon_qty)::numeric AS master_estimate_addon_qty
    FROM allocated GROUP BY menu_id,name ORDER BY revenue DESC`).all(...scope.params).map(r => {
      const out = { ...r };
      for (const key of ['qty','menu_revenue','addon_revenue','adjustment','revenue','unit_hpp','menu_hpp','addon_hpp','total_hpp','gross_profit','unpriced_addon_qty','master_estimate_addon_qty']) out[key] = Number(out[key] || 0);
      return out;
    });
  // A direct SQL import may have inserted a paid transaction with no menu lines.
  // Surface that revenue explicitly instead of misreporting total PAID revenue.
  const total = getPaidSales(db, from, to, filters).revenue;
  const assigned = rows.reduce((sum, r) => sum + r.revenue, 0);
  const orphanRevenue = Math.round((total - assigned) * 100) / 100;
  if (Math.abs(orphanRevenue) > 0.009) rows.push({
    menu_id: null, name: 'Penjualan tanpa rincian item (periksa data)', qty: 0,
    menu_revenue: 0, addon_revenue: 0, adjustment: orphanRevenue,
    revenue: orphanRevenue, unit_hpp: 0, menu_hpp: 0, addon_hpp: 0,
    total_hpp: 0, gross_profit: orphanRevenue, unpriced_addon_qty: 0, master_estimate_addon_qty: 0,
    unallocated: true,
  });
  return rows;
}

function getMonthlyHpp(db, from, to, filters = {}) {
  try { return getMonthlyHppSql(db, from, to, filters); } catch (error) {
    console.warn('[reporting/monthly] SQL aggregation failed; switching to read-only row fallback:', error.code || 'NO_CODE', error.message);
    return require('./reporting-fallback').getMonthlyHpp(db, from, to, filters);
  }
}
function getMonthlyHppSql(db, from, to, filters = {}) {
  const scope = paidScope(from, to, filters);
  const rows = db.prepare(`${allocatedItemCTE(scope.sql)}
    SELECT TO_CHAR(date::date,'YYYY-MM') AS month,
      COALESCE(SUM(menu_hpp+addon_hpp),0)::numeric AS hpp,
      COALESCE(SUM(unpriced_addon_qty),0)::numeric AS unpriced_addon_qty,
      COALESCE(SUM(master_estimate_addon_qty),0)::numeric AS master_estimate_addon_qty
    FROM allocated GROUP BY TO_CHAR(date::date,'YYYY-MM')`).all(...scope.params);
  return rows.map(r => ({ month: r.month, hpp: Number(r.hpp || 0), unpriced_addon_qty: Number(r.unpriced_addon_qty || 0), master_estimate_addon_qty: Number(r.master_estimate_addon_qty || 0) }));
}


// Separate audit-friendly add-on report. Revenue is *before* allocated discounts;
// total net revenue remains the transaction grand_total in the menu profit view.
function getAddonReportRows(db, from, to, filters = {}) {
  try { return getAddonReportRowsSql(db, from, to, filters); } catch (error) {
    console.warn('[reporting/addons] SQL aggregation failed; switching to read-only row fallback:', error.code || 'NO_CODE', error.message);
    return require('./reporting-fallback').getAddonReportRows(db, from, to, filters);
  }
}
function getAddonReportRowsSql(db, from, to, filters = {}) {
  const scope = paidScope(from, to, filters);
  const cost = addonHppSql();
  const rows = db.prepare(`WITH ${addonCostCTE()}
    SELECT a.addon_name AS name,
      SUM(a.quantity)::numeric AS qty,
      SUM(a.quantity*a.unit_price)::numeric AS gross_revenue,
      COALESCE(SUM(${cost.hpp}),0)::numeric AS estimated_hpp,
      COALESCE(SUM(${cost.unpriced}),0)::numeric AS unpriced_qty,
      COALESCE(SUM(${cost.estimatedFromMaster}),0)::numeric AS master_estimate_qty
    FROM addon_cost_lines a
    JOIN transaction_items ti ON ti.id=a.transaction_item_id
    JOIN transactions t ON t.id=ti.transaction_id
    LEFT JOIN inventory_items ii ON ii.id=a.cost_inventory_item_id
    WHERE ${scope.sql}
    GROUP BY a.addon_name ORDER BY gross_revenue DESC`).all(...scope.params);
  return rows.map(r => ({ name: r.name, qty: Number(r.qty||0),
    gross_revenue: Number(r.gross_revenue||0), estimated_hpp: Number(r.estimated_hpp||0),
    unpriced_qty: Number(r.unpriced_qty||0), master_estimate_qty: Number(r.master_estimate_qty||0) }));
}

module.exports = { paidScope, getPaidSales, getMenuReportRows, getMonthlyHpp, getAddonReportRows };
