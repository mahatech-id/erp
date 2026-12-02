const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const { buildDetailRows } = require('../src/services/audit-readable');
const route = fs.readFileSync(path.join(root, 'src/routes/admin.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/admin.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'public/audit-view.js'), 'utf8');
assert.match(route, /ORDER BY a\.id DESC LIMIT \?/);
assert.match(route, /const limit = 25/);
assert.match(route, /const \{ buildDetailRows \} = require\('\.\.\/services\/audit-readable'\)/);
const listStart = route.indexOf("router.get('/audit-log',");
const detailStart = route.indexOf("router.get('/audit-log/:id',");
assert.ok(listStart > 0 && detailStart > listStart);
const listRoute = route.slice(listStart, detailStart);
assert.doesNotMatch(listRoute, /a\.\*|a\.old_value|a\.new_value/);
assert.match(listRoute, /a\.id < \?/);
assert.match(route.slice(detailStart,detailStart+500), /requirePermission\('audit\.view'\)/);
assert.match(html, /audit-view\.js\?v=/);
assert.match(html, /audit-entry-top|audit-feed/);
assert.match(html, /max-width:760px/);
assert.ok(!script.includes('JSON.stringify(parsed)'));

const privateEntry = buildDetailRows({ record_id:'19',old_value:JSON.stringify({status:'PENDING',password:'OLDSECRET',amount:10000}), new_value:JSON.stringify({status:'PAID',password:'NEWSECRET',token:'MUST_HIDE',amount:20000,description:'<img src=x onerror=alert(1)>'}) });
assert.ok(privateEntry.rows.some(r=>r.label==='Status' && r.after==='Sudah dibayar'));
assert.ok(privateEntry.rows.some(r=>r.label==='Nominal' && r.after==='Rp20.000'));
assert.ok(!JSON.stringify(privateEntry).includes('OLDSECRET'));
assert.ok(!JSON.stringify(privateEntry).includes('NEWSECRET'));
assert.ok(!JSON.stringify(privateEntry).includes('MUST_HIDE'));
assert.equal(buildDetailRows({record_id:'QRIS_INTERACTIVE_APP_PIN', new_value:'"12345"'}).secret,true);
const huge = buildDetailRows({record_id:'3',old_value:null,new_value:JSON.stringify({items:new Array(4000).fill({x:'a'.repeat(200)}),description:'b'.repeat(900), secret:'SHH'})});
assert.equal(huge.rows.find(r=>r.label==='Items')?.after,'4000 data');
assert.ok(JSON.stringify(huge).length < 1000);
assert.equal(buildDetailRows({record_id:'22',old_value:null,new_value:null}).rows.length,0);
const elements = {};
function element(id) {
  if (!elements[id]) elements[id] = {
    id, innerHTML:'', textContent:'', style:{display:''}, children:[],
    dataset:{}, hidden:true, disabled:false, attrs:{},
    setAttribute(k,v){this.attrs[k]=v},
    insertAdjacentHTML(where, value){this.innerHTML+=value;this.children.push(...Array.from(value.matchAll(/<article class="audit-entry"/g)));},
  };
  return elements[id];
}
const calls = [];
let deny = false;
const entries = Array.from({length:26},(_,i)=>({id:100-i,action:'UPDATE',module:'utilities',timestamp:'2026-11-02 12:00:00+00',actor_username:'admin',record_id:String(700+i)}));
const sandbox = {
  URLSearchParams, Promise, Date, Number, Array, String, Intl,
  location:{hash:'#audit'},
  document:{getElementById:id=>element(id)},
  console:{warn:()=>{}},
  formatJakartaDateTime:()=> '02/11/2026 19.00.00',
  escapeHtml: v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'),
  async api(method,url) {
    calls.push(url);
    if (deny) { const e = new Error('Forbidden');e.status=403;throw e; }
    if (url.startsWith('/admin/audit-log/')) return { rows:[{label:'Keterangan',before:'—',after:'<script>alert(1)</script>'}],extraCount:0 };
    if (url.includes('before=76')) return {items:[entries[25]],nextCursor:null,hasMore:false};
    return {items:entries.slice(0,25),nextCursor:'76',hasMore:true};
  },
};
vm.createContext(sandbox);
vm.runInContext(script,sandbox,{filename:'audit-view.js'});
const run = s => vm.runInContext(s,sandbox);
(async()=>{
  const request = run('renderAudit()');
  assert.match(element('view').innerHTML,/Riwayat Aktivitas/);
  assert.match(element('view').innerHTML,/Lihat detail/);
  await request;
  assert.equal(element('auditEntries').children.length,25);
  assert.match(element('auditEntries').innerHTML,/Utilities diubah/);
  assert.match(element('auditEntries').innerHTML,/Tanggal &amp; Jam \(WIB\)/);
  assert.equal(element('auditMore').style.display,'');
  await run('loadAuditPage()');
  assert.equal(element('auditEntries').children.length,26);
  assert.equal(element('auditMore').style.display,'none');
  assert.ok(calls.some(x=>x.includes('before=76')));
  await run('toggleAuditDetail("100")');
  assert.match(element('audit-detail-100').innerHTML,/&lt;script&gt;/);
  assert.doesNotMatch(element('audit-detail-100').innerHTML,/<script>/);
  assert.equal(element('audit-btn-100').attrs['aria-expanded'],'true');
  await run('toggleAuditDetail("100")');
  assert.equal(element('audit-detail-100').hidden,true);
  deny=true;
  await run('renderAudit()');
  assert.match(element('auditStatus').innerHTML,/belum memiliki izin/);
  assert.match(element('auditStatus').innerHTML,/Coba lagi/);
  console.log('PASS audit menu: 25-item pagination, Indonesian labels, lazy detail, XSS/secrets masking, permission error and mobile layout.');
})().catch(e=>{console.error(e); process.exitCode=1;});
