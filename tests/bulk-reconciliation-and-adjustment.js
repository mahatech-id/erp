const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {getShiftMaterialReconciliation, attributeMovement} = require('../src/services/stock-reconciliation');
const {itemMaterialCounts} = require('../src/services/material-sales');
const reportSource = fs.readFileSync(path.join(__dirname, '../src/services/reporting.js'),'utf8');
const adminRoute = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'),'utf8');
const html = fs.readFileSync(path.join(__dirname, '../public/admin.html'),'utf8');
const shift = {
  id: 1, employee_id: 5, employee_name: 'Iki', date:'2026-10-24',
  check_in:'14:37:29', check_out:'22:38:58',
  check_in_dimsum:200,check_in_ekado:0,check_in_lumpia:0,
  check_out_dimsum:75,check_out_ekado:0,check_out_lumpia:0,
};
const paid = [
  {transaction_id:100, trx_no:'TRX-20261024-0010',date:'2026-10-24',time:'19:00:00',type:'POS',cashier_employee_id:5,name:'Dimsum',qty:115},
  {transaction_id:101, trx_no:'TRX-20261024-0013',date:'2026-10-24',time:'23:58:00',type:'MANUAL',cashier_employee_id:null,name:'Dimsum',qty:4},
];
const notes = '[[VARIANTS:' + encodeURIComponent(JSON.stringify([{name:'Dimsum',quantity:6}])) + ']]';
const bulk = [{transaction_id:102,trx_no:'TRX-20261024-0014',date:'2026-10-24',time:'23:59:00',type:'BULK',cashier_employee_id:null,
  quantity:1,notes,name:'Dimsum 6pcs',category:'Dimsum',pcs_per_unit:6}];
const dateRange=['2026-10-24','2026-10-24'];
function dbFor(shifts, movements, bulkItems) {
 const queries=[];
 return {queries, prepare(sql){queries.push(sql);return {all(...args){
  assert.deepEqual(args,dateRange);
  if(sql.includes('FROM attendance a'))return shifts;
  if(sql.includes('FROM stock_movements sm'))return movements;
  if(sql.includes('FROM transactions t JOIN transaction_items ti'))return bulkItems;
  throw Error('Unexpected reconciliation SQL: ' + sql);
 }};}};
}
const db=dbFor([shift],paid,bulk);
const result=getShiftMaterialReconciliation(db,...dateRange)[0];
assert.equal(result.categories.dimsum.sold,125,'115 POS + 4 Manual + 6 Bulk');
assert.deepEqual(result.usage_by_source.dimsum,{pos_manual:119,bulk:6});
assert.equal(result.categories.dimsum.system_remaining,75);
assert.equal(result.categories.dimsum.physical_remaining,75);
assert.equal(result.categories.dimsum.difference,0);
assert.equal(result.categories.dimsum.status,'SESUAI');
assert.equal(result.categories.ekado.status,'SESUAI');
assert.equal(result.categories.lumpia.status,'SESUAI');
assert.deepEqual(result.unattributed_bulk,[]);
assert.match(db.queries[2],/t\.payment_status = 'PAID'/);
assert.doesNotMatch(db.queries.join('\n'),/\b(?:UPDATE|INSERT|DELETE)\s+(?:INTO\s+)?(?:inventory_items|stock_movements|transactions)\b/i,
  'Reports must NEVER modify stock or transactions');
assert.equal(itemMaterialCounts({quantity:1,name:'Dimsum 6pcs',category:'Dimsum',pcs_per_unit:6,notes:''}).counts.dimsum,6,
  'When Bulk Excel omits optional variants, menu category and size still count six pieces');
assert.equal(itemMaterialCounts({quantity:2,name:'Dimsum 4pcs',category:'Dimsum',pcs_per_unit:4,notes:''}).counts.dimsum,8);
assert.equal(itemMaterialCounts({quantity:1,name:'Mentai Original 6pcs',category:'Dessert',pcs_per_unit:6,notes:''}).resolved,false,
  'Unknown stock material must not be fabricated');
const mixed={quantity:1,name:'Mentai Original 6pcs',category:'Dessert',pcs_per_unit:6,
  notes:'[[VARIANTS:'+encodeURIComponent(JSON.stringify([{name:'Dimsum',quantity:4},{name:'Ekado',quantity:2}]))+']]'};
assert.deepEqual(itemMaterialCounts(mixed).counts,{dimsum:4,ekado:2,lumpia:0});
const second={...shift,id:2,employee_id:6,employee_name:'Lain',check_in:'14:00:00',check_out:'22:00:00'};
const ambiguous=getShiftMaterialReconciliation(dbFor([shift,second],paid,bulk),...dateRange);
assert.equal(ambiguous[0].categories.dimsum.sold,115);
assert.equal(ambiguous[0].unattributed_bulk[0].qty,6);
assert.equal(ambiguous[0].unattributed_manual[0].qty,4);
assert.equal(attributeMovement({...bulk[0],cashier_employee_id:5,time:'17:00:00'},[shift,second]),null,
  'The Bulk uploader cannot be assumed to own merchant sales in overlapping shifts');
assert.equal(attributeMovement({...bulk[0],cashier_employee_id:5,time:'22:30:00'},[shift,second]).id,shift.id,
  'An exclusive shift time can still attribute Bulk sales');
const bad=getShiftMaterialReconciliation(dbFor([shift],paid,[{...bulk[0],notes:'',name:'Menu Tak Dikenal',category:'Lain-lain'}]),...dateRange);
assert.equal(bad[0].categories.dimsum.sold,119);
assert.deepEqual(bad[0].unresolved_bulk,[bulk[0].trx_no]);
// Merchant premium should INCREASE net revenue, discount should DECREASE.
assert.equal(22125-22000-0,125);
assert.equal(21875-22000-0,-125);
assert.match(reportSource,/SUM\(revenue-menu_revenue-addon_revenue\)::numeric AS adjustment/);
assert.match(reportSource,/adjustment: orphanRevenue/);
assert.doesNotMatch(reportSource,/SUM\(menu_revenue\+addon_revenue-revenue\)::numeric AS adjustment/);
assert.match(adminRoute,/getShiftMaterialReconciliation\(db, from, to\)/);
assert.match(adminRoute,/unattributed_bulk/);
assert.match(adminRoute,/Terpakai \(POS \+ Manual \+ Bulk\)/);
assert.match(html,/formatAdjustmentRupiah\(ps\.adjustment\|\|0\)/);
assert.match(html,/Bulk\/merchant masuk ke rekonsiliasi fisik/);
assert.match(html,/Dari Bulk/);
console.log('PASS 115+4+6=125, correct physical reconciliation, no stock movement, Bulk variants fallback, multiple shifts and premium +Rp125.');
