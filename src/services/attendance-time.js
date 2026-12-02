// Payroll recognizes actual worked minutes LESS late minutes. Only credited minutes
// above the configured daily target can produce full-hour overtime.
const OVERTIME_GRACE_MINUTES = 0;

function secondsFromTime(value) {
  const parts = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!parts) return null;
  const h = Number(parts[1]), m = Number(parts[2]), s = Number(parts[3] || 0);
  if (h > 23 || m > 59 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

function minutesFromTime(value) {
  const seconds = secondsFromTime(value);
  return seconds === null ? 0 : Math.floor(seconds / 60);
}

function actualWorkedSeconds(checkInTime, checkOutTime) {
  if (!checkInTime || !checkOutTime) return null;
  const start = secondsFromTime(checkInTime);
  let end = secondsFromTime(checkOutTime);
  if (start === null || end === null) return null;
  if (end < start) end += 24 * 3600; // overnight shift
  return Math.max(0, end - start);
}

function actualWorkedMinutes(checkInTime, checkOutTime) {
  const seconds = actualWorkedSeconds(checkInTime, checkOutTime);
  return seconds === null ? null : Math.floor(seconds / 60);
}

// Preserve legacy export for integration consumers. Lateness is never waived by
// eight hours of actual work; the credited-duration calculator applies it once.
function isLateDeductionApplicable({ lateMinutes = 0 }) { return Number(lateMinutes) > 0; }

function creditedWorkMinutes({ checkInTime, checkOutTime, lateMinutes = 0 }) {
  const actual = actualWorkedMinutes(checkInTime, checkOutTime);
  if (actual === null) return 0; // An unfinished shift earns no payable minutes yet.
  return Math.max(0, actual - Math.max(0, Math.floor(Number(lateMinutes) || 0)));
}

// Time threshold is evaluated in seconds; preserve existing minute-truncation
// for records like 15:01:53 -> 91 minutes, but flag 13:30:01 as late (1 minute).
function minutesLateAtClockIn(checkInTime, thresholdTime = '13:30') {
  const clock = secondsFromTime(checkInTime), threshold = secondsFromTime(thresholdTime);
  if (clock === null || threshold === null || clock <= threshold) return 0;
  return Math.max(1, Math.floor((clock - threshold) / 60));
}

function scheduledShiftMinutes(startTime, endTime) {
  let duration = minutesFromTime(endTime) - minutesFromTime(startTime);
  if (duration < 0) duration += 24 * 60;
  return Math.max(0, duration);
}

function calculateOvertimeMinutes({ checkInTime, checkOutTime, lateMinutes = 0, minimumWorkMinutes = 480, minimumOvertimeMinutes = 60 }) {
  const credited = creditedWorkMinutes({ checkInTime, checkOutTime, lateMinutes });
  const target = Number(minimumWorkMinutes);
  const normal = Number.isFinite(target) && target > 0 ? target : 480;
  const eligible = Math.max(0, credited - normal - OVERTIME_GRACE_MINUTES);
  const minimum = Number(minimumOvertimeMinutes);
  const threshold = Number.isFinite(minimum) && minimum >= 0 ? minimum : 60;
  if (eligible < Math.max(60, threshold)) return 0;
  return Math.floor(eligible / 60) * 60;
}

module.exports = { OVERTIME_GRACE_MINUTES, secondsFromTime, minutesFromTime, actualWorkedSeconds, actualWorkedMinutes, creditedWorkMinutes, minutesLateAtClockIn, isLateDeductionApplicable, scheduledShiftMinutes, calculateOvertimeMinutes };
