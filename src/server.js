// Keep all server-side operational dates/times (POS, attendance, payroll) on WIB.
process.env.TZ = 'Asia/Jakarta';

const express = require('express');
// Health reports the expected build marker, not the availability of PDF rendering.
// Never make login/startup depend on an optional payslip diagnostic file.
const PAYSLIP_RENDERER_VERSION = '20261115-logo-buffer-v2';
const session = require('express-session');
const path = require('path');
const { db } = require('./db');
const PostgresSessionStore = require('./services/pg-session-store');
const { lazyRouter, routeReadiness } = require('./middleware/router-recovery');

const authRoutes = lazyRouter('auth', () => require('./routes/auth'));
const menuRoutes = lazyRouter('menu', () => require('./routes/menu'));
const addonRoutes = lazyRouter('addons', () => require('./routes/addons'));
const inventoryRoutes = lazyRouter('inventory', () => require('./routes/inventory'));
const posRoutes = lazyRouter('pos', () => require('./routes/pos'));
const attendanceRoutes = lazyRouter('attendance', () => require('./routes/attendance'));
const locationRoutes = lazyRouter('location', () => require('./routes/location'));
const adminRoutes = lazyRouter('admin', () => require('./routes/admin'));
const ownerFinanceRoutes = lazyRouter('profit-sharing', () => require('./routes/owner-finance'));
const { requireAuth } = require('./middleware/rbac');
const { requireStaffLocationAccess } = require('./middleware/staff-location-access');
const { purgeAuditLogsOlderThanCurrentWeek } = require('./services/audit');
const { reconcilePendingQris } = require('./services/qris-sync');


// Keep the live POS catalog aligned with the approved cashier flowchart.
// Existing transaction history is preserved; only active catalog names/categories/prices are synced.
function syncFlowchartMenuCatalog() {
  const catalog = [
    ['Dimsum Satuan','Regular',4000,1],
    ['Dimsum 4pcs','Regular',15000,4], ['Dimsum 6pcs','Regular',22000,6],
    ['Mentai Original 4pcs','Mentai Series',20000,4], ['Mentai Original 6pcs','Mentai Series',28000,6],
    ['Mentai Mozza 4pcs','Mentai Series',25000,4], ['Mentai Mozza 6pcs','Mentai Series',34000,6],
    ['Mentai Nori 4pcs','Mentai Series',25000,4], ['Mentai Nori 6pcs','Mentai Series',34000,6],
    ['Garlic Original 4pcs','Garlic Series',20000,4], ['Garlic Original 6pcs','Garlic Series',28000,6],
    ['Garlic Mozza 4pcs','Garlic Series',25000,4], ['Garlic Mozza 6pcs','Garlic Series',34000,6],
    ['Garlic Nori 4pcs','Garlic Series',25000,4], ['Garlic Nori 6pcs','Garlic Series',34000,6],
    ['Mix Mentai Garlic Original 4pcs','Mix Series',20000,4], ['Mix Mentai Garlic Original 6pcs','Mix Series',28000,6],
    ['Mix Mentai Garlic Mozza 4pcs','Mix Series',25000,4], ['Mix Mentai Garlic Mozza 6pcs','Mix Series',34000,6],
    ['Mix Mentai Garlic Nori 4pcs','Mix Series',25000,4], ['Mix Mentai Garlic Nori 6pcs','Mix Series',34000,6],
    ['Kuah Keju 4pcs','Kuah Keju',20000,4], ['Kuah Keju 6pcs','Kuah Keju',30000,6],
  ];
  try {
    const run = db.transaction(() => {
      for (const [name, category, price, pcs] of catalog) {
        let row = db.prepare('SELECT id FROM menu WHERE LOWER(name)=LOWER(?)').get(name);
        if (!row) {
          const info = db.prepare(`INSERT INTO menu (name,category,price,unit,pcs_per_unit,counts_for_bonus,description,active)
            VALUES (?,?,?,'porsi',?,1,NULL,1)`).run(name,category,price,pcs);
          row = { id: info.lastInsertRowid };
        } else {
          db.prepare('UPDATE menu SET category=?, price=?, pcs_per_unit=?, active=1 WHERE id=?').run(category,price,pcs,row.id);
        }
        // Keep existing standard add-ons selectable on all catalog items.
        db.prepare(`INSERT INTO menu_addons (menu_id,addon_id)
          SELECT ?, id FROM addons WHERE active=1 AND LOWER(name) IN ('mozzarella','nori','saus pedas','chili oil')
          ON CONFLICT DO NOTHING`).run(row.id);
      }
      // Remove duplicate legacy catalog entries while preserving historical transaction rows.
      db.prepare("UPDATE menu SET active=0 WHERE LOWER(name) IN ('dimsum original 4pcs','dimsum original 6pcs')").run();
      // Flowchart defines each of the four optional add-ons at Rp2.000 per quantity.
      db.prepare("UPDATE addons SET price=2000 WHERE active=1 AND LOWER(name) IN ('mozzarella','nori','saus pedas','chili oil')").run();
      // Normalize the old names into the new category labels without renaming historical references.
      db.prepare("UPDATE menu SET category='Regular' WHERE LOWER(name) IN ('dimsum 4pcs','dimsum 6pcs')").run();
      db.prepare("UPDATE menu SET category='Mentai Series', active=0 WHERE LOWER(name) IN ('dimsum mentai original','dimsum mozza','dimsum nori')").run();
      db.prepare("UPDATE menu SET category='Garlic Series', active=0 WHERE LOWER(name)='dimsum garlic original'").run();
      db.prepare("UPDATE menu SET category='Mix Series', active=0 WHERE LOWER(name) LIKE 'dimsum mix mentai garlic%'").run();
      db.prepare("UPDATE menu SET category='Kuah Keju', active=0 WHERE LOWER(name)='dimsum kuah keju'").run();
    });
    run();
  } catch (error) { console.error('[catalog-sync] Flowchart catalog sync failed:', error.message); }
}
// On serverless, cold starts must never run catalog mutations or purges.
// Catalog sync is an explicit maintenance operation, not an HTTP side effect.
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' })); // Vercel Function body hard limit 4.5MB
// Log slow API requests without query strings or credentials for Vercel Runtime Logs.
app.use('/api', (req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - started;
    if (ms > 1500) {
      const path = req.path.replace(/\/\d+(?=\/|$)/g, '/:id');
      console.warn('[perf]', req.method, path, res.statusCode, ms + 'ms');
    }
  });
  next();
});
app.use(session({
  store: new PostgresSessionStore(),
  secret: process.env.SESSION_SECRET || (process.env.NODE_ENV !== 'production' ? 'local-only-change-this-secret' : (() => { throw new Error('SESSION_SECRET wajib di Vercel'); })()),
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' }, // 8h session expiry
}));

