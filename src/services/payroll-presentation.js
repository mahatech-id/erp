'use strict';
// Shared view model for new payslips and workbook exports. Amounts are signed
// in payroll calculations; never infer actual transfer from entitlement.
const DEBT_KINDS=['KASBON','MINES','LAINNYA'];
const LABEL={KASBON:'Kasbon',MINES:'Mines Penjualan',LAINNYA:'Tagihan lainnya'};
function debtStatement(raw, applied) {
  return DEBT_KINDS.map(kind=>{
    const items=raw.utilityDeductionItems.filter(i=>i.payrollKind===kind);
    const opening=Number(raw.opening[kind]||0);
    const charges=items.filter(i=>i.type==='DEBIT').reduce((n,i)=>n+Number(i.amount||0),0);
    const cashRepayment=items.filter(i=>i.type==='KREDIT'&&!i.allowanceOffset).reduce((n,i)=>n-Number(i.amount||0),0);
    const allowanceRepayment=items.filter(i=>i.allowanceOffset).reduce((n,i)=>n-Number(i.amount||0),0);
    const due=Number(raw.byKind[kind]||0),deducted=Number(applied.byKind[kind]||0);
    return {kind,label:LABEL[kind],opening,charges,cashRepayment,allowanceRepayment,due,deducted,remaining:due-deducted};
  });
}
function summaryForPayslip(data) {
  const weekly=data.weeklyAllowance||{};
  const rights=Number(data.mealTotal||0)+Number(data.transportTotal||0);
  const settled=Number(weekly.prepaidTotal||0);
  const offset=Number(weekly.offsetTotal||0);
  const cash=Number(weekly.cashPaidTotal??(settled-offset));
  const gross=['baseTotal','mealTotal','transportTotal','bonusTotal','overtimeTotal','historicalAllowancePaidWithPayroll'].reduce((n,k)=>n+Number(data[k]||0),0);
  const late=Number(data.lateDeductionTotal||0);
  const utilities=Number(data.utilitiesDeductionTotal||0);
  const allowanceApplied=Number(data.utilitiesByKind?.TUNJANGAN??settled);
  return {rights,offset,cash,settled,remaining:rights-settled,gross,late,afterAdjustment:gross-late,
    allowanceApplied,debtApplied:utilities-allowanceApplied,utilities,netPay:Number(data.netPay||0),
    debtStatement:data.debtStatement||[],offsetByKind:weekly.offsetByKind||{},
    isLegacy:!data.payslipFormatVersion};
}
function itemLabel(i) {
  if(i.allowanceOffset)return 'Pelunasan utang via tunjangan (non-kas)';
  if(i.type==='PENYELESAIAN_TUNJANGAN')return 'Hak tunjangan diselesaikan (non-kas)';
  if(i.type==='SALDO')return 'Saldo sebelumnya';
  if(i.type==='DITUNDA')return 'Potongan ditunda';
  if(i.type==='PENYESUAIAN_NON_KAS')return 'Penyesuaian perhitungan';
  return i.type==='KREDIT'?'Pengembalian aktual':i.type==='DEBIT'?'Tagihan / pembayaran':'Rincian';
}
function payslipWorkbook(data) {
  const s=summaryForPayslip(data);
  const cols=(pairs)=>pairs.map(([header,key,width])=>({header,key,width}));
  const summary=[['Pegawai',data.employeeName],['Periode',`${data.periodStart} – ${data.periodEnd}`],['ID Payroll',data.payrollId],
    ['Hari hadir',data.workedDays],['Gaji Pokok',Number(data.baseTotal||0)],['Uang makan',Number(data.mealTotal||0)],['Uang transport',Number(data.transportTotal||0)],
    ['Bonus',Number(data.bonusTotal||0)],['Lembur',Number(data.overtimeTotal||0)],['Penghasilan kotor',s.gross],['Penyesuaian gaji pokok',-s.late],
    ['Tunjangan ditransfer (bersih)',s.cash],['Tunjangan diselesaikan melalui utang',s.offset],['Total hak tunjangan diselesaikan',s.settled],['Sisa hak tunjangan sebelum payroll',s.remaining],
    ['Tunjangan diperhitungkan pada payroll',-s.allowanceApplied],['Potongan utang / utilities lain',-s.debtApplied],['TAKE HOME PAY',s.netPay],
    ['Transfer Payroll aktual (jika tercatat)',data.bankTransferAmount??'Belum tersedia']];
  if(s.isLegacy)summary.push(['Catatan','Arsip historis; rincian yang belum tersimpan tidak direkonstruksi.']);
  return [
    {name:'Ringkasan',columns:cols([['Keterangan','label',46],['Nilai','value',30]]),rows:summary.map(([label,value])=>({label,value}))},
    {name:'Tunjangan Mingguan',columns:cols([['Minggu','number',12],['Awal','from',15],['Akhir','to',15],['Hari','days',10],['Hak','total',18],['Non-kas','offset',18],['Kas bersih','cash',18],['Sisa','remaining',18]]),rows:(data.weeklyAllowance?.weeks||[]).map(w=>({...w,offset:Number(w.offsetPaid||0),cash:Number(w.paid||0)-Number(w.offsetPaid||0),remaining:Number(w.total||0)-Number(w.paid||0)}))},
    {name:'Saldo Utang',columns:cols([['Jenis','label',22],['Saldo awal','opening',18],['Tagihan baru','charges',18],['Pelunasan kas','cashRepayment',18],['Pelunasan via tunjangan','allowanceRepayment',24],['Sisa sebelum payroll','due',24],['Potongan payroll','deducted',20],['Saldo akhir','remaining',18]]),rows:s.debtStatement},
    {name:'Utilities',columns:cols([['Tanggal','date',15],['Kategori','category',25],['Keterangan','description',52],['Perlakuan','treatment',44],['Nominal perhitungan','amount',22],['Referensi','relatedUtilityId',15]]),rows:(data.utilityDeductionItems||[]).map(i=>({...i,treatment:itemLabel(i)}))},
    {name:'Kehadiran',columns:cols([['Tanggal','date',15],['Clock In','checkIn',14],['Clock Out','checkOut',14],['Status','status',15],['Aktual (menit)','actualMinutes',18],['Telat (menit)','lateMinutes',18],['Diakui (menit)','creditedMinutes',18],['Reguler (menit)','regularMinutes',18],['Lembur dibayar (menit)','overtimePaidMinutes',25]]),rows:data.dailyBreakdown||[]},
  ];
}
module.exports={debtStatement,summaryForPayslip,itemLabel,payslipWorkbook};
