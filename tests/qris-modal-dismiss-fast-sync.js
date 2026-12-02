// Runtime regression: QR modal dismiss never cancels an invoice; payment verification
// uses the provider, and background verification remains available on active pages.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root,'public/api.js'),'utf8');
const staff = fs.readFileSync(path.join(root,'public/staff.html'),'utf8');
const admin = fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
const calls = [];
const events = [];
const intervals = [];
let backgroundHasPending = false;
const timeouts = new Map();
let timerId = 0;
const overlay = {style:{display:'none'},onclick:null};
const closeButton = {style:{display:'block'},textContent:'Tutup'};
const modalBody = {innerHTML:''};
const statusLine = {style:{color:''},textContent:''};
const elements = {modalOverlay:overlay,modalCloseBtn:closeButton,modalBody,statusLine,qrisStatusLine:statusLine};
const context = {
  console, URLSearchParams, Date, JSON, Math, Number, String, Array, Object,
  window:{qrisPaymentModalActive:false},
  document:{hidden:false, getElementById:id=>elements[id]||null,dispatchEvent(event){events.push(event);}},
  CustomEvent:class {constructor(type, init){this.type=type;this.detail=init.detail;}},
  setTimeout(fn,ms){const id=++timerId;timeouts.set(id,{fn,ms});return id;},
  clearTimeout(id){timeouts.delete(id);},
  setInterval(fn,ms){intervals.push({fn,ms});return ++timerId;},clearInterval(){},
  closeModal(){overlay.style.display='none';},
};
vm.createContext(context);
vm.runInContext(src, context);
context.api = async (method,url) => {
  calls.push({method,url});
  if (url.endsWith('/qris/generate')) return {qrUrl:'https://example.test/qr', expiresInSeconds:180,merchantName:'MAHADIMSUM'};
  if (url==='/pos/qris/pending-active') return {rows:backgroundHasPending ? [{id:14}]:[]};
  if (url.includes('/qris/status')) return {transaction:{payment_status:backgroundHasPending && url.includes('/14/') ? 'PAID':'PENDING'}};
  throw Error('Unexpected API: '+method+' '+url);
};
const flush = async () => {for(let i=0;i<8;i++)await Promise.resolve();};
(async()=>{
  const payment = context.payWithQris(12,'TRX-12',22000);
  await flush();
  assert.equal(context.window.qrisPaymentModalActive,true);
  assert.equal(overlay.style.display,'block');
  assert.match(modalBody.innerHTML,/Tutup QR · Tetap PENDING/);
  assert.match(modalBody.innerHTML,/Batalkan Transaksi/);
  // Touching a child must not dismiss QR.
  overlay.onclick({target:modalBody});
  assert.equal(context.window.qrisPaymentModalActive,true);
  // Touching dimmed backdrop MUST dismiss, without API cancel/PAID writes.
  overlay.onclick({target:overlay});
  assert.equal(await payment,null);
  assert.equal(overlay.style.display,'none');
  assert.equal(context.window.qrisPaymentModalActive,false);
  assert(!calls.some(c=>c.url.includes('/cancel')));

  const second = context.payWithQris(13,'TRX-13',28000);
  await flush();
  const pollEntry=[...timeouts.entries()].find(([,x])=>x.ms===3000);
  assert(pollEntry,'first provider check scheduled 3 seconds after QR displayed');
  timeouts.delete(pollEntry[0]);
  await pollEntry[1].fn();
  await flush();
  assert(calls.some(c=>c.url==='/pos/13/qris/status?verify=1'), 'Provider check uses verify=1');
  assert([...timeouts.values()].some(t=>t.ms===5000), 'subsequent check scheduled in 5 seconds');
  context.window.dismissQrisPayment();
  assert.equal(await second,null);

  backgroundHasPending = true;
  context.startQrisBackgroundVerifier();
  await flush();
  assert(calls.some(c=>c.url==='/pos/14/qris/status?verify=1'), 'Closed QR is verified against provider by background watcher');
  assert(events.some(e=>e.type==='mahadimsum:qris-paid'), 'Page receives confirmation event');
  assert(intervals.some(t=>t.ms===10000), 'Background checker runs on 10-second intervals');
  assert(!calls.some(c=>c.url.includes('/cancel')), 'Never cancel when dismissed');
  assert.match(src,/function startQrisBackgroundVerifier\(\)/);
  assert.match(src,/setInterval\(\(\) => \{ void checkOnePendingInvoice\(\); \}, 10000\)/);
  assert.match(staff,/startQrisBackgroundVerifier\(\)/);
  assert.match(admin,/startQrisBackgroundVerifier\(\)/);
  assert.match(staff,/api\.js\?v=20261102-qris-modal-latency-1/);
  assert.match(admin,/api\.js\?v=20261102-qris-modal-latency-1/);
  assert.doesNotMatch(src,/lastProviderCheckMs/);
  console.log('PASS QRIS modal click-outside dismiss vs cancel; immediate provider verification; background verifier Staff/Admin');
})().catch(err=>{console.error(err);process.exitCode=1});
