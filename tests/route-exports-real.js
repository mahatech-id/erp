'use strict';
// This test loads the ACTUAL files for every operational route. Previous
// startup tests stubbed all route modules, so an empty module.exports could
// pass CI even though Vercel would serve HTTP 503 for entire menus.
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const routerNames = ['auth','menu','addons','inventory','pos','attendance','location','admin','owner-finance'];
const operations = ['get','post','put','delete','patch','use','all','options'];
const registrations = new Map();
function noop(_req, _res, next) { if (next) next(); }
function makeRouter() {
  const recorded = [];
  function router(_req, _res, next) { if (next) next(); }
  for (const method of operations) router[method] = (route, ...handlers) => {
    // Some tests register mixed middleware; checks only that route declarations are present.
    recorded.push({method,route,handlers});
    return router;
  };
  registrations.set(router, recorded);
  return router;
}
const express = { Router: makeRouter };
const stubbedExports = new Proxy({}, {
  get: (_target, name) => name === 'requirePermission'
    ? () => noop
    : name === 'requireAuth' ? noop : noop,
});
const originalLoad = Module._load;
try {
  Module._load = function (request, parent, isMain) {
    if (parent && parent.filename && parent.filename.startsWith(path.join(root, 'src', 'routes') + path.sep)) {
      if (request === 'express') return express;
      if (request.startsWith('../')) return stubbedExports;
      if (['bcryptjs','dayjs','uuid'].includes(request)) return noop;
    }
    return originalLoad.apply(this, arguments);
  };
  for (const name of routerNames) {
    const filename = path.join(root, 'src', 'routes', `${name}.js`);
    assert(fs.existsSync(filename), `Route missing from ZIP: ${name}`);
    if (['inventory','pos','attendance','owner-finance'].includes(name)) {
      const source = fs.readFileSync(filename, 'utf8');
      assert(source.indexOf('module.exports') > source.indexOf('express.Router()'), `${name}: export must follow Router initialization`);
      assert(source.indexOf('module.exports') < source.indexOf("require('../services/"), `${name}: export must precede service initialization`);
    }
    delete require.cache[filename];
    let exported;
    try { exported = require(filename); }
    catch (err) { throw new Error(`Route ${name} failed to load: ${err.stack}`); }
    assert.equal(typeof exported, 'function', `${name} must export Router function, got ${typeof exported}`);
    const routes = registrations.get(exported);
    assert(routes && routes.length, `${name}: Router has no registered endpoints`);
    delete require.cache[filename];
    console.log(`PASS ${name}: ${routes.length} route declarations, exports a callable Router`);
  }
} finally { Module._load = originalLoad; }
console.log('PASS all nine REAL route files are nonempty and export callable routers.');
