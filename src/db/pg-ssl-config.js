// Supabase supplies its own CA for the PostgreSQL pooler. In serverless deployments
// store that CA PEM in SUPABASE_CA_CERT (server-side environment variable).
// Explicit TLS settings must NOT be silently overwritten by SSL query params in
// DATABASE_URL: pg-connection-string prioritises sslmode/sslrootcert/sslcert/sslkey.
function createPgConnectionConfig(env = process.env) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL belum diset.');
  let parsed;
  try {
    parsed = new URL(env.DATABASE_URL);
  } catch (_) {
    throw new Error('DATABASE_URL bukan URL PostgreSQL yang valid.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('DATABASE_URL harus diawali postgresql:// atau postgres://.');
  }

  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl']) {
    parsed.searchParams.delete(key);
  }

  if (env.PG_SSL === 'disable') {
    return { connectionString: parsed.toString(), ssl: false };
  }

  const ssl = { rejectUnauthorized: env.PG_SSL_REJECT_UNAUTHORIZED !== 'false' };
  if (env.SUPABASE_CA_CERT && String(env.SUPABASE_CA_CERT).trim()) {
    const ca = String(env.SUPABASE_CA_CERT).replace(/\\n/g, '\n').trim();
    if (!/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(ca)) {
      throw new Error('SUPABASE_CA_CERT harus berisi PEM sertifikat CA dari Supabase (BEGIN/END CERTIFICATE).');
    }
    ssl.ca = `${ca}\n`;
  }
  return { connectionString: parsed.toString(), ssl };
}

module.exports = { createPgConnectionConfig };
