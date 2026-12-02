const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const file=path.resolve(__dirname,'../src/routes/admin.js');
const allRoutes=new Map();
const router={ use() { return this; } };
for(const method of ['get','put','post','delete']) router[method]=(url,...handlers)=>allRoutes.set(method+' '+url,handlers.at(-1));
let utility={id:7,date:'2026-10-08',description:'Kasbon lama',category:'Kasbon',type:'DEBIT',amount:100000,employee_id:3,payroll_id:null};
let paid=false,histories=[],refreshes=[],audits=[];
const db={transaction:fn=>fn,prepare(sql){return{
 get(...args){
  if(sql.includes('FROM utilities WHERE id = ?'))return {...utility};
  if(sql.includes('FROM employees WHERE id = ?'))return {id:args[0]};
  if(sql.includes('FROM payroll WHERE employee_id = ?'))return paid?{id:19}:null;
  throw Error('unhandled get '+sql);
 },
 run(...args){
  if(sql.includes('UPDATE utilities SET')) {Object.assign(utility,{date:args[0],description:args[1],category:args[2],type:args[3],amount:args[4],employee_id:args[5]});return {changes:1};}
  if(sql.includes('INSERT INTO utilities_edit_history')){histories.push({utility_id:args[0],reason:args[2],before:JSON.parse(args[3]),after:JSON.parse(args[4])});return {changes:1};}
  throw Error('unhandled run '+sql);
 },
 all(){return []}
};}};
const mockModules={
 express:{Router:()=>router},bcryptjs:{},dayjs:()=>({}),
 '../db':{db,getSetting(){},getAllSettings(){},setSetting(){}},
 '../middleware/rbac':{requirePermission:()=>()=>{},requireAuth:()=>{}},
 '../services/payroll':{},'../services/audit':{logAudit:e=>audits.push(e)},
 '../services/csv':{},'../services/excel':{},'../services/payslip':{},
 '../services/attendance':{refreshUnpaidPayrollForAttendance:(id,date)=>refreshes.push([id,date])},
 '../services/reporting':{},'../services/stock-reconciliation':{},'../services/material-sales':{},
 '../services/utilities-filters':{},'../services/payment-status':{},'../services/payroll-utilities':require('../src/services/payroll-utilities'),
 '../services/owner-finance':{checkUtilityAdvance(){},deleteUtilityAdvance(){}}
};
const native=Module.createRequire(file);
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
m.require=n=>n in mockModules?mockModules[n]:native(n);
m._compile(fs.readFileSync(file,'utf8'),file);
const edit=allRoutes.get('put /utilities/:id');
assert.equal(typeof edit,'function');
function call(body){let result,code=200;const res={status(n){code=n;return this;},json(d){result=d;return this;}};
 edit({params:{id:7},body,session:{userId:1}},res);return {code,result};}
const valid={date:'2026-10-28',description:'Kasbon dikoreksi',category:'Kasbon Pegawai',type:'DEBIT',amount:80000,employee_id:'3',reason:'Nominal salah input'};
let r=call(valid);
assert.equal(r.code,200);
assert.equal(utility.amount,80000);
assert.equal(utility.date,'2026-10-28');
assert.equal(histories.length,1);
assert.equal(histories[0].before.amount,100000);
assert.equal(histories[0].after.amount,80000);
assert.deepEqual(refreshes,[[3,'2026-10-08'],[3,'2026-10-28']]);
assert.equal(audits[0].action,'UPDATE');
paid=true;
r=call({...valid,amount:70000});
assert.equal(r.code,400);
assert.match(r.result.error,/Batalkan Payroll PAID/);
assert.equal(histories.length,1);
paid=false;utility.payroll_id=9;
r=call({...valid,amount:70000});
assert.equal(r.code,400);
assert.match(r.result.error,/KREDIT otomatis Payroll/);
utility.payroll_id=null;
r=call({...valid,date:'2026-02-30'});
assert.equal(r.code,400);
assert.match(r.result.error,/Tanggal Utilities/);
r=call({...valid,reason:'x'});
assert.equal(r.code,400);
assert.match(r.result.error,/Alasan edit/);
console.log('PASS real Utilities PUT handler: edit + permanent history, auto-recompute, PAID lock, protected credit, strict date/reason validation');
