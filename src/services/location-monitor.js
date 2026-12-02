'use strict';
const { db, getSetting } = require('../db');
const { haversineMeters, validCoords, zoneOf, nextState } = require('./location-logic');
const MAX_SHIFT_HOURS = 18;
const configured = () => String(getSetting('LOCATION_MONITOR_ENABLED') || '0') === '1';
function config() {
  const lat = Number(getSetting('ATTENDANCE_LAT'));
  const lng = Number(getSetting('ATTENDANCE_LNG'));
  const returnRadius = Number(getSetting('ATTENDANCE_RADIUS_METERS') || '100');
  const exitRadius = Number(getSetting('LOCATION_MONITOR_RADIUS_METERS') || '1000');
  return { enabled: configured(), lat, lng, returnRadius, exitRadius,
    valid: validCoords(lat, lng) && returnRadius > 0 && exitRadius > returnRadius &&
      exitRadius >= 30 && exitRadius <= 2000 };
}
function activeShift(employeeId) {
  const row = db.prepare(`SELECT * FROM attendance WHERE employee_id=? AND check_in IS NOT NULL AND check_out IS NULL
    ORDER BY date DESC, id DESC LIMIT 1`).get(employeeId);
  if (!row) return null;
  const start = Date.parse(`${row.date}T${row.check_in}+07:00`);
  const hours = (Date.now() - start) / 3600000;
  return Number.isFinite(hours) && hours >= 0 && hours <= MAX_SHIFT_HOURS ? row : null;
}
function staffStatus(employeeId) {
  const shift = activeShift(employeeId);
  const cfg = config();
  return { enabled: cfg.enabled && cfg.valid, shift_active: !!shift, attendance_id: shift?.id || null,
    radius_meters: cfg.exitRadius, return_radius_meters: cfg.returnRadius,
    exit_radius_meters: cfg.exitRadius, interval_seconds: 60,
    notice: 'GPS diperiksa selama shift aktif saat halaman Staff terbuka. Notifikasi KELUAR muncul setelah melewati radius keluar; notifikasi KEMBALI hanya setelah kembali dalam radius absensi. Histori lokasi kejadian disimpan hingga 90 hari.' };
}
function acceptPoint(employeeId, body) {
  const cfg = config();
  if (!cfg.enabled || !cfg.valid) { const e = Error('Monitoring lokasi belum diaktifkan atau lokasi tenant belum valid.'); e.status = 409; throw e; }
  const lat = Number(body?.latitude), lng = Number(body?.longitude), accuracy = Number(body?.accuracy_meters);
  if (body?.latitude == null || body?.longitude == null || body?.accuracy_meters == null || !validCoords(lat,lng) || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 5000) {
    const e = Error('Koordinat atau akurasi GPS tidak valid.'); e.status = 400; throw e;
  }
  const shift = activeShift(employeeId);
  if (!shift) { const e= Error('Shift tidak aktif. Monitoring dihentikan.'); e.status=409; throw e; }
  const distance = haversineMeters(lat, lng, cfg.lat, cfg.lng);
  const sampleZone = zoneOf(distance,cfg.returnRadius,cfg.exitRadius,accuracy);
  return db.transaction(() => {
    db.prepare(`INSERT INTO employee_location_status(attendance_id,employee_id,zone)
      VALUES (?,?,'INSIDE') ON CONFLICT(attendance_id) DO NOTHING`).run(shift.id,employeeId);
    const before = db.prepare('SELECT * FROM employee_location_status WHERE attendance_id=? FOR UPDATE').get(shift.id);
    const now = new Date();
    const since = before.last_seen_at ? (now - new Date(before.last_seen_at))/1000 : 999;
    // Reject excessive updates to prevent rapid synthetic two-fix transitions.
    if (since < 15) return { zone: before.zone, event: null, distance_meters: Math.round(distance), accuracy_meters:accuracy, sample_zone:sampleZone, throttled:true };
    const state = nextState(before, sampleZone, since);
    let event = null;
    let outsideEventId = before.outside_event_id || null;
    if (state.event) {
      let seconds = null, pairedId = null;
      if (state.event === 'RETURN_RADIUS' && outsideEventId) {
        const exit = db.prepare('SELECT occurred_at FROM employee_location_events WHERE id=? AND attendance_id=?').get(outsideEventId,shift.id);
        if (exit) { pairedId = outsideEventId; seconds = Math.max(0,Math.floor((now - new Date(exit.occurred_at))/1000)); }
      }
      const info=db.prepare(`INSERT INTO employee_location_events
        (attendance_id,employee_id,event_type,latitude,longitude,distance_meters,accuracy_meters,paired_exit_id,duration_seconds)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(shift.id,employeeId,state.event,lat,lng,distance,accuracy,pairedId,seconds);
      event={ id:info.lastInsertRowid, event_type:state.event, employee_id:employeeId,
        attendance_id:shift.id, latitude:lat, longitude:lng, distance_meters:Math.round(distance),
        accuracy_meters:accuracy, duration_seconds:seconds };
      if (state.event === 'EXIT_RADIUS') outsideEventId=info.lastInsertRowid;
      else outsideEventId=null;
    }
    db.prepare(`UPDATE employee_location_status SET zone=?,candidate_zone=?,candidate_count=?,
      last_seen_at=NOW(),last_latitude=?,last_longitude=?,last_distance_meters=?,last_accuracy_meters=?,
      last_quality=?,outside_event_id=? WHERE attendance_id=?`)
      .run(state.zone,state.candidate_zone,state.candidate_count,lat,lng,distance,accuracy,
        sampleZone === 'UNCERTAIN' ? 'LOW_ACCURACY' : 'OK',outsideEventId,shift.id);
    return { zone:state.zone, event, distance_meters:Math.round(distance), accuracy_meters:accuracy, sample_zone:sampleZone };
  })();
}
function adminOverview() {
  const cfg = config();
  const rows=db.prepare(`SELECT e.id AS employee_id,e.name AS employee_name,a.id AS attendance_id,
    a.date,a.check_in,s.zone,s.last_seen_at,s.last_latitude,s.last_longitude,
    s.last_distance_meters,s.last_accuracy_meters,s.last_quality
    FROM attendance a JOIN employees e ON e.id=a.employee_id
    LEFT JOIN employee_location_status s ON s.attendance_id=a.id
    WHERE a.check_in IS NOT NULL AND a.check_out IS NULL AND a.date >= TO_CHAR(NOW() AT TIME ZONE 'Asia/Jakarta' - INTERVAL '1 day','YYYY-MM-DD')
    ORDER BY e.name`).all();
  const now=Date.now();
  return { config: {enabled:cfg.enabled,valid:cfg.valid,radius_meters:cfg.exitRadius,
      exit_radius_meters:cfg.exitRadius, return_radius_meters:cfg.returnRadius},
    max_event_id: db.prepare('SELECT COALESCE(MAX(id),0) AS max_id FROM employee_location_events').get()?.max_id || 0,
    rows: rows.map(r => {
      const start = Date.parse(`${r.date}T${r.check_in}+07:00`);
      const active = now-start >= 0 && now-start <= MAX_SHIFT_HOURS*3600000;
      const age=r.last_seen_at ? Math.round((now-new Date(r.last_seen_at))/1000) : null;
      let monitorStatus = 'UNMONITORED';
      if (active && age !== null && age <= 300 && r.last_quality === 'OK') {
        // An employee between 100m and 1km is not verified to be at the tenant.
        // Keep confirmed OUTSIDE state until a verified return within 100m.
        monitorStatus = r.zone === 'OUTSIDE' ? 'OUTSIDE' :
          Number(r.last_distance_meters) > cfg.returnRadius ? 'BETWEEN' : 'INSIDE';
      }
      return { ...r, monitor_status:monitorStatus, age_seconds:age, shift_active:active };
    }).filter(r=>r.shift_active) };
}
function adminEvents({ from, to, employeeId, afterId, limit = 150 } = {}) {
  const sql=[`SELECT le.*,e.name AS employee_name,a.date AS shift_date
    FROM employee_location_events le JOIN employees e ON e.id=le.employee_id
    JOIN attendance a ON a.id=le.attendance_id WHERE 1=1`];
  const params=[];
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {sql.push('AND (le.occurred_at AT TIME ZONE \'Asia/Jakarta\')::date >= ?::date');params.push(from);}
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {sql.push('AND (le.occurred_at AT TIME ZONE \'Asia/Jakarta\')::date <= ?::date');params.push(to);}
  if (employeeId && /^\d+$/.test(String(employeeId))) {sql.push('AND le.employee_id=?');params.push(employeeId);}
  if (afterId && /^\d+$/.test(String(afterId))) {sql.push('AND le.id>?');params.push(afterId);}
  sql.push('ORDER BY le.id DESC LIMIT ?');params.push(Math.max(1,Math.min(200,Number(limit)||150)));
  return db.prepare(sql.join(' ')).all(...params);
}
function pruneHistory() {
  const d=Number(getSetting('LOCATION_MONITOR_RETENTION_DAYS')||90);
  const days=Number.isFinite(d)?Math.max(7,Math.min(365,d)):90;
  db.prepare(`DELETE FROM employee_location_events WHERE occurred_at < NOW() - (? * INTERVAL '1 day')`).run(days);
  db.prepare(`DELETE FROM employee_location_status WHERE last_seen_at < NOW() - INTERVAL '2 days'`).run();
}
module.exports={config,staffStatus,acceptPoint,adminOverview,adminEvents,pruneHistory,activeShift};
