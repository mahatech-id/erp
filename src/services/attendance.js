const { db, getSetting } = require('../db');
const dayjs = require('dayjs');
const { logAudit } = require('./audit');
const { calculateOvertimeMinutes, minutesLateAtClockIn } = require('./attendance-time');
const { computePayrollForEmployee } = require('./payroll');
const { validateMaterialCounts } = require('./stock-reconciliation');

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function assertWithinRadius(lat, lng) {
  const valid = lat !== null && lat !== undefined && lng !== null && lng !== undefined &&
    lat !== '' && lng !== '' && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
    Number(lat) >= -90 && Number(lat) <= 90 && Number(lng) >= -180 && Number(lng) <= 180;
  if (!valid) {
    const err = new Error('Pastikan Location/GPS aktif lalu coba kembali.');
    err.code = 'GPS_UNAVAILABLE';
    throw err;
  }
  const radius = Number(getSetting('ATTENDANCE_RADIUS_METERS'));
  const latitudeConfig = getSetting('ATTENDANCE_LAT');
  const longitudeConfig = getSetting('ATTENDANCE_LNG');
  const storeLat = Number(latitudeConfig);
  const storeLng = Number(longitudeConfig);
  if (latitudeConfig == null || longitudeConfig == null || String(latitudeConfig).trim()==='' || String(longitudeConfig).trim()==='' || !Number.isFinite(storeLat)||!Number.isFinite(storeLng)||!Number.isFinite(radius)||radius<=0||(storeLat===-6.2&&Math.abs(storeLng-106.816666)<0.000001)) throw Object.assign(new Error('GPS cabang belum dikonfigurasi.'),{code:'GPS_UNAVAILABLE'});
  const dist = haversineMeters(lat, lng, storeLat, storeLng);
  if (dist > radius) {
    const err = new Error('Anda berada di luar area absensi.');
    err.code = 'OUT_OF_RANGE';
    throw err;
  }
}

/** Refresh any saved payroll that is not PAID after a shift is created,
 * completed, manually entered, or corrected. Financially settled payroll must
 * never be changed automatically. The payroll calculator is the single source
 * of truth for paid OT and late deductions; do not approximate them here.
 */
function refreshUnpaidPayrollForAttendance(employeeId, date) {
  const payrollRows = db.prepare(`SELECT * FROM payroll WHERE employee_id = ? AND period_start <= ? AND period_end >= ? AND status NOT IN ('PAID','CANCELED')`)
    .all(employeeId, date, date);
  if (!payrollRows.length) return 0;
  const employeeUser = db.prepare('SELECT id FROM users WHERE employee_id = ? ORDER BY id LIMIT 1').get(employeeId);
  for (const payrollRow of payrollRows) {
    const result = computePayrollForEmployee({
      employeeId,
      userIdForSales: employeeUser && employeeUser.id,
      periodStart: payrollRow.period_start,
      periodEnd: payrollRow.period_end,
    });
    db.prepare(`UPDATE payroll SET base_total=?, meal_total=?, transport_total=?, bonus_total=?, overtime_total=?, late_deduction_total=?, utilities_deduction_total=?, net_pay=?, utilities_source_hash=?, status=CASE WHEN status='APPROVED' THEN 'PENDING_APPROVAL' ELSE status END WHERE id=? AND status NOT IN ('PAID','CANCELED')`)
      .run(result.baseTotal, result.mealTotal, result.transportTotal, result.bonusTotal, result.overtimeTotal, result.lateDeductionTotal, result.utilitiesDeductionTotal, result.netPay, result.utilitiesSourceHash, payrollRow.id);
  }
  return payrollRows.length;
}

