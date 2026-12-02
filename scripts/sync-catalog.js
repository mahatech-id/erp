// Explicit one-time catalog reconciliation. Preserves existing transaction history.
process.env.TZ = 'Asia/Jakarta';
require('../src/server').syncFlowchartMenuCatalog();
console.log('[catalog] Sync selesai.');
process.exit(0);
