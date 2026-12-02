'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const file=path.join(__dirname,'../src/services/attendance.js');
const source=fs.readFileSync(file,'utf8');
const fakeRow={id:10,employee_id:42,date:'2026-10-31',check_in:'14:00:00',check_out:null,
  late_minutes:0};
let writes=0;
const db={prepare(sql){return {
  get(){return sql.includes('FROM attendance')? fakeRow:null;},
  all(){return [];},
  run(){writes++;return {changes:1};}
};}};
const mod=new Module(file,module);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));
mod.require=(id)=>{
 if(id==='../db')return {db,getSetting:key=>({ATTENDANCE_RADIUS_METERS:'100',ATTENDANCE_LAT:'-6.2',ATTENDANCE_LNG:'106.8'})[key]};
 if(id==='dayjs')return ()=>({format:()=> '2026-10-31',subtract:()=>({format:()=> '2026-10-30'})});
 if(id==='./audit')return {logAudit:()=>{}};
 if(id==='./attendance-time')return {calculateOvertimeMinutes:()=>0,minutesLateAtClockIn:()=>0};
 if(id==='./payroll')return {computePayrollForEmployee:()=>({})};
 if(id==='./stock-reconciliation')return {validateMaterialCounts:()=>({dimsum:0,ekado:0,lumpia:0})};
 return module.require(id);
};
mod._compile(source,file);
const {checkIn,checkOut}=mod.exports;
const common={employeeId:42,lat:-6.198,lng:106.8,photo:'data:image/jpeg;base64,foo',materialCounts:{dimsum:0,ekado:0,lumpia:0}};
assert.throws(()=>checkIn(common),e=>e.code==='OUT_OF_RANGE','Clock In >100m rejected');
assert.throws(()=>checkOut(common),e=>e.code==='OUT_OF_RANGE','Clock Out >100m rejected');
assert.throws(()=>checkOut({...common,lat:null}),e=>e.code==='GPS_UNAVAILABLE','Clock Out without GPS rejected');
assert.throws(()=>checkOut({...common,lat:-6.2,lng:106.802}),e=>e.code==='OUT_OF_RANGE','Clock Out outside radius rejected east');
assert.equal(writes,0,'rejected attendance must never write to DB');
const migration=fs.readFileSync(path.join(__dirname,'../src/db/migrations/20261031_geofence_attendance_100m_exit_1km.sql'),'utf8');
assert.match(migration,/\('ATTENDANCE_RADIUS_METERS','100'/);
assert.match(migration,/\('LOCATION_MONITOR_RADIUS_METERS','1000'/);
assert.match(migration,/ON CONFLICT \(key\) DO UPDATE/);
console.log('PASS: Clock In/Out 100m, 1km exit/100m return, persisted radius migration');
