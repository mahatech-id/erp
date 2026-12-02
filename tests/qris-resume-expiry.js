// QRIS explicit cancel and strict provider-confirmed expiry, safe offline tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const ui = read('public/api.js');
const staff = read('public/staff.html');
const admin = read('public/admin.html');
const route = read('src/routes/pos.js');
const syncSrc = read('src/services/qris-sync.js');
assert.match(ui,/id="qrisCancelButton"[^>]*onclick="cancelQrisPayment\(\)">Batalkan Transaksi/);
assert.match(ui,/window\.cancelQrisPayment\s*=/);
assert.match(ui,/expiresAtMs = Date\.now\(\) \+ secondsLeft \* 1000/);
assert.doesNotMatch(ui,/Math\.min\(Number\(qr\.expiresInSeconds\).*180/);
assert.match(ui,/id="qrisQrVisual"/);
assert.match(ui,/visual\.style\.display = 'none'/);
assert.doesNotMatch(ui,/lastProviderCheckMs >= 60000/);
assert.match(ui,/pollTimeout = setTimeout\(checkPayment, 3000\)/);
assert.match(ui,/\?verify=1/);
assert.match(staff,/resumeStaffPendingQris/);
assert.match(staff,/>Lihat QRIS<\/button>/);
assert.match(admin,/resumeAdminPendingQris/);
assert.match(route,/if \(req\.query\.verify !== '1'\) return res\.json/);
let trx;
let provider;
let transitions;
let lookupCount=0;
const db = {prepare(sql) {return {
  get() {
    if(sql.includes('SELECT * FROM transactions WHERE id')) return trx;
    if(sql.includes('SELECT id FROM transactions')) return undefined;
    throw new Error('Unexpected SQL '+sql);
  }, all() {return [];}, run(){throw Error('Unexpected DB update');},
};}};
const context={ module:{exports:{}}, exports:{}, console,
  require(name){
    if(name==='../db')return {db,getSetting:()=>'MID-1'};
    if(name==='./qris-interactive')return {async checkAppInvoicePayment(){lookupCount++;return provider;}};
    if(name==='./pos')return {updateQrisStatus({status,allowCanceledRecovery}){
      if(trx.payment_status!=='PENDING' && !(allowCanceledRecovery && status==='PAID' && trx.payment_status==='CANCELED')) throw Error('bad state');
      transitions.push(status);trx={...trx,payment_status:status};return trx;
    }};
    if(name==='./audit')return {logAudit() {}};
    throw Error('Unexpected mock '+name);
  },
};
vm.runInNewContext(syncSrc,context,{filename:'qris-sync.js'});
function reset(expiry=new Date(Date.now()-5*60000).toISOString()){
  trx={id:7,grand_total:22000,payment_status:'PENDING',payment_method:'QRIS',qris_qr_content:'qr',qris_contract_id:'INV-7',qris_reference:'REF-7',qris_merchant_mid:'MID-1',qris_expires_at:expiry};
  transitions=[];lookupCount=0;
}
(async()=>{
  reset();
  provider={paid:false,raw:null};
  assert.equal((await context.module.exports.syncFromProvider(7)).transaction.payment_status,'PENDING','No provider confirmation -> PENDING');
  reset();
  provider={paid:false,raw:{status:'failed',data:{qris_status:'unpaid',invoiceId:'WRONG'}}};
  assert.equal((await context.module.exports.syncFromProvider(7)).transaction.payment_status,'PENDING','Wrong invoice -> PENDING');
  reset();
  provider={paid:false,raw:{status:'failed',data:{qris_status:'unpaid',invoiceId:'INV-7'}}};
  assert.equal((await context.module.exports.syncFromProvider(7)).transaction.payment_status,'CANCELED','Confirmed unpaid+expired -> CANCELED');
  assert.deepEqual(transitions,['CANCELED']);
  provider={paid:true,amount:22000,invoiceId:'INV-7',referenceNo:'RRN-7',raw:{}};
  assert.equal((await context.module.exports.syncFromProvider(7)).transaction.payment_status,'PAID','Confirmed late payment recovers');
  assert.deepEqual(transitions,['CANCELED','PAID']);
  reset(new Date(Date.now()+5*60000).toISOString());
  provider={paid:false,raw:{status:'failed',data:{qris_status:'unpaid',invoiceId:'INV-7'}}};
  assert.equal((await context.module.exports.syncFromProvider(7)).transaction.payment_status,'PENDING','Before expiry still PENDING');
  console.log('PASS QRIS cancel/reopen available for PENDING invoices, expiry clock, fast provider checks, confirmed unpaid only, genuine PAID recovery');
})().catch(e=>{console.error(e);process.exitCode=1});
