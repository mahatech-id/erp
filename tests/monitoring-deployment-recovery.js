// Regression: UI cannot ship alone without Monitoring backend routes in the recovery package.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const file=p=>fs.existsSync(path.join(root,p));
const server=read('src/server.js');
const loc=read('src/routes/location.js');
const admin=read('public/admin.html');
const api=read('public/api.js');
for(const f of [
 'src/routes/location.js','src/services/location-logic.js','src/services/location-monitor.js',
 'src/services/location-push.js','src/db/migrations/20261031_employee_location_monitor.sql',
 'src/db/migrations/20261031_geofence_attendance_100m_exit_1km.sql',
 'public/location-admin-sw.js','public/staff.html']) assert.ok(file(f),`Missing Monitoring backend/asset: ${f}`);
assert.match(server,/require\(['"]\.\/routes\/location['"]\)/);
assert.match(server,/app\.use\(['"]\/api\/location['"]\s*,\s*requireAuth\s*,\s*locationRoutes\)/);
assert.match(loc,/router\.get\(['"]\/admin\/overview['"]\s*,\s*requirePermission\(['"]attendance\.correct['"]\)/);
assert.match(loc,/router\.get\(['"]\/admin\/events['"]\s*,\s*requirePermission\(['"]attendance\.correct['"]\)/);
assert.match(api,/fetch\(['"]\/api['"]\s*\+\s*url/);
assert.match(admin,/api\(['"]GET['"],['"]\/location\/admin\/overview['"]\)/);
assert.match(admin,/api\(['"]GET['"],`\/location\/admin\/events\?/);
assert.match(server,/employeeLocationMonitoring:\s*true/);
assert.match(server,/apiVersion:\s*['"]20261031-monitoring-recovery['"]/);
for(const f of ['vercel.json','vercel.pro.json']) {
 const conf=JSON.parse(read(f));
 assert.equal(conf.framework,'express',`${f} must deploy using native Express`);
 assert.ok(!conf.rewrites && !conf.routes && !conf.builds,`${f} must not override native Express routing`);
 assert.ok(conf.functions['src/server.js'],`${f} must bundle src/server.js`);
}
assert.ok(!file('api/index.js'),'Do not shadow native Express with legacy wrapper');
console.log('PASS monitoring deployment recovery: native Express entrypoint, mounted endpoints, frontend paths, migrations, and version diagnostic');
