'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../public/staff.html'), 'utf8');
const section = html.split('// Shift-only location checks. Successful Clock In already needs GPS;')[1]
  .split("document.addEventListener('visibilitychange',()=>{")[0];
assert.ok(section, 'GPS functions extracted');
const js = '// Shift-only location checks. Successful Clock In already needs GPS;' + section;
new vm.Script(js, { filename: 'staff-location.js' });
assert.ok(!html.includes('locationStartBtn') && !html.includes('locationStopBtn'), 'no manual controls');
assert.ok(!html.includes('staffLocationBar'), 'no bulky banner in home');
assert.ok(html.includes('void syncStaffLocationForShift(kind === \'in\' ? gps : null)'), 'Clock In triggers GPS automatically');
assert.ok(html.includes('if (kind === \'out\') stopStaffLocation()'), 'Clock Out stops GPS');
assert.ok(!html.includes('selama shift saat halaman Staff aktif'), 'removed unwanted attendance disclosure copy');

function createMock({permissionState='granted', deny=false}={}) {
  const state={shiftActive:true,monitorEnabled:true,id:42,postCount:0,geolocationCount:0,intervals:new Map(),statusText:'',hidden:false,logouts:0};
  let intervalSeq=0;
  const statusNode={set textContent(s) { state.statusText=s; }, get textContent() { return state.statusText; }};
  const context={
    me:{role:'STAFF'},staffGpsGateReady:true,
    staffGpsRole:()=>true,
    silentStaffGpsLogout:async()=>{state.logouts++;},
    navigator:{
      geolocation:{getCurrentPosition(resolve,reject) {state.geolocationCount++;
        if (deny) reject({code:1, message:'User denied Geolocation'});
        else resolve({coords:{latitude:-6.1,longitude:106.9,accuracy:10}});
      }},
      permissions:{async query() {return {state:permissionState};}}
    },
    window:{isSecureContext:true},
    document:{get hidden(){return state.hidden;}, getElementById(id){return id==='staffLocationStatus'?statusNode:null;},addEventListener(){}},
    api:async(method,endpoint,payload)=>{
      if(method==='GET')return {enabled:state.monitorEnabled,shift_active:state.shiftActive,attendance_id:state.id};
      if(method==='POST'){assert.equal(endpoint,'/location/staff/point');assert.equal(payload.accuracy_meters,10);state.postCount++;return {zone:'INSIDE',sample_zone:'INSIDE'};}
      throw Error('Unknown request');
    },
    setInterval:(fn)=>{const id=++intervalSeq;state.intervals.set(id,fn);return id;},
    clearInterval:id=>state.intervals.delete(id),
    console, Date
  };
  vm.createContext(context); vm.runInContext(js,context);
  return {state,context};
}
async function tick() {await new Promise(resolve=>setImmediate(resolve));}
(async()=>{
  {
    const {state,context}=createMock();
    await vm.runInContext('syncStaffLocationForShift({lat:-6.1,lng:106.9,accuracy:10})',context);
    await tick();
    assert.equal(state.postCount,1,'Clock In sends location using preauthorized GPS without extra button');
    assert.equal(state.geolocationCount,0,'avoid second GPS prompt after Clock In');
    assert.match(state.statusText,/terpantau/i);
    state.shiftActive=false;
    await vm.runInContext('syncStaffLocationForShift()',context);
    await tick();
    assert.equal(state.intervals.size,0,'shift GPS interval stops after Clock Out');
    assert.equal(state.postCount,1,'no more points after Clock Out');
  }
  {
    const {state,context}=createMock();
    await vm.runInContext('syncStaffLocationForShift()',context); await tick();
    assert.equal(state.postCount,1,'already clocked-in user restarts monitoring automatically');
  }
  {
    const {state,context}=createMock({permissionState:'denied',deny:true});
    await vm.runInContext('syncStaffLocationForShift()',context); await tick();
    assert.equal(state.postCount,0,'no point created on denied permission');
    assert.equal(state.logouts,1,'GPS permission denial must silently log out Staff');
    await vm.runInContext('syncStaffLocationForShift()',context); await tick();
    assert.equal(state.geolocationCount,1,'denied permission is not repeatedly requested');
  }
  console.log('PASS: GPS automatic Clock In/reopen, no extra controls, shift-only stop, denied permissions');
})().catch(error=>{console.error(error);process.exitCode=1;});
