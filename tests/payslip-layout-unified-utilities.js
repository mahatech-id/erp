const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const {EventEmitter} = require('node:events');

/** PDFKit-compatible geometry mock: inspect printed text and blank pages without DB access. */
let lastDoc;
class LayoutPDF extends EventEmitter {
  constructor(options) {
    super();this.x=48;this.y=46;this.page={height:842};this.fontSizeValue=10;
    this.records=[[]];this.pageIndex=0;this.options=options;this.images=[];this.fills=[];lastDoc=this;
  }
  font(n){this.fontName=n;return this;} fontSize(n){this.fontSizeValue=n;return this;} fillColor(n){this.color=n;return this;}
  image(file,x,y,options){this.images.push({file,x,y,options,page:this.pageIndex});return this;}
  strokeColor(){return this;}lineWidth(){return this;}moveTo(){return this;}lineTo(){return this;}stroke(){return this;}
  rect(x,y,w,h){this.rectangle={x,y,w,h};return this;}fill(){this.fills.push({...this.rectangle,color:this.color,page:this.pageIndex});return this;}
  heightOfString(s,{width=500}={}){const w=Math.max(10,width);return Math.max(1,Math.ceil(String(s).length / Math.max(1,Math.floor(w/(this.fontSizeValue*0.55))))) * (this.fontSizeValue*1.25);}
  text(str,x,y,opts){
    const explicit = typeof x==='number' && typeof y==='number';
    if(explicit){this.x=x;this.y=y;}else{opts=x && typeof x==='object' ? x : {};}
    const h=this.heightOfString(str,opts||{});
    const pos=this.y;
    if(pos+h>this.page.height-46+1)throw new Error('Unexpected PDFKit automatic overflow; check pagination');
    this.records[this.pageIndex].push({text:String(str),x:this.x,y:pos,font:this.fontName,size:this.fontSizeValue,color:this.color,width:opts?.width,align:opts?.align});
    this.y+=h;return this;
  }
  moveDown(n=1){this.y+=n*this.fontSizeValue*1.25;return this;}
  addPage(){this.records.push([]);this.pageIndex=this.records.length-1;this.y=46;this.x=48;return this;}
  bufferedPageRange(){return {count:this.records.length};}
  switchToPage(i){this.pageIndex=i;this.page={height:842};return this;}
  destroy(){}
  end(){process.nextTick(()=>{this.emit('data',Buffer.from('%PDF-1.4\nMock'));this.emit('end');});}
}
const file=path.join(__dirname,'../src/services/payslip.js');
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
const native=Module.createRequire(file);
m.require=n=>n==='pdfkit'?LayoutPDF:native(n);
m._compile(fs.readFileSync(file,'utf8'),file);
const {generatePayslipPdf,periodMonth,summaryRows}=m.exports;
assert.equal(periodMonth('2026-10-01','2026-10-31'),'Oktober 2026');
assert.equal(periodMonth('2026-12-28','2027-01-05'),'Desember 2026 - Januari 2027');
const standard = {
 employeeName:'Iki',periodStart:'2026-10-01',periodEnd:'2026-10-31',status:'PAID',
 paidAt:'2026-11-01T12:00:00',workedDays:2,totalActualMinutes:1140,totalLateMinutes:30,
 totalCreditedMinutes:1110,totalRegularMinutes:960,totalOvertimeMinutes:150,overtimePaidMinutes:120,
 baseDailyRate:100000,baseTotal:200000,mealTotal:20000,transportTotal:20000,
 bonusTotal:0,overtimeTotal:10000,overtimeRatePerHour:5000,lateDeductionTotal:0,
 utilitiesDeductionTotal:122000,netPay:128000,
 utilityDeductionItems:[
  {date:'2026-10-08',category:'Kasbon Pegawai',description:'Kasbon Keluar',amount:100000},
  {date:'2026-10-28',category:'Mines Penjualan',description:'Lupa Input Dimsum 6pcs',amount:22000},
 ],
 dailyBreakdown:[{date:'2026-10-08',checkIn:'13:45:00',checkOut:'23:15:00',status:'LATE',actualMinutes:570,lateMinutes:15,creditedMinutes:555,regularMinutes:480,overtimeEligibleMinutes:75,overtimePaidMinutes:60}]
};
(async()=>{
  await generatePayslipPdf(standard);
  const pages=lastDoc.records.map(x=>x.map(r=>r.text));
  assert.ok(pages.every(p=>p.length>1),'No empty pages');
  const text=pages.flat();
  const joined=text.join('\n');
  assert.ok(joined.includes('Oktober 2026'),'Period must be month, not daily range');
  assert.ok(!joined.includes('2026-10-01 s.d. 2026-10-31'));
  assert.ok(!joined.includes('Status pembayaran'));
  assert.ok(joined.includes('C. UTILITIES'));
  assert.ok(joined.includes('Utilities'));
  assert.ok(joined.includes('2026-10-08 | DEBIT | Kasbon Pegawai | Kasbon Keluar'));
  assert.ok(joined.includes('2026-10-28 | DEBIT | Mines Penjualan | Lupa Input Dimsum 6pcs'));
  assert.ok(joined.includes('Rp100.000') && joined.includes('Rp22.000'));
  assert.ok(joined.includes('Subtotal Utilities yang diperhitungkan pada gaji') && joined.includes('Rp122.000'));
  assert.ok(joined.includes('DETAIL KEHADIRAN'));
  assert.ok(joined.includes('Total jam kerja aktual'));
  assert.ok(!joined.includes('Durasi aktual'));
  assert.ok(!joined.includes('D. RINCIAN KEHADIRAN HARIAN'));
  assert.ok(!joined.includes('Keterlambatan telah diperhitungkan dalam jam kerja diakui dan tidak dipotong dua kali.'));
  const cPage=pages.findIndex(p=>p.includes('C. UTILITIES'));
  const dPage=pages.findIndex(p=>p.includes('DETAIL KEHADIRAN'));
  assert.ok(dPage>cPage,'Section D must always begin on a page after Section C');
  assert.ok(!pages[dPage].includes('GAJI BERSIH DITERIMA'),'Section C must not appear on the table page');
  for(const h of ['Tanggal','Clock In','Clock Out','Status','Aktual','Telat','Diakui','Reguler','Lebih','OT Bayar'])
    assert.ok(pages[dPage].includes(h),`Missing attendance table column: ${h}`);
  assert.ok(pages[dPage].includes('2026-10-08'),'Expected data row in attendance table');
  assert.ok(!joined.includes('RINCIAN KASBON / UTILITIES PER ITEM'));
  assert.ok(!joined.includes('E. RINCIAN KEHADIRAN'));
  assert.ok(text.findIndex(t=>t==='C. UTILITIES') < text.findIndex(t=>t.includes('Kasbon Keluar')));
  assert.ok(text.findIndex(t=>t.includes('Lupa Input')) < text.findIndex(t=>t==='DETAIL KEHADIRAN'));
  assert.equal(pages.length,4,'Short payslip: overview, rights appendix, Utilities appendix, attendance appendix');
  assert.ok(pages[1].includes('RINCIAN HAK / PENGHASILAN'));
  assert.ok(pages[1].includes('2 hari hadir x Rp100.000/hari = Rp200.000'));
  assert.ok(pages[1].includes('TOTAL HAK / PENGHASILAN (sesuai halaman ringkasan)'));
  assert.ok(pages[1].includes('Rp128.000'));
  const main=lastDoc.records[0];
  const earn=main.find(r=>r.text==='Penghasilan'),ded=main.find(r=>r.text==='Potongan');
  assert.ok(earn && ded && earn.y===ded.y && earn.x<ded.x,'Earnings and deductions must have aligned side-by-side headers');
  assert.ok(main.some(r=>r.text==='TAKE HOME PAY') && main.some(r=>r.text==='Rp128.000'));
  assert.equal(summaryRows(standard).gross,250000);
  assert.equal(summaryRows(standard).total,122000);
  assert.equal(summaryRows(standard).difference,0);
  assert.ok(Buffer.isBuffer(lastDoc.images[0].file),'PDFKit must receive logo bytes, not a filesystem path');
  const historic=summaryRows({...standard,historicalImport:true,mealTotal:0,transportTotal:0,historicalAllowancePaidWithPayroll:40000,historicalAllowanceAlreadyPaid:120000});
  assert.equal(historic.gross,250000,'Previously paid separate allowances must not be added again');
  assert.equal(historic.net,128000,'Historical stored net pay is unchanged');
  assert.equal(summaryRows({...standard,netPay:12345}).difference,-115655,'Historical discrepancy must stay visible, not rewrite net pay');
  // Weekly allowances must be itemized per week, not just the final remainder.
  const weekly={...standard,weeklyAllowance:{
    weeks:[
      {number:1,from:'2026-09-29',to:'2026-10-05',days:6,meal:60000,transport:60000,total:120000,paid:121000,status:'Dibayar terpisah',payments:[{date:'2026-10-06',amount:121000}]},
      {number:2,from:'2026-10-06',to:'2026-10-12',days:6,meal:60000,transport:60000,total:120000,paid:121000,status:'Dibayar terpisah',payments:[{date:'2026-10-18',amount:121000}]},
      {number:3,from:'2026-10-13',to:'2026-10-19',days:0,meal:0,transport:0,total:0,paid:0,status:'Tidak ada hak tunjangan',payments:[]},
      {number:4,from:'2026-10-20',to:'2026-10-31',days:8,meal:80000,transport:80000,total:160000,paid:0,status:'Belum dibayar - bersama gaji',payments:[]},
    ],weeklyTotal:400000,prepaidTotal:242000,remainingWeekly:158000,variance:40000,
  }};
  await generatePayslipPdf(weekly);
  const weekText=lastDoc.records.flat().map(x=>x.text).join('\n');
  for (const s of ['RINCIAN UM & TRANSPORT PER MINGGU','Minggu 1: 2026-09-29 s.d. 2026-10-05 (6 hari)',
    'Minggu 2: 2026-10-06 s.d. 2026-10-12 (6 hari)',
    'Minggu 3: 2026-10-13 s.d. 2026-10-19 (0 hari)',
    'Minggu 4: 2026-10-20 s.d. 2026-10-31 (8 hari)',
    'Total hak tunjangan menurut rincian minggu','Rp400.000',
    'Sudah dibayar terpisah (Utilities)','Rp242.000','Rp160.000',
    'Selisih pembayaran terhadap hak minggu ini','Rp1.000',
    'Dialokasikan bersama gaji bulanan (PAID)',
    'Selisih terhadap hak tunjangan pada payroll bulanan','Rp40.000',
    'C. UTILITIES','DETAIL KEHADIRAN']) assert.ok(weekText.includes(s),'Weekly PDF misses '+s);
  assert.ok(lastDoc.records.every(p=>p.length>1));
  // Ocong September: only actual ledger entries in the PDF. Internal balancing
  // never masquerades as DEBIT +10,000; payroll subtotal remains Rp0.
  const overcredit={...standard,employeeName:'OCONG',periodStart:'2026-09-01',periodEnd:'2026-09-30',
    utilitiesDeductionTotal:0,
    utilityDeductionItems:[
      {date:'2026-09-06',type:'DEBIT',category:'Mines Penjualan',description:'Mines Ocong',amount:10000},
      {date:'2026-09-07',type:'DEBIT',category:'Tunjangan',description:'Minggu 1',amount:80000},
      {date:'2026-09-14',type:'DEBIT',category:'Tunjangan',description:'Minggu 2',amount:110000},
      {date:'2026-09-15',type:'KREDIT',category:'Pelunasan Mines',description:'Ocong bayar',amount:-10000},
      {date:'2026-09-19',type:'KREDIT',category:'Tunjangan',description:'Pengembalian',amount:-200000},
      {date:'2026-09-30',type:'PENYESUAIAN_NON_KAS',category:'Penyesuaian payroll non-kas',description:'Penyeimbang internal',amount:10000},
    ]};
  await generatePayslipPdf(overcredit);
  const ocongText=lastDoc.records.flat().map(r=>r.text).join('\n');
  assert.ok(!ocongText.includes('PENYESUAIAN_NON_KAS') && !ocongText.includes('Penyeimbang internal'));
  assert.ok(ocongText.includes('KREDIT | Tunjangan | Pengembalian'));
  assert.ok(ocongText.includes('Subtotal Utilities yang diperhitungkan pada gaji'));
  assert.ok(ocongText.includes('Catatan rekonsiliasi: kelebihan KREDIT Tunjangan Rp10.000'));
  // Long month: pagination should not create an empty trailing/attachment page.
  const long={...standard,utilityDeductionItems:Array.from({length:40},(_,i)=>({
    date:`2026-10-${String((i%28)+1).padStart(2,'0')}`,category:i%2?'Mines Penjualan':'Kasbon Pegawai',
    description:'Penyesuaian operasional dengan keterangan yang agak panjang agar pembungkusan baris tetap aman',amount:1000
  })),utilitiesDeductionTotal:40000,
   dailyBreakdown:Array.from({length:25},(_,i)=>({...standard.dailyBreakdown[0],date:`2026-10-${String(i+1).padStart(2,'0')}`}))};
  await generatePayslipPdf(long);
  const longPages=lastDoc.records.map(r=>r.map(x=>x.text));
  assert.ok(longPages.length>=2,'Long payslip must paginate');
  assert.ok(longPages.every(p=>p.some(s=>!s.startsWith('MAHADIMSUM POS  |  '))),'No footer-only / empty pages');
  const firstD=longPages.findIndex(p=>p.includes('DETAIL KEHADIRAN'));
  assert.ok(firstD>=1,'Long payslip attendance must start on a subsequent page');
  assert.equal(longPages.filter(p=>p.includes('Tanggal') && p.includes('OT Bayar')).length,
    longPages.length-firstD,'Attendance column headers must be repeated on all appendix pages');
  assert.ok(longPages.slice(firstD+1).every(p=>p.includes('DETAIL KEHADIRAN (LANJUTAN)')),
    'Continuation pages must identify the section');
  const attendanceDates=longPages.slice(firstD).flat().filter(t=>/^2026-10-\d{2}$/.test(t));
  assert.equal(attendanceDates.length,25,'No duplicate, skipped or clipped attendance day rows');
  // New format uses a snapshot-safe payroll summary and detailed appendix.
  const modern={...standard,payslipFormatVersion:3,payrollId:40,baseDailyRate:50000,workedDays:8,
    baseTotal:400000,mealTotal:80000,transportTotal:80000,bonusTotal:0,overtimeTotal:0,
    lateDeductionTotal:243021,utilitiesDeductionTotal:316979,netPay:0,
    utilitiesByKind:{TUNJANGAN:120000,KASBON:196979,MINES:0,LAINNYA:0},
    weeklyAllowance:{weeklyTotal:160000,prepaidTotal:120000,offsetTotal:97000,cashPaidTotal:23000,remainingWeekly:40000,offsetByKind:{MINES:97000},weeks:[
      {number:1,from:'2026-11-01',to:'2026-11-07',days:6,total:120000,paid:120000,offsetPaid:97000},
      {number:2,from:'2026-11-08',to:'2026-11-14',days:2,total:40000,paid:0,offsetPaid:0}]},
    debtStatement:[{kind:'KASBON',label:'Kasbon',opening:438500,charges:0,cashRepayment:0,allowanceRepayment:0,due:438500,deducted:196979,remaining:241521},
      {kind:'MINES',label:'Mines Penjualan',opening:0,charges:97000,cashRepayment:0,allowanceRepayment:97000,due:0,deducted:0,remaining:0}],
    utilityDeductionItems:[{date:'2026-11-10',type:'DEBIT',amount:97000,description:'Mines',payrollKind:'MINES'},
      {id:802,date:'2026-11-15',type:'KREDIT',amount:-97000,description:'Lunas melalui tunjangan',payrollKind:'MINES',allowanceOffset:true},
      {type:'PENYELESAIAN_TUNJANGAN',amount:97000,description:'Mines diselesaikan',payrollKind:'TUNJANGAN'},
      {date:'2026-11-15',type:'DEBIT',amount:23000,description:'Transfer aktual',payrollKind:'TUNJANGAN'},
      {type:'SALDO',amount:438500,description:'Kasbon Oktober',payrollKind:'KASBON'},
      {type:'DITUNDA',amount:-241521,description:'Kasbon ditunda'}]};
  await generatePayslipPdf(modern);
  const modernPages=lastDoc.records.map(p=>p.map(r=>r.text));const combined=modernPages.flat().join('\n');
  assert.ok(modernPages[1].includes('RINCIAN HAK / PENGHASILAN'));
  assert.ok(modernPages[1].includes('Rp560.000'));
  const detailed={...modern,workedDays:8,mealTotal:100000,transportTotal:100000,bonusTotal:50000,overtimeTotal:15000,overtimePaidMinutes:120,overtimeRatePerHour:5000,manualAdjustment:{overtimeExtra:5000},bonusDays:[{date:'2026-11-04',pcs:100},{date:'2026-11-05',pcs:105}],bonusThreshold:100,bonusAmount:25000,weeklyAllowance:{...modern.weeklyAllowance,weeks:[{number:1,days:10,meal:100000,transport:100000,total:200000,dates:['2026-10-31','2026-11-01']}]}};
  await generatePayslipPdf(detailed);
  const rights=lastDoc.records.flat().map(r=>r.text).join('\n');
  assert.match(rights,/10 hari hak tunjangan \(siklus mingguan\) x Rp10.000\/hari = Rp100.000/);
  assert.match(rights,/tambahan non-kas Rp5.000 = Rp15.000/);
  assert.match(rights,/2 hari memenuhi target \(100 pcs\/hari\) x Rp25.000\/hari = Rp50.000/);
  assert.match(rights,/2026-11-04 \| 100 pcs/);
  assert.match(rights,/2026-10-31, 2026-11-01/);
  for(const label of ['Penghasilan','Potongan','Ringkasan tunjangan & saldo','Ringkasan kehadiran','Transfer tunjangan aktual (bersih)','Pelunasan Mines Penjualan melalui tunjangan','TAKE HOME PAY','Sisa Kasbon','Rp241.521'])
    assert.ok(modernPages[0].includes(label),`Modern summary misses ${label}`);
  assert.equal(summaryRows(modern).gross,560000);
  assert.equal(summaryRows(modern).total,560000);
  assert.equal(summaryRows(modern).deductions.reduce((n,r)=>n+r[1],0),560000);
  assert.equal(summaryRows(modern).net,0);
  assert.match(combined,/Rp97\.000/);assert.match(combined,/Rp23\.000/);assert.match(combined,/Rp40\.000/);
  assert.match(combined,/F. RINCIAN TUNJANGAN MINGGUAN/);assert.match(combined,/Pelunasan utang via tunjangan \(non-kas\)/);
  assert.ok(modernPages.every(p=>p.some(t=>!t.startsWith('MAHADIMSUM POS  |  '))),'No empty modern pages');
  assert.doesNotMatch(combined,/Status pembayaran|PENYELESAIAN_TUNJANGAN/);
  // Regression for the asymmetric November payslip: every amount shares the
  // same right inset; debit/credit signs are supported by standard Helvetica.
  const november={...modern,utilitiesDeductionTotal:442083,
    debtStatement:[{kind:'KASBON',label:'Kasbon',opening:438500,charges:0,cashRepayment:0,allowanceRepayment:0,due:438500,deducted:285083,remaining:153417},
      {kind:'MINES',label:'Mines Penjualan',opening:0,charges:207000,cashRepayment:110000,allowanceRepayment:97000,due:0,deducted:0,remaining:0}],
    utilityDeductionItems:[{date:'2026-11-01',type:'SALDO',description:'Saldo belum diselesaikan dari periode sebelumnya',amount:438500},
      {date:'2026-11-06',type:'DEBIT',description:'Selisih Penjualan',amount:10000},
      {date:'2026-11-10',type:'DEBIT',description:'UM Transport Iki',amount:60000},
      {date:'2026-11-10',type:'DEBIT',description:'Mines Penjualan',amount:97000},
      {date:'2026-11-14',type:'DEBIT',description:'Mines Penjualan',amount:100000},
      {date:'2026-11-14',type:'KREDIT',description:'Mines Penjualan',amount:-100000},
      {date:'2026-11-15',type:'KREDIT',description:'Mines Penjualan',amount:-10000},
      {date:'2026-11-15',type:'KREDIT',description:'UM Transport Iki',allowanceOffset:true,amount:-97000},
      {date:'2026-11-15',type:'PENYELESAIAN_TUNJANGAN',description:'UM Transport Iki',amount:97000},
      {type:'DITUNDA',description:'Sisa tagihan BELUM dipotong, dibawa ke periode berikutnya',amount:-153417}]};
  await generatePayslipPdf(november);
  const records=lastDoc.records.flat();
  const debtLabels=['Saldo awal','Tagihan periode ini','Pelunasan langsung (kas)','Pelunasan melalui tunjangan (non-kas)','Potongan melalui payroll','Saldo akhir'];
  for(const label of debtLabels){const matches=records.filter(r=>r.text===label);assert.equal(matches.length,2);assert.ok(matches.every(r=>r.x===56));}
  const ledgerTotals=records.filter(r=>r.text==='Total diperhitungkan pada payroll');assert.equal(ledgerTotals.length,1);assert.equal(ledgerTotals[0].x,56);
  for(const amount of ['Rp438.500','-Rp285.083','Rp153.417','Rp207.000','-Rp110.000','-Rp97.000','-Rp153.417','Rp442.083']){
    assert.ok(records.some(r=>r.text===amount&&r.align==='right'&&r.x+r.width===539),'Incorrect amount or alignment: '+amount);
  }
  assert.ok(records.every(r=>!r.text.includes('\u2212')),'Unsupported minus glyph');
  const ledgerHead=lastDoc.records.find(p=>p.some(r=>r.text==='RIWAYAT UTILITIES DAN PENYELESAIAN'));
  assert.ok(ledgerHead.some(r=>r.text==='Jenis / penyelesaian'&&r.x===128));
  assert.ok(ledgerHead.some(r=>r.text==='Keterangan'&&r.x===273));
  assert.ok(ledgerHead.some(r=>r.text==='Nominal'&&r.x+r.width===539));
  const longLedger={...november,utilityDeductionItems:Array.from({length:45},(_,i)=>({date:'2026-11-15',type:'DEBIT',description:'Rincian transaksi '+i+' dengan keterangan yang panjang untuk memastikan teks dibungkus dan nominal tidak bertabrakan',amount:i+1}))};
  await generatePayslipPdf(longLedger);
  const ledgerPages=lastDoc.records.filter(p=>p.some(r=>r.text.startsWith('RIWAYAT UTILITIES DAN PENYELESAIAN')));
  assert.ok(ledgerPages.length>1);
  assert.ok(ledgerPages.every(p=>p.some(r=>r.text==='Jenis / penyelesaian')&&p.some(r=>r.text==='Nominal')&&p.some(r=>r.text==='MAHADIMSUM')));
  assert.equal(ledgerPages.flat().filter(r=>r.text.startsWith('Rincian transaksi ')).length,45);
  assert.equal(ledgerPages.flat().filter(r=>r.text==='Total diperhitungkan pada payroll').length,1);
  console.log('PASS symmetric debt rows, fixed amount alignment, Helvetica-safe signs and paginated ledger.');
  // Compare the approved four-page example against the production drawing calls.
  const approved=require('./fixtures/payslip-approved-design');
  await generatePayslipPdf(approved,{simulation:true});
  assert.equal(lastDoc.records.length,4);
  assert.equal(lastDoc.options.size,'A4');
  assert.deepEqual(lastDoc.options.margins,{top:46,bottom:46,left:48,right:48});
  assert.equal(lastDoc.images.length,4);
  const {createHash}=require('node:crypto');
  const expectedLogoHash='35b9bd49b518bd3db67f3c62290ccc1f337b6e87394706e908253f0f5a8f92dd';
  for(const [i,page] of lastDoc.records.entries()){
    assert.ok(Buffer.isBuffer(lastDoc.images[i].file),'Every page must receive embedded PNG bytes');
    assert.equal(createHash('sha256').update(lastDoc.images[i].file).digest('hex'),expectedLogoHash);
    assert.deepEqual(lastDoc.images[i].options.fit,[42,42]);
    assert.equal(lastDoc.images[i].x,48);assert.equal(lastDoc.images[i].y,41);
    const title=page.find(r=>r.text==='MAHADIMSUM');
    assert.deepEqual([title.font,title.size,title.color,title.x,title.y],['Helvetica-Bold',17,'#181818',97,53]);
    assert.ok(page.some(r=>r.text==='*RAHASIA'&&r.color==='#C43131'&&r.size===8.5));
    assert.ok(page.some(r=>r.text==='SIMULASI / BUKAN SLIP GAJI RESMI'));
  }
  assert.ok(lastDoc.fills.some(r=>r.page===0&&r.color==='#E2E2E2'&&r.w===499&&r.h===23));
  assert.ok(lastDoc.fills.some(r=>r.page===1&&r.color==='#E5E5E5'));
  assert.ok(lastDoc.fills.some(r=>r.page===3&&r.color==='#F6F6F6'));
  assert.ok(lastDoc.records[0].some(r=>r.text==='Rp413.750'&&r.font==='Helvetica-Bold'&&r.size===13));
  for(const [i,heading] of ['Penghasilan','RINCIAN HAK / PENGHASILAN','F. RINCIAN TUNJANGAN MINGGUAN','DETAIL KEHADIRAN'].entries())assert.ok(lastDoc.records[i].some(r=>r.text===heading));
  await generatePayslipPdf(approved);
  assert.ok(lastDoc.records.flat().every(r=>r.text!=='SIMULASI / BUKAN SLIP GAJI RESMI'));
  console.log('PASS approved design: four pages, A4, font sizes, palette, logo hash, headings and simulation isolation (mock).');
  console.log('PASS payslip V3: summary, actual allowance, noncash offset, debt balance, detail appendix and legacy snapshot layout.');
  console.log('PASS payslip D as dedicated table with repeated headers, no duplicate attendance rows or blank pages');
})().catch(e=>{console.error(e);process.exitCode=1});
