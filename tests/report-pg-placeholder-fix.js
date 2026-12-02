const assert = require('node:assert/strict');
const { bindSql } = require('../src/db/sql-bind');
const { getMenuReportRows } = require('../src/services/reporting');

// Regression for Supabase/Postgres SQLSTATE 42P18 on reports/profit:
// two regexp literals 'pcs?' previously consumed $1 and $2 and shifted the
// actual date parameters to $3/$4 in a SQL statement with NO real $1/$2.
const seen = [];
const db = { prepare(sql) { return {
  all(...args) {
    const result = bindSql(sql, args);
    seen.push(result);
    assert.deepEqual(result.values, ['2026-08-01','2026-08-31']);
    assert.match(result.sql, /t\.date BETWEEN \$1 AND \$2/);
    assert.match(result.sql, /'\(\[0-9\]\+\)\[\[:space:\]\]\*pcs\?'/);
    assert.doesNotMatch(result.sql, /t\.date BETWEEN \$3 AND \$4/);
    return [];
  },
  get(...args) {
    const result = bindSql(sql, args);
    seen.push(result);
    return {revenue:0, count:0};
  }
}; } };
assert.deepEqual(getMenuReportRows(db,'2026-08-01','2026-08-31'), []);
assert.equal(seen.length,2);

const quoted = bindSql("SELECT '?' AS quoted, E'back\\\\?slash' AS escape, \"?\" AS col, $$?$?$$ AS body, ? AS user_id /* ? /* ? */ ? */ -- ?\n, ? AS end", [111,222]);
assert.equal((quoted.sql.match(/\$[12](?!\d)/g)||[]).length,2);
assert.match(quoted.sql,/\?\$\?/);
assert.match(quoted.sql,/\?\s+\/\* \?/);
assert.deepEqual(quoted.values,[111,222]);
const named=bindSql('SELECT @from AS since, @from AS again, @to AS until',[{from:'2026-08-01',to:'2026-08-31'}]);
assert.deepEqual(named.values,['2026-08-01','2026-08-31']);
assert.equal(named.sql,'SELECT $1 AS since, $1 AS again, $2 AS until');
const filtered=bindSql("SELECT * FROM transactions t WHERE t.date BETWEEN ? AND ? AND t.payment_method=? AND t.cashier_id=?",['2026-08-01','2026-08-31','QRIS',4]);
assert.match(filtered.sql,/BETWEEN \$1 AND \$2 AND t\.payment_method=\$3 AND t\.cashier_id=\$4/);
console.log('PASS Render SQL placeholders: quoted regex ? remains literal, date filters use $1/$2, comments and named arguments preserved.');