function checkIn({ employeeId, actorId, lat, lng, photo, note, materialCounts }) {
  const counts = validateMaterialCounts(materialCounts, 'Jumlah Bahan Hari Ini');
  if (!photo || !String(photo).startsWith('data:image/')) throw new Error('Foto check-in wajib diambil dari kamera.');
  if (lat == null || lng == null) {
    const err = new Error('Pastikan Location/GPS aktif lalu coba kembali.');
    err.code = 'GPS_UNAVAILABLE';
    throw err;
  }
  assertWithinRadius(lat, lng);
  const date = dayjs().format('YYYY-MM-DD');
  const existing = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?').get(employeeId, date);
  if (existing && existing.check_in) throw new Error('Sudah check-in hari ini.');

  const now = dayjs();
  const threshold = String(getSetting('CLOCK_IN_TIME') || '13:30').slice(0, 5);
  const lateMinutes = minutesLateAtClockIn(now.format('HH:mm:ss'), threshold);
  const status = lateMinutes > 0 ? 'LATE' : 'PRESENT';

  if (existing) {
    db.prepare(`UPDATE attendance SET check_in=?, check_in_lat=?, check_in_lng=?, check_in_photo=?, check_in_note=?, check_in_dimsum=?, check_in_ekado=?, check_in_lumpia=?, late_minutes=?, status=? WHERE id=?`)
      .run(now.format('HH:mm:ss'), lat, lng, photo || null, note || null, counts.dimsum, counts.ekado, counts.lumpia, lateMinutes, status, existing.id);
  } else {
    db.prepare(`INSERT INTO attendance (employee_id, date, check_in, check_in_lat, check_in_lng, check_in_photo, check_in_note, check_in_dimsum, check_in_ekado, check_in_lumpia, late_minutes, status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(employeeId, date, now.format('HH:mm:ss'), lat, lng, photo || null, note || null, counts.dimsum, counts.ekado, counts.lumpia, lateMinutes, status);
  }
  logAudit({ actorId: actorId || null, action: 'CHECK_IN', module: 'attendance', recordId: employeeId, newValue: { employeeId, date, lateMinutes, note, materialCounts: counts } });
  return db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?').get(employeeId, date);
}

function validateCheckoutExpenses(expenses) {
  if (expenses === undefined || expenses === null) return [];
  if (!Array.isArray(expenses) || expenses.length > 30) throw new Error('Pengeluaran wajib berupa daftar maksimal 30 item.');
  return expenses.map((item, index) => {
    const description = String(item?.description || '').trim();
    const amount = Number(item?.amount);
    if (!description || description.length > 150 || !Number.isSafeInteger(amount) || amount <= 0 || amount > 100000000)
      throw new Error(`Pengeluaran baris ${index + 1}: isi keterangan (maks 150 karakter) dan nominal rupiah bulat lebih dari 0.`);
    return {description, amount};
  });
}

function checkOut({ employeeId, actorId, lat, lng, photo, note, materialCounts, expenses }) {
  const counts = validateMaterialCounts(materialCounts, 'Sisa Bahan Hari Ini', { allowAllZero: true });
  const checkoutExpenses = validateCheckoutExpenses(expenses);
  if (!photo || !String(photo).startsWith('data:image/')) throw new Error('Foto check-out wajib diambil dari kamera.');
  const today = dayjs().format('YYYY-MM-DD');
  let existing = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?').get(employeeId, today);
  // A shift started yesterday can legitimately finish after midnight.
  // Only use yesterday when no check-in exists today and that shift is unfinished.
  if (!existing || !existing.check_in) {
    const yesterday = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
    const previous = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?').get(employeeId, yesterday);
    if (previous && previous.check_in && !previous.check_out) existing = previous;
  }
  if (!existing || !existing.check_in) throw new Error('Belum check-in hari ini.');
  if (existing.check_out) throw new Error('Sudah check-out hari ini.');
  // Clock In and Clock Out must both be inside the attendance boundary.
  // Admin attendance corrections/manual entry remain a separate audited flow.
  assertWithinRadius(lat, lng);

  const date = existing.date;
  const now = dayjs();
  const overtimeMinutes = calculateOvertimeMinutes({
    checkInTime: existing.check_in,
    checkOutTime: now.format('HH:mm:ss'),
    lateMinutes: Number(existing.late_minutes || 0),
    minimumWorkMinutes: Number(getSetting('MINIMUM_WORK_HOURS_PER_DAY') || 8) * 60,
    minimumOvertimeMinutes: Number(getSetting('MINIMUM_OVERTIME_MINUTES')),
  });

  // Clock Out and its operational expenses must be committed atomically.
  // Row lock makes a concurrent repeat fail rather than recording duplicate cash-outs.
  db.transaction(() => {
    const locked = db.prepare('SELECT check_out FROM attendance WHERE id=? FOR UPDATE').get(existing.id);
    if (!locked || locked.check_out) throw new Error('Sudah check-out hari ini. Pengeluaran tidak dicatat ulang.');
    db.prepare(`UPDATE attendance SET check_out=?, check_out_lat=?, check_out_lng=?, check_out_photo=?, check_out_note=?, check_out_dimsum=?, check_out_ekado=?, check_out_lumpia=?, overtime_minutes=? WHERE id=?`)
      .run(now.format('HH:mm:ss'), lat, lng, photo || null, note || null, counts.dimsum, counts.ekado, counts.lumpia, overtimeMinutes, existing.id);
    for (const expense of checkoutExpenses) {
      db.prepare(`INSERT INTO utilities (date, description, category, type, amount, employee_id, created_by, payroll_kind)
        VALUES (?, ?, 'Operasional', 'DEBIT', ?, NULL, ?, 'NON_PAYROLL')`)
        .run(date, `${expense.description} [Clock Out #${existing.id}; Pegawai #${employeeId}]`, expense.amount, actorId || null);
    }
  })();
  refreshUnpaidPayrollForAttendance(employeeId, date);
  logAudit({ actorId: actorId || null, action: 'CHECK_OUT', module: 'attendance', recordId: employeeId, newValue: { employeeId, date, overtimeMinutes, note, materialCounts: counts, expenses: checkoutExpenses } });
  return db.prepare('SELECT * FROM attendance WHERE id = ?').get(existing.id);
}

