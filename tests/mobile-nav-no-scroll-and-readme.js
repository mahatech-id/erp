// Six-tab mobile dock and consolidated documentation regression.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const css = read('public/modern.css');
const js = read('public/modern.js');
const staff = read('public/staff.html');
const readme = read('README.md');
const tabs = [...staff.matchAll(/<a href="#([^"]+)" data-tab="([^"]+)">/g)];
assert.deepEqual(tabs.map(tab => tab[2]), ['home','kasir','riwayat','absen','jadwal','profile']);
assert.match(css, /\.app:not\(\.wide\) \.staff-bottom-nav \{[\s\S]*?display:grid;[\s\S]*?grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
assert.match(css, /\.app:not\(\.wide\) \.staff-bottom-nav \{[\s\S]*?overflow-x:hidden/);
assert.doesNotMatch(css, /scroll-snap-type|overflow-x:auto;\s*\n\s*overflow-y:hidden/);
assert.match(css, /\.app:not\(\.wide\) \.staff-bottom-nav \{[\s\S]*?width:min\(100%,760px\)/);
assert.match(css, /\.app:not\(\.wide\) \.staff-bottom-nav a \{[\s\S]*?min-width:0/);
assert.match(css, /\.app:not\(\.wide\) \.staff-bottom-nav \.nav-label \{[\s\S]*?font-size:clamp\(/);
assert.doesNotMatch(js, /revealSelectedStaffTab|staffNav\.scrollTo|staffNav\.scrollLeft/);
for (const name of ['index.html', 'admin.html', 'staff.html']) {
  assert.match(read('public/' + name), /modern\.css\?v=(?:20261023-4|20261029-multi-pending-1)/);
}
assert.match(readme, /Update 2026-10-23 — Navigasi mobile adaptif/);
assert.match(readme, /Panduan Deployment Render/);
for (const name of ['RENDER_DEPLOY.md', 'UI_MODERN_CHANGELOG.md',
  'CHANGELOG_20261023_MOBILE_BULK_DATE.md',
  'CHANGELOG_20261023_MANUAL_NAVIGATION.md',
  'CHANGELOG_20261023_RENDER_MODULE_FIX.md']) {
  assert.ok(!fs.existsSync(path.join(root, name)), name + ' should be merged and removed');
  assert.ok(readme.includes('`' + name + '`') || name === 'RENDER_DEPLOY.md');
}
console.log('PASS: six mobile tabs stay visible without horizontal scroll; update history and Render guide centralized in README.');
