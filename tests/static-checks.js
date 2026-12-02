const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.endsWith('.js')) files.push(full);
  }
}
walk(path.join(root, 'src'));
walk(path.join(root, 'seed'));
for (const file of files) execFileSync(process.execPath, ['--check', file]);
console.log(`PASS JavaScript syntax check (${files.length} files).`);
console.log('Database integration tests are not run automatically because they require a configured Supabase DATABASE_URL.');

// PostgreSQL BIGINT IDs may arrive as strings while inline onclick arguments are numbers.
// Guard the POS quantity controls in both admin and staff UIs against strict-type ID mismatches.
for (const page of ['admin.html', 'staff.html']) {
  const html = fs.readFileSync(path.join(root, 'public', page), 'utf8');
  if (!html.includes('String(m.id) === String(')) {
    throw new Error(`POS quantity control must compare menu IDs by string in public/${page}`);
  }
}
console.log('PASS POS menu ID compatibility checks (admin and staff).');

// Sauce and packaging stock must be deducted only from the active recipe, never injected as free POS add-ons.
const posServiceForRecipeOnly = fs.readFileSync(path.join(root, 'src', 'services', 'pos.js'), 'utf8');
if (posServiceForRecipeOnly.includes('getIncludedSauceAddons') || posServiceForRecipeOnly.includes('const includedSauces =') || !posServiceForRecipeOnly.includes('const allAddons = addons;')) {
  throw new Error('Chili Oil, Saus Pedas, and ziplock must be controlled through Recipes, not automatically added to each POS transaction.');
}
for (const page of ['admin.html', 'staff.html']) {
  const html = fs.readFileSync(path.join(root, 'public', page), 'utf8');
  if (/otomatis disertakan|\+ Gratis: Saus Pedas 15 g/i.test(html)) {
    throw new Error(`public/${page} must not claim sauce/packaging are automatically included outside Recipes.`);
  }
}
console.log('PASS recipe-only stock deduction for Chili Oil, Saus Pedas, and ziplock.');

// Guard core Excel/import/report changes against accidental regression.
const excelService = fs.readFileSync(path.join(root, 'src', 'services', 'excel.js'), 'utf8');
if (!excelService.includes('workbook.xlsx.writeBuffer()') || !excelService.includes('readExcelRows') || !excelService.includes('sendTemplateXlsx')) {
  throw new Error('Excel exports must buffer output and Excel bulk imports/templates must be available.');
}
const inventoryRoute = fs.readFileSync(path.join(root, 'src', 'routes', 'inventory.js'), 'utf8');
if (!inventoryRoute.includes('unit_price') || !inventoryRoute.includes('/bulk/template.xlsx')) {
  throw new Error('Inventory must support unit price and an Excel upload template.');
}
const adminRoute = fs.readFileSync(path.join(root, 'src', 'routes', 'admin.js'), 'utf8');
if (!adminRoute.includes("'/reports/profit'") || !adminRoute.includes('STRING_AGG(')) {
  throw new Error('Reports must provide profit data and PostgreSQL-compatible aggregation.');
}
console.log('PASS Excel export, bulk-template, inventory cost, and profit-report static checks.');

const payrollService = fs.readFileSync(path.join(root, 'src', 'services', 'payroll.js'), 'utf8');
if (!payrollService.includes('payroll_utility_settlements') || payrollService.includes('Pengembalian Kasbon Gaji') ||
    payrollService.includes('INSERT INTO utilities')) {
  throw new Error('Mark Paid must write internal settlement and NEVER create Utilities KREDIT.');
}
if (!payrollService.includes('transferAmount') || !payrollService.includes('db.transaction(({ payrollId, actorId, transferConfirmed, transferAmount }) =>')) {
  throw new Error('Mark Paid must validate actual bank transfer, including cancellations.');
}
const auditService = fs.readFileSync(path.join(root, 'src', 'services', 'audit.js'), 'utf8');
if (!auditService.includes("timeZone: 'Asia/Jakarta'") || !auditService.includes('DELETE FROM audit_log WHERE timestamp < ?')) {
  throw new Error('Audit logs must be purged before the current Jakarta Monday cutoff.');
}
console.log('PASS payroll internal settlement without fake cash KREDIT and weekly audit logs.');

