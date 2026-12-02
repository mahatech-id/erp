// Regression: Staff GPS consent is mandatory during login, before any session.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const authSource = fs.readFileSync(path.join(root,'src/routes/auth.js'), 'utf8');
const loginHtml = fs.readFileSync(path.join(root,'public/index.html'), 'utf8');
const staffHtml = fs.readFileSync(path.join(root,'public/staff.html'), 'utf8');
assert.match(staffHtml, /if \(!me\.gpsLoginVerified\)/);
assert.match(staffHtml, /if \(me\.gpsAccessVerified\)/);
assert.doesNotMatch(staffHtml, /if \(staffGpsRole\(\)\)\s*\{\s*lockStaffApp\(\);\s*showStaffGpsGate\(\)/);

function backend() {
  const handlers = {post:{},get:{}};
  const audits = [];
  const users = {
    staff: {id:1,username:'staff',password_hash:'pw1',role_id:2,employee_id:55,active:1},
    admin: {id:2,username:'admin',password_hash:'pw2',role_id:1,employee_id:null,active:1}
  };
  const express={Router:()=>({
    post(path,handler){handlers.post[path]=handler;},
    get(path,handler){handlers.get[path]=handler;}
  })};
  const db={prepare(sql){return {
    get(arg){
      if (sql.includes('FROM users WHERE username')) return users[arg];
      if (sql.includes('FROM roles')) return {name: arg===1 ? 'ADMIN':'STAFF'};
      if (sql.includes('FROM users WHERE id')) return Object.values(users).find(u=>u.id===arg);
      return null;
    },
    all(){return [{code:'attendance.self'}];}
  };}};
  const scope={module:{exports:{}},exports:{},require(name){
    if(name==='express') return express;
    if(name==='bcryptjs') return {compareSync:(password,hash)=>password===hash};
    if(name==='../db') return {db};
    if(name==='../db/branch-context') return {runBranch:(_schema,fn)=>fn()};
    if(name==='../services/branches') return {getBranch:code=>({code,name:'Cabang Utama',schema_name:'public',active:true})};
    if(name==='../middleware/branch-access') return {principal:req=>{const u=Object.values(users).find(x=>x.id===req.session.userId);return u?{...u,role:u.id===1?'STAFF':'ADMIN',branch:{code:'MHD-001',name:'Cabang Utama',schema_name:'public'}}:null;}};
    if(name==='../services/audit') return {logAudit:entry=>audits.push(entry)};
    if(name==='../services/location-logic') return {validCoords:(lat,lng)=>
      Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180};
    throw Error('Unexpected import: '+name);
  }, Date};
  vm.runInNewContext(authSource,scope,{filename:'auth.js'});
  async function call(method,url,body,existingSession={}) {
    const req={body,session:{...existingSession,save(callback){callback(null);},regenerate(callback){callback(null);},destroy(callback){callback(null);}},
      ip:'127.0.0.1'};
    const res={statusCode:200,result:null,status(value){this.statusCode=value;return this;},
      json(value){this.result=value;return value;}};
    const handler=handlers[method][url];
    assert.ok(handler,`${method} ${url} registered`);
    const returned=handler(req,res);
    await Promise.resolve(returned);
    return {req,res,audits};
  }
  return {call,audits};
}

const staffGps={latitude:-6.14,longitude:106.82,accuracy_meters:15};
(async()=>{
  const api=backend();
  {
    const {req,res}=await api.call('post','/login',{username:'staff',password:'bad'});
    assert.equal(res.statusCode,401);
    assert.equal(req.session.userId,undefined);
  }
  {
    const {req,res}=await api.call('post','/login',{username:'staff',password:'pw1'});
    assert.equal(res.statusCode,428,'valid Staff password requires GPS before session');
    assert.equal(res.result.code,'STAFF_GPS_REQUIRED');
    assert.equal(req.session.userId,undefined);
    assert.equal(api.audits.length,0,'unverified login must not generate successful LOGIN audit');
  }
  {
    const {req,res}=await api.call('post','/login',{
      username:'staff',password:'pw1',latitude:300,longitude:106,accuracy_meters:15
    });
    assert.equal(res.statusCode,400);
    assert.equal(req.session.userId,undefined);
  }
  {
    const {req,res}=await api.call('post','/login',{
      username:'staff',password:'pw1',...staffGps
    });
    assert.equal(res.statusCode,200);
    assert.equal(res.result.role,'STAFF');
    assert.equal(req.session.userId,1);
    assert.equal(req.session.gpsLoginVerified,true);
    assert.ok(req.session.gpsAccessVerifiedAt > 0);
    const me=await api.call('get','/me',null,req.session);
    assert.equal(me.res.result.gpsLoginVerified,true);
    assert.equal(me.res.result.gpsAccessVerified,true);
  }
  {
    const {req,res}=await api.call('post','/login',{username:'admin',password:'pw2'});
    assert.equal(res.statusCode,200,'Admin does not require location');
    assert.equal(req.session.userId,2);
    assert.equal(req.session.gpsLoginVerified,false);
  }
  {
    const me=await api.call('get','/me',null,{userId:1,roleId:2,gpsAccessVerifiedAt:Date.now()});
    assert.equal(me.res.result.gpsLoginVerified,false,'legacy Staff must log in again');
  }
  assert.equal(api.audits.length,2,'only successful logins are audited');

  const scripts=[...loginHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
  const loginScript=scripts.find(x=>x.includes('async function login()'));
  assert.ok(loginScript,'login page script');
  new vm.Script(loginScript);

  // Simulated desktop/PWA browser. The operating system owns its native
  // permission prompt: this test verifies app-level confirmation/retries and
  // geolocation calls, without claiming to override browser-denied settings.
  function frontend({account='staff', deny=false, accuracy=15, secure=true, hasGeolocation=true, desktop=false}={}) {
    const state={calls:[],gpsCalls:0,redirect:null,deny,accuracy,desktop};
    const focus=()=>{};
    const nodes={
      username:{value:account},password:{value:'pw'},branchCode:{value:'MHD-001'},err:{textContent:''},
      loginSubmit:{disabled:false,textContent:'Masuk ke aplikasi',focus},
      staffGpsLoginDialog:{hidden:true},
      staffGpsLoginAllow:{disabled:false,textContent:'Izinkan lokasi',focus},
      staffGpsLoginCancel:{disabled:false,focus}
    };
    const scope={
      document:{getElementById(id){return nodes[id];}},
      window:{isSecureContext:secure,location:{replace(url){state.redirect=url;}}},
      navigator:{userAgent:desktop?'Mozilla/5.0 (Windows NT 10.0; Win64; x64)':'Android',
        ...(hasGeolocation?{geolocation:{getCurrentPosition(ok,bad){
          state.gpsCalls++;
          if(state.deny) bad({code:1});
          else ok({coords:{latitude:-6.14,longitude:106.82,accuracy:state.accuracy}});
        }}}:{})},
      api:async(method,url,body)=>{
        state.calls.push({method,url,body});
        if(method==='GET') throw {status:401};
        if(account==='admin') return {role:'ADMIN'};
        if(account==='bad') {const error=Error('Username atau password salah.');error.status=401;throw error;}
        if(body.latitude===undefined){const error=Error('GPS required');error.status=428;throw error;}
        return {role:'STAFF'};
      }
    };
    nodes.password.addEventListener=()=>{};
    vm.createContext(scope);
    vm.runInContext(loginScript,scope,{filename:'login-inline.js'});
    return {scope,nodes,state};
  }
  {
    const {scope,state,nodes}=frontend({deny:true});
    await vm.runInContext('login()',scope);
    assert.equal(nodes.staffGpsLoginDialog.hidden,false,'Staff gets app-level GPS confirmation');
    assert.equal(state.gpsCalls,0,'GPS waits for direct user click, not after await preflight');
    assert.equal(state.calls.filter(r=>r.method==='POST').length,1);
    await vm.runInContext('confirmStaffGpsLogin()',scope);
    assert.equal(state.gpsCalls,1,'Allow button requests browser GPS');
    assert.equal(nodes.staffGpsLoginDialog.hidden,true,'denial closes app dialog so Login is usable');
    assert.equal(state.redirect,null,'denial must not create a Staff session');
    assert.match(nodes.err.textContent,/Izin lokasi ditolak/i);
    assert.equal(nodes.loginSubmit.disabled,false,'login retry enabled without a refresh');
    await vm.runInContext('login()',scope);
    assert.equal(nodes.staffGpsLoginDialog.hidden,false,'second login reopens GPS confirmation without reload');
    assert.equal(state.gpsCalls,1);
    state.deny=false;
    await vm.runInContext('confirmStaffGpsLogin()',scope);
    assert.equal(state.gpsCalls,2,'retry requests GPS again');
    assert.equal(state.calls.filter(r=>r.method==='POST').length,3,
      'only GPS-verified request creates Staff session; two credential checks');
    assert.equal(state.redirect,'/staff.html');
  }
  {
    const {scope,nodes,state}=frontend({deny:true});
    await vm.runInContext('login()',scope);
    await vm.runInContext('confirmStaffGpsLogin()',scope);
    await vm.runInContext('login()',scope);
    assert.equal(nodes.staffGpsLoginDialog.hidden,false,'even persistently denied browser shows app confirmation');
    await vm.runInContext('confirmStaffGpsLogin()',scope);
    assert.equal(state.gpsCalls,2,'browser is asked again; native prompt might remain blocked');
    assert.equal(state.redirect,null,'still denied => no session');
  }
  {
    const {scope,nodes,state}=frontend();
    await vm.runInContext('login()',scope);
    vm.runInContext('cancelStaffGpsLogin()',scope);
    assert.equal(nodes.staffGpsLoginDialog.hidden,true,'Staff can cancel GPS');
    assert.equal(state.gpsCalls,0,'cancel must not request location');
    assert.equal(state.redirect,null);
  }
  {
    const {scope,state,nodes}=frontend({account:'staff',desktop:true});
    await vm.runInContext('login()',scope);
    assert.equal(nodes.staffGpsLoginDialog.hidden,false);
    await vm.runInContext('confirmStaffGpsLogin()',scope);
    assert.equal(state.gpsCalls,1,'desktop requests location from browser');
    assert.equal(state.redirect,'/staff.html','Staff can login on a desktop with permitted sufficiently accurate location');
  }
  {
    const {scope,state,nodes}=frontend({account:'staff',desktop:true,accuracy:12000});
    await vm.runInContext('login()',scope);
    await vm.runInContext('confirmStaffGpsLogin()',scope);
    assert.equal(state.redirect,null,'desktop inaccurate location is not accepted');
    assert.match(nodes.err.textContent,/Akurasi lokasi/);
    assert.equal(state.calls.filter(r=>r.method==='POST').length,1,'no GPS-verified session if accuracy exceeds server limit');
  }
  {
    const {scope,state,nodes}=frontend({account:'staff',desktop:true,hasGeolocation:false});
    await vm.runInContext('login()',scope);
    await vm.runInContext('confirmStaffGpsLogin()',scope);
    assert.equal(state.redirect,null,'desktop without geolocation cannot bypass GPS');
    assert.match(nodes.err.textContent,/tidak menyediakan lokasi/);
  }
  {
    const {scope,state,nodes}=frontend({account:'staff',desktop:true,secure:false});
    await vm.runInContext('login()',scope);
    await vm.runInContext('confirmStaffGpsLogin()',scope);
    assert.equal(state.redirect,null,'insecure desktop browser cannot bypass GPS');
    assert.match(nodes.err.textContent,/HTTPS/);
  }
  {
    const {scope,state,nodes}=frontend({account:'admin'});
    await vm.runInContext('login()',scope);
    assert.equal(state.gpsCalls,0,'Admin never asked for GPS');
    assert.equal(nodes.staffGpsLoginDialog.hidden,true);
    assert.equal(state.redirect,'/admin.html');
  }
  {
    const {scope,state,nodes}=frontend({account:'bad'});
    await vm.runInContext('login()',scope);
    assert.equal(state.gpsCalls,0,'bad credentials never trigger GPS request');
    assert.equal(nodes.staffGpsLoginDialog.hidden,true);
    assert.match(nodes.err.textContent,/password salah/);
  }
  console.log('PASS: Staff GPS app-confirmation repeats after denial without reload; desktop Staff permitted with geolocation; Admin unaffected');
})().catch(e=>{console.error(e);process.exitCode=1;});
