'use strict';
// Fictional data from CONTOH_PAYSLIP_MAHADIMSUM_DETAIL_HAK.pdf (approved design).
const dates=['02','03','04','05','06','07','09','10'].map(d=>'2026-11-'+d);
module.exports={payslipFormatVersion:3,employeeName:'Contoh Pegawai',employeeId:'SIM-01',payrollId:'SIM-001',status:'PAID',periodStart:'2026-11-01',periodEnd:'2026-11-30',
  workedDays:8,baseDailyRate:50000,dailyNormalMinutes:480,baseTotal:400000,mealDailyRate:10000,transportDailyRate:10000,mealTotal:80000,transportTotal:80000,
  overtimeRatePerHour:5000,overtimeTotal:10000,overtimePaidMinutes:120,totalActualMinutes:3960,totalLateMinutes:60,totalCreditedMinutes:3900,totalRegularMinutes:3780,totalOvertimeMinutes:120,
  bonusAmount:25000,bonusThreshold:100,bonusDays:[{date:dates[0],pcs:105},{date:dates[1],pcs:112}],bonusTotal:50000,
  lateDeductionTotal:6250,utilitiesDeductionTotal:200000,netPay:413750,utilitiesByKind:{TUNJANGAN:120000,KASBON:80000,MINES:0,LAINNYA:0},
  weeklyAllowance:{weeklyTotal:160000,prepaidTotal:120000,offsetTotal:20000,cashPaidTotal:100000,remainingWeekly:40000,offsetByKind:{MINES:20000},weeks:[
    {number:1,from:'2026-11-02',to:'2026-11-08',days:6,dates:dates.slice(0,6),meal:60000,transport:60000,total:120000,paid:120000,offsetPaid:20000},
    {number:2,from:'2026-11-09',to:'2026-11-15',days:2,dates:dates.slice(6),meal:20000,transport:20000,total:40000,paid:0,offsetPaid:0}]},
  debtStatement:[{kind:'KASBON',label:'Kasbon',opening:100000,charges:0,cashRepayment:0,allowanceRepayment:0,due:100000,deducted:80000,remaining:20000},
    {kind:'MINES',label:'Mines Penjualan',opening:0,charges:20000,cashRepayment:0,allowanceRepayment:20000,due:0,deducted:0,remaining:0}],
  utilityDeductionItems:[{date:'2026-11-04',type:'DEBIT',description:'Mines Penjualan',amount:20000},{date:'2026-11-09',type:'KREDIT',allowanceOffset:true,description:'Pelunasan Mines',amount:-20000},{date:'2026-11-09',type:'PENYELESAIAN_TUNJANGAN',description:'Mines diselesaikan',amount:20000},{date:'2026-11-09',type:'DEBIT',description:'Transfer tunjangan mingguan',amount:100000},{type:'SALDO',description:'Kasbon periode sebelumnya',amount:100000},{type:'DITUNDA',description:'Sisa Kasbon periode berikutnya',amount:-20000}],
  dailyBreakdown:dates.map((date,i)=>{const ot=i<2,late=i===2||i===3;return {date,checkIn:late?'14:00':'13:30',checkOut:ot?'22:30':late?'22:00':'21:30',status:late?'LATE':'PRESENT',actualMinutes:ot?540:480,lateMinutes:late?30:0,creditedMinutes:ot?540:late?450:480,regularMinutes:late?450:480,overtimeEligibleMinutes:ot?60:0,overtimePaidMinutes:ot?60:0};})};
