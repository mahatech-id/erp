const session = require('express-session');
const { Pool } = require('pg');
const { createPgConnectionConfig } = require('../db/pg-ssl-config');

// Shared per warm Function instance; network I/O must NOT block the event loop.
// Session remains persistent in the same Supabase app_sessions table.
let pool;
function sessionPool() {
  if (!pool) {
    pool = new Pool({
      ...createPgConnectionConfig(),
      max: 2,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 10000,
      allowExitOnIdle: true,
    });
    pool.on('error', error => console.error('[sessions] Idle PostgreSQL client:', error.message));
  }
  return pool;
}
function expiration(sess) {
  const time = sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 8 * 3600000;
  return Number.isFinite(time) ? new Date(time) : new Date(Date.now() + 8 * 3600000);
}
function done(cb, promise, transform = () => undefined) {
  Promise.resolve(promise).then(transform).then(value => cb(null, value), error => cb(error));
}
class PostgresSessionStore extends session.Store {
  get(sid, cb) {
    done(cb,
      sessionPool().query('SELECT sess FROM public.app_sessions WHERE sid = $1 AND expires_at > NOW()', [sid]),
      result => result.rows.length ? JSON.parse(result.rows[0].sess) : null);
  }
  set(sid, sess, cb = () => {}) {
    done(cb, sessionPool().query(`INSERT INTO public.app_sessions (sid, sess, expires_at)
      VALUES ($1, $2, $3) ON CONFLICT (sid)
      DO UPDATE SET sess = EXCLUDED.sess, expires_at = EXCLUDED.expires_at`,
      [sid, JSON.stringify(sess), expiration(sess)]));
  }
  destroy(sid, cb = () => {}) {
    done(cb, sessionPool().query('DELETE FROM public.app_sessions WHERE sid = $1', [sid]));
  }
  touch(sid, sess, cb = () => {}) {
    done(cb, sessionPool().query('UPDATE public.app_sessions SET expires_at = $1 WHERE sid = $2', [expiration(sess), sid]));
  }
}
module.exports = PostgresSessionStore;
