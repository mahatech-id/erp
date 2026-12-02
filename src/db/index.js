// SQLite-style synchronous compatibility API used by the original POS code.
// A dedicated worker performs async node-postgres calls without requiring pg-native
// or libpq. Main-thread operations remain synchronous until the application is
// refactored to async queries. Keep SQL transactions scoped within one worker.
process.env.TZ = process.env.TZ || 'Asia/Jakarta';
const { Worker, MessageChannel, receiveMessageOnPort } = require('node:worker_threads');
const path = require('node:path');
const { branchSchema } = require('./branch-context');
const { bindSql, withReturning } = require('./sql-bind');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL belum diset. Gunakan Supabase Transaction pooler (port 6543).');
}

let worker = null;
let port = null;
let queryNumber = 0;
function startWorker() {
  if (worker) return;
  const channel = new MessageChannel();
  port = channel.port1;
  worker = new Worker(path.join(__dirname, 'pg-worker.js'), {
    workerData: { port: channel.port2 }, transferList: [channel.port2],
  });
  // If runtime is winding down, a worker should not keep the process alive.
  worker.unref();
}

function querySync(sql, values = []) {
  startWorker();
  const id = ++queryNumber;
  const signal = new Int32Array(new SharedArrayBuffer(4));
  port.postMessage({ id, sql, values, signal, schema: branchSchema() });
  const timeoutMs = Number(process.env.DB_QUERY_TIMEOUT_MS || 90000);
  const waited = Atomics.wait(signal, 0, 0, timeoutMs);
  if (waited === 'timed-out') {
    // A new worker cannot safely reuse an in-flight PostgreSQL transaction.
    worker.terminate(); worker = null; port.close(); port = null;
    throw new Error('PostgreSQL query timeout; periksa database dan koneksi Supabase.');
  }
  // The worker posts its message before notifying, but MessagePort delivery can
  // still lag by a few microseconds; avoid a false error on that timing race.
  let message = receiveMessageOnPort(port)?.message;
  for (let attempt = 0; !message && attempt < 20; attempt++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
    message = receiveMessageOnPort(port)?.message;
  }
  if (!message || message.id !== id) throw new Error('PostgreSQL worker tidak mengembalikan respons yang valid.');
  if (message.error) {
    const err = new Error(message.error.message);
    if (message.error.code) err.code = message.error.code;
    throw err;
  }
  return message.rows;
}

function prepare(sql) {
  return {
    get(...args) {
      const q = bindSql(sql, args);
      return querySync(q.sql, q.values)[0];
    },
    all(...args) {
      const q = bindSql(sql, args);
      return querySync(q.sql, q.values);
    },
    run(...args) {
      const q = bindSql(sql, args);
      const normalized = q.sql.trim().replace(/;\s*$/, '');
      let kind = 'run-other';
      if (/^INSERT\b/i.test(normalized)) kind = 'run-insert';
      else if (/^UPDATE\b/i.test(normalized)) kind = 'run-update';
      else if (/^DELETE\b/i.test(normalized)) kind = 'run-delete';
      const rows = querySync(withReturning(q.sql, kind), q.values);
      return { changes: rows.length, lastInsertRowid: rows[0]?.id, rows };
    },
  };
}

let transactionDepth = 0;
const db = {
  prepare,
  pragma() {},
  exec(sql) {
    // Schema is maintained as simple semicolon-delimited DDL in this codebase.
    for (const statement of sql.split(';').map(s => s.trim()).filter(Boolean)) querySync(statement);
  },
  transaction(fn) {
    return (...args) => {
      const depth = transactionDepth;
      const sp = `maha_tx_${depth}`;
      querySync(depth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
      transactionDepth++;
      try {
        const result = fn(...args);
        if (result && typeof result.then === 'function') {
          throw new Error('db.transaction membutuhkan fungsi sinkron; jangan gunakan async callback.');
        }
        querySync(depth === 0 ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`);
        transactionDepth = depth;
        return result;
      } catch (err) {
        transactionDepth = depth;
        try { querySync(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${sp}`); } catch (_) {}
        throw err;
      }
    };
  },
};

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setSetting(key, value) {
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value`).run(key, String(value));
}
function getAllSettings() { return db.prepare('SELECT key, value, description FROM settings').all(); }
module.exports = { db, getSetting, setSetting, getAllSettings };
