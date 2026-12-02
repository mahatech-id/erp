const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { logAudit } = require('../services/audit');
const { validCoords } = require('../services/location-logic');

const router = express.Router();
const { runBranch } = require('../db/branch-context');
const { getBranch } = require('../services/branches');
const { principal } = require('../middleware/branch-access');

// STAFF must provide a fresh browser geolocation fix before we create a login
// session. Invalid/missing GPS is not a partial or successful authentication.
// Browser permission is enforced by the device; coordinates alone cannot prove
// that a device was physically present at a particular place.
router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if(typeof username!=='string'||typeof password!=='string')return res.status(401).json({error:'Username atau password salah.'});
  const branch = getBranch(username==='superadmin'?'MHD-001':String(req.body.branchCode||'MHD-001').toUpperCase());
  if(!branch?.active)return res.status(401).json({error:'Username atau password salah.'});
  return runBranch(branch.schema_name,()=>{
  const user = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Username atau password salah.' });
  }
  const role = db.prepare('SELECT name FROM roles WHERE id = ?').get(user.role_id);
  if (!role) return res.status(403).json({ error: 'Role pengguna tidak ditemukan.' });
  const staff = role.name === 'STAFF';
  if (staff) {
    if (!user.employee_id) {
      return res.status(403).json({ code: 'STAFF_EMPLOYEE_NOT_LINKED', error: 'Akun Staff belum terhubung dengan pegawai. Hubungi Admin untuk memilih pegawai pada menu Pengguna → Edit.' });
    }
    const { latitude, longitude, accuracy_meters } = req.body || {};
    if (latitude == null || longitude == null || accuracy_meters == null) {
      return res.status(428).json({
        code: 'STAFF_GPS_REQUIRED',
        error: 'Akun Staff wajib mengaktifkan dan mengizinkan GPS sebelum login.'
      });
    }
    const lat = Number(latitude), lng = Number(longitude), accuracy = Number(accuracy_meters);
    if (!validCoords(lat, lng) || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 5000) {
      return res.status(400).json({
        code: 'STAFF_GPS_INVALID',
        error: 'Verifikasi GPS tidak valid. Aktifkan lokasi perangkat lalu coba lagi.'
      });
    }
  }
  // Only a fully verified Staff login (or an Admin login) can reach this block.
  req.session.regenerate(error=>{
  if(error)return res.status(503).json({error:'Sesi login gagal.'});
  req.session.branchCode=branch.code;
  req.session.userId = user.id;
  req.session.roleId = user.role_id;
  req.session.employeeId = user.employee_id;
  req.session.roleName = role.name;
  req.session.gpsAccessVerifiedAt = staff ? Date.now() : null;
  req.session.gpsLoginVerified = staff;
  // Persist the GPS proof before redirecting the PWA to another serverless request.
  req.session.save(err => {
    if (err) return res.status(503).json({ error: 'Sesi login belum berhasil disimpan. Silakan coba lagi.' });
    logAudit({ actorId: user.id, action: 'LOGIN', module: 'auth', recordId: user.id, ip: req.ip });
    return res.json({ id: user.id, username: user.username, role: role.name, employeeId: user.employee_id, branchCode:branch.code });
  });
  });
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});
router.get('/me', (req, res) => {
 const p=principal(req);if(!p)return res.status(401).json({error:'Belum login.'});
 return runBranch(p.branch.schema_name,()=>{
 const perms=db.prepare('SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=?').all(p.role_id).map(r=>r.code);
 const gpsAt=Number(req.session.gpsAccessVerifiedAt);
 res.json({id:p.id,username:p.username,role_id:p.role_id,employee_id:p.employee_id,role:p.role,permissions:perms,branchCode:p.branch.code,branchName:p.branch.name,gpsLoginVerified:p.role!=='STAFF'||req.session.gpsLoginVerified===true,gpsAccessVerified:p.role!=='STAFF'||(Number.isFinite(gpsAt)&&gpsAt>0&&Date.now()-gpsAt>=0&&Date.now()-gpsAt<120000)});
 });
});

module.exports = router;
