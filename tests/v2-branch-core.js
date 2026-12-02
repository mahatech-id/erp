'use strict';
// No network or npm dependencies. These are focused unit tests with fake DB rows,
// NOT real PostgreSQL or end-to-end UAT evidence.
const assert=require('node:assert/strict');
const {runBranch,branchSchema,validSchema}=require('../src/db/branch-context');
const Module=require('node:module');
const vm=require('node:vm');const fs=require('node:fs');
async function run(){
 assert.equal(branchSchema(),'public');assert(!validSchema('public,other'));assert.throws(()=>runBranch('x',()=>{}));
 await Promise.all([runBranch('maha_branch_2',async()=>{await new Promise(r=>setImmediate(r));assert.equal(branchSchema(),'maha_branch_2');}),runBranch('maha_branch_3',async()=>{await Promise.resolve();assert.equal(branchSchema(),'maha_branch_3');})]);assert.equal(branchSchema(),'public');
 console.log('PASS async branch contexts and invalid schema');
 // Exercise pg-worker transaction boundaries without actual PostgreSQL.
 const log=[],messages=[];let handler;class Client{on(){} async connect(){} async query(sql){log.push(sql);return{rows:[]};}}
 const code=fs.readFileSync(require.resolve('../src/db/pg-worker'),'utf8');
 vm.runInNewContext(code,{require:name=>name==='node:worker_threads'?{workerData:{port:{on:(_,fn)=>handler=fn,postMessage:m=>messages.push(m)}}}:name==='pg'?{Client}:name==='./pg-ssl-config'?{createPgConnectionConfig:()=>({})}:name==='./branch-context'?{validSchema}:require(name),process,Atomics,Int32Array,SharedArrayBuffer});
 const send=async(sql,schema)=>{await handler({id:messages.length+1,sql,schema,values:[],signal:new Int32Array(new SharedArrayBuffer(4))});return messages.at(-1);};
 await send('SELECT * FROM settings','maha_branch_2');assert.deepEqual(log.slice(0,4),['BEGIN','SET LOCAL search_path TO "maha_branch_2", pg_catalog','SELECT * FROM settings','COMMIT']);
 await send('BEGIN','maha_branch_3');assert((await send('SELECT * FROM settings','public')).error);await send('ROLLBACK','maha_branch_3');assert(!(await send('SELECT 1','public')).error);
 console.log('PASS scoped worker transaction, denied cross-scope query and rollback');
 const branches=[{code:'MHD-001',schema_name:'public',active:true},{code:'MHD-002',schema_name:'maha_branch_2',active:true}];
 let user={id:7,username:'admin',role:'ADMIN',role_id:1,employee_id:null};
 const fakeDb={prepare:sql=>({get:key=>sql.includes('maha_branches')?branches.find(x=>x.code===key):user})};
 const orig=Module._load;Module._load=function(name,parent,isMain){if(name==='../db'&&/branch-access|branches\.js/.test(parent.filename))return {db:fakeDb};if(name==='bcryptjs')return {};return orig.call(this,name,parent,isMain);};
 const svc=require('../src/services/branches');const middleware=require('../src/middleware/branch-access');Module._load=orig;
 svc.validatePatch({RECEIPT_FOOTER:'B'},{ATTENDANCE_RADIUS_METERS:'100',LOCATION_MONITOR_RADIUS_METERS:'1000'});assert.throws(()=>svc.validatePatch({QRIS_INTERACTIVE_APP_PIN:'x'},{}));assert.throws(()=>svc.validatePatch({ATTENDANCE_RADIUS_METERS:'1200'},{}));assert.throws(()=>svc.validatePatch({RECEIPT_FONT_SIZE:'999'},{}));
 console.log('PASS distribution allowlist, receipt bounds, radius constraints');
 function request(header,session){return{session,query:{},get:()=>header,path:'/pos/transactions',method:'GET'};}
 function invoke(req){let result;const res={status:n=>({json:o=>result={status:n,...o}}),set:()=>{}};middleware.operationalScope(req,res,e=>{if(e)throw e;result={schema:branchSchema()};});return result;}
 const normal={userId:7,branchCode:'MHD-001',roleName:'ADMIN',roleId:1,employeeId:null};assert.equal(invoke(request('MHD-002',normal)).status,403);assert.equal(invoke(request('',normal)).schema,'public');assert.equal(invoke(request('',{userId:7})).status,401);
 user={...user,username:'superadmin',role:'SUPERADMIN',role_id:9};const owner={...normal,roleName:'SUPERADMIN',roleId:9};assert.equal(invoke(request('all',owner)).status,400);assert.equal(invoke(request('MHD-002',owner)).schema,'maha_branch_2');
 console.log('PASS cross-branch denial, legacy session denial, explicit SUPERADMIN scope');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
