'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const Module=require('node:module');
const {bindSql}=require('../src/db/sql-bind');
const {utilityLedger,capUtilitySettlement}=require('../src/services/payroll-utilities');
const {weeklyAllowanceStatement}=require('../src/services/payroll-weekly-allowance');
const {isAllowanceOffset,nonCashSql}=require('../src/services/allowance-offsets');
const {dashboardExpenseDetails}=require('../src/services/dashboard-expenses');
const {debtStatement,summaryForPayslip,payslipWorkbook}=require('../src/services/payroll-presentation');
const start='2026-11-01',end='2026-11-30',date='2026-11-16';
const origin={id:801,date:'2026-11-09',category:'Mines Penjualan',description:'Mines',type:'DEBIT',amount:97000,payroll_kind:'MINES',employee_id:3};
const credit={id:802,date,category:'Tunjangan',description:'Minggu 2 [2026-11-09/2026-11-15] - Pelunasan Mines',type:'KREDIT',amount:97000,payroll_kind:'TUNJANGAN',employee_id:3,related_utility_id:801};
const transfer={id:803,date,category:'Tunjangan',description:'Minggu 2 [2026-11-09/2026-11-15]',type:'DEBIT',amount:23000,payroll_kind:'TUNJANGAN',employee_id:3};
let cash=[origin],priorPeriods=[],previousSettlements=[],snapshot=null,failSecond=false;
const attendance=['09','10','11','12','14','15'].map(d=>({date:`2026-11-${d}`,check_in:'13:30:00'}));
const db={transaction(fn){return (...args)=>{const before=cash.map(x=>({...x}));try{return fn(...args)}catch(e){cash=before;throw e}}},prepare(sql){return{
  get(...args){
    if(sql.includes('FROM payroll p')&&sql.includes('NOT EXISTS'))return null;
    if(sql.includes('FROM employees WHERE id = ?'))return {id:3,name:'Iki',meal_rate:10000,transport_rate:10000};
    if(sql.includes("status = 'PAID' AND period_end >= ?"))return null;
    if(sql.includes('FROM payroll_utility_settlements ps'))return {amount:0};
    if(sql.includes('SELECT payload FROM payroll_snapshots'))return snapshot;
    if(sql.includes('FROM utilities WHERE id'))return cash.find(r=>String(r.id)===String(args[0]));
    throw Error('Unhandled get: '+sql);
  },
  all(...args){
    if(sql.includes('FROM utilities WHERE employee_id'))return cash.filter(r=>String(r.employee_id)===String(args[0])&&r.date<=args[1]);
    if(sql.includes('SELECT id, period_start, period_end FROM payroll'))return priorPeriods;
    if(sql.includes('FROM payroll_utility_settlements'))return previousSettlements;
    if(sql.includes('FROM attendance'))return attendance.filter(r=>r.date>=args[1]&&r.date<=args[2]);
    if(sql.includes('WHERE related_utility_id=?'))return cash.filter(r=>String(r.related_utility_id)===String(args[0])&&r.type==='KREDIT');
    if(sql.includes('FROM utilities WHERE date BETWEEN'))return cash.filter(r=>r.date>=args[0]&&r.date<=args[1]).map(r=>({...r,allowance_offset:isAllowanceOffset(r,cash.find(s=>s.id===r.related_utility_id))}));
    throw Error('Unhandled all: '+sql);
  },
  run(...args){
    bindSql(sql,args);
    if(sql.includes('INSERT INTO utilities (date, description')){
      const [date,description,category,type,amount,employee_id,created_by,payroll_kind,related_utility_id]=args;
      const id=Math.max(...cash.map(r=>r.id))+1;cash.push({id,date,description,category,type,amount,employee_id,created_by,payroll_kind,related_utility_id});return {lastInsertRowid:id};
    }
    if(sql.includes('INSERT INTO utilities (date,description')){
      if(failSecond)throw Error('second insert failed');
      const [date,description,amount,employee_id,created_by]=args;
      const id=Math.max(...cash.map(r=>r.id))+1;cash.push({id,date,description,category:'Tunjangan',type:'DEBIT',amount,employee_id,created_by,payroll_kind:'TUNJANGAN'});return {lastInsertRowid:id};
    }
    throw Error('Unhandled run: '+sql);
  }
}}};
const ledger=()=>utilityLedger(db,3,start,end);
const weekly=x=>weeklyAllowanceStatement({db,employeeId:3,periodStart:start,periodEnd:end,mealRate:10000,transportRate:10000,bookedMealTotal:60000,bookedTransportTotal:60000,utilityItems:x.utilityDeductionItems});
assert.equal(isAllowanceOffset(credit,origin),true);
assert.equal(isAllowanceOffset({...credit,payroll_kind:'AUTO'},origin),true);
assert.equal(isAllowanceOffset({...credit,employee_id:4},origin),false);
assert.equal(isAllowanceOffset({...credit,related_utility_id:803},transfer),false);
assert.equal(isAllowanceOffset(credit,{...origin,category:'Tunjangan',payroll_kind:'AUTO'}),false);
assert.equal(isAllowanceOffset(credit,{...origin,payroll_kind:'NON_PAYROLL'}),false);
assert.equal(isAllowanceOffset(credit,{...origin,payroll_kind:'LAINNYA'}),true);
assert.match(nonCashSql(),/allowance_source\.employee_id=utilities\.employee_id/);
assert.equal(bindSql(`SELECT ${nonCashSql()} FROM utilities WHERE date BETWEEN ? AND ?`,[start,end]).values.length,2);
// Real route handler with fake transaction; no second write if remaining transfer = 0.
const routes=new Map();const router={ use() { return this; } };for(const m of ['get','post','put','delete'])router[m]=(url,...handlers)=>routes.set(m+' '+url,handlers.at(-1));
const file=path.resolve(__dirname,'../src/routes/admin.js');const native=Module.createRequire(file);const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
const mocks={express:{Router:()=>router},bcryptjs:{},dayjs:()=>({}),'../db':{db,getSetting(){},getAllSettings(){},setSetting(){}},'../middleware/rbac':{requirePermission:()=>()=>{},requireAuth:()=>{}},'../services/payroll':{},'../services/audit':{logAudit(){}},'../services/csv':{},'../services/excel':{},'../services/payslip':{},'../services/attendance':{refreshUnpaidPayrollForAttendance(){}},'../services/reporting':{},'../services/stock-reconciliation':{},'../services/material-sales':{},'../services/utilities-filters':{},'../services/payment-status':{},'../services/owner-finance':{checkUtilityAdvance(){},deleteUtilityAdvance(){}}};
m.require=n=>n in mocks?mocks[n]:native(n);m._compile(fs.readFileSync(file,'utf8'),file);
const create=routes.get('post /utilities');
function call(body){let result,code=200;create({body,session:{userId:1}}, {status(n){code=n;return this},json(v){result=v}});return {result,code};}
const body={date,description:'Pelunasan Mines',category:'Tunjangan',type:'KREDIT',amount:97000,employee_id:3,payroll_kind:'AUTO',related_utility_id:801,allowance_week:2,allowance_cash_amount:23000,allowance_expected_linked_total:0};
assert.equal(call({...body,allowance_cash_amount:24000}).code,400);
assert.equal(cash.length,1);assert.equal(call({...body,amount:98000}).code,400);
failSecond=true;assert.equal(call(body).code,400);assert.equal(cash.length,1,'atomic rollback');failSecond=false;
let result=call(body);assert.equal(result.code,200,JSON.stringify(result));assert.equal(result.result.cashUtilityId,803);assert.equal(cash.length,3);assert.equal(cash[1].payroll_kind,'TUNJANGAN');assert.equal(cash[2].amount,23000);assert.equal(call(body).code,400,'stale duplicate rejected');
let x=ledger(),w=weekly(x);assert.equal(x.byKind.MINES,0);assert.equal(x.byKind.TUNJANGAN,120000);assert.equal(x.utilitiesDeductionTotal,120000);assert.equal(x.utilityCreditTotal,0);assert.equal(w.prepaidTotal,120000);assert.equal(w.cashPaidTotal,23000);assert.equal(w.offsetTotal,97000);assert.equal(w.weeks[1].paid,120000);assert.equal(w.weeks[1].offsetPaid,97000);assert.equal(w.remainingWeekly,0);
let d=dashboardExpenseDetails(db,start,end,{entries:[]});assert.equal(d.utilitiesNet,120000);assert.equal(dashboardExpenseDetails(db,date,date,{entries:[]}).utilitiesNet,23000);assert.equal(d.rows.some(r=>r.id==='utility:802'),false);
let capped=capUtilitySettlement(x,400000);assert.equal(capped.utilitiesDeductionTotal,120000);
let statement=debtStatement(x,capped);assert.equal(statement.find(r=>r.kind==='MINES').allowanceRepayment,97000);assert.equal(statement.find(r=>r.kind==='MINES').remaining,0);
const slip={payslipFormatVersion:3,payrollId:40,employeeName:'Iki',periodStart:start,periodEnd:end,baseTotal:300000,mealTotal:60000,transportTotal:60000,netPay:300000,utilitiesDeductionTotal:120000,utilitiesByKind:capped.byKind,weeklyAllowance:w,debtStatement:statement,utilityDeductionItems:x.utilityDeductionItems};
assert.equal(summaryForPayslip(slip).settled,120000);assert.equal(summaryForPayslip(slip).debtApplied,0);assert.equal(payslipWorkbook(slip)[1].rows[1].offset,97000);assert.equal(payslipWorkbook(slip)[1].rows[1].cash,23000);
// Genuine Tunjangan refund is cash and reduces only cash paid, not noncash offsets.
cash.push({id:804,date:'2026-11-17',type:'KREDIT',category:'Tunjangan',payroll_kind:'TUNJANGAN',amount:3000,employee_id:3,related_utility_id:803});x=ledger();w=weekly(x);assert.equal(w.cashPaidTotal,20000);assert.equal(w.offsetTotal,97000);assert.equal(w.prepaidTotal,117000);assert.equal(x.byKind.MINES,0);assert.equal(x.byKind.TUNJANGAN,117000);assert.equal(dashboardExpenseDetails(db,'2026-11-17','2026-11-17',{entries:[]}).utilitiesNet,-3000);
// If cash remainder has not been paid, don't manufacture a cash entry.
cash=[origin];result=call({...body,allowance_cash_amount:0});assert.equal(result.code,200);assert.equal(cash.length,2);assert.equal(result.result.cashUtilityId,null);x=ledger();w=weekly(x);assert.equal(w.remainingWeekly,23000);assert.equal(w.cashPaidTotal,0);assert.equal(w.offsetTotal,97000);
// Future carry must not silently reinterpret old PAID snapshot settlements.
priorPeriods=[{id:40,period_start:start,period_end:end}];previousSettlements=[];assert.throws(()=>utilityLedger(db,3,'2026-12-01','2026-12-31'),/audit settlement historis/);snapshot={payload:{utilityDeductionItems:x.utilityDeductionItems}};assert.equal(utilityLedger(db,3,'2026-12-01','2026-12-31').opening.MINES,0);
console.log('PASS linked Tunjangan offset: actual POST, atomic rollback, stale requests, source and allowance caps, actual refunds, payroll and dashboard, workbook, historical snapshot guard.');
