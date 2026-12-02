'use strict';

// A route module may be observed before its CommonJS initialization is complete
// (or may be excluded by an incomplete serverless trace). Never replace a real
// operational API with a permanently cached 503 just because startup saw {}.
const routeStates = new Map();

function findRouter(exported) {
  if (typeof exported === 'function') return exported;
  if (!exported || typeof exported !== 'object') return null;
  for (const key of ['router', 'default']) {
    if (typeof exported[key] === 'function') return exported[key];
  }
  return null;
}
function invalidDetails(value) {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value !== 'object') return typeof value;
  return `object keys=[${Object.keys(value).slice(0, 12).join(',')}]`;
}

// Backwards-compatible direct resolver for existing integrations.
function resolveRouter(name, exported) {
  const found = findRouter(exported);
  if (found) return found;
  console.error(`[startup-route] ${name}: expected function/router but received ${invalidDetails(exported)}`);
  return (_req, res) => res.status(503).json({
    error: `Layanan ${name} belum tersedia.`,
    code: 'ROUTE_MODULE_UNAVAILABLE',
  });
}

// Defer loading until after server.js finishes initialization. Retain the
// successful router for all subsequent requests; never cache an empty export.
function lazyRouter(name, load) {
  if (typeof load !== 'function') throw new TypeError(`Route ${name}: loader must be a function`);
  const state = { ready: false, error: null, attempts: 0 };
  routeStates.set(name, state);
  let handler = null;
  let lastLogged = '';
  function ensureLoaded() {
    if (handler) return handler;
    state.attempts += 1;
    let exported;
    try { exported = load(); }
    catch (err) {
      state.error = `${err.code || err.name || 'ERROR'}: ${err.message}`;
      if (state.error !== lastLogged) {
        console.error(`[startup-route] ${name}: module load failed: ${state.error}`);
        lastLogged = state.error;
      }
      return null;
    }
    handler = findRouter(exported);
    if (!handler) {
      state.error = `expected router function; received ${invalidDetails(exported)}`;
      if (state.error !== lastLogged) {
        console.error(`[startup-route] ${name}: ${state.error}. Verify deployment contains the complete src/routes module.`);
        lastLogged = state.error;
      }
      return null;
    }
    state.ready = true;
    state.error = null;
    console.info(`[startup-route] ${name}: router ready`);
    return handler;
  }
  const middleware = (req, res, next) => {
    const router = ensureLoaded();
    if (router) return router(req, res, next);
    return res.status(503).json({
      error: `Layanan ${name} sementara tidak tersedia. Hubungi administrator.`,
      code: 'ROUTE_MODULE_UNAVAILABLE',
    });
  };
  middleware.probe = ensureLoaded;
  return middleware;
}
function routeReadiness() {
  return Object.fromEntries([...routeStates.entries()].map(([name, state]) => [name, state.ready ? 'ready' : state.error ? 'unavailable' : 'not_loaded']));
}
module.exports = { resolveRouter, lazyRouter, routeReadiness, findRouter };
