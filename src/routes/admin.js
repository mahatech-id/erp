const express = require('express');
const bcrypt = require('bcryptjs');
const dayjs = require('dayjs');
const { db, getAllSettings, setSetting, getSetting } = require('../db');
const { requirePermission, requireAuth } = require('../middleware/rbac');
const { computePayrollForEmployee, savePayroll, approvePayroll, markPaid, cancelPayroll, payslipDataForPayroll } = require('../services/payroll');
const { logAudit } = require('../services/audit');
const { buildDetailRows } = require('../services/audit-readable');
const { parseCsv } = require('../services/csv');
const { sendSingleSheetXlsx, sendMultiSheetXlsx, readExcelRows, sendTemplateXlsx } = require('../services/excel');
const { streamPayslipPdf, PAYSLIP_RENDERER_VERSION } = require('../services/payslip');
const {payslipWorkbook}=require('../services/payroll-presentation');
const { refreshUnpaidPayrollForAttendance } = require('../services/attendance');
const { paidScope, getPaidSales, getMenuReportRows, getMonthlyHpp, getAddonReportRows } = require('../services/reporting');
const { getShiftMaterialReconciliation, attachInventoryBalances } = require('../services/stock-reconciliation');
const { itemMaterialCounts } = require('../services/material-sales');
const { buildUtilitiesQuery } = require('../services/utilities-filters');
const { normalizeTransactionStatuses, paymentStatusWhere } = require('../services/payment-status');
const {nonCashSql,cashNetSql,allowanceIntent,isAllowanceOffset,DEBT_KINDS,utilityKind} = require('../services/allowance-offsets');
const {allowanceAvailability,listDebitBalances,sourceAvailable,validateAllowancePayment}=require('../services/allowance-payment');
const { validatePayrollKind } = require('../services/payroll-utilities');
const { checkUtilityAdvance, deleteUtilityAdvance } = require('../services/owner-finance');
const { paidPayrollCashSummary, payrollCashReportRows } = require('../services/payroll-cash-reconciliation');
const { dashboardExpenseDetails } = require('../services/dashboard-expenses');

const router = express.Router();
router.use((req,res,next)=>{if(req.principal?.role==='STAFF'&&/^\/(users|roles|permissions|settings)(\/|$)/.test(req.path))return res.status(403).json({error:'Akses administrasi ditolak'});next();});

// Count individual pieces sold across Dimsum, Ekado, and Lumpia. Newer transactions
// store the actual selected variants in notes; legacy rows fall back to menu category
// and pcs_per_unit. [[SINGLE_UNIT]] rows store variant quantities per transaction item.
function getTotalPcsSold(from, to, filters = {}) {
  const scope = paidScope(from, to, filters);
  const items = db.prepare(`SELECT ti.quantity, ti.notes, m.name, m.category, m.pcs_per_unit
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN menu m ON m.id = ti.menu_id
    WHERE ${scope.sql}`).all(...scope.params);
  const countedCategories = new Set(['dimsum', 'ekado', 'lumpia']);
  return items.reduce((total, item) => {
    const { counts } = itemMaterialCounts(item);
    return total + [...countedCategories].reduce((sum, name) => sum + counts[name], 0);
  }, 0);
}

// Monthly totals for the selected date range. HPP is an estimate from the active
// recipe and current inventory prices, matching /reports/profit and Excel exports.
function getMonthlyProfitSummary(from, to, filters = {}) {
  const months = [];
  let cursor = dayjs(`${from.slice(0, 7)}-01`);
  const lastMonth = dayjs(`${to.slice(0, 7)}-01`);
  while (cursor.isBefore(lastMonth) || cursor.isSame(lastMonth, 'month')) {
    months.push(cursor.format('YYYY-MM'));
    cursor = cursor.add(1, 'month');
  }
  const scope = paidScope(from, to, filters);
  const monthlySales = db.prepare(`SELECT TO_CHAR(t.date::date, 'YYYY-MM') AS month,
      COALESCE(SUM(t.grand_total),0) AS total_sales
    FROM transactions t WHERE ${scope.sql}
    GROUP BY TO_CHAR(t.date::date, 'YYYY-MM')`).all(...scope.params);
  const monthlyCost = getMonthlyHpp(db, from, to, filters);
  const monthlyOpex = db.prepare(`SELECT TO_CHAR(date::date, 'YYYY-MM') AS month,
      COALESCE(SUM(${cashNetSql()}),0) AS operating_expenses
    FROM utilities WHERE date BETWEEN ? AND ?
    GROUP BY TO_CHAR(date::date, 'YYYY-MM')`).all(from, to);
  const salesMap = new Map(monthlySales.map(r => [r.month, Number(r.total_sales || 0)]));
  const costMap = new Map(monthlyCost.map(r => [r.month, r]));
  const opexMap = new Map(monthlyOpex.map(r => [r.month, Number(r.operating_expenses || 0)]));
  // Cash from PAID payrolls not already booked as a Utilities DEBIT.
  const payrollCashMap = new Map(months.map(month => {
    const monthStart = `${month}-01`;
    const monthEnd = dayjs(monthStart).endOf('month').format('YYYY-MM-DD');
    return [month, paidPayrollCashSummary(db,
      from > monthStart ? from : monthStart,
      to < monthEnd ? to : monthEnd).extraCash];
  }));
  return months.map(month => {
    const total_sales = salesMap.get(month) || 0;
    const cost = costMap.get(month) || { hpp: 0, unpriced_addon_qty: 0, master_estimate_addon_qty: 0 };
    const hpp = cost.hpp;
    const gross_profit = total_sales - hpp;
    const operating_expenses = (opexMap.get(month) || 0) + (payrollCashMap.get(month) || 0);
    const net_profit = gross_profit - operating_expenses;
    return {
      month, total_sales, hpp, gross_profit, unpriced_addon_qty: cost.unpriced_addon_qty,
      master_estimate_addon_qty: cost.master_estimate_addon_qty,
      operating_expenses, utilities_net: opexMap.get(month) || 0, payroll_cash_extra: payrollCashMap.get(month) || 0, gross_margin: total_sales ? gross_profit / total_sales : 0,
      net_profit, net_margin: total_sales ? net_profit / total_sales : 0,
    };
  });
}

// ---- Employees ----
router.get('/employees', requirePermission('employees.manage'), (req, res) => {
  res.json(db.prepare('SELECT * FROM employees ORDER BY name').all());
});
router.post('/employees', requirePermission('employees.manage'), (req, res) => {
  const { name, base_salary, meal_rate, transport_rate, overtime_rate } = req.body;
  const info = db.prepare(`INSERT INTO employees (name, base_salary, meal_rate, transport_rate, overtime_rate) VALUES (?,?,?,?,?)`)
    .run(name, base_salary || 50000, meal_rate || 10000, transport_rate || 10000, overtime_rate || 5000);
  logAudit({ actorId: req.session.userId, action: 'CREATE', module: 'employees', recordId: info.lastInsertRowid, newValue: req.body });
  res.json(db.prepare('SELECT * FROM employees WHERE id = ?').get(info.lastInsertRowid));
});
router.put('/employees/:id', requirePermission('employees.manage'), (req, res) => {
  const before = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  const fields = ['name', 'base_salary', 'meal_rate', 'transport_rate', 'overtime_rate', 'active'];
  const sets = []; const vals = [];
  for (const f of fields) if (req.body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(req.body[f]); }
  if (sets.length) { vals.push(req.params.id); db.prepare(`UPDATE employees SET ${sets.join(', ')} WHERE id = ?`).run(...vals); }
  const after = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  logAudit({ actorId: req.session.userId, action: 'UPDATE', module: 'employees', recordId: req.params.id, oldValue: before, newValue: after });
  res.json(after);
});

