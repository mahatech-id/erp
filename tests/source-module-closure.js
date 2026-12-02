'use strict';
// Resolve every literal relative CommonJS import in shipped src (without executing it).
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../src');
function walk(dir) {
  return fs.readdirSync(dir, {withFileTypes:true}).flatMap(e => {
    const p = path.join(dir,e.name); return e.isDirectory()?walk(p):p.endsWith('.js')?[p]:[];
  });
}
let count = 0;
for (const filename of walk(root)) {
  const source = fs.readFileSync(filename,'utf8');
  const resolve = createRequire(filename).resolve;
  for (const m of source.matchAll(/\brequire\s*\(\s*(['"])(\.{1,2}\/[^'"\n]+)\1\s*\)/g)) {
    assert.doesNotThrow(() => resolve(m[2]), `${path.relative(root,filename)} missing ${m[2]}`);
    assert(!m[2].endsWith('payslip-version.js'), 'Diagnostic module must not be required by production source');
    count++;
  }
}
const expected = require('../src/services/payslip-version.js').PAYSLIP_RENDERER_VERSION;
for (const f of ['server.js','services/payslip.js']) {
  assert(fs.readFileSync(path.join(root,f),'utf8').includes(`const PAYSLIP_RENDERER_VERSION = '${expected}';`), `Version marker mismatch in ${f}`);
}
console.log(`PASS ${count} relative require references resolve in source; diagnostic marker independent of runtime module.`);
