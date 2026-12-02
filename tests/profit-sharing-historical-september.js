'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
function load(filename,mocks){const mod=new Module(filename,module);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));mod.require=id=>Object.prototype.hasOwnProperty.call(mocks,id)?mocks[id]:Module.createRequire(filename)(id);mod._compile(fs.readFileSync(filename,'utf8'),filename);return mod.exports;}
const root=path.join(__dirname,'..','src','services');
const written=[];
let existing=null,dayCount=23,late=164;
const db={transaction:fn=>fn,prepare(sql){return{
 get(...params){
  if(sql.includes('FOR UPDATE') && sql.includes('FROM employees'))return {id:8};
  if(sql.includes('FROM payroll_snapshots'))return existing?{payload:{historicalImport:true,periodStart:'2026-09-01'}}:null;
  if(sql.includes('FROM payroll ')&&sql.includes("status='PAID'"))return null;
  return null;
 },
 all(...params){
  if(sql.includes("LOWER(TRIM(name))='iki'"))return [{id:8,name:'Iki'}];
  if(sql.includes('SELECT * FROM payroll WHERE employee_id='))return existing?[existing]:[];
  if(sql.includes('FROM attendance')&&sql.includes("2026-09-04"))return [{date:'2026-09-04',status:'SAKIT'},{date:'2026-09-13',status:'IZIN'}];
  return [];
 },
 run(...params){written.push({sql,params});if(sql.includes('INSERT INTO payroll('))return {lastInsertRowid:77};return {lastInsertRowid:88};}
};}};
const summary={workedDays:23,totalLateMinutes:164,totalActualMinutes:12000,totalCreditedMinutes:11800,totalRegularMinutes:10000,totalOvertimeMinutes:500,overtimePaidMinutes:360,
 dailyBreakdown:[{date:'2026-09-25',checkIn:'13:30:00',checkOut:'22:59:00'}]};
const historical=load(path.join(root,'historical-payroll.js'),{
 '../db':{db},'./audit':{logAudit:v=>written.push({audit:v})},'./payroll':{attendanceSummaryForPeriod:()=>({...summary,workedDays:dayCount,totalLateMinutes:late})}
});
assert.throws(()=>historical.recordSeptemberIki(4,'NO'),/Konfirmasi eksplisit/);
assert.throws(()=>{dayCount=22;historical.recordSeptemberIki(4,'SAYA_KONFIRMASI_SUDAH_DIBAYAR');},/Absensi belum cocok/);dayCount=23;
const output=historical.recordSeptemberIki(4,'SAYA_KONFIRMASI_SUDAH_DIBAYAR');
assert.equal(output.netPay,899000);assert.equal(output.payrollId,77);assert.match(output.payslipUrl,/\/api\/admin\/payroll\/77\/payslip/);
const snap=written.find(w=>w.sql.includes('INSERT INTO payroll_snapshots'));
assert.ok(snap);const parsed=JSON.parse(snap.params[1]);
assert.equal(parsed.netPay,899000);assert.equal(parsed.historicalAllowancePaidWithPayroll,120000);assert.equal(parsed.historicalAllowanceAlreadyPaid,300000);
assert.equal(parsed.historicalOvertimeMinutes,720);assert.equal(parsed.utilitiesDeductionTotal,413000);
assert.deepEqual(parsed.utilityDeductionItems.map(i=>i.amount),[357000,56000]);
assert.equal(written.filter(w=>w.sql&&w.sql.includes('INSERT INTO payroll_utility_settlements')).length,2);
assert.equal(written.filter(w=>w.sql&&/INSERT INTO utilities/.test(w.sql)).length,0,'No fictitious cash entry');
existing={id:77,status:'PAID',net_pay:899000};assert.equal(historical.recordSeptemberIki(4,'SAYA_KONFIRMASI_SUDAH_DIBAYAR').alreadyImported,true);
const owners=[{id:1,name:'Boy',role_title:'Founder & Owner',equity_percent:50},{id:2,name:'Yogo',role_title:'Co-founder & Co-owner',equity_percent:50}];
const records=[{owner_id:1,entry_type:'LOAN',total:350000},{owner_id:2,entry_type:'LOAN',total:800000}];
const finance=load(path.join(root,'owner-finance.js'),{'../db':{db:{transaction:fn=>fn,prepare:sql=>({all(){if(sql.includes('FROM business_owners'))return owners;if(sql.includes('GROUP BY'))return records;return[];}})}},'./audit':{logAudit(){}}});
const sim=finance.simulateProfit({grossProfit:4000000,reserve:100000});
assert.equal(sim.shares[0].grossShare,2000000);assert.equal(sim.shares[0].loanOffset,350000);assert.equal(sim.shares[0].netPayout,1650000);
assert.equal(sim.shares[1].netPayout,1200000);assert.equal(sim.totalTransfer,2850000);
console.log('PASS September historic import 899k with PDF snapshot and no fake credit; Profit Sharing 50:50 offsets');
