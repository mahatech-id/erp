// UI contract: current application routes and handlers stay intact after the refresh.
const fs = require('fs');
const assert = require('assert');
const path = require('path');
const ui = name => fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8');
const routes = {admin:ui('admin.html'),staff:ui('staff.html'),login:ui('index.html')};
const css = ui('modern.css'); const js = ui('modern.js');
for(const [name,html] of Object.entries(routes)) {
  assert(html.includes('href="style.css"'), `${name}: original stylesheet must remain`);
  assert(html.includes('href="modern.css?v='), `${name}: modern theme must load`);
  assert(/src="api\.js(?:\?[^"]*)?"/.test(html), `${name}: shared API client must remain`);
}
for(const name of ['admin','staff']) {
  const html=routes[name];
  assert(html.includes('src="modern.js?v='), `${name}: progressive enhancement must load`);
  assert(html.includes('src="dialog.js"'), `${name}: dialog actions must remain`);
  assert(html.includes('async function showTrxDetail'),`${name}: transaction detail must remain`);
  assert(html.includes('Subtotal Menu') && html.includes('Subtotal Add On'),`${name}: price breakdown`);
  assert(html.includes("window.addEventListener('hashchange', route)"),`${name}: SPA navigation must remain`);
  assert(html.includes('function closeModal()'),`${name}: modal handler must remain`);
}
assert(routes.admin.includes('openBulkManualTrx()'),'Bulk upload entry must remain');
assert(routes.admin.includes('function renderInventory'),'Inventory route must remain');
assert(routes.admin.includes('function renderPayroll') || routes.admin.includes('async function renderPayroll'),'Payroll route must remain');
assert(routes.staff.includes('function renderKasir') || routes.staff.includes('async function renderKasir'),'Cashier route must remain');
assert(routes.staff.includes('async function renderAbsen'),'Attendance route must remain');
assert(routes.login.includes('async function login()'),'Login must remain');
assert(js.includes('MutationObserver') && js.includes('sidebar-search'),'UI enhancements required');
assert(css.includes('@media (max-width:760px)') && css.includes('prefers-reduced-motion'),'Responsive and accessibility styles required');
assert(css.includes('#modalOverlay') && css.includes('.date-range-filter'),'Dialogs and filters must be styled');
console.log('PASS modern theme loaded across all pages; existing routes, forms and transaction detail preserved.');
