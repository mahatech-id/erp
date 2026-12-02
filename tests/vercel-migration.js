const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const config = JSON.parse(read('vercel.json'));
const pro = JSON.parse(read('vercel.pro.json'));
const pkg = JSON.parse(read('package.json'));
assert.ok(!Object.hasOwn(config, 'rewrites'), 'Avoid internal rewrites that change Express request paths');
assert.ok(!Object.hasOwn(pro, 'rewrites'), 'Pro config must also preserve original API path');
const included = config.functions['src/server.js'].includeFiles;
assert.equal(typeof included, 'string', 'Vercel functions.includeFiles MUST be a string glob, not an array');
assert.equal(included, '{node_modules/pdfkit/js/standard-fonts/**,src/**}',
  'Vercel must ship all source files and PDFKit standard fonts using one glob string');
assert.deepEqual(pro.functions, config.functions, 'Pro Vercel config must include the same PDFKit runtime assets');
assert.ok(!fs.existsSync(path.join(root, 'api/index.js')), 'Remove the extra serverless wrapper to use native Express detection');
assert.equal(config.crons[0].schedule, '0 0 * * *');
assert.equal(pro.crons[1].schedule, '* * * * *');
assert.equal(pkg.dependencies['pg'], '^8.16.3');
assert.ok(read('src/db/pg-worker.js').includes('createPgConnectionConfig'));
assert.ok(read('src/db/pg-ssl-config.js').includes('SUPABASE_CA_CERT'));
assert.ok(read('src/db/pg-ssl-config.js').includes("parsed.searchParams.delete(key)"));
assert.ok(!pkg.dependencies['pg-native']);
assert.ok(read('src/server.js').includes('module.exports = app'));
assert.ok(read('src/server.js').includes("app.get('/api/health'"));
assert.ok(!read('src/server.js').includes('startQrisReconciler()'));
assert.ok(!read('src/server.js').includes('ensureProductionData()'));
assert.ok(!read('src/db/index.js').includes('db.exec(schema)'));
assert.ok(read('src/db/bootstrap.js').includes('db.exec(schema)'));
assert.ok(read('src/db/bootstrap.js').includes('CREATE TABLE IF NOT EXISTS app_sessions'));
assert.ok(read('src/services/pg-session-store.js').includes('class PostgresSessionStore'));
assert.ok(read('src/services/qris-interactive.js').includes('qris_provider_sessions'));
assert.ok(!read('src/services/qris-interactive.js').includes('writeFileSync'));
// The December 2 source includes optional Render/Docker files. Preserve them
// while verifying the Vercel-specific build remains authoritative above.
for (const optionalFile of ['render.yaml','Dockerfile']) {
  if (fs.existsSync(path.join(root, optionalFile))) assert.ok(fs.statSync(path.join(root,optionalFile)).size > 0);
}

// Real test of sync compatibility against an isolated in-process fake pg worker.
// No production credential, network access, or changes to an actual database.
const mockRoot = path.join(__dirname, 'fixtures', 'modules');
const program = `
const assert = require('node:assert/strict');
const { db } = require('./src/db');
assert.equal(db.prepare('SELECT ? AS val').get('hello').val, 'hello');
assert.deepEqual(db.prepare('SELECT ? AS val').all(42), [{val: 42}]);
assert.equal(db.prepare('INSERT INTO users (username) VALUES (?)').run('tester').lastInsertRowid, '12');
assert.equal(db.prepare('INSERT INTO app_sessions(sid,sess) VALUES (?,?)').run('a','{}').changes, 1);
assert.equal(db.transaction(() => db.prepare('SELECT ? AS val').get('transaction').val)(), 'transaction');
console.log('PASS sync pg worker SQL bridge');
process.exit(0);
`;
const child = cp.spawnSync(process.execPath, ['-e', program], {
  cwd: root, encoding: 'utf8', timeout: 15000,
  env: { ...process.env, NODE_PATH: mockRoot, DATABASE_URL: 'postgresql://mock:mock@localhost:5432/mock', NODE_ENV: 'test' },
});
if (child.status !== 0) throw new Error(`Worker failed: ${child.stderr || child.stdout}`);
console.log(child.stdout.trim());
console.log('PASS Vercel native Express config, persistent session, QRIS, DB bootstrap, no internal rewrites');
