# V2 alpha 2 — Dec 2 merge and implementation coverage & verification

Date: 2026-12-02. Actual source changes included. **Incomplete / staging only; no P0 release gate sign-off.** Original requirements and 76 acceptance criteria retained verbatim. `PASS` below means only the stated isolated unit or syntax check, not full acceptance criteria. Original production ZIP retained separately by owner.

| Group | Implementation included | Remaining / blocker |
|---|---|---|
| R01 Branch Management | Registry, create/clone full safe catalog subset, activate/deactivate, name/address, initial local Admin; public main unchanged | PostgreSQL provisioning/schema compatibility, clone selective components/new globally unique IDs, branch lifecycle concurrency, richer metadata & wizard, verify disabled branch pending flows |
| R02 Identity/RBAC | SUPERADMIN role & bootstrap, per-tab selection, session bound to branch, validates active local account every request; deny unauthorized headers, protect role escalation and owner finance routes | Global user identity & user_branches assignment/reassignment including multiple branches, employee cross-branch assignments, fine-grained role review, login rate limiting/recovery, full API audit and integration tests |
| R03 Independent config | Local schemas isolate mutable tables; no public search-path fallback, receipt settings and GPS validation, isolated default values | Every config key inventory/validation, consistent revision/snapshot, complete seed catalog, schema drift, real isolation testing |
| R04 Distribution | SUPERADMIN whitelist, one/multiple/all active UI, preview, target patch, table locks and atomic transaction, central history | Multi-field UI, recipe/menu distribution and local mapping, templates, compare/rollback, request-id dedup/revision counter, local history, transaction/UAT |
| R05 Receipt | Branch settings for footer/logo flag/paper/font, branch name/address and print HTML from transaction details | Full logo/layout/contact/social editor/preview, historical snapshots, variant notes and immutable name, receipt PDF layout tests |
| R06 Transactions | Existing branch-local POS/manual/bulk, new branch prefix and transaction-scoped advisory lock | SQL import runner, cross-branch concurrent idempotency/stock race tests, all resource endpoints, historical snapshot, migration consistency |
| R07 QRIS | Branch-local config/persistent session, scoped in-memory cache, pending config edit guard, invoice-origin merchant MID and name recorded at generation, settlement label field; all network disabled by default | Merchant uniqueness, credentials rotation/versioning, reconciliation across branches, provider integration and settlement verification, atomic global reconciliation, credentials rotation and encryption |
| R08 Inventory | Existing stock/menu/recipe/restock operate on local schema; cloned stock zero | HPP snapshot, concurrency-safe stock mutation audit, branch transfer/waste, restock/owner funding company integration |
| R09 Attendance/GPS | Local tables/settings; location missing/placeholder rejected; staff GPS gate retained | Shift assignment across branches, policy/version snapshot, monitoring/push cross-branch and retention integration tests; push off by default |
| R10 Payroll/Utilities | Existing local branch processes & protected owner finance route on main | Central employee ledger/branch allocation, company consolidated P&L and owner profit sharing/HQ cost center, historical policy snapshots; verify all cases and prevent double count |
| R11 Reports | Existing branch endpoints and exports scoped; summary with PAID transaction count/revenue/CASH/QRIS/date filter | Full consolidated profit, HPP, inventory, monitoring, filters, exports, historical totals; browser/UAT |
| R12 Cash Closing | Not implemented | P1 |
| R13 Security/Audit/UI | Branch selector, explicit resource scope, schema context, staging-only gate, provider off, config history, escape receipt output | Full threat model, least-privilege DB roles, RLS and SQL injection/permission audit, log redaction/key validation, responsive and browser tests, audit retention policy |
| R14 Migration/release | Additive registry SQL, read-only verification, bootstrap script, deployment guide and unit tests | Real migration/rollback on restored DB, actual runtime and complete mandatory UAT on staging |

## Tests executed on 2 Dec 2026

- `npm test`: **PASS** (116 existing JavaScript regression checks plus V2 branch-core tests added at the end). No installed third-party runtime dependencies were required for these source-level/mock checks. This validates that Dec 2 features (Clock Out expense-to-Utilities, employee monitoring, negative stock, owner cash/Profit Sharing, startup, payslip/source closure) still satisfy their offline regression contracts.
- `npm run test:v2`: **PASS**, 4 isolated grouped checks (AsyncLocalStorage cross-request scope, mocked SQL worker transaction/rollback, distribution whitelist/radius validation, API cross-branch denial). No actual Supabase was contacted.
- `npm run test:vercel`: **PASS**, offline Vercel/TLS configuration checks.
- `npm run test:qris`: **BLOCKED** because `DATABASE_URL` and actual staging DB are not configured; must be executed on isolated staging with authorized test merchant.
- `npm run test:payslip-design`: **BLOCKED** because runtime `pdfkit` and other npm dependencies are not installed. The mock layout checks run in `npm test`, but actual PDF render remains unverified.
- `npm install`/`npm ci`: **NOT VERIFIED** here; package registry access is unavailable. The original December ZIP's `package-lock.json` belongs to V1, references `better-sqlite3`, and omits `pg`/`web-push`. It has been intentionally excluded. Run `npm install` in a network-enabled *staging* development machine to generate a correct lockfile, inspect it, commit it, then use `npm ci` for CI/Vercel.
- Runtime Express login against Supabase, actual schema provisioning/FKs, checkout, provider QRIS, monitoring push, PDF rendering, Vercel Preview and end-to-end branch isolation UAT: **NOT RUN**.
- **76 formal ACs: NOT RUN end-to-end (69 mandatory P0)**. Offline regression PASS is not a release approval.

## Delta compared with uploaded 2 Dec 2026 ZIP

- Multi-branch SUPERADMIN and staging guard, per-schema isolation, Admin branch accounts, branch picker/UI, per-branch settings/receipt, distribution preview/apply/history, basic sales overview, migration SQL and read-only verification.
- QRIS writes the original merchant MID/name to each new provider invoice; background exact-invoice verification fails closed if immutable MID is absent, rather than risking cross-branch verification after merchant changes. Legacy pending invoices need manual reconciliation; credentials of the original merchant must remain valid for payment verification.
- Source-level reconciliation preserved the Dec 2 source: expense input at Clock Out and Utilities, GPS monitoring, negative stock, Cash card, payroll/payslip and startup fixes. Tests updated only for new middleware/branch scope mocks and new QRIS merchant snapshot requirements.
- Main branch transaction-number format stays `TRX-YYYYMMDD-NNNN` for historical continuity; new branches use branch-scoped numbers.
- No new production migration or changes to production data have been performed.

### Architectural caution

Schema-per-branch is an alternative to adding `branch_id` to all tables. Numeric IDs are local to a schema and not globally unique; actual identity is `(branch code, local id)`. Every operational path must use the scope on the backend, and explicit qualified SQL is privileged application code. The current candidate still uses a privileged PostgreSQL connection and requires a full security and schema audit. Admin account assignments are implemented as per-schema local accounts, not the original multi-assignment join-table design. New branch clones copy local catalog IDs to maintain FK mapping; they must be validated with real Supabase before production. Production runtime guard intentionally remains active.
