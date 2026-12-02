'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../public/staff.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'../src/server.js'),'utf8');
const locationRoutes=fs.readFileSync(path.join(__dirname,'../src/routes/location.js'),'utf8');
const {requireStaffLocationAccess,ACCESS_TTL_MS}=require('../src/middleware/staff-location-access');
assert.ok(html.includes('id="staffApp" style="visibility:hidden;pointer-events:none;"'));
assert.match(html,/id="staffGpsContinue"[^>]*onclick="startStaffWithGps\(\)"/);
assert.match(html,/if \(!me\.gpsLoginVerified\)/);
assert.doesNotMatch(html,/if \(staffGpsRole\(\) && !await refreshStaffGpsAccess\(true\)\)/);
assert.match(server,/app\.use\('\/api', requireStaffLocationAccess\)/);
assert.match(locationRoutes,/router\.post\('\/staff\/access'/);
assert.match(locationRoutes,/req\.session\.save\(/,'access proof must persist across Vercel requests');
assert.match(locationRoutes,/validCoords\(lat,lng\)/);
assert.ok(!locationRoutes.includes('router.post(\'/staff/access\',(_req'),'access gate is authenticated');

function middleware(role,age=null,url='/pos/checkout') {
  const req={path:url,session:{roleName:role,userId:2,gpsAccessVerifiedAt:age===null?null:Date.now()-age}};
  const res={statusCode:200,body:null,status(n){this.statusCode=n;return this;},json(x){this.body=x;return x;}};
  let passed=false;
  requireStaffLocationAccess(req,res,()=>{passed=true;});
  return {passed,res};
}
assert.equal(middleware('STAFF',null).passed,false);
assert.equal(middleware('STAFF',120001).res.body.code,'STAFF_GPS_REQUIRED');
assert.equal(middleware('STAFF',30000).passed,true);
assert.equal(middleware('STAFF',null,'/location/staff/access').passed,true);
assert.equal(middleware('ADMIN',null).passed,true);
assert.equal(ACCESS_TTL_MS,120000);

const source=html.split('// Mandatory GPS access for STAFF.')[1].split('// Shift-only location checks.')[0];
assert.ok(source,'mandatory access script exists');
const gpsScript='// Mandatory GPS access for STAFF.'+source;
new vm.Script(gpsScript);
async function tick() {await new Promise(resolve=>setImmediate(resolve));}
function mock({role='STAFF',deny=false,apiFails=false,geoMissing=false,secure=true}={}) {
  const state={redirect:null,requests:[],gpsCalls:0,cameraStops:0,locationStops:0,permission:null,
    gpsMessage:'',routeCalls:0,qrisCalls:0,shiftCalls:0};
  const app={style:{visibility:'hidden',pointerEvents:'none'}};
  const gate={style:{display:'none'}};
  const msg={get textContent(){return state.gpsMessage;},set textContent(value){state.gpsMessage=value;}};
  const btn={disabled:false,textContent:'Aktifkan GPS & Lanjutkan'};
  const scope={
    me:{role},
    document:{getElementById(id){return ({staffApp:app,staffGpsGate:gate,staffGpsGateMessage:msg,staffGpsContinue:btn})[id]||null;}},
    navigator:{
      geolocation:geoMissing?undefined:{getCurrentPosition(ok,bad){
        state.gpsCalls++;
        if (deny) bad({code:1,message:'User denied Geolocation'});
        else ok({coords:{latitude:-6.14,longitude:106.82,accuracy:12}});
      }},
      permissions:{async query(){return state.permission={state:'granted',onchange:null};}}
    },
    window:{isSecureContext:secure,location:{replace(url){state.redirect=url;}}},
    stopCamIfNeeded(){state.cameraStops++;},
    stopStaffLocation(){state.locationStops++;},
    route:async()=>{state.routeCalls++;},
    startQrisBackgroundVerifier(){state.qrisCalls++;},
    syncStaffLocationForShift:async()=>{state.shiftCalls++;},
    api:async(method,url,body)=>{
      state.requests.push({method,url,body});
      if (apiFails && url!=='/auth/logout') throw Error('Temporary failure');
      return {ok:true};
    },
    Date,console
  };
  vm.createContext(scope);vm.runInContext(gpsScript,scope);
  return {scope,state,app,gate,btn};
}
(async()=>{
  {
    const {scope,state,app}=mock();
    assert.equal(await vm.runInContext('refreshStaffGpsAccess(true)',scope),true);
    assert.equal(app.style.visibility,'visible');
    assert.equal(state.requests[0].url,'/location/staff/access');
    assert.equal(state.requests[0].body.accuracy_meters,12);
    assert.equal(state.requests.filter(x=>x.url==='/auth/logout').length,0);
    await tick();
    state.permission.state='denied';state.permission.onchange();await tick();
    assert.equal(app.style.visibility,'hidden','revocation locks app immediately');
    assert.equal(state.redirect,'/index.html');
    assert.equal(state.requests.filter(x=>x.url==='/auth/logout').length,1);
    await vm.runInContext('silentStaffGpsLogout()',scope);
    assert.equal(state.requests.filter(x=>x.url==='/auth/logout').length,1,'logout is idempotent');
  }
  {
    // First-run PWA geolocation denial must NOT silently destroy a valid Staff login.
    const {scope,state,app,gate}=mock({deny:true});
    assert.equal(await vm.runInContext('refreshStaffGpsAccess(true)',scope),false);
    assert.equal(state.redirect,null);
    assert.equal(app.style.visibility,'hidden');
    assert.equal(gate.style.display,'flex');
    assert.match(state.gpsMessage,/izin lokasi/i);
    assert.equal(state.requests.some(x=>x.url==='/location/staff/access'),false);
    assert.equal(state.requests.filter(x=>x.url==='/auth/logout').length,0);
  }
  {
    const {scope,state,app,gate}=mock({geoMissing:true});
    assert.equal(await vm.runInContext('refreshStaffGpsAccess(true)',scope),false);
    assert.equal(state.redirect,null);
    assert.equal(app.style.visibility,'hidden');
    assert.equal(gate.style.display,'flex');
    assert.match(state.gpsMessage,/gps tidak tersedia/i);
  }
  {
    // Explicit user gesture verifies GPS, unlocks Staff UI and starts operations once.
    const {scope,state,app,gate,btn}=mock();
    assert.equal(state.gpsCalls,0, 'PWA must not auto prompt while loading Staff page');
    await vm.runInContext('startStaffWithGps()',scope);
    assert.equal(state.gpsCalls,1);
    assert.equal(app.style.visibility,'visible');
    assert.equal(gate.style.display,'none');
    assert.equal(btn.disabled,false);
    assert.equal(state.routeCalls,1);
    assert.equal(state.qrisCalls,1);
    assert.equal(state.shiftCalls,1);
    await vm.runInContext('startStaffWithGps()',scope);
    assert.equal(state.routeCalls,1,'Staff startup runs once');
  }
  {
    const {scope,state,app}=mock({apiFails:true});
    assert.equal(await vm.runInContext('refreshStaffGpsAccess(true)',scope),false);
    assert.equal(app.style.visibility,'hidden');
    assert.equal(state.redirect,null,'temporary network failure does not log out');
    assert.match(state.gpsMessage,/server gagal/i);
  }
  {
    const {scope,state,app}=mock({role:'ADMIN',geoMissing:true});
    assert.equal(await vm.runInContext('refreshStaffGpsAccess(true)',scope),true);
    assert.equal(state.gpsCalls,0,'admin exempt');
    assert.equal(state.requests.length,0,'admin exempt from staff access proof');
  }
  assert.ok(!gpsScript.includes('alert('),'denial must not show application alert');
  assert.ok(!gpsScript.includes('confirm('),'denial must not show confirmation');
  console.log('PASS: Staff installed-PWA GPS user-gesture gate, retry without logout, revocation, API middleware and Admin exclusion');
})().catch(e=>{console.error(e);process.exitCode=1;});
