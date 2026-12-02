'use strict';
// Pure, browser-independent geofence rules. Never trust a client-supplied zone or distance.
const R = 6371000;
function haversineMeters(aLat, aLng, bLat, bLng) {
  const rad = deg => deg * Math.PI / 180;
  const dLat = rad(bLat-aLat), dLng = rad(bLng-aLng);
  const value = Math.sin(dLat/2)**2 + Math.cos(rad(aLat))*Math.cos(rad(bLat))*Math.sin(dLng/2)**2;
  return 2*R*Math.atan2(Math.sqrt(value),Math.sqrt(Math.max(0,1-value)));
}
function validCoords(lat,lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}
// Two independent distance thresholds, measured from the SAME attendance lat/lng:
//  - RETURN_RADIUS only inside the attendance boundary (default 100m)
//  - EXIT_RADIUS only beyond the exit alert boundary (default 1000m)
// Between these thresholds we do NOT change the last confirmed event state.
// GPS accuracy margin protects employees from false events near either boundary.
function zoneOf(distance, returnRadius, exitRadius, accuracy) {
  if (!Number.isFinite(distance) || !Number.isFinite(returnRadius) || !Number.isFinite(exitRadius) ||
      returnRadius <= 0 || exitRadius < 30 || exitRadius > 2000 || exitRadius <= returnRadius ||
      !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 75) return 'UNCERTAIN';
  if (distance - accuracy > exitRadius) return 'OUTSIDE';
  if (distance + accuracy <= returnRadius) return 'INSIDE';
  if (distance - accuracy > returnRadius && distance + accuracy < exitRadius) return 'BETWEEN';
  return 'UNCERTAIN'; // touching either threshold, not reliable enough for an event
}
function nextState(current, sampleZone, gapSeconds) {
  const state = current || { zone: 'INSIDE', candidate_zone: null, candidate_count: 0 };
  if (!['INSIDE','OUTSIDE'].includes(sampleZone) || sampleZone === state.zone) {
    return { zone: state.zone, candidate_zone: null, candidate_count: 0, event: null };
  }
  const candidateCount = sampleZone === state.candidate_zone ? Number(state.candidate_count || 0) + (gapSeconds >= 20 ? 1 : 0) : 1;
  if (candidateCount >= 2) {
    return { zone: sampleZone, candidate_zone: null, candidate_count: 0,
      event: sampleZone === 'OUTSIDE' ? 'EXIT_RADIUS' : 'RETURN_RADIUS' };
  }
  return { zone: state.zone, candidate_zone: sampleZone, candidate_count: candidateCount, event: null };
}
module.exports = { haversineMeters, validCoords, zoneOf, nextState };
