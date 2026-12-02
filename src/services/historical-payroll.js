'use strict';
/** Targeted, idempotent historical reconciliation for Iki September 2026.
 * DOES NOT call the current payroll formula to determine the historical NET.
 * Attendance appendix uses actual Clock In/Out; September's original 12h OT
 * is preserved separately and explicitly labelled as the Excel legacy total.
 */
const {db}=require('../db');
const {logAudit}=require('./audit');
const {attendanceSummaryForPeriod}=require('./payroll');
const PERIOD_START='2026-09-01', PERIOD_END='2026-09-30', NET=899000;
function expectedEmployee() {
 const rows=db.prepare("SELECT id,name FROM employees WHERE LOWER(TRIM(name))='iki'").all();
 if(rows.length!==1)throw Error('Pegawai Iki harus ditemukan tepat satu di master Karyawan.');
 return rows[0];
}
function recordSeptemberIki(actorId,confirmation) {
 if(confirmation!=='SAYA_KONFIRMASI_SUDAH_DIBAYAR')throw Error('Konfirmasi eksplisit bahwa transfer Rp899.000 benar-benar sudah dibayarkan diperlukan.');
 const employee=expectedEmployee();
 const lock=db.prepare('SELECT id FROM employees WHERE id=? FOR UPDATE').get(employee.id);
 if(!lock)throw Error('Pegawai tidak ditemukan.');
 const old=db.prepare("SELECT * FROM payroll WHERE employee_id=? AND period_start<=? AND period_end>=? AND status<>'CANCELED' ORDER BY id DESC")
 .all(employee.id,PERIOD_END,PERIOD_START);
 if(old.length){
   if(old.length===1&&old[0].status==='PAID'&&Number(old[0].net_pay)===NET){
     const snap=db.prepare('SELECT payload FROM payroll_snapshots WHERE payroll_id=?').get(old[0].id);
     const payload=snap&&(typeof snap.payload==='string'?JSON.parse(snap.payload):snap.payload);
     if(payload?.historicalImport===true&&payload?.periodStart===PERIOD_START)
       return {ok:true,alreadyImported:true,payrollId:old[0].id,netPay:NET,payslipUrl:`/api/admin/payroll/${old[0].id}/payslip`};
   }
   throw Error(`Payroll September sudah ada (#${old[0].id}, status ${old[0].status}). Audit dan rekonsiliasi manual; tidak ditimpa otomatis.`);
 }
 const later=db.prepare("SELECT id FROM payroll WHERE employee_id=? AND period_start>? AND status='PAID' ORDER BY period_start LIMIT 1")
   .get(employee.id,PERIOD_END);
 if(later)throw Error(`Ada Payroll PAID bulan sesudah September (#${later.id}). Tidak boleh menyisipkan settlement historis secara mundur; audit terlebih dahulu.`);
 const summary=attendanceSummaryForPeriod(employee.id,PERIOD_START,PERIOD_END);
 if(summary.workedDays!==23||summary.totalLateMinutes!==164)
   throw Error(`Absensi belum cocok: ${summary.workedDays} hadir, ${summary.totalLateMinutes} menit telat. Wajib 23/164. Jalankan SQL inject absensi terlebih dahulu.`);
 const dates=new Set(summary.dailyBreakdown.map(r=>r.date));
 if(dates.has('2026-09-04')||dates.has('2026-09-13'))throw Error('4 Sep SAKIT dan 13 Sep IZIN tidak boleh masuk hari hadir.');
 const absence=db.prepare("SELECT date,status FROM attendance WHERE employee_id=? AND date IN ('2026-09-04','2026-09-13')").all(employee.id);
 if(absence.length!==2||absence.find(a=>a.date==='2026-09-04')?.status!=='SAKIT'||absence.find(a=>a.date==='2026-09-13')?.status!=='IZIN')throw Error('Status SAKIT 4 Sep dan IZIN 13 Sep belum tercatat. Jalankan SQL inject revisi terbaru.');
 const sep25=summary.dailyBreakdown.find(r=>r.date==='2026-09-25');
 if(!sep25||!String(sep25.checkIn).startsWith('13:30'))throw Error('Absensi 25 September harus Clock In 13:30.');
 // Snapshot matches actual transfer, with weekly allowances excluded from this payslip
 // except week 4 paid within the Rp899.000 bank transfer.
 const snapshot={payrollId:null,employeeName:employee.name,periodStart:PERIOD_START,periodEnd:PERIOD_END,
  status:'PAID',...summary,
  historicalImport:true, snapshotVersion:3,historicalSickDays:1,historicalLeaveDays:1,
  historicalOvertimeMinutes:720,
  overtimePaidMinutes:720,
  historicalNote:'Payroll historis September 2026 mengikuti Excel asli: 12 jam lembur. Tabel kehadiran mengikuti formula aplikasi baru; jumlah OT per hari pada tabel dapat berbeda dari 12 jam historis. Potongan telat Excel Rp18.000 (164 menit).',
  baseDailyRate:50000,baseTotal:1150000,mealTotal:0,transportTotal:0,
  historicalAllowancePaidWithPayroll:120000,historicalAllowanceAlreadyPaid:300000,
  bonusTotal:0,overtimeRatePerHour:5000,overtimeTotal:60000,lateDeductionTotal:18000,
  utilitiesDeductionTotal:413000,utilityDeductionItems:[
   {date:PERIOD_END,type:'DEBIT',category:'Kasbon September',description:'Potongan sesuai Excel; pelunasan internal payroll historis',payrollKind:'KASBON',amount:357000},
   {date:PERIOD_END,type:'DEBIT',category:'Mines September',description:'Potongan sesuai Excel; pelunasan internal payroll historis',payrollKind:'MINES',amount:56000}],
  netPay:NET,bankTransferAmount:NET,
  historicalUtilityNote:'Tunjangan total Rp420.000: Rp300.000 telah dibayarkan terpisah Minggu 1-3; Rp120.000 Minggu 4 termasuk transfer payroll Rp899.000. Bukan pembayaran tambahan.',
 };
 const recomputed=1150000+60000+120000-18000-357000-56000;
 if(recomputed!==NET)throw Error('Verifikasi nominal historis gagal.');
 const info=db.prepare(`INSERT INTO payroll(employee_id,period_start,period_end,base_total,meal_total,transport_total,bonus_total,overtime_total,late_deduction_total,utilities_deduction_total,net_pay,status,approved_by,bank_transfer_amount)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,'PAID',?,?)`)
   .run(employee.id,PERIOD_START,PERIOD_END,1150000,0,0,0,60000,18000,413000,NET,actorId,NET);
 const payrollId=info.lastInsertRowid;
 snapshot.payrollId=payrollId;
 db.prepare(`INSERT INTO payroll_snapshots(payroll_id,payload,paid_at) VALUES (?,?::jsonb,NOW())`).run(payrollId,JSON.stringify(snapshot));
 for(const [kind,amount] of [['KASBON',357000],['MINES',56000]])
   db.prepare(`INSERT INTO payroll_utility_settlements(payroll_id,employee_id,payroll_kind,amount_signed,period_start,period_end)
    VALUES(?,?,?,?,?,?)`).run(payrollId,employee.id,kind,amount,PERIOD_START,PERIOD_END);
 logAudit({actorId,action:'CREATE',module:'historical_payroll',recordId:payrollId,newValue:{employeeId:employee.id,periodStart:PERIOD_START,netPay:NET,kasbon:357000,mines:56000,allowanceInPayroll:120000,source:'September Excel PAID, manual confirmed',noSyntheticCredit:true}});
 return {ok:true,alreadyImported:false,payrollId,netPay:NET,payslipUrl:`/api/admin/payroll/${payrollId}/payslip`};
}
const importSeptemberIki=db.transaction(recordSeptemberIki);
module.exports={importSeptemberIki,recordSeptemberIki};
