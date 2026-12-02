const assert = require('node:assert/strict');
const reporting = require('../src/services/reporting');

// Simulate a PostgreSQL advanced-aggregate failure after historical SQL Bulk
// imports. The same read-only fallback must recover profit, monthly HPP, and
// Add On breakdown WITHOUT creating stock movements.
let advancedFailures = 0;
const queries = [];
const db = {prepare(sql) {
  queries.push(sql);
  if ((sql.includes('WITH latest_recipe AS (') && sql.includes('addon_cost_lines')) ||
      (sql.includes('WITH addon_cost_lines AS (') && sql.includes('GROUP BY a.addon_name'))) {
    return {all() { advancedFailures++; const e = new Error('simulated aggregate failure'); e.code='XX000'; throw e; }};
  }
  if (/SELECT COALESCE\(SUM\(t\.grand_total\)/.test(sql))
    return {get() {return {revenue: 26000,count:1};}};
  if (sql.includes('FROM transaction_items ti') && sql.includes('ORDER BY t.id, ti.id'))
    return {all() {return [{transaction_id:1,date:'2026-08-15',grand_total:26000,
      item_id:1,menu_id:10,quantity:1,price:22000,notes:'',name:'Dimsum 4pcs',pcs_per_unit:4}];}};
  if (sql.includes('WITH latest_recipe AS (') && sql.includes('unit_hpp'))
    return {all() {return [{menu_id:10,unit_hpp:3000}];}};
  if (sql.includes('FROM addons am JOIN inventory_items'))
    return {all() {return [
      {id:3,name:'Nori',inventory_item_id:23,quantity_per_addon:6,scale_mode:'PER_PCS',inventory_unit:'g',inventory_cost:100},
      {id:4,name:'Chili Oil',inventory_item_id:24,quantity_per_addon:15,scale_mode:'FIXED',inventory_unit:'g',inventory_cost:40},
      {id:5,name:'Mozzarella',inventory_item_id:25,quantity_per_addon:6,scale_mode:'PER_PCS',inventory_unit:'g',inventory_cost:30}
    ];}};
  if (sql.includes('FROM transaction_item_addons a') && sql.includes('WHERE t.payment_status'))
    return {all() {return [
      {transaction_item_id:1,addon_id:null,addon_name:'Nori',quantity:1,unit_price:2000,inventory_item_id:null,quantity_per_addon:0,snapshot_cost:null},
      {transaction_item_id:1,addon_id:null,addon_name:'Chili Oil',quantity:1,unit_price:2000,inventory_item_id:null,quantity_per_addon:0,snapshot_cost:null},
    ];}};
  throw new Error('Unhandled test SQL: '+sql.slice(0,120));
}};
const previousWarn = console.warn;
console.warn = () => {};
try {
  const menu = reporting.getMenuReportRows(db,'2026-08-01','2026-08-31');
  assert.equal(menu.length,1);
  assert.equal(menu[0].menu_revenue,22000);
  assert.equal(menu[0].addon_revenue,4000);
  assert.equal(menu[0].revenue,26000);
  assert.equal(menu[0].adjustment,0);
  assert.equal(menu[0].menu_hpp,3000);
  assert.equal(menu[0].addon_hpp,4*100+15*40); // Nori 4g, Chili Oil fixed 15g.
  assert.equal(menu[0].total_hpp,4000);
  assert.equal(menu[0].gross_profit,22000);
  assert.equal(menu[0].master_estimate_addon_qty,2);
  assert.equal(menu[0].unpriced_addon_qty,0);
  const monthly = reporting.getMonthlyHpp(db,'2026-08-01','2026-08-31');
  assert.equal(monthly[0].hpp,4000);
  const addons = reporting.getAddonReportRows(db,'2026-08-01','2026-08-31');
  assert.equal(addons.length,2);
  assert.equal(addons.find(a=>a.name==='Nori').estimated_hpp,400);
  assert.equal(addons.find(a=>a.name==='Chili Oil').estimated_hpp,600);
  assert.equal(advancedFailures,3);
  assert.ok(queries.every(q=>!(/\b(INSERT|UPDATE|DELETE)\s+(?:INTO\s+)?(?:stock_movements|inventory_items|transactions)\b/i.test(q))));
} finally {console.warn = previousWarn;}
console.log('PASS: reports recover from SQL aggregate failures, historical master HPP for FIXED/PER_PCS, summary/monthly/addon parity and no mutations.');
