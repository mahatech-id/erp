'use strict';

// A staff session only receives operational API access after a recent browser
// geolocation fix has been checked. The HTTP server cannot read browser permission
// settings or prove a coordinate came from GPS: this is a freshness/availability
// gate, not an anti-spoofing guarantee. Admin routes/roles are unaffected.
const ACCESS_TTL_MS = 120000;
const EXEMPT_STAFF_API_PATHS = new Set([
  '/location/staff/access',
  '/location/staff/status',
]);

function requireStaffLocationAccess(req, res, next) {
  if (req.session?.roleName !== 'STAFF' || !req.session?.userId) return next();
  if (EXEMPT_STAFF_API_PATHS.has(req.path)) return next();
  const verifiedAt = Number(req.session.gpsAccessVerifiedAt);
  if (!Number.isFinite(verifiedAt) || verifiedAt <= 0 || Date.now() - verifiedAt > ACCESS_TTL_MS || verifiedAt > Date.now() + 5000) {
    return res.status(403).json({ error: 'Akses Staff memerlukan verifikasi GPS aktif.', code: 'STAFF_GPS_REQUIRED' });
  }
  next();
}

module.exports = { requireStaffLocationAccess, ACCESS_TTL_MS };
