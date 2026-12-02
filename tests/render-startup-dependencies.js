// Prevent regressions where Render is missing a newly introduced module.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
for (const source of ['src/routes/pos.js', 'src/services/pos.js']) {
  const text = fs.readFileSync(path.join(root, source), 'utf8');
  assert.doesNotMatch(text, /require\(['"](?:\.\.\/services\/|\.\/)transaction-number['"]\)/);
}
assert.match(fs.readFileSync(path.join(root, 'src/services/pos.js'), 'utf8'), /function nextTrxNo\(/);
assert.match(fs.readFileSync(path.join(root, 'src/services/pos.js'), 'utf8'), /function normalizeTransactionDate\(/);
assert.match(fs.readFileSync(path.join(root, 'src/routes/pos.js'), 'utf8'), /require\(['"]\.\.\/services\/pos['"]\)/);
console.log('PASS Render startup: POS route and service no longer reference a separate transaction-number module.');