/**
 * Admin manual attendance entry — for when an employee forgot to check in/out.
 * Photo and GPS are both optional here (unlike the employee's own self check-in/out,
 * which require them). Auto-computes late/overtime minutes from the schedule the same
 * way the normal check-in/check-out flow does, when the relevant time is provided.
 * Creates the row if it doesn't exist yet for that employee+date, otherwise updates it.
 */
function manualEntry({ employeeId, date, checkIn: checkInTime, checkOut: checkOutTime,
  checkInPhoto, checkOutPhoto, checkInLat, checkInLng, checkOutLat, checkOutLng, note, actorId }) {
  if (!employeeId || !date) throw new Error('Karyawan dan tanggal wajib diisi.');
  const d = dayjs(date);
  if (!d.isValid()) throw new Error('Tanggal tidak valid.');
  const existing = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?').get(employeeId, date);
  const effectiveCheckInTime = checkInTime || (existing && existing.check_in) || null;
  const effectiveCheckOutTime = checkOutTime || (existing && existing.check_out) || null;

  const threshold = String(getSetting('CLOCK_IN_TIME') || '13:30').slice(0, 5);
  const lateMinutes = effectiveCheckInTime ? minutesLateAtClockIn(effectiveCheckInTime, threshold) : 0;
  const overtimeMinutes = calculateOvertimeMinutes({
    checkInTime: effectiveCheckInTime,
    checkOutTime: effectiveCheckOutTime,
    lateMinutes,
    minimumWorkMinutes: Number(getSetting('MINIMUM_WORK_HOURS_PER_DAY') || 8) * 60,
    minimumOvertimeMinutes: Number(getSetting('MINIMUM_OVERTIME_MINUTES')),
  });
  const status = effectiveCheckInTime ? (lateMinutes > 0 ? 'LATE' : 'PRESENT') : 'ABSENT';
  if (existing) {
    db.prepare(`UPDATE attendance SET
      check_in = COALESCE(?, check_in), check_out = COALESCE(?, check_out),
      check_in_photo = COALESCE(?, check_in_photo), check_out_photo = COALESCE(?, check_out_photo),
      check_in_lat = COALESCE(?, check_in_lat), check_in_lng = COALESCE(?, check_in_lng),
      check_out_lat = COALESCE(?, check_out_lat), check_out_lng = COALESCE(?, check_out_lng),
      check_in_note = COALESCE(?, check_in_note), late_minutes = ?, overtime_minutes = ?, status = ?
      WHERE id = ?`)
      .run(checkInTime || null, checkOutTime || null, checkInPhoto || null, checkOutPhoto || null,
        checkInLat ?? null, checkInLng ?? null, checkOutLat ?? null, checkOutLng ?? null,
        note || null, lateMinutes, overtimeMinutes, status, existing.id);
  } else {
    db.prepare(`INSERT INTO attendance
      (employee_id, date, check_in, check_out, check_in_photo, check_out_photo,
       check_in_lat, check_in_lng, check_out_lat, check_out_lng, check_in_note, late_minutes, overtime_minutes, status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(employeeId, date, checkInTime || null, checkOutTime || null, checkInPhoto || null, checkOutPhoto || null,
        checkInLat ?? null, checkInLng ?? null, checkOutLat ?? null, checkOutLng ?? null,
        note || null, lateMinutes, overtimeMinutes, status);
  }
  const row = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?').get(employeeId, date);
  refreshUnpaidPayrollForAttendance(employeeId, date);
  logAudit({ actorId, action: existing ? 'UPDATE' : 'CREATE', module: 'attendance_manual', recordId: row.id, newValue: row });
  return row;
}

/** Keep attendance records for historical payslip verification and correction. */
function purgeOldMonthAttendance() { return 0; }

function correctAttendance({ attendanceId, patch, actorId }) {
  const before = db.prepare('SELECT * FROM attendance WHERE id = ?').get(attendanceId);
  if (!before) throw new Error('Data absensi tidak ditemukan.');

  // A time correction must recalculate derived attendance fields, rather than
  // leaving stale status/late/OT values from the original check-in.
  const checkInTime = patch.check_in !== undefined ? patch.check_in : before.check_in;
  const checkOutTime = patch.check_out !== undefined ? patch.check_out : before.check_out;
  const date = before.date;
  const threshold = String(getSetting('CLOCK_IN_TIME') || '13:30').slice(0, 5);
  const lateMinutes = checkInTime ? minutesLateAtClockIn(checkInTime, threshold) : 0;
  // Every Admin correction recalculates OT, including material-only edits.
  // This also repairs a stale legacy overtime value if the times are unchanged.
  const overtimeMinutes = calculateOvertimeMinutes({
    checkInTime,
    checkOutTime,
    lateMinutes,
    minimumWorkMinutes: Number(getSetting('MINIMUM_WORK_HOURS_PER_DAY') || 8) * 60,
    minimumOvertimeMinutes: Number(getSetting('MINIMUM_OVERTIME_MINUTES')),
  });
  const status = checkInTime ? (lateMinutes > 0 ? 'LATE' : 'PRESENT') : 'ABSENT';
  const sets = ['late_minutes = ?', 'overtime_minutes = ?', 'status = ?'];
  const vals = [lateMinutes, overtimeMinutes, status];
  if (patch.check_in !== undefined) { sets.push('check_in = ?'); vals.push(checkInTime || null); }
  if (patch.check_out !== undefined) { sets.push('check_out = ?'); vals.push(checkOutTime || null); }

  // Admin corrections follow the same validation as the employee app:
  // Clock In requires at least one nonzero item; Clock Out accepts 0/0/0.
  // Correcting one material keeps the other two existing values; legacy NULL
  // values must be explicitly supplied instead of being silently treated as 0.
  // Only validate edited groups so time-only corrections leave materials intact.
  for (const phase of ['check_in', 'check_out']) {
    const keys = ['dimsum', 'ekado', 'lumpia'].map(material => `${phase}_${material}`);
    if (!keys.some(key => Object.prototype.hasOwnProperty.call(patch, key))) continue;
    const effectiveTime = phase === 'check_in' ? checkInTime : checkOutTime;
    if (!effectiveTime) {
      throw new Error(`Jumlah bahan ${phase === 'check_in' ? 'Clock In' : 'Clock Out'} hanya dapat dikoreksi jika jam absensi tercatat.`);
    }
    const values = {};
    for (const material of ['dimsum', 'ekado', 'lumpia']) {
      const key = `${phase}_${material}`;
      values[material] = Object.prototype.hasOwnProperty.call(patch, key) ? patch[key] : before[key];
    }
    const counts = validateMaterialCounts(values, phase === 'check_in' ? 'Jumlah Bahan (In)' : 'Sisa Bahan (Out)', { allowAllZero: phase === 'check_out' });
    for (const material of ['dimsum', 'ekado', 'lumpia']) {
      const key = `${phase}_${material}`;
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        sets.push(`${key} = ?`);
        vals.push(counts[material]);
      }
    }
  }
  vals.push(attendanceId);
  db.prepare(`UPDATE attendance SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  const after = db.prepare('SELECT * FROM attendance WHERE id = ?').get(attendanceId);

  refreshUnpaidPayrollForAttendance(before.employee_id, date);

  logAudit({ actorId, action: 'UPDATE', module: 'attendance', recordId: attendanceId, oldValue: before, newValue: after });
  return after;
}

module.exports = { checkIn, checkOut, correctAttendance, manualEntry, purgeOldMonthAttendance, haversineMeters, refreshUnpaidPayrollForAttendance };