const schemaPg = fs.readFileSync(path.join(root, 'src', 'db', 'schema.postgres.sql'), 'utf8');
const dbIndex = fs.readFileSync(path.join(root, 'src', 'db', 'bootstrap.js'), 'utf8');
if (schemaPg.includes('CREATE UNIQUE INDEX IF NOT EXISTS idx_utilities_payroll_recovery')) {
  throw new Error('Payroll recovery index must not run in the baseline schema before additive migration.');
}
if (!dbIndex.includes('ALTER TABLE utilities ADD COLUMN IF NOT EXISTS payroll_id') || !dbIndex.includes("db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_utilities_payroll_recovery")) {
  throw new Error('Payroll recovery index must be created after the additive utilities payroll_id migration.');
}
const payslipService = fs.readFileSync(path.join(root, 'src', 'services', 'payslip.js'), 'utf8');
if (!payslipService.includes('utilityDeductionItems') || !payslipService.includes('item.description') || !payslipService.includes('Kasbon') || !payslipService.includes('totalActualMinutes')) {
  throw new Error('Payslip PDF must show itemized utility deduction descriptions and amounts.');
}
if (!adminRoute.includes('payslipDataForPayroll') || !fs.readFileSync(path.join(root, 'src/services/payroll-utilities.js'),'utf8').includes('ORDER BY date, id')) {
  throw new Error('Payslip route must fetch utility deduction details in a stable order.');
}
console.log('PASS itemized utility deductions in payslip PDF and safe PostgreSQL payroll_id migration checks.');

const attendanceService = fs.readFileSync(path.join(root, 'src', 'services', 'attendance.js'), 'utf8');
const attendanceTime = fs.readFileSync(path.join(root, 'src', 'services', 'attendance-time.js'), 'utf8');
if (!attendanceService.includes('checkInTime: existing.check_in') || !attendanceService.includes('checkInTime: effectiveCheckInTime') || !attendanceTime.includes('creditedWorkMinutes') || !attendanceTime.includes('Math.floor(eligible / 60) * 60')) {
  throw new Error('Overtime must be based on credited (actual less lateness) working time.');
}
if (!payrollService.includes('dailyNormalMinutes') || !payrollService.includes('gapokEarned') || !payrollService.includes('baseTotal - gapokEarned') || !payrollService.includes('totalCreditedMinutes')) {
  throw new Error('Payroll gapok must prorate recognized regular time and not double-deduct lateness.');
}
console.log('PASS credited-time overtime, configured normal hours, and single gapok adjustment.');

if (!attendanceService.includes('computePayrollForEmployee') || !attendanceService.includes('late_minutes = ?') || !attendanceService.includes('overtime_minutes = ?') || !attendanceService.includes("status = ?") || !attendanceService.includes("status NOT IN ('PAID','CANCELED')")) {
  throw new Error('Admin attendance corrections must recalculate status/late/OT and refresh unpaid payroll deductions.');
}
if (!attendanceService.includes('refreshUnpaidPayrollForAttendance(employeeId, date)') || !attendanceService.includes('refreshUnpaidPayrollForAttendance(before.employee_id, date)')) {
  throw new Error('Clock Out, manual entry and Admin correction must refresh saved unpaid payroll automatically.');
}
if (fs.readFileSync(path.join(root, 'public', 'admin.html'), 'utf8').includes('Hitung Ulang OT')) {
  throw new Error('Admin must not show a manual overtime recalculate button.');
}
console.log('PASS automatic OT recomputation, no manual recalc button, and unpaid payroll refresh.');

// Operational date/time must be independent of Render/container and device timezone.
const serverSource = fs.readFileSync(path.join(root, 'src', 'server.js'), 'utf8');
const vercelConfig = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const posService = fs.readFileSync(path.join(root, 'src', 'services', 'pos.js'), 'utf8');
const adminHtml = fs.readFileSync(path.join(root, 'public', 'admin.html'), 'utf8');
const staffHtml = fs.readFileSync(path.join(root, 'public', 'staff.html'), 'utf8');
if (!serverSource.startsWith("// Keep all server-side operational dates/times (POS, attendance, payroll) on WIB.\nprocess.env.TZ = 'Asia/Jakarta';") || Object.hasOwn(vercelConfig, 'rewrites') || !posService.includes('const now = dayjs();') || !posService.includes("now.format('YYYY-MM-DD')") || !adminHtml.includes("timeZone: 'Asia/Jakarta'") || !staffHtml.includes("timeZone: 'Asia/Jakarta'")) {
  throw new Error('POS and attendance operational dates must use Asia/Jakarta (WIB), independent of host/device timezone.');
}
console.log('PASS Jakarta/WIB current date and time configuration for server, POS, admin, and staff.');
const auditViewSource = fs.readFileSync(path.join(root, 'public', 'audit-view.js'), 'utf8');
if (!adminHtml.includes('function formatJakartaDateTime(value)') || !adminHtml.includes("timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit',") || !auditViewSource.includes('formatJakartaDateTime(l.timestamp)') || !auditViewSource.includes('Tanggal &amp; Jam (WIB)')) {
  throw new Error('Audit log timestamps must be converted from database UTC to Asia/Jakarta (WIB) for display.');
}
console.log('PASS audit log UTC timestamp formatting to WIB.');


