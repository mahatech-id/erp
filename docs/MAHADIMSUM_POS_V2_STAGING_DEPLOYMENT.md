# MAHADIMSUM POS V2 — Alpha 2 deployment runbook (STAGING ONLY)

**Release status: NOT PRODUCTION READY.** This ZIP contains actual source changes, not just requirements. It is a candidate for development and staging; the application deliberately denies operational API access on Vercel Production (`VERCEL_ENV=production`) and when `MAHA_V2_STAGING` is absent. Do not merge this candidate into production/main, promote the preview, run its migration on production, or open a second branch using it. The owner has said production DB and Git repo are backed up; backup restoration has not been verified here.

## 1. Design decision and limitations

One Supabase database, independent PostgreSQL schema per branch. Existing `public` remains the main branch (MHD-001); no relocation or rewrite of historical rows. New branch schemas `maha_branch_<id>` contain local copies of business tables, local FK graph, serial sequences, configuration and catalog. The registry and distribution history reside in `public`. Operational SQL runs through AsyncLocalStorage branch context and `SET LOCAL search_path` inside a PostgreSQL transaction, with no `public` fallback for new branch schemas. `public.app_sessions` is centralized; the session is bound to the local branch account. SUPERADMIN authenticates in public and explicitly selects a branch; local disabled shadow actor records enable FK/audit references. New accounts are currently single-branch; username can be local to a branch. Multi-assignment/global identity mapping, cross-branch employee transfer and company payroll are not implemented. This is a deliberate interim architecture requiring review before production.

No migration or runtime operation was executed against the owner's production database. No production credentials are required to review this ZIP.

## 2. Prepare a separate staging environment

1. Create a separate Supabase project and restore a sanitized copy of the backup. Verify the restoration. Do not use the production URL. Check for sensitive employee photos/GPS/payroll and restrict access. Do not upload the dump or `.env` to GitHub.
2. In staging SQL Editor, record baseline `COUNT(*)` and `SUM(paid_amount)` transactions, stock balances, PAID payroll count/net totals, attendance, utilities, profit sharing and accounts. Run the read-only queries in `src/db/v2/02_verify_READ_ONLY.sql` after registry creation, too.
3. Clean/sanitize copied credentials and sessions **on staging only**; no real merchant, notification recipient or VAPID key should be present. Delete staging sessions; use distinct `SESSION_SECRET` and `CRON_SECRET`. Keep QRIS external calls and push disabled. For a payment UAT, use authorized test merchant only, never an actual customer/payment account.
4. Create Git branch `development/v2-multi-branch-alpha` and commit the ZIP contents at the repository root (no nested folder). Keep the stable production branch unchanged. Prefer a separate Vercel project, deployed as Preview (not Production), with access protection. Node 22.x; Singapore where configured in existing Vercel settings. Do not overwrite your production cron configuration.

## 3. Staging migration and SUPERADMIN

In the **staging** Supabase SQL Editor execute `src/db/v2/01_registry.sql`. It creates registry/history tables, the existing main branch registry entry, and SUPERADMIN role. It does not reset business tables or seed sample data. Never run `npm run seed`, `npm run db:setup`, previous historical fixes or bootstrap scripts that normalize existing values on the restored database.

Execute `src/db/v2/02_verify_READ_ONLY.sql` afterward. Compare baseline counts and amounts. The cross-schema FK check must return zero rows after new branches are provisioned. Migration requires existing production-style schema and Supabase roles; no migration execution has been verified in this environment. If any SQL error occurs, stop and investigate; do not continue or modify production.

Run from a trusted terminal, with environment variables set for **staging**:

```bash
npm install
# Review and commit the newly generated package-lock.json (V1 lock was incompatible).
# Use npm ci only after the reviewed lockfile has been committed.
export MAHA_V2_STAGING=1
# Export DATABASE_URL (staging transaction pooler), SESSION_SECRET, SUPABASE_CA_CERT and TLS options securely.
# macOS/Linux Bash: do not store password in shell history.
read -rs -p 'SUPERADMIN password (min 16 chars): ' MAHA_SUPERADMIN_PASSWORD; echo
export MAHA_SUPERADMIN_PASSWORD
npm run v2:bootstrap-superadmin
unset MAHA_SUPERADMIN_PASSWORD
npm run test:v2
```

