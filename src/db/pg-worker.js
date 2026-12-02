// PostgreSQL I/O is isolated in a worker to retain the original synchronous
// db.prepare().get/.all/.run API without any native Node.js module.
const { workerData } = require('node:worker_threads');
const { Client } = require('pg');
const { createPgConnectionConfig } = require('./pg-ssl-config');
const port = workerData.port;
let client;
let txSchema = null;
const { validSchema } = require("./branch-context");
async function connect() {
  if (client) return;
  const c = new Client({
    ...createPgConnectionConfig(),
    connectionTimeoutMillis: 10000,
    query_timeout: Math.max(1000, Number(process.env.DB_QUERY_TIMEOUT_MS || 90000) - 1000),
    keepAlive: true,
  });
  c.on('error', () => { if (client === c) { client = null; txSchema = null; } });
  await c.connect();
  client = c;
}

port.on('message', async ({ id, sql, values, signal, schema = "public" }) => {
  try {
    await connect();
    if (!validSchema(schema)) throw new Error('Invalid branch scope');
    const cmd = sql.trim().toUpperCase();
    let result;
    if (txSchema !== null) {
      if (txSchema !== schema) throw new Error('Cannot change branch during transaction');
      result = await client.query(sql, values);
      if (cmd === 'COMMIT' || cmd === 'ROLLBACK') txSchema = null;
    } else if (cmd === 'BEGIN') {
      await client.query('BEGIN');
      try { await client.query(`SET LOCAL search_path TO "${schema}", pg_catalog`); txSchema = schema; }
      catch (e) { await client.query('ROLLBACK'); throw e; }
      result = {rows:[]};
    } else {
      // Transaction pooler: SET LOCAL is valid only inside the same transaction.
      await client.query('BEGIN');
      try {
        await client.query(`SET LOCAL search_path TO "${schema}", pg_catalog`);
        result = await client.query(sql, values);
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
    }
    port.postMessage({ id, rows: result.rows });
  } catch (e) {
    // Transaction/query errors should be reported intact, not hidden behind a retry.
    port.postMessage({ id, error: { message: e.message, code: e.code } });
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0, 1);
  }
});
