const assert = require('node:assert/strict');
const { calculateOvertimeMinutes, scheduledShiftMinutes, actualWorkedMinutes, creditedWorkMinutes, minutesLateAtClockIn } = require('../src/services/attendance-time');
const ot = (checkInTime, checkOutTime, lateMinutes=0, minimumOvertimeMinutes=60) => calculateOvertimeMinutes({
  checkInTime, checkOutTime, lateMinutes, minimumWorkMinutes:480, minimumOvertimeMinutes,
});
assert.equal(actualWorkedMinutes('13:45','23:15'), 570);
assert.equal(creditedWorkMinutes({checkInTime:'13:45',checkOutTime:'23:15',lateMinutes:15}),555);
assert.equal(ot('13:45','23:15',15),60,'9h30 actual -15m late =9h15 credited; 75m eligible -> 60m paid');
assert.equal(ot('15:01:53','23:04:59',91),0,'8h03 actual -91m late -> no overtime');
assert.equal(ot('13:30','21:30',0),0);
assert.equal(ot('14:00','23:00',30),0,'9h actual -30m late = 8h30 -> no full hour overtime');
assert.equal(ot('14:00','23:30',30),60);
assert.equal(ot('14:00','00:00',30),60,'overnight 10h actual -30m =9h30 credited');
assert.equal(ot('14:00',null,30),0);
assert.equal(ot('13:45','23:15',15,90),0,'minimum OT configurable');
assert.equal(ot('13:45','23:45',15,90),60,'90m threshold earns full hours of 60m');
assert.equal(minutesLateAtClockIn('13:30:00','13:30'),0);
assert.equal(minutesLateAtClockIn('13:30:01','13:30'),1);
assert.equal(minutesLateAtClockIn('15:01:53','13:30'),91);
assert.equal(scheduledShiftMinutes('14:00','22:00'),480);
console.log('PASS credited duration, lateness, full-hour overtime, configurable minimum and overnight policy');
