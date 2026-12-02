// Explicit deployment-time migration. NEVER execute DDL on Vercel request cold starts.
// Run with `npm run db:setup` from a trusted terminal before switching traffic.
const fs = require('fs');
const path = require('path');
const { db } = require('./index');

function initializeDatabase() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.postgres.sql'), 'utf8');
  db.exec(schema);
  // Persistent application sessions, provider authentication, and distributed cron locks.
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_sessions (
      sid TEXT PRIMARY KEY, sess TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_maha_sessions_exp ON app_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS qris_provider_sessions (
      provider TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS background_job_locks (
      job_key TEXT PRIMARY KEY, locked_until TIMESTAMPTZ NOT NULL DEFAULT to_timestamp(0)
    );
  `);
  // Safe additive migrations for Supabase projects that may already contain earlier tables.
  db.exec(`
    ALTER TABLE utilities ADD COLUMN IF NOT EXISTS employee_id BIGINT REFERENCES employees(id);
    ALTER TABLE utilities ADD COLUMN IF NOT EXISTS payroll_id BIGINT REFERENCES payroll(id);
    ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS unit_price DOUBLE PRECISION NOT NULL DEFAULT 0;
    ALTER TABLE payroll ADD COLUMN IF NOT EXISTS utilities_deduction_total DOUBLE PRECISION NOT NULL DEFAULT 0;
    ALTER TABLE payroll ADD COLUMN IF NOT EXISTS bank_transfer_amount DOUBLE PRECISION;
    ALTER TABLE payroll ADD COLUMN IF NOT EXISTS utilities_source_hash TEXT;
    ALTER TABLE utilities ADD COLUMN IF NOT EXISTS payroll_kind TEXT DEFAULT 'AUTO';
    ALTER TABLE utilities ADD COLUMN IF NOT EXISTS related_utility_id BIGINT REFERENCES utilities(id);
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS qris_contract_id TEXT;
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS qris_qr_url TEXT;
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS qris_qr_content TEXT;
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS qris_expires_at TEXT;
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS qris_paid_at TEXT;
    ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_in_dimsum INTEGER;
    ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_in_ekado INTEGER;
    ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_in_lumpia INTEGER;
    ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_out_dimsum INTEGER;
    ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_out_ekado INTEGER;
    ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_out_lumpia INTEGER;
  `);
  db.exec(`CREATE TABLE IF NOT EXISTS payroll_snapshots (
    payroll_id BIGINT PRIMARY KEY REFERENCES payroll(id) ON DELETE RESTRICT,
    payload JSONB NOT NULL,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`);
  db.exec(`-- Payroll cancellation is a soft reversal: original payroll and paid payslip remain archived.
CREATE TABLE IF NOT EXISTS payroll_cancellations (
  id BIGSERIAL PRIMARY KEY,
  payroll_id BIGINT NOT NULL UNIQUE REFERENCES payroll(id) ON DELETE RESTRICT,
  actor_id BIGINT REFERENCES users(id),
  previous_status TEXT NOT NULL,
  prior_net_pay DOUBLE PRECISION NOT NULL,
  transfer_status TEXT NOT NULL CHECK (transfer_status IN ('BELUM_TRANSFER','SUDAH_TRANSFER')),
  reason TEXT NOT NULL,
  prior_payroll JSONB NOT NULL,
  reversed_utility_credit JSONB,
  cancelled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS utilities_edit_history (
  id BIGSERIAL PRIMARY KEY,
  utility_id BIGINT NOT NULL,
  actor_id BIGINT REFERENCES users(id),
  reason TEXT NOT NULL,
  old_value JSONB NOT NULL,
  new_value JSONB NOT NULL,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
  `);
  db.exec(`
    ALTER TABLE payroll_cancellations ADD COLUMN IF NOT EXISTS prior_transfer_amount DOUBLE PRECISION;
    CREATE TABLE IF NOT EXISTS payroll_utility_settlements (
      id BIGSERIAL PRIMARY KEY, payroll_id BIGINT NOT NULL REFERENCES payroll(id) ON DELETE RESTRICT,
      employee_id BIGINT NOT NULL REFERENCES employees(id),
      payroll_kind TEXT NOT NULL CHECK (payroll_kind IN ('KASBON','MINES','TUNJANGAN','LAINNYA')),
      amount_signed DOUBLE PRECISION NOT NULL, period_start TEXT NOT NULL, period_end TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(payroll_id, payroll_kind)
    );
    CREATE TABLE IF NOT EXISTS payroll_legacy_utility_credits (
      legacy_utility_id BIGINT PRIMARY KEY, payroll_id BIGINT NOT NULL REFERENCES payroll(id),
      payload JSONB NOT NULL, archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Add-on catalog, per-menu eligibility, and transaction-time snapshots.
  db.exec(`
    CREATE TABLE IF NOT EXISTS addons (
      id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE,
      inventory_item_id BIGINT NOT NULL REFERENCES inventory_items(id),
      price DOUBLE PRECISION NOT NULL DEFAULT 2000,
      quantity_per_addon DOUBLE PRECISION NOT NULL DEFAULT 1,
      scale_mode TEXT NOT NULL DEFAULT 'PER_PCS',
      unit TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
    );
    ALTER TABLE addons ADD COLUMN IF NOT EXISTS scale_mode TEXT NOT NULL DEFAULT 'PER_PCS';
    CREATE TABLE IF NOT EXISTS menu_addons (
      menu_id BIGINT NOT NULL REFERENCES menu(id), addon_id BIGINT NOT NULL REFERENCES addons(id),
      PRIMARY KEY (menu_id, addon_id)
    );
    CREATE TABLE IF NOT EXISTS transaction_item_addons (
      id BIGSERIAL PRIMARY KEY, transaction_item_id BIGINT NOT NULL REFERENCES transaction_items(id),
      addon_id BIGINT REFERENCES addons(id), addon_name TEXT NOT NULL, quantity INTEGER NOT NULL,
      unit_price DOUBLE PRECISION NOT NULL, inventory_item_id BIGINT REFERENCES inventory_items(id),
      quantity_per_addon DOUBLE PRECISION NOT NULL DEFAULT 1, unit TEXT NOT NULL
    );
  `);

    // Seed the four standard Add Ons from inventory formulas; associate new defaults with all active menus.
    const addonDefaults = [
      { name: 'Mozzarella', inventoryName: 'Keju Mozzarella', quantity: 1, mode: 'PER_PCS', price: 2000 },
      { name: 'Nori', inventoryName: 'Nori', grams: 6, mode: 'PER_PCS', price: 2000 },
      { name: 'Saus Pedas', inventoryName: 'Saus Pedas', grams: 15, mode: 'FIXED', price: 2000 },
      { name: 'Chili Oil', inventoryName: 'Chili Oil', grams: 15, mode: 'FIXED', price: 2000 },
    ];
    for (const a of addonDefaults) {
      const inventory = db.prepare('SELECT * FROM inventory_items WHERE LOWER(name)=LOWER(?) AND active=1').get(a.inventoryName);
      if (!inventory) continue;
      const unit = String(inventory.unit).trim().toLowerCase();
      if (a.grams != null && !['g','kg'].includes(unit)) {
        console.warn(`[Add On] ${a.name}: inventory ${inventory.unit}; butuh konversi stok ke gram sebelum mengaktifkan takaran gram.`);
        continue;
      }
      const baseQty = a.grams == null ? a.quantity : (unit === 'kg' ? a.grams/1000 : a.grams);
      let addon = db.prepare('SELECT * FROM addons WHERE LOWER(name)=LOWER(?)').get(a.name);
      if (!addon) {
        const info = db.prepare('INSERT INTO addons (name, inventory_item_id, price, quantity_per_addon, scale_mode, unit, active) VALUES (?,?,?,?,?,?,1)')
          .run(a.name, inventory.id, a.price, baseQty, a.mode, inventory.unit);
        addon = db.prepare('SELECT * FROM addons WHERE id=?').get(info.lastInsertRowid);
        for (const menu of db.prepare('SELECT id FROM menu WHERE active=1').all()) {
          db.prepare('INSERT INTO menu_addons (menu_id, addon_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(menu.id, addon.id);
        }
      }
    }

  db.exec(`CREATE TABLE IF NOT EXISTS payroll_manual_adjustments (
    id BIGSERIAL PRIMARY KEY,
    employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    period_start TEXT NOT NULL, period_end TEXT NOT NULL,
    overtime_extra_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(overtime_extra_amount>=0),
    late_correction_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(late_correction_amount>=0),
    late_deferred_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(late_deferred_amount>=0),
    kasbon_deferred_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(kasbon_deferred_amount>=0),
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(employee_id,period_start,period_end), CHECK(period_start<=period_end)
  );
  ALTER TABLE payroll_manual_adjustments ADD COLUMN IF NOT EXISTS
  late_carry_reclassified_to_kasbon NUMERIC(14,2) NOT NULL DEFAULT 0
  CHECK(late_carry_reclassified_to_kasbon>=0 AND late_carry_reclassified_to_kasbon<=late_deferred_amount);
  ALTER TABLE payroll_manual_adjustments ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE payroll_manual_adjustments FROM anon, authenticated;`);

  // Reporting reconciliation only; no cash rows or PAID payroll changed.
  db.exec(`CREATE TABLE IF NOT EXISTS payroll_cash_reconciliations (
    payroll_id BIGINT PRIMARY KEY REFERENCES payroll(id) ON DELETE RESTRICT,
    utilities_covered_amount NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK(utilities_covered_amount >= 0),
    actual_payroll_disbursement_amount NUMERIC(16,2)
      CHECK(actual_payroll_disbursement_amount >= 0),
    note TEXT NOT NULL CHECK (LENGTH(BTRIM(note)) >= 10),
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE payroll_cash_reconciliations
    ADD COLUMN IF NOT EXISTS actual_payroll_disbursement_amount NUMERIC(16,2)
    CHECK(actual_payroll_disbursement_amount >= 0);
  ALTER TABLE payroll_cash_reconciliations ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE payroll_cash_reconciliations FROM anon, authenticated;`);

  // Monitoring lokasi: skema aditif, aman untuk database lama.
  db.exec(`CREATE TABLE IF NOT EXISTS employee_location_events (
    id BIGSERIAL PRIMARY KEY,
    attendance_id BIGINT NOT NULL REFERENCES attendance(id) ON DELETE RESTRICT,
    employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    event_type TEXT NOT NULL CHECK (event_type IN ('EXIT_RADIUS','RETURN_RADIUS')),
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    distance_meters DOUBLE PRECISION NOT NULL,
    accuracy_meters DOUBLE PRECISION NOT NULL,
    paired_exit_id BIGINT REFERENCES employee_location_events(id) ON DELETE SET NULL,
    duration_seconds INTEGER,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_employee_location_event_employee_time ON employee_location_events(employee_id, occurred_at DESC);
  CREATE INDEX IF NOT EXISTS idx_employee_location_event_attendance_time ON employee_location_events(attendance_id, occurred_at DESC);
  CREATE TABLE IF NOT EXISTS employee_location_status (
    attendance_id BIGINT PRIMARY KEY REFERENCES attendance(id) ON DELETE CASCADE,
    employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    zone TEXT NOT NULL DEFAULT 'INSIDE' CHECK(zone IN ('INSIDE','OUTSIDE')),
    candidate_zone TEXT CHECK(candidate_zone IN ('INSIDE','OUTSIDE')),
    candidate_count INTEGER NOT NULL DEFAULT 0,
    last_seen_at TIMESTAMPTZ,
    last_latitude DOUBLE PRECISION,
    last_longitude DOUBLE PRECISION,
    last_distance_meters DOUBLE PRECISION,
    last_accuracy_meters DOUBLE PRECISION,
    last_quality TEXT DEFAULT 'UNMONITORED',
    outside_event_id BIGINT REFERENCES employee_location_events(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_employee_location_status_employee ON employee_location_status(employee_id);
  CREATE TABLE IF NOT EXISTS employee_location_push_subscriptions (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL,
    subscription JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, endpoint)
  );`);

  // Create this index only after the additive migration above, so older Supabase
  // projects whose utilities table predates payroll_id can start safely.
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_utilities_payroll_recovery ON utilities(payroll_id) WHERE payroll_id IS NOT NULL');

  const DEFAULT_SETTINGS = {
    CLOCK_IN_TIME: '13:30', OPENING_TIME: '13:00', CLOSING_TIME: '21:00', BONUS_THRESHOLD_PCS: '150', BONUS_AMOUNT: '25000',
    OVERTIME_RATE_PER_HOUR: '5000', MINIMUM_OVERTIME_MINUTES: '60', LATE_DEDUCTION_METHOD: 'PER_MINUTE',
    LATE_DEDUCTION_RATE: '500', MINIMUM_WORK_HOURS_PER_DAY: '8', ATTENDANCE_RADIUS_METERS: '100',
    ATTENDANCE_LAT: '-6.200000', ATTENDANCE_LNG: '106.816666',
    LOCATION_MONITOR_ENABLED: '0', LOCATION_MONITOR_RADIUS_METERS: '1000', LOCATION_MONITOR_RETENTION_DAYS: '90',
    // Recipe-consumption settings: fixed sauce amount per package; mentai/garlic per dimsum piece.
    CHILI_OIL_GRAMS_PER_4PCS: '15', CHILI_OIL_GRAMS_PER_6PCS: '15',
    SAUCE_PEDAS_GRAMS_PER_4PCS: '15', SAUCE_PEDAS_GRAMS_PER_6PCS: '15',
    SAUCE_MENTAI_GRAMS_PER_PORTION: '30', SAUCE_GARLIC_GRAMS_PER_PORTION: '30',
    QRIS_STATIC_PAYLOAD: '00020101021126740024ID.CO.SPEEDCASH.MERCHANT01189360081530004565900215ID102600456590303UKE51440014ID.CO.QRIS.WWW0215ID10265372041290303UKE5204581253033605802ID5910MAHADIMSUM6008KARAWANG61054137162410509S442602920117202609181941504260703A0163047BA2',
    QRIS_MERCHANT_ID: 'ID1026537204129', QRIS_MERCHANT_NAME: 'MAHADIMSUM', QRIS_CHANNEL_ID: '0002',
    QRIS_TERMINAL_ID: 'A01', QRIS_EXPIRY_SECONDS: '300', QRIS_POLL_INTERVAL_SECONDS: '4', QRIS_RECONCILE_SECONDS: '20',
    QRIS_INTERACTIVE_BASE_URL: 'https://merchant.qris.interactive.co.id', QRIS_INTERACTIVE_USERNAME: '',
    QRIS_INTERACTIVE_PASSWORD: '', QRIS_INTERACTIVE_APP_EMAIL: '', QRIS_INTERACTIVE_APP_PIN: '',
    QRIS_INTERACTIVE_APP_MID: '', QRIS_INTERACTIVE_MERCHANT_ID: '', QRIS_INTERACTIVE_LOGIN_PATH: '/v2/m/login.php',
    QRIS_INTERACTIVE_MERCHANT_PATH: '/api/merchant', QRIS_INTERACTIVE_TRANSACTION_PATH: '/api/transaction',
    QRIS_INTERACTIVE_SESSION_FILE: 'data/qris-interactive-session.json', QRIS_INTERACTIVE_AUTO_RECONCILE: 'true',
  };
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING').run(key, value);
  }
  // Migrate known built-in schedule defaults while preserving other admin-configured values.
  for (const [key, oldValues, newValue] of [
    ['CLOCK_IN_TIME', ['13:00'], '13:30'],
    ['OPENING_TIME', ['13:30', '14:00'], '13:00'],
    ['CLOSING_TIME', ['22:00'], '21:00'],
  ]) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (row && oldValues.includes(String(row.value).slice(0, 5))) {
      db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(newValue, key);
    }
  }
  db.prepare(`DELETE FROM settings WHERE key IN (
    'SAUCE_ML_PER_PORTION_MENTAI','SAUCE_ML_PER_PORTION_PEDAS', 'CHILI_OIL_ML_PER_4PCS','CHILI_OIL_ML_PER_6PCS',
    'QRIS_BASE_URL','QRIS_PARTNER_ID','QRIS_PRIVATE_KEY_PEM','QRIS_PUBLIC_KEY_PEM',
    'QRIS_WINPAY_PUBLIC_KEY_PEM','QRIS_NOTIFY_VERIFY_SIGNATURE'
  )`).run();
  const legacyMerchant = db.prepare('SELECT value FROM settings WHERE key = ?').get('QRIS_MERCHANT_ID');
  if (legacyMerchant && legacyMerchant.value === 'ID1026610181392') {
    db.prepare('UPDATE settings SET value = ? WHERE key = ?').run('ID1026537204129', 'QRIS_MERCHANT_ID');
  }
  // One-time compatibility migration from previous default recipe quantities.
  for (const [key, oldValue, newValue] of [
    ['CHILI_OIL_GRAMS_PER_4PCS', null, '15'], ['CHILI_OIL_GRAMS_PER_6PCS', null, '15'],
    ['SAUCE_PEDAS_GRAMS_PER_4PCS', '40', '15'], ['SAUCE_PEDAS_GRAMS_PER_6PCS', '50', '15'],
  ]) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (row && oldValue !== null && String(row.value) === oldValue) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(newValue, key);
  }
  // Security hardening: enable RLS for every application table in public schema.
  // The app accesses PostgreSQL only through this trusted server-side connection;
  // do not add permissive anon/authenticated policies. Supabase's direct Data API
  // access remains denied unless an explicit least-privilege policy is later added.
  // The deployment DATABASE_URL must use the table-owning/bypass-RLS server role.
  for (const row of db.prepare(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
  `).all()) {
    const tableName = String(row.tablename).replace(/"/g, '""');
    db.exec(`ALTER TABLE public."${tableName}" ENABLE ROW LEVEL SECURITY`);
  }

  // Explicit defense-in-depth for finance/payroll tables flagged by Supabase
  // Security Advisor. IF EXISTS keeps setup compatible with older DB snapshots.
  // RLS blocks direct PostgREST access for roles without policies; trusted Vercel
  // server connections must continue using the database owner/bypass-RLS role.
  for (const tableName of [
    'payroll_utility_settlements',
    'payroll_legacy_utility_credits',
    'business_owners',
    'owner_profit_batches',
    'owner_profit_batch_items',
    'owner_financial_entries',
    'mahadimsum_cleanup_runs',
  ]) {
    db.exec(`ALTER TABLE IF EXISTS public.\"${tableName}\" ENABLE ROW LEVEL SECURITY`);
  }

  // Apply the idempotent Supabase Advisor hardening (deny direct API access +
  // add only missing FK-leading indexes) during explicit db:setup.
  const advisorHardening = fs.readFileSync(
    path.join(__dirname, 'migrations', '20261112_security_advisor_hardening.sql'),
    'utf8'
  );
  db.exec(advisorHardening);

}
module.exports = { initializeDatabase };
