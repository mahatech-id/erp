const assert = require('node:assert/strict');
const {getShiftMaterialReconciliation, attributeMovement} = require('../src/services/stock-reconciliation');
const date='2026-10-21';
const shift={id:21,employee_id:2,employee_name:'Iki',date,
  check_in:'13:30:00',check_out:'22:30:00',check_in_dimsum:100,check_in_ekado:0,check_in_lumpia:0,
  check_out_dimsum:93,check_out_ekado:0,check_out_lumpia:0};
const ledger=[1,6].map((qty,i)=>({transaction_id:51+i*10,
  trx_no:`TRX-20261021-00${51+i*10}`,date,time:'19:30:00',type:'POS',
  cashier_employee_id:null,name:'Dimsum',qty}));
const items=ledger.map(row=>({...row,quantity:1,notes:'',category:'Dimsum',
  name:`Dimsum ${row.qty}pcs`,pcs_per_unit:row.qty}));
const db={prepare(sql){return {all(...args){assert.deepEqual(args,[date,date]);
  if(sql.includes('FROM attendance a'))return [shift];
  if(sql.includes('FROM stock_movements sm'))return ledger;
  if(sql.includes('FROM transactions t JOIN transaction_items ti'))return items;
  throw new Error('unexpected SQL '+sql);
}}}};
const [result]=getShiftMaterialReconciliation(db,date,date);
assert.equal(result.categories.dimsum.sold,7);
assert.equal(result.categories.dimsum.system_remaining,93);
assert.equal(result.categories.dimsum.difference,0);
assert.equal(result.usage_by_source.dimsum.pos_manual,7);
assert.deepEqual(result.unattributed_sales,[]);
// Duplicate item snapshots must never be added to 1+6 ledger movements.
assert.equal(attributeMovement({...ledger[0],cashier_employee_id:3},[shift]),null);
assert.equal(attributeMovement({...ledger[0],time:'12:00:00'},[shift]).id,shift.id, 'single shift gets valid late/admin POS even when time outside shift');
assert.equal(attributeMovement(ledger[0],[shift,{...shift,id:22,employee_id:4}]),null);
console.log('PASS admin POS 1+6 -> unique shift even outside clock hours, no double count, ambiguous POS stays flagged.');