// ---- Users & Roles ----
// A Staff account must be explicitly bound to the correct active employee by
// an administrator. Do NOT auto-bind by username: names are not identifiers.
function employeeLinkForUser(roleId, employeeValue, userId = null) {
  const role = db.prepare('SELECT id, name FROM roles WHERE id = ?').get(roleId);
  if (!role) throw Object.assign(new Error('Role tidak ditemukan.'), { status: 400 });
  const empty = employeeValue === null || employeeValue === undefined || employeeValue === '';
  const employeeId = empty ? null : Number(employeeValue);
  if (!empty && (!Number.isSafeInteger(employeeId) || employeeId <= 0))
    throw Object.assign(new Error('Pegawai tidak valid.'), { status: 400 });
  if (role.name === 'STAFF' && employeeId === null)
    throw Object.assign(new Error('Akun STAFF wajib memilih pegawai aktif sebelum disimpan.'), { status: 400 });
  if (employeeId !== null) {
    const employee = db.prepare('SELECT id, active FROM employees WHERE id = ?').get(employeeId);
    if (!employee || Number(employee.active) !== 1)
      throw Object.assign(new Error('Pegawai tidak ditemukan atau tidak aktif.'), { status: 400 });
  }
  if (role.name === 'STAFF' && employeeId !== null) {
    // PostgreSQL cannot infer the type of a stand-alone "? IS NULL" parameter
    // (SQLSTATE 42P18) when the SQLite-style adapter converts it to "$2 IS NULL".
    // Build the self-exclusion condition only when editing an existing user.
    const checkSql = `SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
      WHERE u.employee_id = ? AND u.active = 1 AND r.name = 'STAFF'${userId === null ? '' : ' AND u.id <> ?'}
      LIMIT 1`;
    const linked = userId === null
      ? db.prepare(checkSql).get(employeeId)
      : db.prepare(checkSql).get(employeeId, userId);
    if (linked) throw Object.assign(new Error('Pegawai sudah terhubung ke akun STAFF aktif lain. Periksa menu Pengguna.'), { status: 409 });
  }
  return employeeId;
}
function userChangeError(res, error) {
  if (error && (error.status === 400 || error.status === 409))
    return res.status(error.status).json({ error: error.message });
  if (error && String(error.code) === '23505')
    return res.status(409).json({ error: 'Username sudah digunakan.' });
  console.error('[users-manage]', error);
  return res.status(500).json({ error: 'Gagal menyimpan akun. Silakan periksa data dan coba lagi.' });
}
router.get('/users', requirePermission('users.manage'), (req, res) => {
  res.json(db.prepare(`SELECT u.id, u.username, u.active, u.employee_id,
    e.name AS employee_name, r.name AS role
    FROM users u JOIN roles r ON r.id = u.role_id
    LEFT JOIN employees e ON e.id = u.employee_id WHERE r.name<>'SUPERADMIN' ORDER BY u.id`).all());
});
router.post('/users', requirePermission('users.manage'), (req, res) => {
  try {
    const { username, password, role_id, employee_id } = req.body || {};
    const cleanUsername = String(username || '').trim();
    const targetRole=db.prepare('SELECT name FROM roles WHERE id=?').get(role_id)?.name;
    if(cleanUsername.toLowerCase()==='superadmin'||!['ADMIN','STAFF'].includes(targetRole)||(req.principal?.role!=='SUPERADMIN'&&targetRole!=='STAFF'))return res.status(403).json({error:'Role tidak diizinkan.'});
    if (!cleanUsername || cleanUsername.length > 100)
      throw Object.assign(new Error('Username wajib diisi (maksimal 100 karakter).'), { status: 400 });
    if (typeof password !== 'string' || password.length < 6)
      throw Object.assign(new Error('Password minimal 6 karakter.'), { status: 400 });
    const employeeId = employeeLinkForUser(role_id, employee_id);
    const hash = bcrypt.hashSync(password, 10);
    const info = db.prepare('INSERT INTO users (username, password_hash, role_id, employee_id) VALUES (?,?,?,?)')
      .run(cleanUsername, hash, role_id, employeeId);
    logAudit({ actorId: req.session.userId, action: 'CREATE', module: 'users', recordId: info.lastInsertRowid,
      newValue: { username: cleanUsername, role_id, employee_id: employeeId } });
    res.json({ id: info.lastInsertRowid, username: cleanUsername, employee_id: employeeId });
  } catch (error) { return userChangeError(res, error); }
});
router.put('/users/:id', requirePermission('users.manage'), (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0)
      throw Object.assign(new Error('ID pengguna tidak valid.'), { status: 400 });
    const before = db.prepare('SELECT id, username, role_id, employee_id, active, allow_negative_stock FROM users WHERE id = ?').get(id);
    if (!before) throw Object.assign(new Error('Akun tidak ditemukan.'), { status: 400 });
    const body = req.body || {};
    const roleId = body.role_id === undefined ? before.role_id : Number(body.role_id);
    const beforeRole=db.prepare('SELECT name FROM roles WHERE id=?').get(before.role_id)?.name;
    const targetRole=db.prepare('SELECT name FROM roles WHERE id=?').get(roleId)?.name;
    if(beforeRole==='SUPERADMIN'||targetRole==='SUPERADMIN'||!['ADMIN','STAFF'].includes(targetRole)||(req.principal?.role!=='SUPERADMIN'&&(beforeRole!=='STAFF'||targetRole!=='STAFF'))||String(body.username||'').toLowerCase()==='superadmin')return res.status(403).json({error:'Role tidak diizinkan.'});
    const employeeInput = Object.prototype.hasOwnProperty.call(body, 'employee_id') ? body.employee_id : before.employee_id;
    // Legacy STAFF accounts with employee_id = NULL may be repaired from this screen.
    const employeeId = employeeLinkForUser(roleId, employeeInput, id);
    const cleanUsername = body.username === undefined ? before.username : String(body.username).trim();
    if (!cleanUsername || cleanUsername.length > 100)
      throw Object.assign(new Error('Username wajib diisi (maksimal 100 karakter).'), { status: 400 });
    const updates = ['username = ?', 'role_id = ?', 'employee_id = ?'];
    const params = [cleanUsername, roleId, employeeId];
    if (body.password !== undefined && body.password !== '') {
      if (typeof body.password !== 'string' || body.password.length < 6)
        throw Object.assign(new Error('Password baru minimal 6 karakter.'), { status: 400 });
      updates.push('password_hash = ?'); params.push(bcrypt.hashSync(body.password, 10));
    }
    if (body.active !== undefined) {
      if (![0, 1, '0', '1', true, false].includes(body.active))
        throw Object.assign(new Error('Status akun tidak valid.'), { status: 400 });
      updates.push('active = ?'); params.push(Number(body.active));
    }
    if (body.allow_negative_stock !== undefined) {
      if (![0, 1, '0', '1', true, false].includes(body.allow_negative_stock))
        throw Object.assign(new Error('Izin stok negatif tidak valid.'), { status: 400 });
      updates.push('allow_negative_stock = ?'); params.push(Number(body.allow_negative_stock));
    }
    params.push(id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAudit({ actorId: req.session.userId, action: 'UPDATE', module: 'users', recordId: id,
      oldValue: before, newValue: { username: cleanUsername, role_id: roleId, employee_id: employeeId,
        ...(body.active !== undefined ? { active: Number(body.active) } : {}) } });
    res.json({ ok: true, employee_id: employeeId });
  } catch (error) { return userChangeError(res, error); }
});

