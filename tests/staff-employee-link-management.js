'use strict';
// Regression: an existing Staff user lacking employee_id can be linked by Admin,
// new Staff accounts cannot be created unlinked, and GPS login is still required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {bindSql} = require('../src/db/sql-bind');

const root = path.join(__dirname, '..');
const routeSource = fs.readFileSync(path.join(root, 'src/routes/admin.js'), 'utf8');
const authSource = fs.readFileSync(path.join(root, 'src/routes/auth.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/admin.html'), 'utf8');
const portion = routeSource.slice(routeSource.indexOf('// ---- Users & Roles ----'), routeSource.indexOf("router.delete('/users/:id'"));
const handlers = {};
const roles = [{id:1,name:'ADMIN'},{id:2,name:'STAFF'}];
const employees = [{id:8,name:'Mama',active:1},{id:9,name:'Iki',active:1},{id:10,name:'Nonaktif',active:0}];
const users = [{id:12, username:'mama', role_id:2, employee_id:null, active:1, allow_negative_stock:0}];
const audit = [];
const staffLinkQueries = [];
const db = {prepare(sql){return {
  get(...args){
    if (sql.includes('SELECT id, name FROM roles')) return roles.find(r=>String(r.id)===String(args[0]));
    if (sql.includes('SELECT name FROM roles')) return roles.find(r=>String(r.id)===String(args[0]));
    if (sql.includes('SELECT id, active FROM employees')) return employees.find(e=>String(e.id)===String(args[0]));
    if (sql.includes('SELECT u.id FROM users u JOIN roles')) {
      const bound = bindSql(sql,args);
      staffLinkQueries.push(bound);
      assert.doesNotMatch(bound.sql,/\$\d+\s+IS\s+NULL/i, 'Un-typed nullable parameters cause PostgreSQL 42P18');
      assert.equal((bound.sql.match(/\$\d+/g)||[]).length,bound.values.length,'Every query parameter must be bound exactly once');
      assert.equal(args.length,sql.includes('u.id <> ?')?2:1,'Create uses one parameter, edit uses two');
      return users.find(u=>String(u.employee_id)===String(args[0]) && u.active===1 &&
        roles.find(r=>r.id===u.role_id)?.name==='STAFF' && (!sql.includes('u.id <> ?') || u.id!==args[1]));
    }
    if (sql.includes('SELECT id, username, role_id, employee_id, active, allow_negative_stock')) return users.find(u=>u.id===args[0]);
    throw Error('Unexpected GET SQL: '+sql);
  },
  all(){
    if (sql.includes('FROM users u JOIN roles r')) return users.map(u=>({...u,role:roles.find(r=>r.id===u.role_id).name,employee_name:employees.find(e=>e.id===u.employee_id)?.name||null}));
    throw Error('Unexpected ALL SQL: '+sql);
  },
  run(...args){
    if (sql.startsWith('INSERT INTO users')) {
      const id = users.reduce((max,u)=>Math.max(max,u.id),0)+1;
      users.push({id,username:args[0],role_id:Number(args[2]),employee_id:args[3],active:1,allow_negative_stock:0});
      return {lastInsertRowid:id};
    }
    if (sql.startsWith('UPDATE users SET')) {
      const target=users.find(u=>u.id===args[args.length-1]);
      if (!target) throw Error('No target');
      target.username=args[0]; target.role_id=Number(args[1]); target.employee_id=args[2];
      return {changes:1};
    }
    throw Error('Unexpected RUN SQL: '+sql);
  }
};}};
const router={use() { return this; },get:(url,_auth,handler)=>handlers['GET '+url]=handler,
  post:(url,_auth,handler)=>handlers['POST '+url]=handler,
  put:(url,_auth,handler)=>handlers['PUT '+url]=handler};
vm.runInNewContext(portion, {db,router,requirePermission:()=>()=>{},bcrypt:{hashSync:pw=>'hash:'+pw},logAudit:event=>audit.push(event),console}, {filename:'admin-users.js'});
function invoke(method,url,{body={},params={}}={}) {
  let response, status=200;
  const res={status(n){status=n;return this;},json(data){response=data;return data;}};
  const req={body,params,session:{userId:1},principal:{role:'ADMIN'}};
  handlers[method+' '+url](req,res);
  return {status,response};
}
// Staff without employee cannot be created (or left unlinked on edit).
let result=invoke('POST','/users',{body:{username:'broken',password:'ABCDEF',role_id:2}});
assert.equal(result.status,400);
assert.match(result.response.error,/wajib memilih pegawai/i);
result=invoke('POST','/users',{body:{username:'invalid',password:'ABCDEF',role_id:2,employee_id:10}});
assert.equal(result.status,400, 'Inactive employee cannot be assigned');
result=invoke('PUT','/users/:id',{params:{id:'12'},body:{username:'mama',role_id:2}});
assert.equal(result.status,400, 'Legacy Staff must be linked by admin to become valid');
result=invoke('PUT','/users/:id',{params:{id:'12'},body:{username:'mama',role_id:2,employee_id:8}});
assert.equal(result.status,200);
assert.equal(users[0].employee_id,8);
assert.equal(result.response.employee_id,8);
assert.equal(audit.length,1);
// Editing a linked Staff without changing their employee must not detect itself.
result=invoke('PUT','/users/:id',{params:{id:'12'},body:{username:'mama',role_id:2,employee_id:8}});
assert.equal(result.status,200,'Re-saving the same Staff-employee link succeeds');
assert.ok(staffLinkQueries.some(q=>q.sql.includes('u.id <> $2')));
result=invoke('POST','/users',{body:{username:'duplicate',password:'ABCDEF',role_id:2,employee_id:8}});
assert.equal(result.status,409, 'Must not link two active Staff accounts to same employee');
result=invoke('POST','/users',{body:{username:'valid',password:'ABCDEF',role_id:2,employee_id:9}});
assert.equal(result.status,200);
assert.equal(users[1].employee_id,9);
assert.ok(staffLinkQueries.some(q=>!q.sql.includes('u.id <> $2')), 'Creation must only bind employee_id');
result=invoke('POST','/users',{body:{username:'admin2',password:'ABCDEF',role_id:1}});
assert.equal(result.status,403, 'Branch Admin cannot create additional Admin; only SUPERADMIN may do so');
assert.equal(users.length,2);
assert.equal(audit.some(x=>JSON.stringify(x).includes('ABCDEF')),false,'Password must never appear in audit');
assert.match(authSource,/STAFF_EMPLOYEE_NOT_LINKED/);
assert.match(authSource,/STAFF_GPS_REQUIRED/);
assert.match(html,/name: 'employee_id', label: 'Pegawai terhubung/);
assert.match(html,/Belum terhubung — login ditolak/);
const script=html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(script,'admin script exists');
new vm.Script(script[1]);
console.log('PASS: Staff employee linkage; PostgreSQL 42P18 prevention; GPS remains mandatory');
