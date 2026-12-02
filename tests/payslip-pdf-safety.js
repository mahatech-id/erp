const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

const payslipFile = path.join(__dirname, '..', 'src', 'services', 'payslip.js');
let throwOnText = false;
class FakePDFDocument extends EventEmitter {
  constructor() { super(); this.y = 46; this.x = 48; this.page = {height:842}; this.pages = 1; }
  fillColor(){return this;} font(){return this;} fontSize(){return this;} moveDown(v=1){this.y+=v*10;return this;}
  strokeColor(){return this;} lineWidth(){return this;} moveTo(){return this;} lineTo(){return this;} stroke(){return this;}
  rect(){return this;} fill(){return this;}
  heightOfString(str){return Math.max(12,String(str).length/35*11);}
  text(str, ...args) { if (throwOnText) throw new Error('PDF rendering failed'); this.y += 13; return this; }
  addPage(){this.pages++;this.y=46;return this;}
  bufferedPageRange(){return {count:this.pages};}
  switchToPage(){this.page={height:842};return this;}
  destroy(){}
  end(){process.nextTick(()=>{this.emit('data', Buffer.from('%PDF-1.4\nTESTPDF'));this.emit('end');});}
}
function loadWithMocks(filename, overrides) {
  const mod = new Module(filename, module); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = Module.createRequire(filename);
  mod.require = name => {
    if (name.endsWith('payslip-version.js')) { const err = new Error('Simulated missing payslip-version'); err.code = 'MODULE_NOT_FOUND'; throw err; }
    return overrides[name] || originalRequire(name);
  };
  mod._compile(fs.readFileSync(filename,'utf8'),filename);
  return mod.exports;
}
const {generatePayslipPdf,streamPayslipPdf} = loadWithMocks(payslipFile, {'pdfkit': FakePDFDocument});
const sample = {
  employeeName:'Pegawai Test', periodStart:'2026-10-01', periodEnd:'2026-10-31', status:'APPROVED',
  workedDays:1,totalActualMinutes:570,totalLateMinutes:15,totalCreditedMinutes:555,
  totalRegularMinutes:480,totalOvertimeMinutes:75,overtimePaidMinutes:60,
  baseDailyRate:100000,baseTotal:100000, mealTotal:10000,transportTotal:10000,bonusTotal:0,
  overtimeTotal:5000,overtimeRatePerHour:5000,lateDeductionTotal:0,
  utilitiesDeductionTotal:65000,netPay:60000,
  utilityDeductionItems:[
    {date:'2026-10-01',category:'Kasbon',description:'Kasbon Oktober',amount:50000},
    {date:'2026-10-02',category:'Utilities',description:'Kemasan',amount:15000}
  ],
  dailyBreakdown:[{date:'2026-10-01',checkIn:'13:45:00',checkOut:'23:15:00',status:'LATE',actualMinutes:570,lateMinutes:15,creditedMinutes:555,regularMinutes:480,overtimeEligibleMinutes:75,overtimePaidMinutes:60}]
};
(async () => {
  let headers = {};
  let payload = null;
  const res = {setHeader(k,v){headers[k] = v;},end(v){payload=v;}};
  const pending = streamPayslipPdf(res,sample);
  assert.deepEqual(headers,{},'headers must not be sent before PDF is ready');
  assert.equal(payload,null);
  await pending;
  assert.equal(headers['Content-Type'],'application/pdf');
  assert.equal(headers['X-Payslip-Renderer'],require('../src/services/payslip-version.js').PAYSLIP_RENDERER_VERSION);
  assert.equal(headers['Cache-Control'],'private, no-store');
  assert.equal(Number(headers['Content-Length']),payload.length);
  assert.ok(payload.subarray(0,5).equals(Buffer.from('%PDF-')));
  assert.match(headers['Content-Disposition'], /^attachment;/);
  headers={};
  await streamPayslipPdf(res,sample,{inline:true});
  assert.match(headers['Content-Disposition'], /^inline;/);
  assert.equal(headers['Content-Type'],'application/pdf');
  assert.equal(headers['X-Payslip-Renderer'],require('../src/services/payslip-version.js').PAYSLIP_RENDERER_VERSION);
  const server=fs.readFileSync(path.join(__dirname,'../src/server.js'),'utf8');
  const admin=fs.readFileSync(path.join(__dirname,'../src/routes/admin.js'),'utf8');
  assert.match(server,/payslipRendererVersion: PAYSLIP_RENDERER_VERSION/);
  assert.match(admin,/renderer: PAYSLIP_RENDERER_VERSION/);
  assert.match(admin,/logoSource: 'embedded-buffer'/);
  const staff=fs.readFileSync(path.join(__dirname,'../public/staff.html'),'utf8');
  assert.ok(staff.includes('Lihat PDF') && staff.includes('Unduh PDF') && staff.includes('?view=inline'));
  assert.ok(!staff.includes('Payslip tahun sebelumnya otomatis terhapus'));

  throwOnText = true;
  const res2 = {setHeader(){throw new Error('must not send headers on render error');},end(){throw new Error('must not send PDF on render error');}};
  await assert.rejects(() => streamPayslipPdf(res2,sample), /PDF rendering failed/);
  throwOnText = false;

  // Legacy PAID slip can be downloaded even when the additive snapshot migration was missed.
  const payrollFile = path.join(__dirname, '..', 'src', 'services', 'payroll.js');
  const fakeDb = { prepare(sql){return {
    get(){
      if (sql.includes('FROM payroll_snapshots')) { const e=new Error('relation "payroll_snapshots" does not exist');e.code='42P01';throw e; }
      if (sql.includes('FROM employees')) return {id:2,name:'Staff',base_salary:100000,meal_rate:0,transport_rate:0,overtime_rate:0};
      return null;
    },
    all(){return []},
    run(){return {changes:1}},
  };}, transaction:fn=>fn};
  const fakeDbModule = {db:fakeDb,getSetting:()=>null};
  const payroll = loadWithMocks(payrollFile, {'../db':fakeDbModule, './audit':{logAudit(){}}, './attendance-time':{
    actualWorkedMinutes(){return 0},creditedWorkMinutes(){return 0},calculateOvertimeMinutes(){return 0}
  }});
  const payrollRow = {id:123,employee_id:2,period_start:'2026-10-01',period_end:'2026-10-31',status:'PAID',net_pay:100000};
  const previousWarn=console.warn;let warning='';
  try {console.warn=(...args)=>{warning=args.join(' ')};
    const data=payroll.payslipDataForPayroll(payrollRow);
    assert.equal(data.legacyWithoutSnapshot,true);
    assert.equal(data.status,'PAID');
    assert.ok(warning.includes('payroll_snapshots'));
  } finally {console.warn=previousWarn}
  console.log('PASS PDF buffers before response, errors stay visible, legacy paid slips fallback safely');
})().catch(e=>{console.error(e);process.exitCode=1});