router.delete('/users/:id', requirePermission('users.manage'), (req, res) => {
  const id = req.params.id;
  const target=db.prepare('SELECT r.name FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?').get(id);
  if(!target||target.name==='SUPERADMIN'||(req.principal?.role!=='SUPERADMIN'&&target.name!=='STAFF'))return res.status(403).json({error:'Akun tidak diizinkan.'});
  if (String(id) === String(req.session.userId)) return res.status(400).json({ error: 'Tidak bisa menghapus akun yang sedang login.' });
  const usedInTrx = db.prepare('SELECT COUNT(*) as c FROM transactions WHERE cashier_id = ?').get(id).c;
  const usedInAudit = db.prepare('SELECT COUNT(*) as c FROM audit_log WHERE actor_id = ?').get(id).c;
  if (usedInTrx > 0 || usedInAudit > 0) {
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(id);
    logAudit({ actorId: req.session.userId, action: 'DELETE', module: 'users', recordId: id, newValue: { softDelete: true } });
    return res.json({ ok: true, softDeleted: true, message: 'User dinonaktifkan (memiliki riwayat transaksi/aktivitas, tidak bisa dihapus permanen).' });
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  logAudit({ actorId: req.session.userId, action: 'DELETE', module: 'users', recordId: id, newValue: { hardDelete: true } });
  res.json({ ok: true, softDeleted: false });
});

router.get('/roles', requirePermission('roles.manage'), (req, res) => {
  const roles = db.prepare("SELECT * FROM roles WHERE name<>'SUPERADMIN'").all();
  res.json(roles.map(r => ({
    ...r,
    permissions: db.prepare(`SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`).all(r.id).map(x => x.code),
  })));
});
router.get('/permissions', requirePermission('roles.manage'), (req, res) => {
  res.json(db.prepare('SELECT * FROM permissions ORDER BY code').all());
});
router.put('/roles/:id/permissions', requirePermission('roles.manage'), (req, res) => {
  const { permissionCodes } = req.body;
  const role=db.prepare('SELECT name FROM roles WHERE id=?').get(req.params.id);
  if(!role||role.name!=='STAFF'||!Array.isArray(permissionCodes)||req.principal?.role!=='SUPERADMIN')return res.status(403).json({error:'Hanya SUPERADMIN dapat mengatur permission STAFF.'});
  const run = db.transaction(() => {
    db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(req.params.id);
    const ins = db.prepare('INSERT INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE code = ?');
    for (const code of permissionCodes) ins.run(req.params.id, code);
  });
  run();
  logAudit({ actorId: req.session.userId, action: 'UPDATE', module: 'roles', recordId: req.params.id, newValue: permissionCodes });
  res.json({ ok: true });
});

// Any backdated Utilities entry that could affect a PAID payroll is financially locked.
// Cancel that payroll first so its internal settlement no longer applies to later runs.
function assertUtilityEditableForPayroll(employeeId, date) {
  if (!employeeId || !date) return;
  const paid = db.prepare(`SELECT id FROM payroll WHERE employee_id = ?
    AND status = 'PAID' AND period_end >= ? LIMIT 1`)
    .get(employeeId, date);
  if (paid) throw new Error(`Utilities termasuk periode Payroll PAID #${paid.id}. Batalkan Payroll PAID terlebih dahulu sebelum mengubahnya.`);
}
function assertAllowanceEntryEditable(row) {
  if (String(row.description||'').includes('sisa transfer untuk penyelesaian #')) throw new Error('Transfer otomatis terkait penyelesaian tunjangan. Koreksi pasangan transaksi melalui audit.');
  const linked=db.prepare(`SELECT id FROM utilities WHERE (related_utility_id=? OR id=?) AND ${nonCashSql()}`).all(row.id,row.id);
  if(linked.length) throw new Error('Entry terkait penyelesaian tunjangan non-kas. Koreksi melalui audit agar saldo utang dan tunjangan tetap seimbang.');
}
function normalizeUtilityInput(body) {
  const date = String(body.date || '').trim();
  const description = String(body.description || '').trim();
  const category = body.category == null ? null : String(body.category).trim() || null;
  const type = String(body.type || '').toUpperCase();
  const amount = Number(body.amount);
  const employeeId = body.employee_id == null || body.employee_id === '' ? null : Number(body.employee_id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (!Number.isFinite(Date.parse(date+'T00:00:00Z')) || new Date(date+'T00:00:00Z').toISOString().slice(0,10) !== date)) {
    throw new Error('Tanggal Utilities harus YYYY-MM-DD yang valid.');
  }
  if (!description || description.length > 500) throw new Error('Deskripsi Utilities wajib diisi (maksimal 500 karakter).');
  if (!['DEBIT','KREDIT'].includes(type)) throw new Error('Tipe Utilities harus DEBIT atau KREDIT.');
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Nominal Utilities harus lebih dari nol.');
  if (employeeId != null && (!Number.isSafeInteger(employeeId) || employeeId <= 0)) throw new Error('Karyawan tidak valid.');
  if (employeeId && !db.prepare('SELECT id FROM employees WHERE id = ?').get(employeeId)) throw new Error('Karyawan tidak ditemukan.');
  const selected=String(body.payroll_kind||'AUTO').toUpperCase();
  // Store new Tunjangan entries explicitly; never broaden AUTO classification
  // for old paid payroll rows, whose settlement history must remain auditable.
  const payrollKind = validatePayrollKind(employeeId&&selected==='AUTO'&&allowanceIntent({category,payroll_kind:selected})?'TUNJANGAN':selected, type, category, description, employeeId);
  const relatedId = body.related_utility_id == null || body.related_utility_id === '' ? null : Number(body.related_utility_id);
  if (relatedId != null && (!Number.isSafeInteger(relatedId) || relatedId <= 0)) throw new Error('Referensi tagihan Utilities tidak valid.');
  const kind = payrollKind === 'AUTO'
    ? require('../services/payroll-utilities').classifyUtility({category, description}) : payrollKind;
  let source=null, allowanceOffset=false;
  if (relatedId != null) {
    source = db.prepare("SELECT * FROM utilities WHERE id=? AND type='DEBIT' AND payroll_id IS NULL FOR UPDATE").get(relatedId);
    if (!source || !employeeId || String(source.employee_id) !== String(employeeId) || type !== 'KREDIT' || source.date>date)
      throw new Error('Referensi harus DEBIT pegawai yang sama dan tanggalnya tidak setelah KREDIT.');
    allowanceOffset=isAllowanceOffset({type,category,description,payroll_kind:payrollKind,employee_id:employeeId,date,related_utility_id:relatedId},source);
    if(!allowanceOffset && utilityKind(source)!==kind)
      throw new Error('Referensi pengembalian harus memiliki jenis tagihan yang sama, kecuali pelunasan melalui Tunjangan.');
  }
  if(employeeId && type==='KREDIT' && (kind==='TUNJANGAN'||allowanceIntent({category,payroll_kind:payrollKind})) && relatedId==null)
    throw new Error('Pilih DEBIT asal: utang untuk penyelesaian tunjangan, atau Tunjangan untuk refund aktual.');

  // For new cash repayments, require a specific debt reference, not only a free-text label.
  if (employeeId && type==='KREDIT' && ['KASBON','MINES'].includes(kind) && relatedId == null)
    throw new Error('Pilih tagihan Kasbon/Mines yang dilunasi untuk KREDIT pegawai.');
  return { date, description, category, type, amount, employeeId, payrollKind:allowanceOffset?'TUNJANGAN':payrollKind, relatedId, source, allowanceOffset };
}

// ---- Utilities (pengeluaran/pemasukan harian) ----
// employee_id links real DEBIT/KREDIT entries to payroll by classification.
// A PAID payroll records settlement internally; Utilities cash is never auto-credited.
router.get('/utilities/categories', requirePermission('utilities.view'), (req, res) => {
  const rows = db.prepare(`SELECT DISTINCT category FROM utilities
    WHERE category IS NOT NULL AND TRIM(category) <> '' ORDER BY category`).all();
  res.json(rows.map(row => row.category));
});
router.get('/utilities/employee/:id/debits', requirePermission('utilities.view'), (req,res)=>{
  try { res.json(listDebitBalances(db,req.params.id,req.query.date||new Date(Date.now()+7*3600000).toISOString().slice(0,10))); }
  catch(e) { res.status(400).json({error:e.message}); }
});
router.get('/utilities/employee/:id/allowance', requirePermission('utilities.manage'), (req,res)=>{
  try {const a=allowanceAvailability(db,req.params.id,req.query.date);res.json({weeks:a.weeks,remaining:a.remaining});}
  catch(e){res.status(400).json({error:e.message});}
});
router.get('/utilities', requirePermission('utilities.view'), (req, res) => {
  try {
    const { sql, params } = buildUtilitiesQuery(req.query);
    res.json(db.prepare(sql).all(...params));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
router.post('/utilities', requirePermission('utilities.manage'), (req, res) => {
  try {
    const execute = db.transaction(() => {
      // Serialize employee allowance writes, then lock and validate the source.
      const employeeId=Number(req.body.employee_id||0);
      if(employeeId) db.prepare('SELECT id FROM employees WHERE id = ? FOR UPDATE').get(employeeId);
      const u = normalizeUtilityInput(req.body);
      assertUtilityEditableForPayroll(u.employeeId, u.date);
      const settlement=u.allowanceOffset?validateAllowancePayment(db,u,u.source,req.body):null;
      if(u.source && !settlement && u.amount>sourceAvailable(db,u.source,u.date).remaining+0.001) throw new Error('KREDIT melebihi sisa DEBIT yang dapat dipastikan.');
      if(!settlement && Number(req.body.allowance_cash_amount||0)!==0) throw new Error('Transfer sisa hanya untuk KREDIT Tunjangan terkait tagihan.');
      if(settlement?.week) u.description=(`Minggu ${settlement.week.number} [${settlement.week.from}/${settlement.week.to}] - ${u.description}`).slice(0,500);
      const info = db.prepare(`INSERT INTO utilities (date, description, category, type, amount, employee_id, created_by, payroll_kind, related_utility_id)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(u.date, u.description, u.category, u.type, u.amount,
          u.employeeId, req.session.userId, u.payrollKind, u.relatedId);
      checkUtilityAdvance(info.lastInsertRowid, { ...req.body, date:u.date, type:u.type, amount:u.amount, description:u.description }, req.session.userId);
      let cashUtilityId=null;
      if(settlement?.cash>0){
        const cash= db.prepare(`INSERT INTO utilities (date,description,category,type,amount,employee_id,created_by,payroll_kind)
          VALUES (?,?,'Tunjangan','DEBIT',?,?,?,'TUNJANGAN')`).run(u.date,`UM & Transport Minggu ${settlement.week.number} [${settlement.week.from}/${settlement.week.to}] - sisa transfer untuk penyelesaian #${info.lastInsertRowid}`,settlement.cash,u.employeeId,req.session.userId);
        cashUtilityId=cash.lastInsertRowid;
        logAudit({actorId:req.session.userId,action:'CREATE',module:'utilities',recordId:cashUtilityId,newValue:{amount:settlement.cash,allowanceCreditId:info.lastInsertRowid}});
      }
      if (u.employeeId) refreshUnpaidPayrollForAttendance(u.employeeId, u.date);
      logAudit({ actorId:req.session.userId, action:'CREATE', module:'utilities', recordId:info.lastInsertRowid, newValue:u });
      return {...db.prepare('SELECT * FROM utilities WHERE id = ?').get(info.lastInsertRowid), allowanceOffset:u.allowanceOffset, cashUtilityId};
    });
    res.json(execute());
  } catch(e) { res.status(400).json({error:e.message}); }
});
router.put('/utilities/:id', requirePermission('utilities.manage'), (req, res) => {
  try {
    const update = db.transaction(() => {
      const before = db.prepare('SELECT * FROM utilities WHERE id = ? FOR UPDATE').get(req.params.id);
      if (!before) throw new Error('Data Utilities tidak ditemukan.');
      if (before.restock_event_id) throw new Error('Entry otomatis Restock/Owner tidak dapat diedit langsung; lakukan koreksi melalui audit.');
      if (before.payroll_id) throw new Error('KREDIT otomatis Payroll tidak dapat diedit. Batalkan Payroll terkait dahulu.');
      const reason = String(req.body.reason || '').trim();
      if (reason.length < 5 || reason.length > 500) throw new Error('Alasan edit Utilities wajib diisi (5–500 karakter).');
      assertAllowanceEntryEditable(before);
      const normalized = normalizeUtilityInput(req.body);
      if(normalized.allowanceOffset) throw new Error('Gunakan pencatatan penyelesaian Tunjangan baru atau audit untuk reklasifikasi transaksi lama.');
      if(normalized.source){
        const balance=sourceAvailable(db,normalized.source,normalized.date);
        const currentCredit=before.type==='KREDIT'&&String(before.related_utility_id)===String(normalized.source.id)?Number(before.amount||0):0;
        if(normalized.amount>balance.remaining+currentCredit+0.001)throw new Error('KREDIT melebihi sisa DEBIT yang dapat dipastikan.');
      }
      assertUtilityEditableForPayroll(before.employee_id, before.date);
      assertUtilityEditableForPayroll(normalized.employeeId, normalized.date);
      db.prepare(`UPDATE utilities SET date=?, description=?, category=?, type=?, amount=?, employee_id=?, payroll_kind=?, related_utility_id=? WHERE id=?`)
        .run(normalized.date, normalized.description, normalized.category, normalized.type,
          normalized.amount, normalized.employeeId, normalized.payrollKind, normalized.relatedId, before.id);
      checkUtilityAdvance(before.id, { funding_source:before.funding_source, funding_owner_id:before.funding_owner_id, ...req.body, date:normalized.date, type:normalized.type, amount:normalized.amount, description:normalized.description }, req.session.userId, before);
      const after = db.prepare('SELECT * FROM utilities WHERE id = ?').get(before.id);
      db.prepare(`INSERT INTO utilities_edit_history (utility_id, actor_id, reason, old_value, new_value)
        VALUES (?, ?, ?, ?::jsonb, ?::jsonb)`)
        .run(before.id, req.session.userId, reason, JSON.stringify(before), JSON.stringify(after));
      if (before.employee_id) refreshUnpaidPayrollForAttendance(before.employee_id, before.date);
      if (after.employee_id && (String(before.employee_id) !== String(after.employee_id) || before.date !== after.date)) {
        refreshUnpaidPayrollForAttendance(after.employee_id, after.date);
      }
      logAudit({ actorId: req.session.userId, action: 'UPDATE', module: 'utilities', recordId: before.id,
        oldValue: before, newValue: { ...after, editReason: reason } });
      return after;
    });
    res.json(update());
  } catch (e) { res.status(400).json({error:e.message}); }
});
router.delete('/utilities/:id', requirePermission('utilities.manage'), (req, res) => {
  try {
    const run = db.transaction(() => {
      const old = db.prepare('SELECT * FROM utilities WHERE id = ? FOR UPDATE').get(req.params.id);
      if (!old) throw new Error('Data Utilities tidak ditemukan.');
      if (old.restock_event_id) throw new Error('Entry otomatis Restock/Owner tidak dapat dihapus langsung; lakukan koreksi melalui audit.');
      if (old.payroll_id) throw new Error('KREDIT otomatis Payroll tidak boleh dihapus manual. Batalkan Payroll terkait.');
      assertAllowanceEntryEditable(old);
      assertUtilityEditableForPayroll(old.employee_id, old.date);
      deleteUtilityAdvance(old.id);
      db.prepare('DELETE FROM utilities WHERE id = ?').run(req.params.id);
      if (old.employee_id) refreshUnpaidPayrollForAttendance(old.employee_id, old.date);
      logAudit({actorId:req.session.userId,action:'DELETE',module:'utilities',recordId:old.id,oldValue:old});
      return {ok:true};
    });
    res.json(run());
  } catch(e) { res.status(400).json({error:e.message}); }
});
router.get('/utilities/bulk/template.xlsx', requirePermission('utilities.manage'), async (req, res) => {
  try {
    await sendTemplateXlsx(res, 'template_bulk_utilities.xlsx', 'Utilities', [
      { header: 'date', key: 'date', width: 14 }, { header: 'description', key: 'description', width: 30 },
      { header: 'category', key: 'category', width: 20 }, { header: 'type', key: 'type', width: 12 },
      { header: 'amount', key: 'amount', width: 16 }, { header: 'employee_name', key: 'employee_name', width: 24 },
      { header: 'payroll_kind', key: 'payroll_kind', width: 20 },
      { header: 'related_utility_id', key: 'related_utility_id', width: 20 }
    ]);
  } catch (e) { res.status(500).json({ error: 'Gagal membuat template: ' + e.message }); }
});

// Bulk upload utilities via Excel: date,description,category,type,amount,employee_name,payroll_kind
router.post('/utilities/bulk', requirePermission('utilities.manage'), async (req, res) => {
  const { csv, xlsxBase64 } = req.body;
  if (!csv && !xlsxBase64) return res.status(400).json({ error: 'File Excel kosong.' });
  let rows;
  try { rows = xlsxBase64 ? await readExcelRows(xlsxBase64) : parseCsv(csv).rows; }
  catch (e) { return res.status(400).json({ error: 'File Excel tidak valid: ' + e.message }); }
  const created = [];
  const errors = [];
  const insert = db.prepare(`INSERT INTO utilities (date, description, category, type, amount, employee_id, created_by, payroll_kind, related_utility_id) VALUES (?,?,?,?,?,?,?,?,?)`);
  const getEmpByName = db.prepare('SELECT id FROM employees WHERE LOWER(name) = LOWER(?)');
  rows.forEach((r, idx) => {
    try {
      const date = r.date, description = r.description, category = r.category || null;
      const type = (r.type || '').toUpperCase();
      const amount = Number(r.amount);
      if (!date || !description || !['DEBIT', 'KREDIT'].includes(type) || !Number.isFinite(amount) || amount <= 0) {
        throw new Error('Data tidak lengkap/valid (date, description, type DEBIT/KREDIT, amount > 0).');
      }
      let employeeId = null;
      if (r.employee_name) {
        const emp = getEmpByName.get(r.employee_name);
        if (!emp) throw new Error(`Karyawan "${r.employee_name}" tidak ditemukan.`);
        employeeId = emp.id;
      }
      const info=db.transaction(()=>{
        if(employeeId) db.prepare('SELECT id FROM employees WHERE id = ? FOR UPDATE').get(employeeId);
        const normalized = normalizeUtilityInput({date,description,category,type,amount,employee_id:employeeId,payroll_kind:r.payroll_kind,related_utility_id:r.related_utility_id});
        assertUtilityEditableForPayroll(employeeId,date);
        if(normalized.allowanceOffset) validateAllowancePayment(db,normalized,normalized.source,{});
        else if(normalized.source && amount>sourceAvailable(db,normalized.source,date).remaining+0.001) throw new Error('KREDIT melebihi sisa DEBIT yang dapat dipastikan.');
        const info=insert.run(date,description,category,type,amount,employeeId,req.session.userId,normalized.payrollKind,normalized.relatedId);
        if(employeeId) refreshUnpaidPayrollForAttendance(employeeId,date);
        return info;
      })();
      created.push(info.lastInsertRowid);
    } catch (e) {
      errors.push({ row: idx + 2, error: e.message });
    }
  });
  logAudit({ actorId: req.session.userId, action: 'CREATE', module: 'utilities_bulk', newValue: { createdCount: created.length, errorsCount: errors.length } });
  res.json({ createdCount: created.length, errors });
});

// One-time September 2026 historical PAYROLL PAID. Requires attendance inject first.
router.post('/payroll/historical/iki-september-2026', requirePermission('payroll.manage'), requirePermission('payroll.approve'), (req,res)=>{
  if(req.branch?.schema_name!=='public')return res.status(403).json({error:'Khusus histori Cabang Utama.'});
  try {res.json(require('../services/historical-payroll').importSeptemberIki(req.session.userId,req.body?.confirmation));}
  catch(e){res.status(400).json({error:e.message});}
});
// ---- Payroll ----
router.post('/payroll/compute', requirePermission('payroll.manage'), (req, res) => {
  const { employeeId, userIdForSales, periodStart, periodEnd } = req.body;
  try {
    const result = computePayrollForEmployee({ employeeId, userIdForSales, periodStart, periodEnd });
    res.json(result);
  } catch (e) { res.status(400).json({ error: e.message }); }
});
router.post('/payroll/save', requirePermission('payroll.manage'), (req, res) => {
  try { res.json(savePayroll(req.body, req.session.userId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.post('/payroll/:id/approve', requirePermission('payroll.approve'), (req, res) => {
  try { res.json(approvePayroll({ payrollId: req.params.id, actorId: req.session.userId })); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.post('/payroll/:id/mark-paid', requirePermission('payroll.approve'), (req, res) => {
  try { res.json(markPaid({ payrollId: req.params.id, actorId: req.session.userId, transferConfirmed: req.body?.transferConfirmed === true, transferAmount: req.body?.transferAmount })); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.get('/payroll', requirePermission('payroll.view'), (req, res) => {
  res.json(db.prepare(`SELECT p.*, e.name as employee_name FROM payroll p JOIN employees e ON e.id = p.employee_id ORDER BY p.id DESC`).all());
});

router.post('/payroll/:id/cancel', requirePermission('payroll.manage'), (req, res) => {
  try {
    res.json(cancelPayroll({payrollId:req.params.id,actorId:req.session.userId,
      reason:req.body.reason,transferStatus:req.body.transferStatus}));
  } catch(e) { res.status(400).json({error:e.message}); }
});
router.get('/payroll/cancellations', requirePermission('payroll.view'), (req, res) => {
  try {
    res.json(db.prepare(`SELECT c.payroll_id, c.previous_status, c.prior_net_pay, c.prior_transfer_amount,
      c.transfer_status, c.reason, c.cancelled_at, p.employee_id, p.period_start, p.period_end
      FROM payroll_cancellations c JOIN payroll p ON p.id=c.payroll_id
      ORDER BY c.cancelled_at DESC`).all());
  } catch(e) { res.status(500).json({error:'Gagal memuat riwayat pembatalan payroll.'}); }
});
// Backwards-compatible 'Hapus' endpoint: archive/cancel the payroll, never hard-delete.
// The same mandatory reason and bank-transfer safeguards apply as POST /cancel.
router.delete('/payroll/:id', requirePermission('payroll.manage'), (req, res) => {
  try {
    res.json(cancelPayroll({ payrollId: req.params.id, actorId: req.session.userId,
      reason: req.body?.reason, transferStatus: req.body?.transferStatus }));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Staff: own approved/paid payslips, including prior years; archives are retained.
router.get('/payroll/mine', requirePermission('payroll.view_own'), (req, res) => {
  if (!req.session.employeeId) return res.json([]);
  res.json(db.prepare(`SELECT * FROM payroll WHERE employee_id = ? AND status IN ('APPROVED','PAID') ORDER BY period_start DESC`)
    .all(req.session.employeeId));
});

// Payslip for APPROVED/PAID employees; paid snapshots never re-read mutable details.
router.get('/payroll/:id/payslip', requireAuth, async (req, res) => {
  try {
    const payroll = db.prepare('SELECT * FROM payroll WHERE id = ?').get(req.params.id);
    if (!payroll) return res.status(404).json({ error: 'Payroll tidak ditemukan.' });
    const perms = db.prepare(`SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=?`)
      .all(req.session.roleId).map(r => r.code);
    const isAdmin = perms.includes('payroll.view');
    const isOwnApproved = perms.includes('payroll.view_own') && String(payroll.employee_id) === String(req.session.employeeId)
      && ['APPROVED','PAID'].includes(payroll.status);
    if (!isAdmin && !isOwnApproved) return res.status(403).json({ error:'Tidak memiliki akses ke payslip ini.' });
    console.info('[payslip-render]', { payrollId: req.params.id, renderer: PAYSLIP_RENDERER_VERSION, logoSource: 'embedded-buffer' });
    await streamPayslipPdf(res, {...payslipDataForPayroll(payroll), employeeId: payroll.employee_id}, {inline: req.query?.view === 'inline'});
  } catch (err) {
    const cause = err && err.code === '42P01' ? 'PAYSLIP_SCHEMA_MISSING' : 'PAYSLIP_RENDER_FAILED';
    // Keep sensitive payroll amounts, connection strings and other SQL data out of the log.
    console.error('[payslip]', { renderer: PAYSLIP_RENDERER_VERSION, payrollId: req.params.id, code: err.code || null, message: err.message });
    if (!res.headersSent) {
      const message = cause === 'PAYSLIP_SCHEMA_MISSING'
        ? 'Struktur tabel payslip belum lengkap di Supabase. Periksa migrasi payslip terbaru.'
        : 'Gagal membuat PDF payslip. Admin dapat memeriksa Vercel Runtime Logs untuk detailnya.';
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Payslip-Renderer', PAYSLIP_RENDERER_VERSION);
      res.status(cause === 'PAYSLIP_SCHEMA_MISSING' ? 503 : 500).json({ error: message, code: cause });
    }
  }
});

// Admin-only export, based on exactly the same immutable PAID snapshot as PDF.
router.get('/payroll/:id/export.xlsx', requirePermission('payroll.view'), async (req,res)=>{
  try{
    const payroll=db.prepare('SELECT * FROM payroll WHERE id = ?').get(req.params.id);
    if(!payroll)return res.status(404).json({error:'Payroll tidak ditemukan.'});
    const data=payslipDataForPayroll(payroll);
    res.setHeader('Cache-Control','private, no-store');
    await sendMultiSheetXlsx(res,`PAYSLIP_${String(data.employeeName||'pegawai').replace(/[^a-z0-9_-]/gi,'_')}_${data.periodStart}_${data.periodEnd}.xlsx`,payslipWorkbook(data));
  }catch(e){if(!res.headersSent)res.status(400).json({error:'Gagal membuat Excel payroll: '+e.message});}
});

// ---- Settings ----
const RECIPE_CONSUMPTION_SETTINGS = {
  SAUCE_MENTAI_GRAMS_PER_PORTION: { label: 'Saus Mentai — per pcs dimsum', unit: 'g', item: 'Saus Mentai', menus: ['Dimsum Mentai Original'], factor: 0.001, menuMultipliers: { 'Dimsum Mix Mentai Garlic 4pcs': 2, 'Dimsum Mix Mentai Garlic 6pcs': 3 } },
  SAUCE_GARLIC_GRAMS_PER_PORTION: { label: 'Saus Garlic — per pcs dimsum', unit: 'g', item: 'Saus Garlic', menus: ['Dimsum Garlic Original'], factor: 0.001, menuMultipliers: { 'Dimsum Mix Mentai Garlic 4pcs': 2, 'Dimsum Mix Mentai Garlic 6pcs': 3 } },
};
router.get('/settings', requirePermission('settings.manage'), (req, res) => {
  // Never ship QRIS login secrets back to the browser. Recipe config is explicitly labeled with user-facing units.
  const receiptDefaults=require('../services/branches').receiptDefaults;
  const rows=getAllSettings();for(const [key,value] of Object.entries({...receiptDefaults,QRIS_SETTLEMENT_LABEL:''}))if(!rows.some(r=>r.key===key))rows.push({key,value,description:'Pengaturan cabang'});
  const settings = rows.filter(r => !['SAUCE_ML_PER_PORTION_MENTAI','SAUCE_ML_PER_PORTION_PEDAS', 'CHILI_OIL_GRAMS_PER_4PCS','CHILI_OIL_GRAMS_PER_6PCS','SAUCE_PEDAS_GRAMS_PER_4PCS','SAUCE_PEDAS_GRAMS_PER_6PCS'].includes(r.key));
  const byKey = new Map(settings.map(r => [r.key, r]));
  const recipeSettings = Object.entries(RECIPE_CONSUMPTION_SETTINGS).map(([key, meta]) => ({
    key, value: byKey.get(key)?.value ?? (key.includes('6PCS') ? '15' : key.includes('MENTAI') || key.includes('GARLIC') ? '30' : '15'),
    description: `${meta.label} (${meta.unit})`, label: meta.label, unit: meta.unit, category: 'recipe-consumption'
  }));
  const safeSettings = settings.map(r => (r.key==='QRIS_INTERACTIVE_PASSWORD'||r.key==='QRIS_INTERACTIVE_APP_PIN') && r.value
    ? { ...r, value: '', configured: true } : r);
  res.json([...recipeSettings, ...safeSettings]);
});
router.put('/settings/:key', requirePermission('settings.manage'), (req, res) => {
  const key = req.params.key;
  const known=db.prepare('SELECT key FROM settings WHERE key=?').get(key);
  const {receiptDefaults,safeKeys,validatePatch}=require('../services/branches');
  if(!known&&!RECIPE_CONSUMPTION_SETTINGS[key]&&!safeKeys.has(key)&&!['QRIS_INTERACTIVE_APP_EMAIL','QRIS_INTERACTIVE_APP_PIN','QRIS_INTERACTIVE_APP_MID','QRIS_SETTLEMENT_LABEL'].includes(key))return res.status(400).json({error:'Setting belum terdaftar.'});
  if(/^QRIS_INTERACTIVE_.*(?:PATH|URL)$/.test(key))return res.status(403).json({error:'Endpoint provider tidak dapat diubah di staging.'});
  const rawValue = String(req.body.value ?? '').trim();
  if (!rawValue || !Number.isFinite(Number(rawValue)) || Number(rawValue) <= 0) {
    if (RECIPE_CONSUMPTION_SETTINGS[key]) return res.status(400).json({ error: 'Takaran harus berupa angka lebih besar dari 0.' });
  }
  if(safeKeys.has(key)){try{validatePatch({[key]:rawValue},Object.fromEntries(getAllSettings().map(r=>[r.key,r.value])));}catch(e){return res.status(400).json({error:e.message});}}
  if(key.startsWith('QRIS_')&&db.prepare("SELECT id FROM transactions WHERE payment_method='QRIS' AND payment_status='PENDING' LIMIT 1").get())return res.status(409).json({error:'Selesaikan QRIS pending sebelum mengubah konfigurasi.'});
  // Geofence config must be explicit and safe. Never silently start monitoring at a placeholder tenant coordinate.
  if (key === 'LOCATION_MONITOR_ENABLED') {
    if (!['0','1'].includes(rawValue)) return res.status(400).json({error:'Monitoring harus 0 atau 1.'});
    if (rawValue === '1') {
      const lat=Number(getSetting('ATTENDANCE_LAT')),lng=Number(getSetting('ATTENDANCE_LNG'));
      if (!Number.isFinite(lat)||!Number.isFinite(lng)||lat < -90||lat > 90||lng < -180||lng > 180 ||
          (lat === -6.2 && Math.abs(lng-106.816666)<0.000001))
        return res.status(400).json({error:'Atur koordinat GPS tenant yang benar dahulu; koordinat awal bawaan tidak boleh dipakai.'});
    }
  }
  if (key === 'ATTENDANCE_RADIUS_METERS' &&
      (!Number.isSafeInteger(Number(rawValue)) || Number(rawValue) <= 0 ||
       Number(rawValue) >= Number(getSetting('LOCATION_MONITOR_RADIUS_METERS') || 1000)))
    return res.status(400).json({error:'Radius absensi harus bilangan bulat positif dan lebih kecil dari radius notifikasi keluar.'});
  if (key === 'LOCATION_MONITOR_RADIUS_METERS' &&
      (!Number.isSafeInteger(Number(rawValue)) || Number(rawValue)<30 || Number(rawValue)>2000 ||
       Number(rawValue) <= Number(getSetting('ATTENDANCE_RADIUS_METERS') || 100)))
    return res.status(400).json({error:'Radius notifikasi keluar harus 30–2000 meter dan lebih besar dari radius absensi.'});
  if (key === 'LOCATION_MONITOR_RETENTION_DAYS' &&
      (!Number.isInteger(Number(rawValue)) || Number(rawValue)<7 || Number(rawValue)>365))
    return res.status(400).json({error:'Retensi histori harus 7–365 hari.'});
  if (['ATTENDANCE_LAT','ATTENDANCE_LNG'].includes(key) &&
      (!rawValue || !Number.isFinite(Number(rawValue)) || Number(rawValue)<(key==='ATTENDANCE_LAT'?-90:-180) || Number(rawValue)>(key==='ATTENDANCE_LAT'?90:180)))
    return res.status(400).json({error:'Koordinat tenant tidak valid.'});
  // Blank submit on the (masked) private key field must not wipe the stored key.
  if (['QRIS_INTERACTIVE_PASSWORD','QRIS_INTERACTIVE_APP_PIN'].includes(key) && !rawValue) {
    return res.status(400).json({ error: 'Field rahasia kosong — nilai tersimpan tidak dihapus. Masukkan nilai baru untuk menggantinya.' });
  }
  if (RECIPE_CONSUMPTION_SETTINGS[key]) {
    const meta = RECIPE_CONSUMPTION_SETTINGS[key];
    const displayQty = Number(rawValue);
    const storedQty = displayQty * meta.factor;
    const menuPlaceholders = meta.menus.map(() => '?').join(',');
    // Settings is the source of truth: update active recipe BOM rows too, so sales deduction uses the saved value.
    db.prepare(`UPDATE recipe_items SET quantity = ? WHERE inventory_item_id = (SELECT id FROM inventory_items WHERE name = ?) AND recipe_id IN (
      SELECT r.id FROM recipes r JOIN menu m ON m.id = r.menu_id WHERE r.active = 1 AND m.name IN (${menuPlaceholders})
    )`).run(storedQty, meta.item, ...meta.menus);
    for (const [menuName, multiplier] of Object.entries(meta.menuMultipliers || {})) {
      db.prepare(`UPDATE recipe_items SET quantity = ? WHERE inventory_item_id = (SELECT id FROM inventory_items WHERE name = ?) AND recipe_id IN (
        SELECT r.id FROM recipes r JOIN menu m ON m.id = r.menu_id WHERE r.active = 1 AND m.name = ?
      )`).run(storedQty * multiplier, meta.item, menuName);
    }
  }
  setSetting(key, rawValue);
  if(key.startsWith('QRIS_'))db.prepare("DELETE FROM qris_provider_sessions").run();
  logAudit({ actorId: req.session.userId, action: 'UPDATE', module: 'settings', recordId: key, newValue: ['QRIS_INTERACTIVE_PASSWORD','QRIS_INTERACTIVE_APP_PIN'].includes(key) ? '[redacted]' : rawValue });
  res.json({ ok: true });
});

// ---- Audit log: lightweight pages; details loaded only when requested. ----
// No old/new JSON in the list: 500 full payroll snapshots can exceed Vercel limits.
router.get('/audit-log', requirePermission('audit.view'), (req, res) => {
  const module = typeof req.query.module === 'string' ? req.query.module.trim() : '';
  const before = typeof req.query.before === 'string' ? req.query.before.trim() : '';
  if (module && !/^[a-z_]{1,40}$/.test(module)) return res.status(400).json({ error: 'Filter aktivitas tidak valid.' });
  if (before && !/^[1-9]\d{0,17}$/.test(before)) return res.status(400).json({ error: 'Halaman audit tidak valid.' });
  const limit = 25;
  const moduleGroups = {
    transactions: ['transactions', 'transactions_bulk', 'qris_generate', 'qris_paid',
      'qris_paid_after_cancel', 'qris_expired_unpaid', 'qris_amount_mismatch', 'qris_reconcile_error'],
    attendance: ['attendance', 'attendance_manual'],
    payroll: ['payroll', 'historical_payroll'],
    utilities: ['utilities', 'utilities_bulk'],
    inventory: ['inventory', 'inventory_bulk', 'inventory_adjustment', 'restock'],
    settings: ['settings'],
    users: ['users', 'roles'],
  };
  const filters = [];
  const params = [];
  if (module) {
    const matched = moduleGroups[module];
    if (!matched) return res.status(400).json({ error: 'Pilihan jenis aktivitas tidak dikenal.' });
    filters.push(`a.module IN (${matched.map(() => '?').join(',')})`);
    params.push(...matched);
  }
  if (before) { filters.push('a.id < ?'); params.push(before); }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT a.id, a.timestamp, a.actor_id, a.action, a.module, a.record_id,
      u.username AS actor_username, r.name AS actor_role, e.name AS actor_employee_name
    FROM audit_log a
    LEFT JOIN users u ON u.id = a.actor_id
    LEFT JOIN roles r ON r.id = u.role_id
    LEFT JOIN employees e ON e.id = u.employee_id
    ${where}
    ORDER BY a.id DESC LIMIT ?`).all(...params, limit + 1);
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  res.json({ items, hasMore, nextCursor: hasMore ? String(items[items.length - 1].id) : null });
});

router.get('/audit-log/:id', requirePermission('audit.view'), (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[1-9]\d{0,17}$/.test(id)) return res.status(400).json({ error: 'Nomor aktivitas tidak valid.' });
  const audit = db.prepare(`SELECT id, timestamp, action, module, record_id, old_value, new_value
    FROM audit_log WHERE id = ?`).get(id);
  if (!audit) return res.status(404).json({ error: 'Aktivitas tidak ditemukan.' });
  const detail = buildDetailRows(audit);
  res.json({ id: audit.id, ...detail });
});

// ---- Dashboard KPIs (supports optional ?from=&to= date range filter) ----
router.get('/dashboard', requirePermission('dashboard.view'), (req, res) => {
  const today = dayjs().format('YYYY-MM-DD');
  let { from, to } = req.query;
  if (!from || !to) { from = today; to = today; }

  const sumSales = (method) => {
    let sql = `SELECT COALESCE(SUM(grand_total),0) as total, COUNT(*) as cnt FROM transactions WHERE payment_status = 'PAID' AND date BETWEEN ? AND ?`;
    const params = [from, to];
    if (method) { sql += ' AND payment_method = ?'; params.push(method); }
    return db.prepare(sql).get(...params);
  };

  const salesRange = sumSales(null);
  const cashRange = Number(sumSales('CASH').total);
  const qrisRange = Number(sumSales('QRIS').total);

  // Count SOLD Dimsum pieces from paid transaction items, including SQL/BULK
  // imports (which intentionally do not create stock movements).
  // [[VARIANTS]] stores quantities PER BOX, so itemMaterialCounts multiplies by
  // transaction_items.quantity; [[SINGLE_UNIT]] is already a total per line.
  // Reuse the same interpretation as material reconciliation rather than a
  // separate dashboard-only parser, which historically counted 24 instead of
  // 50 pieces for 10 boxes imported on 23 Oct 2026.
  const soldItems = db.prepare(`SELECT ti.quantity, ti.notes, m.name, m.category, m.pcs_per_unit
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN menu m ON m.id = ti.menu_id
    WHERE t.payment_status='PAID' AND t.date BETWEEN ? AND ?`).all(from, to);
  const totalPcs = soldItems.reduce((total, item) =>
    total + itemMaterialCounts(item).counts.dimsum, 0);

  // One source of truth for Utilities and the visible expense rows. Preserve
  // the existing accounting basis: DEBIT - KREDIT + reconciled payroll extra.
  const payrollCash = paidPayrollCashSummary(db, from, to);
  const { utilitiesNet, rows: expenseRows } = dashboardExpenseDetails(db, from, to, payrollCash);
  const totalUtilities = utilitiesNet + payrollCash.extraCash;
  const pendapatanBersih = (cashRange + qrisRange) - totalUtilities;

  const bestSellers = db.prepare(`SELECT m.name, SUM(ti.quantity) as qty FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id JOIN menu m ON m.id = ti.menu_id
    WHERE t.payment_status='PAID' AND t.date BETWEEN ? AND ? GROUP BY m.id ORDER BY qty DESC LIMIT 5`).all(from, to);

  const worstSellers = db.prepare(`SELECT m.name, COALESCE(SUM(ti.quantity),0) as qty FROM menu m
    LEFT JOIN transaction_items ti ON ti.menu_id = m.id
    LEFT JOIN transactions t ON t.id = ti.transaction_id AND t.payment_status='PAID' AND t.date BETWEEN ? AND ?
    WHERE m.active = 1 GROUP BY m.id ORDER BY qty ASC LIMIT 5`).all(from, to);

  const { lowStockItems, suggestedRestock } = require('../services/inventory');

  res.json({
    from, to,
    pendapatanBersih, totalUtilities, utilitiesNet, expenseRows, grossRevenue:cashRange + qrisRange, payrollCashExtra:payrollCash.extraCash,
    payrollCashCoveredByUtilities:payrollCash.coveredByUtilities, payrollCashUnreviewed:payrollCash.unreviewed,
    cashTotal: cashRange, qrisTotal: qrisRange, totalPcs,
    salesRange,
    // Backward-compatible fields for existing UI:
    salesToday: sumSales(null), salesWeek: sumSales(null), salesMonth: sumSales(null),
    cashToday: cashRange, qrisToday: qrisRange, totalPcsToday: totalPcs,
    bestSellers, worstSellers,
    lowStock: lowStockItems(),
    restockSuggestions: suggestedRestock(),
  });
});

// Audit read-only: each PAID payroll transfer, amount matched to actual Utilities,
// and the remaining cash expense recognized in Dashboard / profit reports.
router.get('/reports/payroll-cash-reconciliation', requirePermission('reports.view'), (req, res) => {
  const { from, to } = req.query;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || from > to) {
    return res.status(400).json({ error:'Rentang tanggal laporan tidak valid.' });
  }
  try { res.json(paidPayrollCashSummary(db, from, to)); }
  catch (e) { console.error('[reports/payroll-cash-reconciliation]', e); res.status(500).json({ error:'Gagal memuat rekonsiliasi payroll.' }); }
});

// ---- Reports ----
// Stock/physical count comparison is by employee and shift. It deliberately ignores
// payment-method/cashier filters: physical counts must be compared with the entire
// stock-bearing shift, not a filtered subset of revenue.
router.get('/reports/material-reconciliation', requirePermission('reports.view'), (req, res) => {
  const { from, to } = req.query;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || from > to) {
    return res.status(400).json({ error: 'Rentang tanggal laporan tidak valid.' });
  }
  try { res.json({ rows: attachInventoryBalances(db, getShiftMaterialReconciliation(db, from, to)), basis: 'POS/Manual: stock movement PAID atau fallback item transaksi PAID jika movement tidak ada; Bulk: pcs transaksi PAID; semua read-only; transaksi ambigu dan varian tanpa data ditandai' }); }
  catch (e) { console.error('[reports/material-reconciliation]', {stage:e.reconciliationStage || 'calculation', code:e.code, message:e.message, from, to}); res.status(500).json({ error: 'Gagal memuat rekonsiliasi bahan.', code:'MATERIAL_RECONCILIATION_FAILED' }); }
});

router.get('/reports/sales', requirePermission('reports.view'), (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Parameter from dan to wajib diisi.' });
  try {
    const scope = paidScope(from, to, req.query);
    const rows = db.prepare(`SELECT t.date, COUNT(*)::int AS transactions, COALESCE(SUM(t.grand_total),0) AS revenue
      FROM transactions t WHERE ${scope.sql} GROUP BY t.date ORDER BY t.date`).all(...scope.params);
    res.json(rows);
  } catch (e) { console.error('[reports/sales]', e); res.status(500).json({ error: 'Gagal memuat laporan penjualan.' }); }
});
router.get('/reports/products', requirePermission('reports.view'), (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Parameter from dan to wajib diisi.' });
  try {
    res.json(getMenuReportRows(db, from, to, req.query).map(r => ({
      menu_id: r.menu_id, name: r.name, qty: r.qty,
      menu_revenue: r.menu_revenue, addon_revenue: r.addon_revenue,
      adjustment: r.adjustment, revenue: r.revenue,
    })));
  } catch (e) { console.error('[reports/products]', e); res.status(500).json({ error: 'Gagal memuat laporan produk.' }); }
});

// Profit is based on PAID transaction grand_total (including add-ons and discounts).
// HPP uses the active recipe and *current* inventory unit_price. Add Ons
// use historical snapshots where available; old Bulk/SQL rows lacking snapshots
// use the current Master Add On formula scaled by sold menu pcs.
// Unresolvable Add Ons are explicitly flagged; reporting never changes stock.
router.get('/reports/profit', requirePermission('reports.view'), (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Parameter from dan to wajib diisi.' });
  try {
    const rows = getMenuReportRows(db, from, to, req.query);
    const summary = rows.reduce((a, r) => {
      a.qty += r.qty; a.revenue += r.revenue;
      a.menuRevenue += r.menu_revenue; a.addonRevenue += r.addon_revenue; a.adjustment += r.adjustment;
      a.menuHpp += r.menu_hpp; a.addonHpp += r.addon_hpp;
      a.hpp += r.total_hpp; a.grossProfit += r.gross_profit;
      a.unpricedAddonQty += r.unpriced_addon_qty;
      a.masterEstimateAddonQty += r.master_estimate_addon_qty;
      return a;
    }, { qty: 0, revenue: 0, menuRevenue: 0, addonRevenue: 0, adjustment: 0,
      menuHpp: 0, addonHpp: 0, hpp: 0, grossProfit: 0, unpricedAddonQty: 0, masterEstimateAddonQty: 0 });
    const utilities = db.prepare(`SELECT COALESCE(category, description, 'Lain-lain') AS category,
        SUM(${cashNetSql()}) AS net_amount
      FROM utilities WHERE date BETWEEN ? AND ? AND NOT ${nonCashSql()} GROUP BY COALESCE(category, description, 'Lain-lain') ORDER BY net_amount DESC`).all(from,to);
    const payrollCash = paidPayrollCashSummary(db, from, to);
    if (payrollCash.extraCash > 0) utilities.push({
      category:'Gaji dibayar melalui Payroll (belum di Utilities)', net_amount:payrollCash.extraCash,
    });
    summary.payrollCashExtra = payrollCash.extraCash;
    summary.payrollCashUnreviewed = payrollCash.unreviewed;
    summary.utilitiesNet = utilities.reduce((sum,row)=> sum + (row.category === 'Gaji dibayar melalui Payroll (belum di Utilities)' ? 0 : Number(row.net_amount||0)), 0);
    summary.totalPcsSold = getTotalPcsSold(from, to, req.query);
    summary.operatingExpenses = utilities.reduce((sum, row) => sum + Number(row.net_amount || 0), 0);
    summary.netProfit = summary.grossProfit - summary.operatingExpenses;
    summary.margin = summary.revenue ? summary.grossProfit / summary.revenue : 0;
    summary.netMargin = summary.revenue ? summary.netProfit / summary.revenue : 0;
    const monthlySummary = getMonthlyProfitSummary(from, to, req.query);
    res.json({ rows, summary, utilities, monthlySummary });
  } catch (e) {
    console.error('[reports/profit]', e);
    const code = /^[0-9A-Z]{5}$/.test(String(e.code || '')) ? String(e.code) : null;
    res.status(500).json({
      error: `Gagal menghitung HPP/profit${code ? ` (SQLSTATE ${code})` : ''}. Periksa Render Logs untuk detail penyebab database.`,
      code,
    });
  }
});

router.get('/reports/addons', requirePermission('reports.view'), (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Parameter from dan to wajib diisi.' });
  try { res.json(getAddonReportRows(db, from, to, req.query)); }
  catch (e) { console.error('[reports/addons]', e); res.status(500).json({ error: 'Gagal memuat laporan Add On.' }); }
});

router.get('/reports/transactions', requirePermission('reports.view'), (req, res) => {
  const { from, to, paymentMethod, paymentStatus, cashierId } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Parameter from dan to wajib diisi.' });
  try {
    let sql = `SELECT t.id, t.trx_no, t.date, t.time, u.username as cashier_name, t.grand_total, t.payment_status, t.payment_method, t.type,
        STRING_AGG(m.name || ' x' || ti.quantity::text, ', ' ORDER BY ti.id) as menu_summary
      FROM transactions t LEFT JOIN users u ON u.id=t.cashier_id
      LEFT JOIN transaction_items ti ON ti.transaction_id=t.id LEFT JOIN menu m ON m.id=ti.menu_id
      WHERE t.date BETWEEN ? AND ?`;
    const params = [from, to];
    if (paymentMethod) { sql += ' AND t.payment_method = ?'; params.push(paymentMethod); }
    sql += paymentStatusWhere('t.payment_status', paymentStatus, params);
    if (cashierId) { sql += ' AND t.cashier_id = ?'; params.push(cashierId); }
    sql += ' GROUP BY t.id, u.username ORDER BY t.date DESC, t.trx_no DESC, t.id DESC';
    const rows = normalizeTransactionStatuses(db.prepare(sql).all(...params));
    const totalRevenue = rows.filter(r => r.payment_status === 'PAID').reduce((sum, r) => sum + Number(r.grand_total || 0), 0);
    res.json({ rows, summary: { count: rows.length, totalRevenue } });
  } catch (e) { console.error('[reports/transactions]', e); res.status(500).json({ error: 'Gagal memuat detail transaksi.' }); }
});

router.get('/reports/export', requirePermission('reports.view'), async (req, res) => {
  const { from, to, paymentMethod, paymentStatus, cashierId } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Parameter from dan to wajib diisi.' });
  try {
    const scope = paidScope(from, to, req.query);
    const sales = db.prepare(`SELECT t.date, COUNT(*)::int AS transactions, COALESCE(SUM(t.grand_total),0) AS revenue
      FROM transactions t WHERE ${scope.sql} GROUP BY t.date ORDER BY t.date`).all(...scope.params);
    const profit = getMenuReportRows(db, from, to, req.query);
    const addonRows = getAddonReportRows(db, from, to, req.query);
    let reconciliationRows = [], reconciliationFailed = false;
    try { reconciliationRows = attachInventoryBalances(db, getShiftMaterialReconciliation(db, from, to)); }
    catch (e) {
      reconciliationFailed = true;
      console.error('[reports/export/material-reconciliation]', {stage:e.reconciliationStage || 'calculation',code:e.code,message:e.message,from,to});
    }
    const products = profit.map(r => ({ name:r.name, qty:r.qty, menu_revenue:r.menu_revenue,
      addon_revenue:r.addon_revenue, adjustment:r.adjustment, revenue:r.revenue }));
    const utilities = db.prepare(`SELECT date,description,category,type,amount,
        ${cashNetSql()} AS net_amount
      FROM utilities WHERE date BETWEEN ? AND ? AND NOT ${nonCashSql()} ORDER BY date,id`).all(from,to);
    utilities.push(...payrollCashReportRows(db, from, to));
    let trxSql = `SELECT t.trx_no,t.date,t.time,u.username AS cashier_name,
      STRING_AGG(m.name || ' x' || ti.quantity::text, ', ' ORDER BY ti.id) AS menu_summary,
      t.payment_method,t.payment_status,t.grand_total FROM transactions t
      LEFT JOIN users u ON u.id=t.cashier_id LEFT JOIN transaction_items ti ON ti.transaction_id=t.id
      LEFT JOIN menu m ON m.id=ti.menu_id WHERE t.date BETWEEN ? AND ?`;
    const trxParams = [from,to];
    if (paymentMethod) { trxSql += ' AND t.payment_method=?'; trxParams.push(paymentMethod); }
    trxSql += paymentStatusWhere('t.payment_status', paymentStatus, trxParams);
    if (cashierId) { trxSql += ' AND t.cashier_id=?'; trxParams.push(cashierId); }
    trxSql += ' GROUP BY t.id,u.username ORDER BY t.date DESC, t.trx_no DESC, t.id DESC';
    const trxGrid = normalizeTransactionStatuses(db.prepare(trxSql).all(...trxParams));
    const totalRevenue = trxGrid.filter(r => r.payment_status==='PAID').reduce((sum,r)=>sum+Number(r.grand_total||0),0);
    const summaryRevenue = sales.reduce((sum,r)=>sum+Number(r.revenue||0),0);
    const summaryHpp = profit.reduce((sum,r)=>sum+Number(r.total_hpp||0),0);
    const summaryGrossProfit = summaryRevenue - summaryHpp;
    const summaryAddonRevenue = profit.reduce((sum,r)=>sum+Number(r.addon_revenue||0),0);
    const summaryMenuRevenue = profit.reduce((sum,r)=>sum+Number(r.menu_revenue||0),0);
    const summaryAdjustments = profit.reduce((sum,r)=>sum+Number(r.adjustment||0),0);
    const unpricedAddonQty = profit.reduce((sum,r)=>sum+Number(r.unpriced_addon_qty||0),0);
    const estimatedMasterAddonQty = profit.reduce((sum,r)=>sum+Number(r.master_estimate_addon_qty||0),0);
    const summaryOpex = utilities.reduce((sum,r)=>sum+Number(r.net_amount||0),0);
    const summaryNetProfit = summaryGrossProfit - summaryOpex;
    const monthlySummary = getMonthlyProfitSummary(from, to, req.query).map(row => ({
      ...row, gross_margin: row.gross_margin, net_margin: row.net_margin,
    }));
    trxGrid.push({ trx_no:'',date:'',time:'',cashier_name:'',menu_summary:'TOTAL PENDAPATAN (PAID)',payment_method:'',payment_status:'',grand_total:totalRevenue });
    const reconciliationExcelRows = reconciliationRows.flatMap(shift =>
      ['dimsum','ekado','lumpia'].map(material => ({
        date: shift.date, employee_name: shift.employee_name,
        check_in: shift.check_in || '', check_out: shift.check_out || '',
        material: material.charAt(0).toUpperCase()+material.slice(1),
        opening: shift.categories[material].opening,
        system_sold: shift.categories[material].sold,
        sold_pos_manual: shift.usage_by_source?.[material]?.pos_manual ?? 0,
        sold_bulk: shift.usage_by_source?.[material]?.bulk ?? 0,
        system_remaining: shift.categories[material].system_remaining,
        physical_remaining: shift.categories[material].physical_remaining,
        total_stock: shift.categories[material].total_stock,
        estimated_reserve: shift.categories[material].estimated_reserve,
        inventory_as_of: shift.inventory_as_of ? new Date(shift.inventory_as_of).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'}) : '',
        difference: shift.categories[material].difference,
        status: shift.categories[material].status,
        check_in_note: shift.check_in_note || '', check_out_note: shift.check_out_note || '',
        warning: [
          shift.inventory_warning || '',
          shift.shared_attendance_count > 1 ? 'Ada beberapa absensi pada tanggal sama; jangan jumlahkan stok tanpa memastikan kepemilikan bahan.' : '',
          ...(shift.unattributed_manual || []).map(m => `Input Manual ${m.trx_no} (${m.material} ${m.qty} pcs) belum dapat dialokasikan ke shift karena ambigu.`),
          ...(shift.unattributed_bulk || []).map(m => `Bulk ${m.trx_no} (${m.material} ${m.qty} pcs) belum dapat dialokasikan karena beberapa shift.`),
          ...(shift.unresolved_bulk || []).map(trxNo => `Bulk ${trxNo} tidak memiliki varian/jenis bahan yang dapat diidentifikasi, periksa transaksi.`),
          ...(shift.unresolved_sales || []).map(trxNo => `${trxNo} tidak memiliki varian/jenis bahan yang dapat diidentifikasi, periksa transaksi.`),
          ...(shift.unattributed_sales || []).map(m => `${m.type} ${m.trx_no} (${m.material} ${m.qty} pcs) belum dapat dialokasikan ke shift karena ambigu.`),
        ].filter(Boolean).join(' | '),
      })));
    if (reconciliationFailed) reconciliationExcelRows.push({status:'GAGAL DIMUAT',warning:'Rekonsiliasi bahan tidak tersedia; laporan keuangan tetap dihitung. Periksa Runtime Logs dan generate ulang.'});
    await sendMultiSheetXlsx(res, `report-${from}_to_${to}.xlsx`, [
      { name: 'Ringkasan Bulanan', columns: [
        { header: 'Bulan', key: 'month', width: 14 }, { header: 'Total Penjualan', key: 'total_sales', width: 20 },
        { header: 'Total HPP', key: 'hpp', width: 18 }, { header: 'Profit Kotor', key: 'gross_profit', width: 18 },
        { header: 'Biaya Operasional', key: 'operating_expenses', width: 20 }, { header: 'Margin Kotor', key: 'gross_margin', width: 16 },
        { header: 'Profit Bersih', key: 'net_profit', width: 18 }, { header: 'Margin Bersih', key: 'net_margin', width: 16 },
      ], rows: monthlySummary },
      { name: 'Ringkasan', columns: [
        { header: 'Indikator', key: 'metric', width: 34 }, { header: 'Nilai', key: 'value', width: 22 }
      ], rows: [
        { metric: 'Periode Mulai', value: from }, { metric: 'Periode Akhir', value: to },
        { metric: 'Total Penjualan PAID', value: summaryRevenue },
        { metric: 'Revenue Menu Sebelum Diskon', value: summaryMenuRevenue },
        { metric: 'Revenue Add On Sebelum Diskon', value: summaryAddonRevenue },
        { metric: 'Diskon/Penyesuaian Bersih', value: summaryAdjustments },
        { metric: 'Jumlah Add On Tanpa Data HPP', value: unpricedAddonQty },
        { metric: 'Qty Add On HPP Berdasarkan Formula Master Saat Ini', value: estimatedMasterAddonQty },
        { metric: 'Total Pcs Terjual (Dimsum + Ekado + Lumpia)', value: getTotalPcsSold(from, to, req.query) },
        { metric: 'Total HPP Estimasi', value: summaryHpp },
        { metric: 'Profit Kotor Estimasi', value: summaryGrossProfit }, { metric: 'Biaya Operasional (net)', value: summaryOpex },
        { metric: 'Profit Bersih Estimasi', value: summaryNetProfit },
        { metric: 'Margin Kotor', value: summaryRevenue ? summaryGrossProfit/summaryRevenue : 0 },
        { metric: 'Margin Bersih', value: summaryRevenue ? summaryNetProfit/summaryRevenue : 0 },
      ] },
      { name: 'Sales per Hari', columns: [
        { header: 'Tanggal', key: 'date', width: 14 }, { header: 'Jumlah Transaksi', key: 'transactions', width: 18 }, { header: 'Revenue', key: 'revenue', width: 16 }
      ], rows: sales },
      { name: 'Per Produk', columns: [
        { header: 'Menu', key: 'name', width: 26 }, { header: 'Qty', key: 'qty', width: 10 },
        { header: 'Revenue Menu', key: 'menu_revenue', width: 18 }, { header: 'Revenue Add On', key: 'addon_revenue', width: 18 },
        { header: 'Diskon/Penyesuaian', key: 'adjustment', width: 20 },
        { header: 'Revenue Total', key: 'revenue', width: 18 }
      ], rows: products },
      { name: 'Per Add On', columns: [
        { header: 'Add On', key: 'name', width: 28 }, { header: 'Qty', key: 'qty', width: 10 },
        { header: 'Revenue Bruto', key: 'gross_revenue', width: 18 }, { header: 'HPP Estimasi', key: 'estimated_hpp', width: 18 },
        { header: 'Qty HPP Estimasi Master', key: 'master_estimate_qty', width: 25 },
        { header: 'Qty Tanpa HPP', key: 'unpriced_qty', width: 18 }
      ], rows: addonRows },
      { name: 'Profit & HPP', columns: [
        { header: 'Menu', key: 'name', width: 28 }, { header: 'Qty', key: 'qty', width: 10 },
        { header: 'Revenue Menu', key: 'menu_revenue', width: 18 }, { header: 'Revenue Add On', key: 'addon_revenue', width: 18 },
        { header: 'Diskon/Penyesuaian', key: 'adjustment', width: 20 },
        { header: 'Revenue Total', key: 'revenue', width: 18 },
        { header: 'HPP Menu/Satuan', key: 'unit_hpp', width: 18 }, { header: 'HPP Menu', key: 'menu_hpp', width: 16 },
        { header: 'HPP Add On', key: 'addon_hpp', width: 16 }, { header: 'Total HPP', key: 'total_hpp', width: 16 },
        { header: 'Profit Kotor', key: 'gross_profit', width: 16 },
        { header: 'Add On HPP Estimasi Master', key: 'master_estimate_addon_qty', width: 25 },
        { header: 'Add On Tanpa HPP', key: 'unpriced_addon_qty', width: 20 }
      ], rows: profit },
      { name: 'Biaya Operasional', columns: [
        { header: 'Tanggal', key: 'date', width: 14 }, { header: 'Deskripsi', key: 'description', width: 30 },
        { header: 'Kategori', key: 'category', width: 20 }, { header: 'Tipe', key: 'type', width: 12 },
        { header: 'Nominal', key: 'amount', width: 16 }, { header: 'Dampak Netto', key: 'net_amount', width: 16 }
      ], rows: utilities },
      { name: 'Rekonsiliasi Bahan', columns: [
        { header: 'Tanggal', key: 'date', width: 14 }, { header: 'Pegawai', key: 'employee_name', width: 22 },
        { header: 'Clock In', key: 'check_in', width: 12 }, { header: 'Clock Out', key: 'check_out', width: 12 },
        { header: 'Bahan', key: 'material', width: 13 },
        { header: 'Jumlah Awal Fisik', key: 'opening', width: 20 }, { header: 'Terpakai (POS + Manual + Bulk)', key: 'system_sold', width: 31 },
        { header: 'Dari POS / Manual', key: 'sold_pos_manual', width: 20 },
        { header: 'Dari Bulk', key: 'sold_bulk', width: 16 },
        { header: 'Sisa Menurut Sistem', key: 'system_remaining', width: 23 },
        { header: 'Sisa Fisik Clock Out', key: 'physical_remaining', width: 23 },
        { header: 'Total Stock', key: 'total_stock', width: 16 },
        { header: 'Estimasi Stok Cadangan', key: 'estimated_reserve', width: 24 },
        { header: 'Saldo Inventory per (WIB)', key: 'inventory_as_of', width: 24 },
        { header: 'Selisih Fisik - Sistem', key: 'difference', width: 23 },
        { header: 'Status', key: 'status', width: 23 },
        { header: 'Catatan Clock In', key: 'check_in_note', width: 32 },
        { header: 'Catatan Clock Out', key: 'check_out_note', width: 32 },
        { header: 'Perhatian', key: 'warning', width: 68 },
      ], rows: reconciliationExcelRows },
      { name: 'Detail Transaksi', columns: [
        { header: 'No Transaksi', key: 'trx_no', width: 20 }, { header: 'Tanggal', key: 'date', width: 14 }, { header: 'Waktu', key: 'time', width: 12 },
        { header: 'Kasir', key: 'cashier_name', width: 16 }, { header: 'Menu Dibeli', key: 'menu_summary', width: 40 },
        { header: 'Metode Bayar', key: 'payment_method', width: 14 }, { header: 'Status', key: 'payment_status', width: 12 }, { header: 'Total', key: 'grand_total', width: 14 }
      ], rows: trxGrid },
    ]);
  } catch (e) {
    console.error('[reports/export]', e);
    if (!res.headersSent) res.status(500).json({ error: 'Gagal membuat file Excel. Periksa log server untuk detail.' });
  }
});

module.exports = router;
