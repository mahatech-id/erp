// Regression: navigation must open Absensi even if employee/status metadata API fails.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
const start = html.indexOf('function defaultAttendanceDateRange()');
const end = html.indexOf('function viewAttendancePhoto(',start);
assert.ok(start > 0 && end > start);
const view = {innerHTML:'Konten menu sebelumnya'};
const elements = {view,attEmpFilter:{value:'',innerHTML:''},attStatusFilter:{value:'',innerHTML:''}};
const warns = [], errors = [], calls = [];
let listMode = 'success';
let pendingList = null;
function deferred() {let resolve,reject;const promise = new Promise((res,rej)=>{resolve=res;reject=rej;});return {promise,resolve,reject};}
const ctx = vm.createContext({
  Date, Intl, URLSearchParams, Promise,
  location:{hash:'#attendance'},
  jakartaISODate(){return '2026-10-21';},
  escapeHtml(v){return String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');},
  escapeHtmlAttr(v){return String(v??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;');},
  console:{warn:(...args)=>warns.push(args),error:(...args)=>errors.push(args)},
  document:{getElementById(id){return elements[id]||null;}},
  api(method,url){
    calls.push(url);
    if (url === '/admin/employees') return Promise.reject(new Error('502 gateway'));
    if (url === '/attendance/status-options') return Promise.reject(new Error('404 not deployed'));
    assert.ok(url.startsWith('/attendance?'),url);
    if (listMode === 'success') {
      pendingList=deferred(); return pendingList.promise;
    }
    return Promise.reject(new Error('Database unavailable'));
  },
});
vm.runInContext(html.slice(start,end),ctx);
const run = s=>vm.runInContext(s,ctx);
(async () => {
  const rendering = run('renderAttendance()');
  // Previous view must be replaced before ANY fetch finishes.
  assert.match(view.innerHTML, /<h2>Absensi<\/h2>/);
  assert.match(view.innerHTML, /Memuat data absensi/);
  assert.equal(calls.length,3);
  pendingList.resolve([{id:12,date:'2026-10-21',employee_id:3,employee_name:'Iki',status:'LATE',check_in:'14:00',check_out:'22:00',late_minutes:30,overtime_minutes:0}]);
  await rendering;
  await Promise.resolve();await Promise.resolve();
  assert.match(view.innerHTML, /id="attFilterFrom" type="date"/);
  assert.match(view.innerHTML, /id="attFilterTo" type="date"/);
  assert.match(view.innerHTML, /id="attEmpFilter"/);
  assert.match(view.innerHTML, /id="attStatusFilter"/);
  assert.match(view.innerHTML, /Iki/);
  assert.match(view.innerHTML, /2026-10-21/);
  assert.ok(warns.length >= 2, 'optional lookup failures logged and did not block');
  assert.equal(errors.length,0);

  // Failure of the core attendance endpoint is visible with a working Retry button.
  listMode='error';
  await run('renderAttendance()');
  assert.match(view.innerHTML,/Data absensi belum dapat dimuat/);
  assert.match(view.innerHTML,/Database unavailable/);
  assert.match(view.innerHTML,/onclick="renderAttendance\(\)"/);
  assert.ok(errors.length>=1);
  console.log('PASS Absensi menu loads immediately; optional employee/status failures tolerated; main API error shows retry.');
})().catch(e=>{console.error(e);process.exitCode=1;});
