const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'public/admin.html'), 'utf8');
const start = page.indexOf('function defaultAttendanceDateRange()');
const end = page.indexOf('function viewAttendancePhoto(', start);
assert.ok(start > 0 && end > start, 'Admin attendance date range filter functions found');
const code = page.slice(start, end);
const elements = {
  view: {innerHTML: ''}, attFilterFrom: {value: ''}, attFilterTo: {value: ''},
  attEmpFilter: {value: ''}, attStatusFilter: {value: ''},
};
const calls = [];
const alerts = [];
const allRows = [
  { id: 1, date: '2026-10-21', employee_id: 1, employee_name: 'Iki', status: 'PRESENT', check_in:'13:00', check_out:'21:00', late_minutes:0, overtime_minutes:0 },
  { id: 2, date: '2026-10-22', employee_id: 1, employee_name: 'Iki', status: 'LATE', check_in:'14:00', check_out:'22:00', late_minutes:30, overtime_minutes:0 },
  { id: 3, date: '2026-09-04', employee_id: 1, employee_name: 'Iki', status: 'SAKIT', check_in:null, check_out:null, late_minutes:0, overtime_minutes:0 },
  { id: 4, date: '2026-10-22', employee_id: 2, employee_name: 'Pegawai B', status: 'IZIN', check_in:null, check_out:null, late_minutes:0, overtime_minutes:0 },
];
const context = vm.createContext({
  Date, Intl, URLSearchParams, Promise, location: { hash: '#attendance' },
  jakartaISODate() { return '2026-11-01'; },
  escapeHtml(v) { return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;'); },
  escapeHtmlAttr(v) { return String(v ?? '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); },
  alertDialog(message) { alerts.push(message); },
  document: { getElementById(id) { assert.ok(elements[id], `Element ${id}`); return elements[id]; } },
  async api(method, url) {
    calls.push([method, url]);
    if (url === '/admin/employees') return [{ id:1, name:'Iki' }, {id:2, name:'Pegawai B'}];
    if (url === '/attendance/status-options') return ['PRESENT','LATE','SAKIT','IZIN'];
    assert.ok(url.startsWith('/attendance'), url);
    const args = new URL('https://example.invalid'+url).searchParams;
    return allRows.filter(r =>
      (!args.has('from') || r.date >= args.get('from')) &&
      (!args.has('to') || r.date <= args.get('to')) &&
      (!args.has('employeeId') || String(r.employee_id) === args.get('employeeId')) &&
      (!args.has('status') || r.status === args.get('status')));
  },
});
vm.runInContext(code, context, {filename:'admin-attendance-date-range.js'});
const run = source => vm.runInContext(source, context);
const render = async () => run('renderAttendance()');
const setFilterInputs = (from,to,employeeId='',status='') => {
  Object.assign(elements.attFilterFrom, { value:from });
  Object.assign(elements.attFilterTo, { value:to });
  Object.assign(elements.attEmpFilter, { value:employeeId });
  Object.assign(elements.attStatusFilter, { value:status });
};
const lastListQuery = () => {
  const [, url] = calls.filter(([method, url]) => method === 'GET' && url.startsWith('/attendance?')).at(-1);
  return new URL('https://example.invalid' + url).searchParams;
};
(async () => {
  // Default selection preserves the former current-month behavior.
  assert.equal(run('attendanceFilters.from'), '2026-11-01');
  assert.equal(run('attendanceFilters.to'), '2026-11-30');
  await render();
  assert.match(elements.view.innerHTML, /class="date-range-filter"/);
  assert.match(elements.view.innerHTML, /id="attFilterFrom" type="date" value="2026-11-01"/);
  assert.match(elements.view.innerHTML, /id="attFilterTo" type="date" value="2026-11-30"/);
  assert.doesNotMatch(elements.view.innerHTML, /attMonthFilter|type="month"/);
  assert.match(elements.view.innerHTML, /Terapkan Filter/);
  assert.match(elements.view.innerHTML, /Semua Tanggal/);
  assert.match(elements.view.innerHTML, /0 data absensi/);
  assert.match(elements.view.innerHTML, /Tidak ada absensi yang sesuai dengan filter/);
  assert.equal(lastListQuery().get('from'), '2026-11-01');
  assert.equal(lastListQuery().get('to'), '2026-11-30');

  // Simulate combined range, employee and status, inclusively.
  setFilterInputs('2026-10-21','2026-10-22','1','LATE');
  run('applyAttendanceFilter()');
  await render();
  assert.equal(lastListQuery().get('from'), '2026-10-21');
  assert.equal(lastListQuery().get('to'), '2026-10-22');
  assert.equal(lastListQuery().get('employeeId'), '1');
  assert.equal(lastListQuery().get('status'), 'LATE');
  assert.match(elements.view.innerHTML, /1 data absensi/);
  assert.match(elements.view.innerHTML, /2026-10-22/);
  assert.doesNotMatch(elements.view.innerHTML, /<tr><td>2026-10-21/);
  assert.match(elements.view.innerHTML, /<option value="LATE" selected>/);
  assert.match(elements.view.innerHTML, /<option value="1" selected>Iki/);

  // One-day range, date inclusivity, historical data and status.
  setFilterInputs('2026-09-04','2026-09-04','1','SAKIT');
  run('applyAttendanceFilter()');
  await render();
  assert.match(elements.view.innerHTML, /1 data absensi/);
  assert.match(elements.view.innerHTML, /2026-09-04/);
  assert.match(elements.view.innerHTML, /Sakit \(SAKIT\)/);
  assert.equal(lastListQuery().get('from'), '2026-09-04');
  assert.equal(lastListQuery().get('to'), '2026-09-04');

  // Cross-month/year ranges do not get converted back to a single month.
  setFilterInputs('2025-12-20','2026-10-21','1','');
  run('applyAttendanceFilter()');
  await render();
  assert.equal(lastListQuery().get('from'), '2025-12-20');
  assert.equal(lastListQuery().get('to'), '2026-10-21');
  assert.match(elements.view.innerHTML, /2 data absensi/);

  // Invalid/partial dates never silently query the wrong period or erase valid filters.
  const oldFrom = run('attendanceFilters.from');
  const oldTo = run('attendanceFilters.to');
  for (const [from,to,error] of [
    ['2026-10-01','','Pilih tanggal awal'],
    ['','2026-10-31','Pilih tanggal awal'],
    ['2026-10-31','2026-10-01','Tanggal awal tidak boleh'],
    ['2026-02-30','2026-03-31','Format tanggal absensi tidak valid'],
  ]) {
    setFilterInputs(from,to,'2','IZIN');
    const callCount = calls.length;
    run('applyAttendanceFilter()');
    assert.equal(calls.length, callCount);
    assert.match(alerts.at(-1), new RegExp(error));
    assert.equal(run('attendanceFilters.from'), oldFrom);
    assert.equal(run('attendanceFilters.to'), oldTo);
  }

  // Show all dates preserves the current employee/status selections.
  setFilterInputs('2026-10-01','2026-10-31','1','SAKIT');
  run('showAllAttendanceDates()');
  await render();
  assert.equal(run('attendanceFilters.from'), '');
  assert.equal(run('attendanceFilters.to'), '');
  assert.equal(lastListQuery().has('from'), false);
  assert.equal(lastListQuery().has('to'), false);
  assert.equal(lastListQuery().get('employeeId'), '1');
  assert.equal(lastListQuery().get('status'), 'SAKIT');
  assert.match(elements.view.innerHTML, /dari semua tanggal/);

  // Both blank inputs also represent all dates, even via Apply.
  setFilterInputs('','','','');
  run('applyAttendanceFilter()');
  await render();
  assert.match(elements.view.innerHTML, /4 data absensi/);
  assert.equal(lastListQuery().has('from'), false);

  // Reset restores the current calendar month (WIB) and clears other filters.
  run('resetAttendanceFilters()');
  await render();
  assert.equal(run('attendanceFilters.from'), '2026-11-01');
  assert.equal(run('attendanceFilters.to'), '2026-11-30');
  assert.equal(run('attendanceFilters.employeeId'), '');
  assert.equal(run('attendanceFilters.status'), '');
  assert.match(elements.view.innerHTML, /2026-11-01 s\.d\. 2026-11-30/);

  // Confirm date range parameters remain compatible with existing read-only backend.
  const routes = new Map();
  const sqlCalls = [];
  const router = { use() { return this; }, get(url, ...handlers) { routes.set('GET '+url, handlers.at(-1)); }, post(){}, put(){}, delete(){} };
  const fakeDb = { prepare(sql) { return {all(...args) { sqlCalls.push({sql,args}); return sql.includes('SELECT DISTINCT') ? [{status:'IZIN'},{status:'LATE'},{status:'SAKIT'}] : []; }}; }};
  const routeFile = path.join(root, 'src/routes/attendance.js');
  const nativeRequire = Module.createRequire(routeFile);
  const isolated = new Module(routeFile, module);
  isolated.filename = routeFile;
  isolated.paths = Module._nodeModulePaths(path.dirname(routeFile));
  isolated.require = name => {
    if (name === 'express') return {Router:()=>router};
    if (name === '../db') return {db:fakeDb,getSetting:()=>null};
    if (name === '../middleware/rbac') return {requireAuth:()=>{},requirePermission:()=>()=>{}};
    if (name === '../services/attendance') return {checkIn(){},checkOut(){},correctAttendance(){},manualEntry(){}};
    return nativeRequire(name);
  };
  isolated._compile(fs.readFileSync(routeFile,'utf8'),routeFile);
  assert.ok(routes.has('GET /status-options'));
  assert.ok(routes.has('GET /'));
  let statusResponse;
  routes.get('GET /status-options')({query:{}},{json(v){statusResponse=v;}});
  assert.deepEqual(statusResponse,['IZIN','LATE','SAKIT']);
  const request = {query:{from:'2026-09-25',to:'2026-10-31',employeeId:'1',status:'late'}};
  let result;
  routes.get('GET /')(request,{json(v){result=v;}});
  assert.deepEqual(result,[]);
  assert.deepEqual(sqlCalls.at(-1).args,['2026-09-25','2026-10-31','1','LATE']);
  assert.match(sqlCalls.at(-1).sql,/AND a\.date BETWEEN \? AND \?/);
  assert.match(sqlCalls.at(-1).sql,/AND a\.employee_id = \?/);
  assert.match(sqlCalls.at(-1).sql,/AND UPPER\(TRIM\(a\.status\)\) = \?/);
  routes.get('GET /')({query:{}},{json(v){result=v;}});
  assert.deepEqual(result,[]);
  assert.deepEqual(sqlCalls.at(-1).args,[]);
  assert.ok(!sqlCalls.some(x=>/\b(UPDATE|INSERT|DELETE)\b/i.test(x.sql)),'filters read-only');
  console.log('PASS attendance range (single-day/cross-month/cross-year), employee+status, invalid dates, all/reset and read-only API.');
})().catch(e=>{ console.error(e); process.exitCode=1; });