// This implementation is a staging candidate, not a production release.
app.use('/api', (req,res,next)=>{
 if(req.path==='/health')return next();
 if(process.env.MAHA_V2_STAGING!=='1'||process.env.VERCEL_ENV==='production')return res.status(503).json({error:'V2 belum lulus release gate. Gunakan staging terpisah.'});
 try{db.prepare('SELECT id FROM public.maha_branches LIMIT 1').get();next();}catch(e){res.status(503).json({error:'Migrasi registry V2 belum tersedia.'});}
});
app.use('/api/auth', authRoutes);
app.use('/api/branches', lazyRouter('branches', () => require('./routes/branches')));
// Defer the DB-backed branch guard until request time; keeps startup and
// health functional even if a route module is unavailable. Fail closed.
const operationalScope = (req,res,next) => {
  try { return require('./middleware/branch-access').operationalScope(req,res,next); }
  catch (err) { return next(err); }
};
app.use('/api', (req,res,next)=>['/health','/internal/maintenance','/internal/qris-reconcile'].includes(req.path)?next():operationalScope(req,res,next));
// Protect operational endpoints even if Staff bypasses the browser navigation.
app.use('/api', requireStaffLocationAccess);
app.use('/api/menu', requireAuth, menuRoutes);
app.use('/api/addons', requireAuth, addonRoutes);
app.use('/api/inventory', requireAuth, inventoryRoutes);
app.use('/api/pos', requireAuth, posRoutes);
app.use('/api/attendance', requireAuth, attendanceRoutes);
app.use('/api/location', requireAuth, locationRoutes);
app.use('/api/admin/profit-sharing', requireAuth, ownerFinanceRoutes);
app.use('/api/admin', requireAuth, adminRoutes);

app.use(express.static(path.join(__dirname, '..', 'public')));

// Vercel Cron authenticates with CRON_SECRET in Authorization Bearer header.
function authorizedCron(req, res, next) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get('authorization') !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}
function acquireJobLock(name, leaseSeconds) {
  db.prepare(`INSERT INTO background_job_locks(job_key) VALUES (?) ON CONFLICT DO NOTHING`).run(name);
  return !!db.prepare(`UPDATE background_job_locks
    SET locked_until = NOW() + (? * INTERVAL '1 second')
    WHERE job_key = ? AND locked_until < NOW() RETURNING job_key`).get(leaseSeconds, name);
}
// Staging does not execute real QRIS reconciliation or production maintenance automatically.
app.get('/api/internal/maintenance', authorizedCron, (_req,res)=>res.json({ok:true,skipped:'v2-staging'}));
app.get('/api/internal/qris-reconcile', authorizedCron, (_req,res)=>res.json({ok:true,skipped:'v2-staging'}));
app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const features = { employeeLocationMonitoring: true, v2StagingCandidate: true, productionReady: false };
  const versions = { apiVersion: '20261031-monitoring-recovery', buildVersion: '20261112-router-exports-lazyfix', v2FeatureVersion: '20261202-branch-staging', payslipRendererVersion: PAYSLIP_RENDERER_VERSION, dbAdapterVersion: '20261115-returning-42703-v1', materialReportVersion: '20261115-material-report-recovery-v1', posStockPolicyVersion: '20261118-sale-negative-v2', ownerCashVersion: '20261118-sales-cash-v1', startupVersion: '20261118-startup-hotfix-v1' };
  try { db.prepare('SELECT 1 AS ok').get(); res.json({ ok: true, database: 'connected', features, ...versions, routes: routeReadiness() }); }
  catch (_) { res.status(503).json({ ok: false, database: 'unavailable', features, ...versions, routes: routeReadiness() }); }
});
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File melebihi batas 4 MB Vercel. Perkecil foto atau pisahkan Excel bulk.' });
  console.error('[request]', err);
  return res.status(500).json({ error: 'Terjadi kesalahan internal.' });
});

// `vercel` imports the Express app; only the local command opens a port.
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`MAHADIMSUM POS running on http://localhost:${PORT}`));
}
module.exports = app;
module.exports.syncFlowchartMenuCatalog = syncFlowchartMenuCatalog;
