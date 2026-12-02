// Run exactly once per release, from a trusted environment (not at runtime).
process.env.TZ = 'Asia/Jakarta';
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL wajib tersedia.');
const { initializeDatabase } = require('../src/db/bootstrap');
initializeDatabase();
console.log('[db:setup] Schema, settings, RLS, dan persistent session tables siap.');
process.exit(0);
