const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { attributeMovement, getShiftMaterialReconciliation } = require('../src/services/stock-reconciliation');

const date = '2026-10-21';
const iki = {id:21, employee_id:2, employee_name:'Iki', date,
  check_in:'13:30:00',check_out:'22:30:00',
  check_in_dimsum:100,check_in_ekado:0,check_in_lumpia:0,
  check_out_dimsum:93,check_out_ekado:0,check_out_lumpia:0};
const adminSale = {transaction_id:51,trx_no:'TRX-20261021-0051',date,
  time:'23:40:00',type:'POS',cashier_employee_id:null,name:'Dimsum',qty:1};
const staffSale = {transaction_id:61,trx_no:'TRX-20261021-0061',date,
  time:'23:55:00',type:'POS',cashier_employee_id:2,name:'Dimsum',qty:6};
const items = [adminSale,staffSale].map(t=>({...t,quantity:1,notes:'',
  name:`Dimsum ${t.qty}pcs`,category:'Dimsum',pcs_per_unit:t.qty}));
function mockDb(shifts, movements=[adminSale,staffSale], itemRows=items) {
  return {prepare(sql){return {all(...args){
    assert.deepEqual(args,[date,date]);
    if (sql.includes('FROM attendance a')) return shifts;
    if (sql.includes('FROM stock_movements sm')) return movements;
    if (sql.includes('FROM transactions t JOIN transaction_items ti')) return itemRows;
    throw Error('Unexpected SQL: '+sql);
  }}}};
}
const [row] = getShiftMaterialReconciliation(mockDb([iki]),date,date);
assert.equal(row.categories.dimsum.sold,7, '1+6 paid POS sales, not duplicated by saved item details');
assert.equal(row.categories.dimsum.system_remaining,93);
assert.equal(row.categories.dimsum.difference,0);
assert.equal(row.usage_by_source.dimsum.pos_manual,7);
assert.deepEqual(row.unattributed_sales, [], 'legitimate after-closing sales should not show error alert');
assert.equal(attributeMovement(adminSale,[iki]).id,21);
assert.equal(attributeMovement(staffSale,[iki]).id,21);

// Only one shift for Iki on the business date: even if other employees worked,
// Iki's own after-Clock-Out sale stays attributed to Iki exactly once.
const other = {...iki,id:22,employee_id:3,employee_name:'Other',check_out_dimsum:100};
assert.equal(attributeMovement(staffSale,[iki,other]).id,21);
assert.equal(attributeMovement(adminSale,[iki,other]),null, 'unlinked Admin with multiple out-of-time shifts is ambiguous');
assert.equal(attributeMovement({...staffSale,cashier_employee_id:3},[iki]),null, 'linked different employee not forcibly assigned');

const sameEmployeeSecondShift = {...iki,id:25,check_in:'09:00:00',check_out:'10:00:00'};
assert.equal(attributeMovement(staffSale,[iki,sameEmployeeSecondShift]),null, 'two shifts for same employee are ambiguous after hours');

// Fallback to item details for legacy SQL-injected sales without movements.
assert.equal(getShiftMaterialReconciliation(mockDb([iki],[],items),date,date)[0].categories.dimsum.sold,7);
assert.equal(getShiftMaterialReconciliation(mockDb([iki],[adminSale],items),date,date)[0].categories.dimsum.sold,7);
// If two workers and no valid attribution, keep a review note rather than double-count.
const ambiguous = getShiftMaterialReconciliation(mockDb([iki,other]),date,date);
assert.equal(ambiguous.find(x=>x.employee_id===2).categories.dimsum.sold,6);
assert.equal(ambiguous.find(x=>x.employee_id===3).categories.dimsum.sold,0);
assert.equal(ambiguous[0].unattributed_sales.length,1);
const ui = fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
assert.match(ui,/Catatan verifikasi \(bukan error transaksi\)/);
assert.doesNotMatch(ui,/Perhatian: ada transaksi yang belum masuk ke Terpakai Sistem/);
console.log('PASS 21-Oct after-closing POS admin + Iki: count once, unique attribution, no false error notification.');
