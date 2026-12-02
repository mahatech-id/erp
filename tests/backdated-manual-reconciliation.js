const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  getShiftMaterialReconciliation, attributeMovement,
} = require('../src/services/stock-reconciliation');

const iki = {
  id: 10, employee_id: 2, employee_name: 'Iki', date: '2026-10-24',
  check_in: '14:37:29', check_out: '22:38:58',
  check_in_dimsum: 200, check_in_ekado: 0, check_in_lumpia: 0,
  check_out_dimsum: 75, check_out_ekado: 0, check_out_lumpia: 0,
};
const sale = (transaction_id, type, time, qty, cashier_employee_id, date = '2026-10-24') => ({
  transaction_id, trx_no:`TRX-${date.replaceAll('-','')}-${String(transaction_id).padStart(4,'0')}`,
  date, time, type, cashier_employee_id,
  name:'Dimsum', qty,
});
// The 4pcs MANUAL transaction was inserted by Admin AFTER the shift, but
// transactions.date and its real stock movement belong to 24 Oct 2026.
const entries = [
  sale(1, 'POS', '19:00:00', 115, 2),
  sale(13, 'MANUAL', '23:55:00', 4, null),
];
function fakeDb(shifts, movementRows) {
  const queries = [];
  return {
    queries,
    prepare(sql) {
      queries.push(sql);
      if (sql.includes('FROM attendance a')) return {all(...args) {
        assert.deepEqual(args, ['2026-10-24','2026-10-24']);
        return shifts;
      }};
      if (sql.includes('FROM transactions t JOIN transaction_items ti')) return { all(...args) {
        assert.deepEqual(args,['2026-10-24','2026-10-24']);
        return [];
      } };
      if (sql.includes('FROM stock_movements sm')) return {all(...args) {
        assert.deepEqual(args, ['2026-10-24','2026-10-24']);
        return movementRows;
      }};
      throw new Error('Unexpected database read: ' + sql);
    },
  };
}

const db = fakeDb([iki], entries);
const rows = getShiftMaterialReconciliation(db,'2026-10-24','2026-10-24');
assert.equal(rows.length, 1);
assert.equal(rows[0].categories.dimsum.sold, 119, '115 POS + 4 backdated MANUAL');
assert.equal(rows[0].categories.dimsum.system_remaining, 81);
assert.equal(rows[0].categories.dimsum.physical_remaining, 75);
assert.equal(rows[0].categories.dimsum.difference, -6);
assert.equal(rows[0].status,'SELISIH');
assert.equal(rows[0].categories.ekado.status,'SESUAI');
assert.equal(rows[0].categories.lumpia.status,'SESUAI');
assert.deepEqual(rows[0].unattributed_manual, []);
assert.match(db.queries[1], /t\.date BETWEEN \? AND \?/);
assert.match(db.queries[1], /t\.payment_status = 'PAID'/);
assert.match(db.queries[1], /t\.type IN \('POS','MANUAL'\)/);
assert.match(db.queries[1], /sm\.type = 'SALE'/);
assert.match(db.queries[1], /sm\.note LIKE 'Varian terjual:%'/);
assert.doesNotMatch(db.queries.join('\n'), /\b(?:INSERT|UPDATE|DELETE)\s+(?:INTO\s+)?(?:stock_movements|inventory_items)\b/i);

// Multiple staff/overlapping shifts: an out-of-shift manual entry is
// ambiguous. It is flagged instead of being allocated twice.
const other = { ...iki, id:11, employee_id:3, employee_name:'Staff B', check_in:'13:00:00', check_out:'21:00:00',
  check_in_dimsum:100, check_out_dimsum:90 };
const ambiguous = getShiftMaterialReconciliation(fakeDb([iki,other],entries), '2026-10-24','2026-10-24');
assert.equal(ambiguous.find(r=>r.employee_name==='Iki').categories.dimsum.sold,115);
assert.equal(ambiguous.find(r=>r.employee_name==='Staff B').categories.dimsum.sold,0);
assert.equal(ambiguous[0].unattributed_manual.length,1);
assert.equal(ambiguous[0].unattributed_manual[0].qty,4);

// Multiple staff but unique shift matching the selected MANUAL clock time:
// allocate once. POS must never be attributed to an unrelated employee.
const morning = { ...other, check_in:'08:00:00', check_out:'12:00:00' };
const manualDuringShift = sale(15,'MANUAL','18:00:00',4,null);
const resolved = getShiftMaterialReconciliation(fakeDb([iki,morning],[entries[0], manualDuringShift]),'2026-10-24','2026-10-24');
assert.equal(resolved.find(r=>r.employee_name==='Iki').categories.dimsum.sold,119);
assert.equal(resolved.find(r=>r.employee_name==='Staff B').categories.dimsum.sold,0);
assert.deepEqual(resolved[0].unattributed_manual, []);

// A manual entry with explicit matching cashier/shift stays with that worker.
assert.equal(attributeMovement(sale(30,'MANUAL','18:00:00',4,2),[iki,other]).id, iki.id);
assert.equal(attributeMovement(sale(31,'POS','23:50:00',4,null),[iki]).id,iki.id, 'single shift accepts admin sale after closing');
// A real POS SALE movement from an admin cashier (no employee mapping) may be
// allocated by unique time or by the single business-day shift after closing.
assert.equal(attributeMovement(sale(32,'POS','18:00:00',1,null),[iki]).id,iki.id);
assert.equal(attributeMovement(sale(33,'POS','18:00:00',6,null),[iki,other]),null,
  'overlapping shifts cannot be double-counted');
assert.equal(attributeMovement(sale(34,'POS','18:00:00',6,3),[iki]),null,
  'do not move an explicit other-employee POS sale to Iki');
assert.equal(attributeMovement(sale(35,'POS','18:00:00',6,null),[iki,morning]).id,iki.id,
  'a uniquely matched shift may receive an admin POS sale');

const frontend = fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
const backend = fs.readFileSync(path.join(__dirname,'../src/routes/admin.js'),'utf8');
assert.match(frontend,/unallocatedWarning/);
assert.match(frontend,/Input Manual bertanggal mundur/);
assert.match(backend,/shift\.unattributed_manual/);
assert.match(backend,/name: 'Rekonsiliasi Bahan'/);
console.log('PASS backdated MANUAL movement +4 reconciles 115 to 119, guard overlapping shifts, live report and Excel warnings.');
