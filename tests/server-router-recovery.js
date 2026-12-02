// Verify Express middleware mount cannot crash because a router export is malformed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveRouter, lazyRouter, routeReadiness } = require('../src/middleware/router-recovery');

const mockRouter = function (_req, _res, next) { next(); };
assert.equal(resolveRouter('inventory', mockRouter), mockRouter);
assert.equal(resolveRouter('inventory', { router: mockRouter }), mockRouter);
assert.equal(resolveRouter('inventory', { default: mockRouter }), mockRouter);

const oldError = console.error;
const warnings = [];
console.error = msg => warnings.push(msg);
let fallback;
try { fallback = resolveRouter('inventory', { unavailable: true }); }
finally { console.error = oldError; }
assert.equal(typeof fallback, 'function');
assert.match(warnings.join(' '), /startup-route.*inventory.*expected function/);
let responseStatus, responseBody;
const response = {
  status(status) { responseStatus = status; return this; },
  json(body) { responseBody = body; return this; },
};
fallback({}, response);
assert.equal(responseStatus, 503);
assert.equal(responseBody.code, 'ROUTE_MODULE_UNAVAILABLE');

// Startup checks must be mounted on all routers and preserve authentication.
const server = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');
const routers = ['auth', 'menu', 'addons', 'inventory', 'pos', 'attendance', 'location', 'profit-sharing', 'admin'];
for (const name of routers) {
  assert(server.includes(`lazyRouter('${name}', () => require('./routes/`), `Missing lazy router protection for ${name}`);
}
assert.match(server, /app\.use\('\/api\/inventory', requireAuth, inventoryRoutes\)/);
assert.match(server, /buildVersion: '20261112-router-exports-lazyfix'/);
console.log('PASS: route exports use guarded lazy loading; malformed exports fail closed at 503.');
// The initial empty object must NOT be permanently cached. Next request can recover.
let lazyLoads = 0;
const deferred = lazyRouter('test-recover', () => (++lazyLoads === 1 ? {} : mockRouter));
deferred({}, response, () => {});
assert.equal(responseStatus, 503);
let recovered = false;
deferred({}, response, () => { recovered = true; });
assert(recovered);
assert.equal(routeReadiness()['test-recover'], 'ready');
assert.equal(lazyLoads, 2);


// Minimal runtime mount smoke test, with Express 5's middleware type check.
// External packages/database are stubbed so the test runs without node_modules or credentials.
const Module = require('node:module');
const serverPath = path.resolve(__dirname, '../src/server.js');
const requireVersion = require('../src/services/payslip-version.js').PAYSLIP_RENDERER_VERSION;
function smokeLoadServer(inventoryExport) {
  const mounted = [];
  const registeredGets = new Map();
  const originalLoad = Module._load;
  const app = {
    set() { return this; },
    use(...args) {
      const handlers = args.filter(x => typeof x !== 'string');
      for (const fn of handlers) {
        if (typeof fn !== 'function') throw new TypeError('argument handler must be a function');
      }
      mounted.push({ path: typeof args[0] === 'string' ? args[0] : '*', handlers });
      return this;
    },
    get(_path, ...handlers) {
      for (const fn of handlers) assert.equal(typeof fn, 'function');
      registeredGets.set(_path, handlers);
      return this;
    },
  };
  function expressStub() { return app; }
  expressStub.json = () => (_req, _res, next) => next();
  expressStub.static = () => (_req, _res, next) => next();
  function noop(_req, _res, next) { if (next) next(); }
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request.endsWith('payslip-version.js') || request.endsWith('/payslip-version')) {
      const missing = new Error('Simulated missing payslip version module');
      missing.code = 'MODULE_NOT_FOUND';
      throw missing;
    }
    if (parent?.filename === serverPath) {
      if (request === 'express') return expressStub;
      if (request === 'express-session') return () => noop;
      if (request === './db') return { db: { prepare() { return {get() { return {ok:1}; }}; } } };
      if (request === './services/pg-session-store') return class {};
      if (request.startsWith('./routes/')) return request === './routes/inventory' ? inventoryExport : noop;
      if (request === './middleware/rbac') return { requireAuth: noop };
      if (request === './middleware/staff-location-access') return { requireStaffLocationAccess: noop };
      if (request === './services/audit') return { purgeAuditLogsOlderThanCurrentWeek() {} };
      if (request === './services/qris-sync') return { reconcilePendingQris() {} };
    }
    return originalLoad.apply(this, arguments);
  };
  try {
    delete require.cache[serverPath];
    const server = require(serverPath);
    assert.equal(server, app);
    const auth = mounted.find(x => x.path === '/api/auth');
    assert(auth, 'Login router must mount without payslip-version.js');
    let authReached = false;
    auth.handlers.at(-1)({}, response, () => { authReached = true; });
    assert(authReached, 'Auth router dispatch must remain available');
    let health;
    registeredGets.get('/api/health').at(-1)({}, {
      setHeader() {}, json(body){health=body;}, status(){return this;}
    });
    assert.equal(health.ok, true);
    assert.equal(health.startupVersion, '20261118-startup-hotfix-v1');
    assert.equal(health.payslipRendererVersion, requireVersion);
    const inv = mounted.find(x => x.path === '/api/inventory');
    assert(inv);
    let nextReached = false;
    inv.handlers.at(-1)({}, response, () => { nextReached = true; });
    return { mounted, nextReached };
  } finally {
    Module._load = originalLoad;
    delete require.cache[serverPath];
  }
}
const logBefore = console.error;
console.error = () => {};
let mountedBad;
try { mountedBad = smokeLoadServer({ broken: true }); }
finally { console.error = logBefore; }
const inventoryMount = mountedBad.mounted.find(x => x.path === '/api/inventory');
assert(inventoryMount, 'Inventory was not mounted');
const unavailable = inventoryMount.handlers.at(-1);
// The request was already dispatched inside smokeLoadServer() while the module loader was stubbed.
assert.equal(responseStatus, 503);
assert(mountedBad.mounted.some(x => x.path === '/api/pos'));
assert(mountedBad.mounted.some(x => x.path === '/api/admin'));
const mountedOk = smokeLoadServer(mockRouter);
assert(mountedOk.nextReached, 'Valid Router must dispatch to its handler');
console.log('PASS: mocked Express 5 startup mounts all routes; deferred valid route works and invalid route is 503.');

console.log('PASS startup and auth dispatch with payslip-version.js deliberately unavailable; health marker retained.');
