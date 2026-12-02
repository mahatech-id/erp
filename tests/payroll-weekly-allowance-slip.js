const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {splitMonthWeeks,weeklyAllowanceStatement}=require('../src/services/payroll-weekly-allowance');
const weeks=splitMonthWeeks('2026-10-01','2026-10-31');
assert.deepEqual(weeks,[
  {number:1,from:'2026-09-29',to:'2026-10-05'},
  {number:2,from:'2026-10-06',to:'2026-10-12'},
  {number:3,from:'2026-10-13',to:'2026-10-19'},
  {number:4,from:'2026-10-20',to:'2026-10-31'},
]);
const days=[
  '2026-09-29','2026-09-30','2026-10-01','2026-10-02','2026-10-03','2026-10-04',
  '2026-10-06','2026-10-07','2026-10-08','2026-10-09','2026-10-10','2026-10-11',
  '2026-10-21','2026-10-22','2026-10-24','2026-10-25','2026-10-26','2026-10-27','2026-10-28','2026-10-29',
];
const rows=days.map(date=>({date,check_in:'13:30:00'}));
let queryCount=0;
const db={prepare(sql){
  assert.match(sql,/FROM attendance/);queryCount++;
  return {all(id,from,to){
    assert.equal(id,3);assert.equal(from,'2026-09-29');assert.equal(to,'2026-10-31');
    return rows;
  }};
}};
const utilityItems=[
  {id:1,date:'2026-10-06',type:'DEBIT',payrollKind:'TUNJANGAN',category:'Tunjangan',description:'UM & Transport Iki Minggu 1',amount:121000},
  {id:2,date:'2026-10-18',type:'DEBIT',payrollKind:'TUNJANGAN',category:'Tunjangan',description:'UM & Transport Iki Minggu 2',amount:121000},
  {id:3,date:'2026-10-20',type:'DEBIT',payrollKind:'KASBON',category:'Kasbon',description:'Kasbon Pegawai',amount:200000}
];
const x=weeklyAllowanceStatement({db,employeeId:3,periodStart:'2026-10-01',periodEnd:'2026-10-31',
  mealRate:10000,transportRate:10000,bookedMealTotal:180000,bookedTransportTotal:180000,utilityItems});
assert.equal(queryCount,1);
assert.deepEqual(x.weeks.map(w=>w.days),[6,6,0,8]);
assert.deepEqual(x.weeks.map(w=>w.total),[120000,120000,0,160000]);
assert.deepEqual(x.weeks.map(w=>w.paid),[121000,121000,0,0]);
assert.equal(x.weeklyTotal,400000);
assert.equal(x.prepaidTotal,242000);
assert.equal(x.remainingWeekly,158000);
assert.equal(x.bookedTotal,360000); // Caller supplied old calendar-month booked totals.
assert.equal(x.variance,40000); // Statement exposes difference for legacy payroll data.
assert.deepEqual(splitMonthWeeks('2026-09-01','2026-09-30').at(-1),
  {number:4,from:'2026-09-22',to:'2026-09-28'},
  'September 29-30 belongs ONLY to October allowance');
assert.deepEqual(splitMonthWeeks('2026-11-01','2026-11-30')[0],
  {number:0,from:'2026-11-01',to:'2026-11-01'},
  'October 27-31 must NOT be re-credited to November');
assert.deepEqual(x.priorMonthDates,['2026-09-29','2026-09-30']);
assert.equal(x.weeks[3].status,'Belum dibayar - bersama gaji');
// No automatically created repayment or Cash: this is purely a view of data.
assert.equal(rows.length,20);
assert.equal(utilityItems.length,3);
const root=path.resolve(__dirname,'..');
const pdf=fs.readFileSync(path.join(root,'src/services/payslip.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
const payroll=fs.readFileSync(path.join(root,'src/services/payroll.js'),'utf8');
assert.match(pdf,/RINCIAN UM & TRANSPORT PER MINGGU/);
assert.match(pdf,/Minggu \$\{week.number\}/);
assert.match(pdf,/Sudah dibayar terpisah/);
assert.match(pdf,/Selisih terhadap hak tunjangan pada payroll bulanan/);
assert.match(html,/Rincian UM & Transport per minggu/);
assert.match(html,/Sisa tunjangan menurut rincian mingguan/);
assert.match(payroll,/weeklyDates:weeklyAllowance/);
console.log('PASS rincian tunjangan Oktober; tidak ganda Sep/Nov; formula payroll memakai mingguan');

// November policy: calendar weeks start Monday and finish Sunday, even for
// mid-month preview. A payment on the following Monday belongs to that week.
const novemberAttendance=['02','03','06','09','10','11','12','14','15','30'].map(d=>({date:`2026-11-${d}`,check_in:'13:30:00'}));
const novDb={prepare(){return {all(id,from,to){return novemberAttendance.filter(r=>r.date>=from&&r.date<=to)}}}};
const payments=[
 {id:100,date:'2026-11-09',type:'DEBIT',payrollKind:'TUNJANGAN',amount:60000,description:'Minggu 1 [2026-11-02/2026-11-08]'},
 {id:101,date:'2026-11-16',type:'PENYELESAIAN_TUNJANGAN',payrollKind:'TUNJANGAN',amount:97000,settledDebtKind:'MINES',description:'Minggu 2 [2026-11-09/2026-11-15]'},
 {id:102,date:'2026-11-16',type:'DEBIT',payrollKind:'TUNJANGAN',amount:23000,description:'Minggu 2 [2026-11-09/2026-11-15]'},
];
const simulate=(periodStart,periodEnd)=>weeklyAllowanceStatement({db:novDb,employeeId:3,periodStart,periodEnd,mealRate:10000,transportRate:10000,utilityItems:payments});
let mid=simulate('2026-11-01','2026-11-15');
assert.deepEqual(mid.weeks.map(w=>[w.number,w.from,w.to,w.days]),[[1,'2026-11-02','2026-11-08',3],[2,'2026-11-09','2026-11-15',6]]);
assert.equal(mid.weeklyTotal,180000);assert.equal(mid.weeks[1].paid,0,'Nov16 settlement not prematurely shown as paid on Nov15');
mid=simulate('2026-11-01','2026-11-16');assert.equal(mid.weeks[1].paid,120000);assert.equal(mid.weeks[1].offsetPaid,97000);assert.equal(mid.weeks[1].paid-mid.weeks[1].offsetPaid,23000);assert.equal(mid.remainingWeekly,0);
const nov=simulate('2026-11-01','2026-11-30'),dec=simulate('2026-12-01','2026-12-31');
assert.equal(nov.weeklyTotal,180000);assert.equal(dec.weeklyTotal,20000);assert.deepEqual(dec.priorMonthDates,['2026-11-30']);
assert.equal(simulate('2026-11-30','2026-11-30').weeklyTotal,0,'No fallback to calendar-month allowance on carry day');
assert.deepEqual(splitMonthWeeks('2027-03-01','2027-03-31').map(w=>w.number),[1,2,3,4,5],'Months with five payout Mondays have five weeks');
novemberAttendance.push({date:'2026-11-01',check_in:'13:30'});
assert.equal(simulate('2026-11-01','2026-11-15').weeks[0].number,0,'Nov 1 transition preserved only if attendance exists');
assert.equal(simulate('2026-11-01','2026-11-15').weeklyTotal,200000);
console.log('PASS November Monday-Sunday: 3 + 6 days; Nov16 offset 97k + transfer 23k; no early settlement, November/December carry and five-week month.');
