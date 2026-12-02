const assert = require('node:assert/strict');
const {getShiftMaterialReconciliation,attributeMovement,isWithinShift} = require('../src/services/stock-reconciliation');
const date = '2026-10-28';
const shift = {id:82,employee_id:2,employee_name:'Iki',date,check_in:'15:00:00',check_out:'00:00:00',
 check_in_dimsum:96,check_in_ekado:0,check_in_lumpia:0,
 check_out_dimsum:45,check_out_ekado:0,check_out_lumpia:0};
const mk = (id,qty,type='POS',time='18:00:00') => ({transaction_id:id,trx_no:`TRX-20261028-${String(id).padStart(4,'0')}`,date,time,
 type,cashier_employee_id:null,quantity:1,notes:'[[VARIANTS:'+encodeURIComponent(JSON.stringify([{name:'Dimsum',quantity:qty}]))+']]',
 name:'Dimsum 6pcs',category:'Dimsum',pcs_per_unit:6});
// Eight PAID transactions, 51 pcs, but only one POS SALE movement of 6 pcs.
const items=[mk(1,6),mk(2,6,'POS','14:00:00'),mk(3,8,'BULK'),mk(4,6,'MANUAL'),
 mk(5,4,'POS'),mk(6,8,'BULK'),mk(7,6,'POS'),mk(8,7,'POS')];
const ledger=[{transaction_id:1,trx_no:items[0].trx_no,date,time:'18:00:00',type:'POS',
 cashier_employee_id:2,name:'Dimsum',qty:6}];
function dbFor(shifts, movements=ledger, sales=items) {
 const queries=[];
 return {queries,prepare(sql){queries.push(sql); return {all(...args){assert.deepEqual(args,[date,date]);
   if(sql.includes('FROM attendance a'))return shifts;
   if(sql.includes('FROM stock_movements sm'))return movements;
   if(sql.includes('FROM transactions t JOIN transaction_items ti'))return sales;
   throw Error('unexpected query: '+sql);
 }};}};
}
const db=dbFor([shift]);
const row=getShiftMaterialReconciliation(db,date,date)[0];
assert.equal(row.categories.dimsum.sold,51,'6 movements + 45 item-only sold pieces, not 6');
assert.equal(row.categories.dimsum.system_remaining,45,'96 - 51 = 45');
assert.equal(row.categories.dimsum.physical_remaining,45);
assert.equal(row.categories.dimsum.difference,0);
assert.equal(row.categories.dimsum.status,'SESUAI');
assert.equal(row.usage_by_source.dimsum.pos_manual,35);
assert.equal(row.usage_by_source.dimsum.bulk,16);
assert.equal(row.categories.ekado.status,'SESUAI');
assert.equal(row.categories.lumpia.status,'SESUAI');
assert.deepEqual(row.unresolved_bulk,[]);
assert.deepEqual(row.unattributed_sales,[]);
assert.ok(db.queries.every(q => !/\b(?:UPDATE|DELETE|INSERT)\s+(?:INTO\s+)?(?:stock_movements|transactions|attendance)\b/i.test(q)));
assert.equal(isWithinShift('23:59:59',shift),true,'Clock Out at midnight belongs to next day');
assert.equal(attributeMovement({...ledger[0],time:'23:00:00'},[shift]).id,shift.id);
// No double count when the same POS sale appears in both item data and ledger.
assert.equal(getShiftMaterialReconciliation(dbFor([shift],ledger,[items[0]]),date,date)[0].categories.dimsum.sold,6);
// Other shifts must not receive unowned fallback sales twice.
const second={...shift,id:83,employee_id:3,employee_name:'Other',check_in:'15:00:00'};
const ambiguous=getShiftMaterialReconciliation(dbFor([shift,second],[],[items[1]]),date,date);
assert.equal(ambiguous[0].categories.dimsum.sold,0);
assert.equal(ambiguous[1].categories.dimsum.sold,0);
assert.equal(ambiguous[0].unattributed_sales[0].qty,6);
console.log('PASS Oct 28: 8 PAID sales, 51 pcs, 96 - 51 = 45 SESUAI; ledger and SQL imports not double-counted.');
