const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
const styleMatch = html.match(/<style id="maha-utilities-actions-v2">([\s\S]*?)<\/style>/);
assert.ok(styleMatch,'Utilities responsive action styles are loaded on the Admin page');
assert.match(styleMatch[1],/\.utility-table-wrap\s*\{[\s\S]*?overflow-x:auto/);
assert.match(styleMatch[1],/\.utility-list-table th:last-child,[\s\S]*?position:sticky/);
assert.match(styleMatch[1],/@media\s*\(max-width:760px\)[\s\S]*?\.utility-mobile-list\s*\{\s*display:grid/);
const start=html.indexOf('async function renderUtilities()');
const end=html.indexOf('async function addUtility()',start);
assert.ok(start>=0 && end>start,'Admin Utilities renderer is available');
const fn=html.slice(start,end);
const view={innerHTML:''};
const entries=[
  {id:1,date:'2026-10-28',description:'Kasbon Pegawai',category:'Kasbon',type:'DEBIT',amount:100000,employee_id:7,employee_name:'Iki',payroll_id:null},
  {id:2,date:'2026-10-29',description:'KREDIT otomatis',category:'Payroll',type:'KREDIT',amount:20000,employee_id:7,employee_name:'Iki',payroll_id:33}
];
const ctx={window:{},document:{getElementById:()=>view}, URLSearchParams,
  utListFilters:{from:'',to:'',category:'',type:'',employeeId:''},
  jakartaISODate:()=> '2026-10-31',
  rupiah:n=>'Rp'+Number(n).toLocaleString('id-ID'),
  escapeHtml:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),
  api:async (method,url)=>url.startsWith('/admin/utilities?')?entries:url==='/admin/employees'?[{id:7,name:'Iki'}]:url==='/admin/utilities/categories'?['Kasbon','Payroll']:[]
};
vm.createContext(ctx);
vm.runInContext(fn,ctx);
(async()=>{
  await vm.runInContext('renderUtilities()',ctx);
  const out=view.innerHTML;
  assert.match(out,/class="utility-list-table"/);
  assert.match(out,/class="utility-mobile-list"/);
  assert.equal((out.match(/onclick="editUtility\(1\)"/g)||[]).length,2, 'manual entry has edit action on desktop and mobile');
  assert.equal((out.match(/onclick="editUtility\(2\)"/g)||[]).length,0, 'payroll-generated credit is not directly editable');
  assert.match(out,/Otomatis Payroll — batalkan payroll terkait/);
  assert.match(out,/100\.000/);
  assert.match(out,/Edit Utilities/);
  console.log('PASS Utilities Edit visible in desktop and phone layouts; payroll generated credit remains protected.');
})().catch(e=>{console.error(e);process.exitCode=1;});