If using zsh, use `read -s 'MAHA_SUPERADMIN_PASSWORD?SUPERADMIN password: '` instead of Bash `read -rs -p`. Script refuses passwords <16 characters and existing `superadmin` username; it does not reset an existing user. Main `admin` hash and ID are unchanged. All old sessions lacking a branch binding must sign in again. Do not set bootstrap password in Vercel environment.

## 4. Vercel Preview variables

| Variable | Staging value |
|---|---|
| DATABASE_URL | Staging Supabase transaction pooler port 6543 |
| SESSION_SECRET | Separate strong random staging secret |
| CRON_SECRET | Separate strong random staging secret |
| SUPABASE_CA_CERT | Staging CA certificate |
| PG_SSL_REJECT_UNAUTHORIZED | true |
| TZ | Asia/Jakarta |
| MAHA_V2_STAGING | 1 (Preview only) |
| MAHA_V2_ALLOW_TEST_QRIS | 0 |
| MAHA_V2_ALLOW_TEST_PUSH | 0 |

Preview deployments use HTTPS secure cookies; for local testing via HTTP set `NODE_ENV=development`, use staging DB and do not expose the server publicly. No automatic production maintenance or QRIS reconciliation is performed in this candidate. The health endpoint identifies `v2StagingCandidate:true`, `productionReady:false`; health is not proof of UAT success.

## 5. Pilot on staging

1. Login `superadmin`, choose Semua Cabang; verify registry and dashboard. Login `admin` with code `MHD-001`; existing password. Verify historical data. Superadmin uses a branch in the URL per tab (other tabs stay bound). Non-superadmin uses assigned local branch from session; cannot switch with crafted header.
2. Create `MHD-002` with its own Admin and strong password, choose clone from main or empty. Verify no transactions, staff, payroll, Utilities, attendance, previous balance, QRIS credentials or GPS location are copied. Check schema, FK and serials by read-only SQL. New branches must configure GPS before Clock In/Out, QRIS merchant before testing payment, and stock before selling. Configure only on staging.
3. Login new branch Admin with code MHD-002. Compare menu prices, stock, settings, receipt footer to MHD-001. Change a menu price, bonus, radius and receipt footer; verify main unchanged. Attempt cross-branch API requests with `X-Maha-Branch: MHD-001` from MHD-002, expect 403. Attempt `GET /api/branches` as ADMIN, expect 403. Attempt create/escalate SUPERADMIN, expect rejection.
4. Test POS/manual/bulk and void in each branch. Test exports and PDFs in both branch scopes; test same numeric IDs in different branches (IDs are local); test concurrent transactions and stock correctness, retry/idempotency. Existing historical numbers remain unchanged, new POS/manual/bulk numbers should carry branch code. Do not use production SQL import scripts on a new schema; branch-qualified import runner still outstanding.
5. In Semua Cabang -> Configuration Distribution select field and one/multiple/all active branches; preview before apply; check only selected fields update. Attempt invalid radius, secret key, stale preview and simultaneous edits; compare local and global audit. Verify receipt print using transaction detail.
6. Run `npm test`, `npm run test:qris`, `npm run test:vercel`, `npm run test:payslip-design` plus targeted UAT documented in acceptance criteria; review failures rather than bypassing tests. Integration with live provider not yet validated. Do not enable actual external service unless test merchant / test push infrastructure is verified.

## 6. Dependency and compatibility checks

The original uploaded December ZIP had an incompatible old `package-lock.json` (V1 deps and `better-sqlite3`), which cannot safely be reused with the V2 package. This release intentionally does not ship that stale lock. Generate and review a fresh lockfile on a network-enabled staging computer using `npm install`, commit it alongside `package.json`, and verify `npm ci` before attempting Vercel Preview. Do not copy a lockfile from the older V1 project. Run `npm test`, `npm run test:v2`, `npm run test:vercel`, `npm run test:qris`, `npm run test:payslip-design` after dependencies are installed; actual PostgreSQL UAT remains mandatory.

## 7. Release gate and rollback

All 69 P0 from the original acceptance criteria remain mandatory. See `docs/MAHADIMSUM_POS_V2_IMPLEMENTATION_STATUS.md` for actual coverage and gaps. There is no production migration runbook for this incomplete alpha beyond the staged plan in the requirement document. The production guard must not be removed until a reviewed implementation, complete regression/UAT evidence, secure role/account design and integration tests are available. A Vercel rollback alone does not restore DB. For staging rollback delete/recreate the **staging** environment from the sanitized backup; preserve production branch and production DB untouched.
