const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const reporting = require('../src/services/reporting');
const { scaledAddonQuantityPerUnit } = require('../src/services/addon-portions');

// Formula applies only to cost quantity, not selling price or paid amount.
for (const [menu, factor] of [['Dimsum 6pcs',1],['Dimsum 4pcs',4/6],['Dimsum Satuan',1/6]]) {
  assert.ok(Math.abs(scaledAddonQuantityPerUnit(1,{name:menu})-factor)<1e-9);
}
assert.ok(Math.abs(scaledAddonQuantityPerUnit(20,{name:'Dimsum 4pcs'})-20*4/6)<1e-9);

const sqls=[];
const db={prepare(sql){sqls.push(sql);return {
  get(){return {revenue:24000,count:1}},
  all(){if (sql.includes('GROUP BY a.addon_name')) return [
      {name:'Nori',qty:2,gross_revenue:4000,estimated_hpp:1500,unpriced_qty:0,master_estimate_qty:2},
      {name:'Mozzarella',qty:1,gross_revenue:2000,estimated_hpp:1926.67,unpriced_qty:0,master_estimate_qty:1}];
    if (sql.includes('GROUP BY menu_id,name')) return [{menu_id:1,name:'Dimsum 4pcs',qty:1,menu_revenue:20000,
      addon_revenue:2000,adjustment:2000,
      revenue:24000,unit_hpp:7000,menu_hpp:7000,addon_hpp:1926.67,total_hpp:8926.67,
      gross_profit:15073.33,unpriced_addon_qty:0,master_estimate_addon_qty:1}];
    if (sql.includes('GROUP BY TO_CHAR')) return [{month:'2026-08',hpp:8926.67,unpriced_addon_qty:0,master_estimate_addon_qty:1}];
    throw new Error('Unrecognized SQL');
  }};
}};
const filter={paymentMethod:'QRIS',cashierId:2};
const perAddOn=reporting.getAddonReportRows(db,'2026-08-01','2026-08-31',filter);
assert.equal(perAddOn.length,2);
assert.equal(perAddOn[0].master_estimate_qty,2);
assert.equal(perAddOn[1].unpriced_qty,0);
assert.equal(perAddOn[1].estimated_hpp,1926.67);
const menu=reporting.getMenuReportRows(db,'2026-08-01','2026-08-31',filter);
assert.equal(menu[0].addon_hpp,1926.67);
assert.equal(menu[0].master_estimate_addon_qty,1);
const monthly=reporting.getMonthlyHpp(db,'2026-08-01','2026-08-31',filter);
assert.equal(monthly[0].hpp,8926.67);
assert.equal(monthly[0].master_estimate_addon_qty,1);

const query=sqls.join('\n');
for (const pattern of [
  /LEFT JOIN LATERAL/,
  /LOWER\(BTRIM\(am\.name\)\)=LOWER\(BTRIM\(a\.addon_name\)\)/,
  /HAVING COUNT\(\*\)=1/,
  /a\.inventory_item_id IS NOT NULL AND a\.quantity_per_addon > 0/,
  /a\.quantity\*a\.cost_quantity_per_addon\*ii\.unit_price/,
  /SUBSTRING\(LOWER\(m\.name\)/,
  /m\.pcs_per_unit > 0/,
  /ii\.unit_price > 0/,
  /cost_source='MASTER_ESTIMATE'/,
  /t\.payment_status='PAID'/,
]) assert.match(query,pattern);
assert.doesNotMatch(query,/\b(?:INSERT|UPDATE|DELETE)\s+(?:INTO\s+)?(?:stock_movements|inventory_items)\b/i);

const admin=fs.readFileSync(path.join(root,'src/routes/admin.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
assert.match(admin, /master_estimate_qty/);
assert.match(admin, /master_estimate_addon_qty/);
assert.match(html, /Qty Estimasi dari Master/);
assert.match(html, /Qty Tanpa Data HPP/);
assert.match(html, /rasio pcs menu/);
assert.match(html, /Perhitungan laporan tidak mengubah stock movement/);

// Historical importer intentionally leaves no inventory link/movement.
// Reporting must NEVER backfill snapshots, or VOID may incorrectly return stock.
const pos=fs.readFileSync(path.join(root,'src/services/pos.js'),'utf8');
assert.match(pos,/inventory_item_id: null, quantity_per_addon: 0/);
assert.match(pos,/trackInventory = type === 'POS' \|\| type === 'MANUAL'/);
console.log('PASS: SQL/Bulk Add On HPP fallback follows master formula 6\/6, 4\/6, Satuan\/6; no mutations, report\/Excel consistency.');
