'use strict';

// SQLite-style positional placeholders -> libpq $1, $2, ...
// Only replace '?' in SQL code, never inside PostgreSQL strings, quoted
// identifiers, comments or dollar-quoted bodies (e.g. regex 'pcs?').
// The previous global /\?/g also consumed regex question marks and shifted
// report dates from $1/$2 to $3/$4, resulting in SQLSTATE 42P18.
function replacePositionalPlaceholders(sql) {
  let out = '';
  let i = 0;
  let next = 0;
  while (i < sql.length) {
    const c = sql[i];
    const following = sql[i + 1];

    if (c === "'" || c === '"') {
      const quote = c;
      const escapeString = quote === "'" && /[eE]/.test(sql[i - 1] || '') &&
        (i < 2 || !/[a-zA-Z0-9_$]/.test(sql[i - 2]));
      out += sql[i++];
      while (i < sql.length) {
        const q = sql[i++];
        out += q;
        if (escapeString && q === '\\' && i < sql.length) {
          out += sql[i++];
        } else if (q === quote) {
          if (sql[i] === quote) out += sql[i++];
          else break;
        }
      }
      continue;
    }
    if (c === '-' && following === '-') {
      const end = sql.indexOf('\n', i + 2);
      const until = end < 0 ? sql.length : end + 1;
      out += sql.slice(i, until);
      i = until;
      continue;
    }
    if (c === '/' && following === '*') {
      const start = i;
      i += 2;
      let depth = 1;
      while (i < sql.length && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') { depth++; i += 2; }
        else if (sql[i] === '*' && sql[i + 1] === '/') { depth--; i += 2; }
        else i++;
      }
      out += sql.slice(start, i);
      continue;
    }
    if (c === '$') {
      const delimiter = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (delimiter) {
        const tag = delimiter[0];
        const close = sql.indexOf(tag, i + tag.length);
        const until = close < 0 ? sql.length : close + tag.length;
        out += sql.slice(i, until);
        i = until;
        continue;
      }
    }
    if (c === '?') {
      out += `$${++next}`;
    } else {
      out += c;
    }
    i++;
  }
  return out;
}

function bindSql(sql, args) {
  let values = [];
  let out = sql;
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const obj = args[0];
    const seen = new Map();
    out = out.replace(/@([a-zA-Z_][a-zA-Z0-9_]*)/g, (_, key) => {
      if (!seen.has(key)) { seen.set(key, values.length + 1); values.push(obj[key] ?? null); }
      return `$${seen.get(key)}`;
    });
  } else {
    values = args;
    out = replacePositionalPlaceholders(out);
  }

  out = out.replace(/INSERT\s+OR\s+IGNORE\s+INTO/ig, 'INSERT INTO');
  if (/INSERT\s+OR\s+IGNORE\s+INTO/i.test(sql) && !/ON\s+CONFLICT/i.test(out)) {
    out += ' ON CONFLICT DO NOTHING';
  }
  out = out.replace(/datetime\('now'\)/ig, 'CURRENT_TIMESTAMP::text');
  out = out.replace(/GROUP_CONCAT\((.*?),\s*'([^']*)'\)/ig, "STRING_AGG($1, '$2')");
  out = out.replace(/CAST\(strftime\('%Y',\s*period_end\)\s+AS\s+INTEGER\)/ig, 'CAST(EXTRACT(YEAR FROM period_end::date) AS INTEGER)');
  return { sql: out, values };
}

// These tables use natural/composite keys rather than a column named id.
// Match only the mutation target, not table names in a subquery or a string.
const NO_ID_TABLES = new Set([
  'settings', 'role_permissions', 'menu_addons', 'app_sessions',
  'qris_provider_sessions', 'background_job_locks', 'payroll_snapshots',
  'employee_location_status', 'payroll_cash_reconciliations',
  'payroll_legacy_utility_credits',
]);
function withReturning(sql, kind) {
  const trimmed = sql.trim().replace(/;\s*$/, '');
  if (/\bRETURNING\b/i.test(trimmed)) return trimmed;
  if (!['run-insert', 'run-update', 'run-delete'].includes(kind)) return trimmed;
  const target = /^(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?(?:(?:"[^"\n]+"|[a-z_][a-z0-9_$]*)\s*\.\s*)?("[^"\n]+"|[a-z_][a-z0-9_$]*)/i.exec(trimmed);
  const table = target?.[1]?.replace(/^"|"$/g, '').toLowerCase();
  // UPDATE/DELETE only need affected row count, but preserve existing id
  // result for known id tables. Never retry a failed mutation automatically.
  if (NO_ID_TABLES.has(table)) return `${trimmed} RETURNING 1 AS affected`;
  return `${trimmed} RETURNING id`;
}
module.exports = { bindSql, replacePositionalPlaceholders, withReturning };
