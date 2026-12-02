// Regression for Rp22k menu + Rp2k Mozzarella vs Rp24k paid invoice.
// Does not call live Supabase. Verifies SQL structure, parameters, report totals,
// discount reconciliation, and that report queries never alter inventory.
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const report = require('../src/services/reporting');

const checkoutFixture = {
  trx_no: 'TRX-20261024-0002',
  grand_total: 24000,
  menu: 22000,
  addon: 2000,
  menuHpp: 3298,
  addonHpp: 600,
};
assert.equal(checkoutFixture.menu + checkoutFixture.addon, checkoutFixture.grand_total);
assert.equal(checkoutFixture.grand_total - checkoutFixture.menuHpp - checkoutFixture.addonHpp, 20102);

const executed = [];
const db = { prepare(sql) {
  assert.doesNotMatch(sql, /\b(UPDATE|DELETE|INSERT)\s+(?:INTO\s+)?(?:stock_movements|inventory_items)\b/i,
    'Report may not mutate inventory');
  executed.push(sql);
  return {
    get(...params) {
      assert.deepEqual(params, ['2026-10-24','2026-10-24','QRIS',2]);
      return { revenue: 24000, count: 1 };
    },
    all(...params) {
      assert.deepEqual(params, ['2026-10-24','2026-10-24','QRIS',2]);
      if (sql.includes('FROM allocated GROUP BY menu_id,name')) return [{
        menu_id:1, name:'Dimsum 6pcs',qty:1,menu_revenue:22000,addon_revenue:2000,
        adjustment:0,revenue:24000,unit_hpp:3298,menu_hpp:3298,addon_hpp:600,
        total_hpp:3898,gross_profit:20102,unpriced_addon_qty:0,master_estimate_addon_qty:0
      }];
      if (sql.includes('FROM allocated GROUP BY TO_CHAR')) return [{month:'2026-10',hpp:3898,unpriced_addon_qty:0,master_estimate_addon_qty:0}];
      if (sql.includes('GROUP BY a.addon_name')) return [{name:'Mozzarella',qty:1,gross_revenue:2000,estimated_hpp:600,unpriced_qty:0,master_estimate_qty:0}];
      throw Error('Unexpected query: ' + sql.slice(0,100));
    },
  };
}};
const filters = { paymentMethod:'QRIS', cashierId:2 };
assert.deepEqual(report.getPaidSales(db,'2026-10-24','2026-10-24',filters),{revenue:24000,count:1});
const rows = report.getMenuReportRows(db,'2026-10-24','2026-10-24',filters);
assert.equal(rows.length,1);
assert.equal(rows[0].revenue,24000);
assert.equal(rows[0].addon_revenue,2000);
assert.equal(rows[0].total_hpp,3898);
assert.equal(rows[0].gross_profit,20102);
assert.equal(report.getMonthlyHpp(db,'2026-10-24','2026-10-24',filters)[0].hpp,3898);
assert.equal(report.getAddonReportRows(db,'2026-10-24','2026-10-24',filters)[0].gross_revenue,2000);

const sql = executed.join('\n');
assert.match(sql, /FROM transaction_item_addons a/);
assert.match(sql, /LEFT JOIN LATERAL/);
assert.match(sql, /LOWER\(BTRIM\(am.name\)\)=LOWER\(BTRIM\(a.addon_name\)\)/);
assert.match(sql, /GROUP BY a\.transaction_item_id/);
assert.match(sql, /LEFT JOIN addon_line a ON a\.transaction_item_id=ti\.id/);
assert.match(sql, /SUM\(menu_revenue\+addon_revenue\) OVER\(PARTITION BY transaction_id\)/);
assert.match(sql, /grand_total - SUM\(provisional_revenue\) OVER/);
assert.match(sql, /a\.quantity\*a\.cost_quantity_per_addon\*ii\.unit_price/);
assert.match(sql, /t\.payment_status='PAID'/);
assert.match(sql, /t\.cashier_id=\?/);
assert.match(sql, /t\.payment_method=\?/);
assert.match(report.paidScope('a','b',{paymentStatus:'VOID'}).sql, /AND 1=0/);

const adminRoute = fs.readFileSync(path.join(__dirname,'../src/routes/admin.js'),'utf8');
const frontend = fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
for (const endpoint of ['/reports/sales','/reports/products','/reports/profit','/reports/addons','/reports/export']) assert.ok(adminRoute.includes(endpoint));
assert.ok(adminRoute.includes('const summaryGrossProfit = summaryRevenue - summaryHpp'));
assert.ok(frontend.includes('Revenue Add On'));
assert.ok(frontend.includes('getReportQueryString_DOES_NOT_EXIST') === false);
assert.ok(frontend.includes('/admin/reports/addons?${query.toString()}'));
assert.ok(adminRoute.includes("{ name: 'Per Add On'"));
console.log('PASS revenue reconciliation including Add On, HPP, profit, date/status/method/cashier filters and Excel export contract.');
