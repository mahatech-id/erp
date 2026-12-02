const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withReturning, bindSql } = require('../src/db/sql-bind');
const root = path.join(__dirname, '..');
const schema = fs.readFileSync(path.join(root, 'src/db/schema.postgres.sql'), 'utf8');
const bootstrap = fs.readFileSync(path.join(root, 'src/db/bootstrap.js'), 'utf8');
const tables = new Map();
for (const source of [schema, bootstrap]) {
  for (const m of source.matchAll(/CREATE TABLE IF NOT EXISTS (?:public\.)?(\w+)\s*\(([\s\S]*?)\n\s*\);/gi)) {
    tables.set(m[1], /^\s*id\s+/mi.test(m[2]));
  }
}
assert.ok(tables.size >= 35);
for (const [table, hasId] of tables) {
  for (const [sql, kind] of [[`INSERT INTO ${table} DEFAULT VALUES`, 'run-insert'], [`UPDATE public."${table}" SET x=1`, 'run-update'], [`DELETE FROM ${table} WHERE false;`, 'run-delete']]) {
    assert.ok(withReturning(sql, kind).endsWith(hasId ? 'RETURNING id' : 'RETURNING 1 AS affected'), table + ' ' + kind);
  }
}
const actual = `DELETE FROM employee_location_status WHERE last_seen_at < NOW() - INTERVAL '2 days'`;
assert.equal(withReturning(actual, 'run-delete'), actual+' RETURNING 1 AS affected');
const insert = bindSql(`INSERT INTO employee_location_status(attendance_id,employee_id,zone) VALUES (?,?,'INSIDE') ON CONFLICT DO NOTHING`, [1,2]);
assert.equal(withReturning(insert.sql, 'run-insert'), `INSERT INTO employee_location_status(attendance_id,employee_id,zone) VALUES ($1,$2,'INSIDE') ON CONFLICT DO NOTHING RETURNING 1 AS affected`);
assert.deepEqual(insert.values,[1,2]);
assert.equal(withReturning("UPDATE utilities SET description='settings' WHERE id=1",'run-update'), "UPDATE utilities SET description='settings' WHERE id=1 RETURNING id");
assert.equal(withReturning('UPDATE background_job_locks SET locked_until=NOW() RETURNING job_key','run-update'), 'UPDATE background_job_locks SET locked_until=NOW() RETURNING job_key');
assert.equal(withReturning('SELECT 1','run-other'),'SELECT 1');
console.log(`PASS SQL RETURNING compatibility: ${tables.size} schema/bootstrap tables, location maintenance, bind parameters and explicit RETURNING`);
