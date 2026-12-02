// Regression test: one consistent transaction detail layout for POS, manual, and bulk imports.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function verify(view, type, expectedGrandTotal) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', view), 'utf8');
  const start = html.indexOf('async function showTrxDetail(id) {');
  assert.ok(start >= 0, `Missing detail renderer in ${view}`);
  const end = html.indexOf('\nlet me = null;', start);
  assert.ok(end > start, `Missing detail renderer boundary in ${view}`);
  const script = html.slice(start, end);
  const modalBody = { innerHTML: '', append(el) { this.receiptButton = el; } };
  const modalOverlay = { style: {} };
  const trx = {
    id: 1, trx_no: 'TRX-TEST-001', date: '2026-10-23', time: '14:30',
    type, payment_status: 'PAID', payment_method: 'CASH',
    grand_total: expectedGrandTotal, paid_amount: expectedGrandTotal, change_amount: 0,
    items: [{ menu_name: 'Mentai Original', price: 30000, quantity: 1,
      notes: '', addons: [{ addon_name: 'Mozzarella', unit_price: 3000, quantity: 1 },
        { addon_name: 'Chili Oil', unit_price: 2000, quantity: 2 }] }]
  };
  const ctx = {
    api: async () => trx,
    document: { getElementById(id) { return id === 'modalBody' ? modalBody : modalOverlay; }, createElement() { return {}; } },
    rupiah: value => `Rp${Number(value).toLocaleString('id-ID')}`,
    formatTransactionNotes: () => ''
  };
  vm.createContext(ctx);
  vm.runInContext(script, ctx);
  await vm.runInContext('showTrxDetail(1)', ctx);
  for (const expected of ['Subtotal Menu', 'Subtotal Add On', 'Mozzarella', 'Chili Oil', 'Rp30.000', 'Rp3.000', 'Rp4.000', 'Rp7.000', 'Rp37.000']) {
    assert.ok(modalBody.innerHTML.includes(expected), `${view}/${type}: expected ${expected}`);
  }
  assert.equal(modalOverlay.style.display, 'block');
}

(async () => {
  for (const view of ['admin.html', 'staff.html']) {
    for (const type of ['POS', 'MANUAL', 'BULK']) {
      await verify(view, type, 37000);
    }
  }
  console.log('Transaction detail: 6 Admin/Staff × POS/Manual/Bulk checks passed.');
})().catch(err => { console.error(err); process.exitCode = 1; });
