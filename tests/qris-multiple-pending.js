// Vercel: several simultaneously active PENDING QRIS invoices must stay independent.
// No live provider or Supabase data is accessed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const source = file => fs.readFileSync(path.join(root,file),'utf8');
const routes = source('src/routes/pos.js');
const staff = source('public/staff.html');
const ui = source('public/api.js');
const css = source('public/modern.css');
const generateStart=routes.indexOf("router.post('/:id/qris/generate'");
const generateEnd=routes.indexOf("\n// Poll QRIS Interactive",generateStart);
assert(generateStart>0 && generateEnd>generateStart);
const activeStart=routes.indexOf("router.get('/qris/pending-active'");
const activeEnd=routes.indexOf("\n// Legacy endpoint",activeStart);
assert(activeStart>0 && activeEnd>activeStart);
const now=Date.now();
const records = new Map([
 [101,{id:101,trx_no:'TRX-20261029-0101', payment_status:'PENDING',payment_method:'QRIS',grand_total:22000,
   qris_contract_id:'INV-101',qris_qr_content:'QR-101',qris_qr_url:null,qris_reference:'REF-101',qris_expires_at:new Date(now+600000).toISOString()}],
 [102,{id:102,trx_no:'TRX-20261029-0102', payment_status:'PENDING',payment_method:'QRIS',grand_total:22000,
   qris_contract_id:'INV-102',qris_qr_content:'QR-102',qris_qr_url:null,qris_reference:'REF-102',qris_expires_at:new Date(now+1200000).toISOString()}],
]);
let generated=0;
const db={prepare(sql){return {
  get(id) { if (sql.includes('SELECT * FROM transactions WHERE id =')) return records.get(Number(id)); throw Error(sql); },
  all(cutoff){
    assert.match(sql,/t\.payment_status = 'PENDING'/);
    assert.match(sql,/t\.payment_method = 'QRIS'/);
    assert.match(sql,/t\.qris_expires_at > \?/);
    const rows=[...records.values()].filter(t=>t.payment_status==='PENDING'&&t.qris_expires_at>cutoff)
      .sort((a,b)=>a.qris_expires_at.localeCompare(b.qris_expires_at));
    return rows.map(t=>({id:t.id,trx_no:t.trx_no,grand_total:t.grand_total,qris_expires_at:t.qris_expires_at,
      cashier_name:'Iki',active_count:rows.length}));
  },
  run(){throw Error('Existing invoice must NOT be replaced');}
};}};
let generateHandler,activeHandler;
const context={
 router:{post(p,_permission,cb){assert.equal(p,'/:id/qris/generate');generateHandler=cb;},
         get(p,_permission,cb){assert.equal(p,'/qris/pending-active');activeHandler=cb;}},
 requirePermission:() => () => {}, db, getSetting:()=> 'MAHADIMSUM',
 qris:{async generateQr(){generated++;throw Error('Must reuse saved invoice');}},
 logAudit:()=>{}, console, Date,
};
vm.runInNewContext(routes.slice(activeStart,activeEnd),context,{filename:'pending-route.js'});
vm.runInNewContext(routes.slice(generateStart,generateEnd),context,{filename:'generate-route.js'});
async function invoke(handler,id){let status=200,value,headers={};
  const res={status(n){status=n;return this;},set(key,val){headers[key]=val;return this;},json(data){value=data;return this;}};
  await handler({params:{id},session:{userId:3}},res);
  return {status,value,headers};
}
(async()=>{
  const overview=await invoke(activeHandler);
  assert.equal(overview.status,200);assert.equal(overview.value.count,2);
  assert.deepEqual(Array.from(overview.value.rows,r=>Number(r.id)),[101,102]);
  assert.equal(overview.headers['Cache-Control'],'private, no-store');
  const a=await invoke(generateHandler,101),b=await invoke(generateHandler,102);
  assert.equal(a.value.qrContent,'QR-101');assert.equal(b.value.qrContent,'QR-102');
  assert.equal(a.value.reused,true);assert.equal(b.value.reused,true);
  assert.equal(generated,0,'No new invoice issued while existing QR remains valid');
  assert.equal(records.get(101).payment_status,'PENDING');assert.equal(records.get(102).payment_status,'PENDING');
  records.get(101).payment_status='PAID';
  const after=await invoke(activeHandler);
  assert.equal(after.value.count,1);assert.equal(after.value.rows[0].id,102);
  assert.equal(records.get(102).payment_status,'PENDING');
  assert.match(staff,/id="qrisPendingPanel"/);
  assert.match(staff,/refreshStaffActiveQris\(\)/);
  assert.match(staff,/resumeStaffPendingQris\(\$\{id\}\)/);
  assert.match(staff,/openedFromCashier/);
  assert.match(staff,/idempotencyKey:?(?:\s|\})/);
  assert.match(ui,/window\.cancelQrisPayment = async/);
  assert.match(ui,/id="qrisCancelButton"/);
  assert.doesNotMatch(staff,/duplicate.*(?:alertDialog|confirmDialog)|duplikat.*(?:alertDialog|confirmDialog)/i);
  assert.match(css,/\.qris-pending-row/);
  console.log('PASS multiple PENDING QRIS: independent invoices, reopen, read-only live overview, no duplicate pop-up');
})().catch(e=>{console.error(e);process.exitCode=1});
