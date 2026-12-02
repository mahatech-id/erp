// Ensure attendance notes are entered only in the Clock In/Out popup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const staff = fs.readFileSync(path.join(__dirname, '../public/staff.html'), 'utf8');
const attendancePage = staff.split('async function renderAbsen() {')[1]?.split('async function startAttendanceCamera() {')[0] || '';
const modal = staff.split('function captureAndSubmit(kind) {')[1]?.split('async function submitAttendanceWithCounts(kind) {')[0] || '';
const submit = staff.split('async function submitAttendanceWithCounts(kind) {')[1]?.split('async function renderJadwal() {')[0] || '';

assert.ok(attendancePage, 'Attendance page must exist');
assert.ok(modal, 'Clock In/Out popup must exist');
assert.ok(submit, 'Attendance submit handler must exist');
assert.doesNotMatch(attendancePage, /<textarea|absenNote/, 'Remove duplicate note field from attendance page');
assert.match(modal, /<textarea id="stockAttendanceNote"/, 'Keep notes in popup');
assert.equal((modal.match(/<textarea/g) || []).length, 1, 'Only one attendance note input should be shown');
assert.doesNotMatch(staff, /absenNote/, 'No dangling references to old field');
assert.match(submit, /const note = document\.getElementById\('stockAttendanceNote'\)\?\.value \|\| ''/);
assert.match(submit, /await api\('POST', `\/attendance\/check-\$\{kind\}`, \{ lat: gps\.lat, lng: gps\.lng, photo, note, materialCounts, expenses \}\)/);
assert.match(submit, /msg\.textContent = `Clock/);
console.log('PASS: attendance note appears only in popup and is submitted for Clock In/Out.');