// Shared transaction history, cashier filter, manual numeric qty controls, and pending void support.
const posRoutes = fs.readFileSync(path.join(root, 'src', 'routes', 'pos.js'), 'utf8');
if (posRoutes.includes("AND t.cashier_id = ?'; params.push(req.session.userId)") || posRoutes.includes('Anda hanya bisa melihat transaksi Anda sendiri')) {
  throw new Error('Staff transaction history and detail must include transactions created by other cashiers.');
}
if (!posRoutes.includes("if (cashierId) { sql += ' AND t.cashier_id = ?'; params.push(cashierId); }") || !posRoutes.includes("SELECT DISTINCT u.id, u.username FROM users u")) {
  throw new Error('Shared transaction history must support cashier filtering for staff and admin.');
}
if (!staffHtml.includes('id=\"staffVariant_${v}\" type=\"number\"') || !staffHtml.includes('id=\"staffAddonQty_${a.id}\" type=\"number\"')) {
  throw new Error('Staff POS variant and add-on quantities must be entered manually with numeric inputs.');
}
if (!staffHtml.includes('style=\"overflow-x:auto;\"') || !staffHtml.includes('<th>Kasir</th>') || !staffHtml.includes('id=\"rwCashier\"')) {
  throw new Error('Staff transaction history must show cashier, provide cashier filter, and allow horizontal scrolling.');
}
if (!adminHtml.includes("['PAID','PENDING'].includes(t.payment_status)") || !posServiceForRecipeOnly.includes("!['PAID', 'PENDING'].includes(trx.payment_status)")) {
  throw new Error('Admin must be able to void both PAID and PENDING transactions.');
}
if (!staffHtml.includes("let riwayatFilters = { from: jakartaISODate(), to: jakartaISODate(), paymentMethod: '', paymentStatus: '', cashierId: '' };")) {
  throw new Error('Staff transaction history must default to the current Jakarta/WIB date.');
}
console.log('PASS staff transaction history defaults to today in Jakarta/WIB.');

console.log('PASS shared staff transaction history, cashier filter, numeric POS quantities, horizontal scrolling, and PENDING void support.');

// Reports summary qty must count individual pieces across Dimsum, Ekado, and Lumpia,
// and the Excel report must export the same metric.
const adminRoutesForPcsReport = fs.readFileSync(path.join(root, 'src', 'routes', 'admin.js'), 'utf8');
const adminHtmlForPcsReport = fs.readFileSync(path.join(root, 'public', 'admin.html'), 'utf8');
if (!adminRoutesForPcsReport.includes('function getTotalPcsSold(from, to, filters = {})') ||
    !adminRoutesForPcsReport.includes("new Set(['dimsum', 'ekado', 'lumpia'])") ||
    !adminRoutesForPcsReport.includes("metric: 'Total Pcs Terjual (Dimsum + Ekado + Lumpia)'" ) ||
    !adminHtmlForPcsReport.includes('Total Pcs Terjual (Dimsum + Ekado + Lumpia)') ||
    !adminRoutesForPcsReport.includes('summary.totalPcsSold = getTotalPcsSold(from, to, req.query)')) {
  throw new Error('Reports summary and Excel must count total pieces for Dimsum, Ekado, and Lumpia.');
}
console.log('PASS report total pieces sold (Dimsum, Ekado, Lumpia) and Excel export checks.');

// Monthly profit summary must be visible in Reports and included in the Excel export.
if (!adminRoute.includes('function getMonthlyProfitSummary(from, to, filters = {})') ||
    !adminRoute.includes("{ name: 'Ringkasan Bulanan'") ||
    !adminRoute.includes("{ header: 'Total Penjualan', key: 'total_sales'") ||
    !adminRoute.includes("{ header: 'Margin Kotor', key: 'gross_margin'") ||
    !adminRoute.includes("{ header: 'Profit Bersih', key: 'net_profit'") ||
    !adminRoute.includes("{ header: 'Margin Bersih', key: 'net_margin'") ||
    !adminHtml.includes('<h3>Ringkasan Bulanan</h3>') ||
    !adminHtml.includes('profitReport.monthlySummary')) {
  throw new Error('Monthly summary must show sales, HPP, gross profit, operating expenses, gross margin, net profit, and net margin in Reports and Excel.');
}
console.log('PASS monthly sales/profit summary in Reports UI and Excel export.');

// Prevent SQLite-only date functions from leaking into PostgreSQL production queries.
const qrisSyncSource = fs.readFileSync(path.join(root, 'src', 'services', 'qris-sync.js'), 'utf8');
if (/datetime\s*\(/i.test(qrisSyncSource) || !posServiceForRecipeOnly.includes('qris_paid_at = CURRENT_TIMESTAMP')) {
  throw new Error('QRIS sync must use PostgreSQL CURRENT_TIMESTAMP, not SQLite datetime().');
}
if (/strftime\s*\(/i.test(payrollService) || !payrollService.includes('function purgeOldYearPayroll() { return 0; }')) {
  throw new Error('Payroll year cleanup must use PostgreSQL EXTRACT(), not SQLite strftime().');
}
console.log('PASS PostgreSQL-native QRIS timestamps and payroll archival retention checks.');
