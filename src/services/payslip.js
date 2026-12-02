const PDFDocument = require('pdfkit');
const payslipLogo = require('../assets/payslip-logo.js');
const PAYSLIP_RENDERER_VERSION = '20261115-logo-buffer-v2';
const {summaryForPayslip,itemLabel}=require('./payroll-presentation');

const LEFT = 48;
const RIGHT = 547;
const WIDTH = RIGHT - LEFT;
function rupiah(n) { return 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID'); }
function duration(minutes) {
  const m = Math.max(0, Math.floor(Number(minutes) || 0));
  return `${Math.floor(m / 60)}j ${m % 60}m`;
}
function isKasbon(item) {
  return /kasbon|pinjam|advance|cicilan/i.test(String(item.category || '') + ' ' + String(item.description || ''));
}
// Leave enough space for the page footer. PDFKit can auto-create a page if
// footer text lands too close to the bottom margin.
const CONTENT_BOTTOM_RESERVE = 84;
const HEADER_GREY = '#E5E5E5';
const INK = '#28303A';
const SOFT = '#F6F6F6';
function sectionBand(doc, label) {
  ensure(doc, 46);
  const y=doc.y+4;
  doc.fillColor(HEADER_GREY).rect(LEFT,y,WIDTH,20).fill();
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9).text(label,LEFT+8,y+5,{width:WIDTH-16});
  doc.y=y+24;doc.x=LEFT;
}
function brandHeader(doc, data, appendix=false) {
  const y=46;
  // Use the exact approved PNG as a Buffer; no runtime file lookup on Vercel.
  if(typeof doc.image==='function')doc.image(payslipLogo,LEFT,y-5,{fit:[42,42]});
  doc.fillColor('#181818').font('Helvetica-Bold').fontSize(17).text('MAHADIMSUM',LEFT+49,y+7,{width:280});
  doc.fillColor('#C43131').font('Helvetica-Bold').fontSize(8.5).text('*RAHASIA',RIGHT-115,y+4,{width:115,align:'right'});
  doc.strokeColor('#DADADA').lineWidth(.6).moveTo(LEFT,y+40).lineTo(RIGHT,y+40).stroke();
  doc.fillColor('#222222').font('Helvetica-Bold').fontSize(11).text(appendix?'LAMPIRAN SLIP GAJI':'SLIP GAJI KARYAWAN',LEFT,y+53,{width:300});
  doc.fontSize(11).text('PAYSLIP',RIGHT-100,y+53,{width:100,align:'right'});
  const info=(x,yy,label,value,labelWidth,fullWidth)=>{
    const val=String(value??'-');
    doc.font('Helvetica').fontSize(9).fillColor('#5D5D5D').text(label,x,yy,{width:labelWidth});
    doc.fillColor('#222222').text(':',x+labelWidth,yy,{width:8});
    const w=fullWidth-labelWidth-12;
    const h=doc.heightOfString(val,{width:w});
    doc.text(val,x+labelWidth+12,yy,{width:w});return Math.max(14,h+3);
  };
  const leftWidth=260,rightX=LEFT+272,rightWidth=WIDTH-272;
  let ly=y+78,ry=ly;
  ly+=info(LEFT,ly,'Periode gaji',periodMonth(data.periodStart,data.periodEnd),78,leftWidth);
  ly+=info(LEFT,ly,'Nama karyawan',data.employeeName||'-',78,leftWidth);
  if(data.employeeId!=null)ly+=info(LEFT,ly,'ID karyawan',data.employeeId,78,leftWidth);
  ry+=info(rightX,ry,'ID Payroll',data.payrollId??'-',79,rightWidth);
  if(data.paidAt)ry+=info(rightX,ry,'Tanggal dibayar',String(data.paidAt).slice(0,10),79,rightWidth);
  doc.y=Math.max(ly,ry)+13;doc.x=LEFT;
}
function ensure(doc, height = 40) {
  if (doc.y + height > doc.page.height - CONTENT_BOTTOM_RESERVE) doc.addPage();
}
function divider(doc) {
  if (doc.y + 28 > doc.page.height - CONTENT_BOTTOM_RESERVE) return;
  doc.moveDown(0.3);
  doc.strokeColor('#e6e7eb').lineWidth(0.6).moveTo(LEFT, doc.y).lineTo(RIGHT, doc.y).stroke();
  doc.moveDown(0.45);
}
function heading(doc, label) {
  sectionBand(doc,label);
}
const PAYROLL_MONTHS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
function periodMonth(start, end) {
  function format(date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
    if (!match) return null;
    const month = Number(match[2]);
    return month >= 1 && month <= 12 ? `${PAYROLL_MONTHS[month-1]} ${match[1]}` : null;
  }
  const a = format(start);
  const b = format(end);
  return a && b && a !== b ? `${a} - ${b}` : (a || b || '-');
}
function line(doc, label, value, opts={}) {
  const font = opts.bold ? 'Helvetica-Bold' : 'Helvetica';
  const size = opts.compact ? 8.5 : (opts.small ? 8.5 : 9);
  const leftText = String(label);
  const rightText = String(value);
  doc.font(font).fontSize(size);
  // Measure before drawing; long item descriptions can occupy multiple lines.
  const inset = opts.inset || 0;
  const leftWidth = 352 - inset * 2;
  const rightWidth = WIDTH - 352 - inset;
  const h1 = doc.heightOfString(leftText, {width:leftWidth});
  const h2 = doc.heightOfString(rightText, {width:rightWidth, align:'right'});
  const rowHeight = Math.max(h1, h2, size * 1.18) + (opts.compact ? 1 : 3);
  ensure(doc, rowHeight + 2);
  const y = doc.y;
  if(opts.bold || opts.alternating) doc.fillColor(SOFT).rect(LEFT,y,WIDTH,rowHeight).fill();
  doc.font(font).fontSize(size).fillColor(opts.color || '#282e36')
    .text(leftText, LEFT + inset, y, {width:leftWidth});
  doc.font(font).fontSize(size).fillColor(opts.valueColor || '#282e36')
    .text(rightText, LEFT + 352, y, {width:rightWidth, align:'right'});
  doc.y = y + rowHeight;
  doc.x = LEFT;
}
// Attendance appendix is a dedicated page and a proper table, not a sequence
// of paragraphs. Widths add up to the 499-pt printable area of portrait A4.
const ATTENDANCE_COLUMNS = [
  { header: 'Tanggal', width: 66 },
  { header: 'Clock In', width: 47 },
  { header: 'Clock Out', width: 47 },
  { header: 'Status', width: 44 },
  { header: 'Aktual', width: 48 },
  { header: 'Telat', width: 40 },
  { header: 'Diakui', width: 51 },
  { header: 'Reguler', width: 51 },
  { header: 'Lebih', width: 52 },
  { header: 'OT Bayar', width: 53 }
];
function attendanceRowCells(item) {
  return [
    item.date || '-', item.checkIn || '-', item.checkOut || '-', item.status || '-',
    duration(item.actualMinutes), `${Math.max(0, Number(item.lateMinutes) || 0)}m`,
    duration(item.creditedMinutes), duration(item.regularMinutes),
    duration(item.overtimeEligibleMinutes), duration(item.overtimePaidMinutes)
  ].map(String);
}
function attendanceRowHeight(doc, cells, isHeader, columns=ATTENDANCE_COLUMNS) {
  const fontSize = isHeader ? 7.6 : 7.35;
  doc.font(isHeader ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
  let maxTextHeight = 0;
  columns.forEach((col, index) => {
    maxTextHeight = Math.max(maxTextHeight,
      doc.heightOfString(cells[index], {width: col.width - 8, align:'center'}));
  });
  return Math.max(isHeader ? 24 : 19, Math.ceil(maxTextHeight + 7));
}
function paintAttendanceTableRow(doc, cells, {isHeader = false, alternating = false, columns=ATTENDANCE_COLUMNS} = {}) {
  const rowHeight = attendanceRowHeight(doc, cells, isHeader, columns);
  const y = doc.y;
  doc.fillColor(isHeader ? HEADER_GREY : (alternating ? SOFT : '#ffffff'))
    .rect(LEFT, y, WIDTH, rowHeight).fill();
  let x = LEFT;
  columns.forEach((col, index) => {
    const fontSize = isHeader ? 7.6 : 7.35;
    doc.font(isHeader ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
    const textHeight = doc.heightOfString(cells[index], {width:col.width - 8, align:'center'});
    doc.fillColor(isHeader ? '#222222' : INK).text(cells[index], x+4,
      y + Math.max(4, (rowHeight - textHeight) / 2),
      {width:col.width - 8, align:'center'});
    x += col.width;
  });
  doc.strokeColor('#e0e5eb').lineWidth(0.45)
    .moveTo(LEFT, y + rowHeight).lineTo(RIGHT, y + rowHeight).stroke();
  doc.x = LEFT;
  doc.y = y + rowHeight;
}
function attendanceTablePage(doc, continued = false) {
  heading(doc, continued
    ? 'DETAIL KEHADIRAN (LANJUTAN)'
    : 'DETAIL KEHADIRAN');
  paintAttendanceTableRow(doc, ATTENDANCE_COLUMNS.map(col => col.header), {isHeader:true});
}
function attendanceTable(doc, daily, data) {
  // Section D intentionally starts on its own page even if Section C fits.
  // A new page is created only here and when a subsequent data row cannot fit.
  doc.addPage();
  if(data)brandHeader(doc,data,true);
  attendanceTablePage(doc, false);
  if (!daily.length) {
    paintAttendanceTableRow(doc,
      ['-', '-', '-', 'Tidak ada', '-', '-', '-', '-', '-', '-']);
    return;
  }
  daily.forEach((item, index) => {
    const cells = attendanceRowCells(item);
    if (doc.y + attendanceRowHeight(doc, cells, false) > doc.page.height - CONTENT_BOTTOM_RESERVE) {
      doc.addPage();
      if(data)brandHeader(doc,data,true);
      attendanceTablePage(doc, true);
    }
    paintAttendanceTableRow(doc, cells, {alternating:index % 2 === 1});
  });
}
// Compact Talenta-inspired overview. All amounts are taken from the existing
// payroll data/snapshot; no salary calculation or database write occurs here.
function summaryRows(data){
  const n=v=>Number(v||0), s=summaryForPayslip(data);
  const modern=data.payslipFormatVersion===3&&!data.historicalImport;
  const earnings=[['Gaji pokok',n(data.baseTotal)]];
  if(data.historicalImport){
    if(n(data.historicalAllowancePaidWithPayroll))earnings.push(['UM & transport bersama gaji',n(data.historicalAllowancePaidWithPayroll)]);
    if(n(data.mealTotal))earnings.push(['Uang makan',n(data.mealTotal)]);
    if(n(data.transportTotal))earnings.push(['Uang transport',n(data.transportTotal)]);
  }else earnings.push(['Uang makan',n(data.mealTotal)],['Uang transport',n(data.transportTotal)]);
  earnings.push([`Lembur (${duration(data.overtimePaidMinutes)})`,n(data.overtimeTotal)]);
  if(n(data.bonusTotal))earnings.push(['Bonus penjualan',n(data.bonusTotal)]);
  const deductions=[['Penyesuaian gaji pokok / terlambat',s.late]];
  if(modern){
    if(s.allowanceApplied)deductions.push(['Tunjangan diperhitungkan',s.allowanceApplied]);
    let allocated=0;
    for(const d of s.debtStatement){if(n(d.deducted)){deductions.push([d.label,n(d.deducted)]);allocated+=n(d.deducted);}}
    if(Math.abs(s.debtApplied-allocated)>.001)deductions.push(['Utilities / tagihan lainnya',s.debtApplied-allocated]);
  }else deductions.push(['Utilities (rincian terlampir)',s.utilities]);
  const total=s.late+s.utilities;
  const difference=s.netPay-(s.gross-total);
  return {earnings,deductions,gross:s.gross,total,net:s.netPay,difference,modern};
}
function summaryTable(doc, data){
  const rows=summaryRows(data), half=WIDTH/2, valWidth=83, labelWidth=half-valWidth-17;
  const money=v=>signedRp(v);
  function rowHeight(r){
    if(!r)return 15;
    doc.font('Helvetica').fontSize(9);
    return Math.max(16,doc.heightOfString(r[0],{width:labelWidth})+5,doc.heightOfString(money(r[1]),{width:valWidth,align:'right'})+5);
  }
  const start=doc.y;let y=start;
  const rule=(yy)=>doc.strokeColor('#DADADA').lineWidth(.55).moveTo(LEFT,yy).lineTo(RIGHT,yy).stroke();
  const cell=(r,x,yy,bold=false)=>{
    if(!r)return;
    doc.fillColor(bold?'#222222':'#626262').font(bold?'Helvetica-Bold':'Helvetica').fontSize(9).text(r[0],x+7,yy+3,{width:labelWidth});
    doc.fillColor('#222222').text(money(r[1]),x+half-valWidth-7,yy+3,{width:valWidth,align:'right'});
  };
  doc.fillColor('#E2E2E2').rect(LEFT,y,WIDTH,23).fill();
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#222222').text('Penghasilan',LEFT+7,y+6,{width:half-14});
  doc.text('Potongan',LEFT+half+7,y+6,{width:half-14});y+=23;
  for(let i=0;i<Math.max(rows.earnings.length,rows.deductions.length);i++){
    const l=rows.earnings[i],r=rows.deductions[i],h=Math.max(rowHeight(l),rowHeight(r));
    cell(l,LEFT,y);cell(r,LEFT+half,y);y+=h;
  }
  y+=4;rule(y);cell(['Total penghasilan',rows.gross],LEFT,y+4,true);cell(['Total potongan',rows.total],LEFT+half,y+4,true);y+=25;rule(y);
  for(const x of [LEFT,LEFT+half,RIGHT])doc.strokeColor('#DADADA').lineWidth(.55).moveTo(x,start).lineTo(x,y).stroke();
  if(Math.abs(rows.difference)>.01){
    cell(['Selisih net tersimpan',rows.difference],LEFT+half,y+3);y+=23;
  }
  doc.fillColor('#222222').font('Helvetica-Bold').fontSize(11).text('TAKE HOME PAY',LEFT+half+7,y+10,{width:half-115});
  doc.fontSize(13).text(money(rows.net),RIGHT-115,y+9,{width:108,align:'right'});
  doc.y=y+37;doc.x=LEFT;
  const s=summaryForPayslip(data);
  const left=[['Hak UM & transport',rupiah(s.rights)]];
  if(rows.modern){
    left.push(['Transfer tunjangan aktual (bersih)',signedRp(s.cash)]);
    for(const [kind,label] of [['MINES','Mines Penjualan'],['KASBON','Kasbon'],['LAINNYA','Tagihan lainnya']])if(Number(s.offsetByKind[kind]||0))left.push([`Pelunasan ${label} melalui tunjangan`,signedRp(s.offsetByKind[kind])]);
    if(s.offset>0&&!Object.keys(s.offsetByKind).length)left.push(['Pelunasan utang melalui tunjangan',signedRp(s.offset)]);
    left.push(['Total tunjangan diselesaikan',signedRp(s.settled)]);
    left.push(['Sisa hak tunjangan sebelum payroll',signedRp(s.remaining)]);
    if(Math.abs(s.allowanceApplied-s.settled)>.01)left.push(['Tunjangan diperhitungkan pada payroll',signedRp(s.allowanceApplied)]);
    for(const d of s.debtStatement)if(Math.abs(d.remaining)>.001)left.push([`Sisa ${d.label}`,signedRp(d.remaining)]);
  }else if(data.historicalImport){
    left[0]=['UM & transport bersama gaji',rupiah(data.historicalAllowancePaidWithPayroll)];
    left.push(['UM & transport dibayar terpisah',rupiah(data.historicalAllowanceAlreadyPaid)]);
  }else if(data.weeklyAllowance?.prepaidTotal!=null){left.push(['Sudah dibayar terpisah',rupiah(data.weeklyAllowance.prepaidTotal)]);}
  const right=[['Jumlah hari hadir',`${data.workedDays||0} hari`],['Total jam kerja aktual',duration(data.totalActualMinutes)],['Total keterlambatan',`${data.totalLateMinutes||0} menit`],['Durasi diakui',duration(data.totalCreditedMinutes)],['Jam reguler diakui',duration(data.totalRegularMinutes||data.totalWorkMinutes)],['Lembur dibayar',duration(data.overtimePaidMinutes)]];
  if(data.historicalImport)right.push(['Sakit / izin',`${data.historicalSickDays||0} / ${data.historicalLeaveDays||0}`]);
  const panelWidth=(WIDTH-16)/2;
  let top=doc.y;
  function drawPanel(x,title,items){
    let yy=top;doc.font('Helvetica-Bold').fontSize(10).fillColor('#222222').text(title,x,yy,{width:panelWidth});yy+=17;
    doc.strokeColor('#DADADA').lineWidth(.55).moveTo(x,yy).lineTo(x+panelWidth,yy).stroke();yy+=6;
    for(const [label,value] of items){
      doc.font('Helvetica').fontSize(8.5);const lw=panelWidth-91;
      const h=Math.max(15,doc.heightOfString(label,{width:lw})+3,doc.heightOfString(value,{width:87})+3);
      doc.fillColor('#626262').text(label,x,yy,{width:lw});doc.fillColor('#222222').text(value,x+lw+4,yy,{width:87,align:'right'});yy+=h;
    }return yy;
  }
  doc.y=Math.max(drawPanel(LEFT,'Ringkasan tunjangan & saldo',left),drawPanel(LEFT+panelWidth+16,'Ringkasan kehadiran',right))+12;doc.x=LEFT;
  const external=data.externalPayments||{};
  if(Number(external.cashOut||0)>0){
    line(doc,'Pembayaran gaji/tunjangan di luar payroll',rupiah(external.cashOut),{small:true});
    line(doc,'Pengembalian kelebihan bayar (uang benar-benar masuk)',rupiah(external.cashRefund),{small:true});
    line(doc,'Pembayaran bersih historis yang sudah diterima',rupiah(external.netPaid),{bold:true});
    line(doc,'Sisa hak setelah pembayaran historis',rupiah(Math.max(0,s.netPay-Number(external.netPaid||0))),{small:true});
  }else if(Number(external.netPaid||0)||Number(data.previousBankTransfers||0)){
    line(doc,'Pembayaran gaji di luar payroll / transfer sebelumnya',rupiah(Number(external.netPaid||0)+Number(data.previousBankTransfers||0)),{small:true});
  }
  if(data.bankTransferAmount!=null)line(doc,'Transfer payroll aktual',rupiah(data.bankTransferAmount),{bold:true});
  const notes=[];
  if(data.historicalImport)notes.push('Arsip payroll historis: nominal mengikuti data yang tersimpan.');
  if(data.legacyWithoutSnapshot)notes.push('Arsip lama: rincian bisa mencerminkan data sekarang, bukan snapshot saat dibayar.');
  if(data.historicalNote)notes.push(String(data.historicalNote));
  if(rows.modern && Math.abs(s.allowanceApplied-s.settled)>.01)notes.push('Nilai penyelesaian tunjangan dan potongan payroll berbeda; gunakan nominal payroll tersimpan dan verifikasi rincian.');
  if(Math.abs(rows.difference)>.01)notes.push('Net pay mengikuti nominal tersimpan; selisih perlu diverifikasi admin.');
  if(notes.length){for(const note of notes){ensure(doc,35);doc.font('Helvetica').fontSize(8).fillColor('#626262').text(note,LEFT,doc.y,{width:WIDTH});doc.y+=5;}}
  ensure(doc,35);doc.font('Helvetica').fontSize(7.5).fillColor('#777777').text('Dokumen dibuat oleh sistem MAHADIMSUM POS. Bersifat rahasia dan tidak memerlukan tanda tangan.',LEFT,doc.y,{width:WIDTH});doc.y+=8;
}
function modernHeading(doc,label){ sectionBand(doc,label); }
function signedRp(n){return `${Number(n)<0?'-':''}${rupiah(Math.abs(Number(n)||0))}`;}
// Dedicated explanation of the exact earnings shown on the summary page.
// All displayed booked amounts come from summaryRows, not recalculation.
// Calculated illustrations are shown only when their source fields exist.
function rightsAppendix(doc,data){
  const summary=summaryRows(data), weeks=Array.isArray(data.weeklyAllowance?.weeks)?data.weeklyAllowance.weeks:[];
  const finite=v=>v!=null&&v!==''&&Number.isFinite(Number(v));
  const n=v=>Number(v||0);
  const num=v=>Number(v).toLocaleString('id-ID',{maximumFractionDigits:4});
  const available=(...v)=>v.every(finite);
  const notes=(text)=>{ensure(doc,40);doc.font('Helvetica').fontSize(8).fillColor('#626262').text(text,LEFT,doc.y,{width:WIDTH});doc.y+=6;};
  doc.addPage();brandHeader(doc,data,true);
  heading(doc,'RINCIAN HAK / PENGHASILAN');
  notes('Nominal hak pada lampiran ini mengikuti halaman ringkasan. Dasar perhitungan menjelaskan nominal sebelum potongan; selisih atau data yang tidak tersedia ditandai.');
  const columns=[{header:'Komponen hak',width:126},{header:'Dasar perhitungan / sumber',width:281},{header:'Nominal hak',width:92}];
  const tableHeader=()=>paintAttendanceTableRow(doc,columns.map(c=>c.header),{isHeader:true,columns});
  tableHeader();
  let idx=0;
  const row=(label,formula,amount)=>{
    const cells=[label,formula,signedRp(amount)];
    if(doc.y+attendanceRowHeight(doc,cells,false,columns)>doc.page.height-CONTENT_BOTTOM_RESERVE){doc.addPage();brandHeader(doc,data,true);heading(doc,'RINCIAN HAK / PENGHASILAN (LANJUTAN)');tableHeader();}
    paintAttendanceTableRow(doc,cells,{alternating:idx++%2===1,columns});
  };
  function basis(parts,computed,booked){
    if(!finite(computed))return parts+'\nDasar nominal lengkap tidak tersimpan.';
    const delta=n(booked)-computed;
    return parts+' = '+signedRp(computed)+(Math.abs(delta)>.51?'\nSelisih terhadap hak tersimpan: '+signedRp(delta)+' (verifikasi admin)':'');
  }
  const missing='Rincian dasar perhitungan tidak tersedia pada data payroll ini.';
  for(const [label,amount] of summary.earnings){
    let formula=missing;
    if(label==='Gaji pokok'&&available(data.workedDays,data.baseDailyRate)){
      formula=basis(`${num(data.workedDays)} hari hadir x ${rupiah(data.baseDailyRate)}/hari`,n(data.workedDays)*n(data.baseDailyRate),amount);
    }else if(label==='Uang makan'||label==='Uang transport'){
      const key=label==='Uang makan'?'meal':'transport', rateKey=key==='meal'?'mealDailyRate':'transportDailyRate';
      if(weeks.length&&weeks.every(w=>available(w.days,w[key]))){
        const days=weeks.reduce((a,w)=>a+n(w.days),0), total=weeks.reduce((a,w)=>a+n(w[key]),0);
        const sameRate=days>0&&weeks.every(w=>Math.abs(n(w[key])-n(w.days)*total/days)<.01);
        const rate=finite(data[rateKey])?n(data[rateKey]):sameRate?total/days:null;
        const rateMatches=rate!=null&&weeks.every(w=>Math.abs(n(w[key])-n(w.days)*rate)<.01);
        formula=basis(`${days} hari hak tunjangan (siklus mingguan)`+(rateMatches?` x ${rupiah(rate)}/hari`:'; jumlah hak per minggu'),total,amount);
      }else if(data.weeklyAllowance&&Array.isArray(data.weeklyAllowance.weeks)&&!weeks.length){
        formula=basis('0 hari hak tunjangan pada periode ini',0,amount);
      }else if(!data.historicalImport&&!weeks.length&&available(data.workedDays,data[rateKey])){
        formula=basis(`${num(data.workedDays)} hari hadir x ${rupiah(data[rateKey])}/hari`,n(data.workedDays)*n(data[rateKey]),amount);
      }else if(!amount)formula='Tidak ada nominal hak yang tercatat.';
    }else if(label==='UM & transport bersama gaji'){
      formula='Hak tunjangan yang dicatat bersama gaji bulanan pada arsip. Pembayaran terpisah tidak ditambahkan lagi.';
    }else if(label.startsWith('Lembur')){
      if(available(data.overtimePaidMinutes,data.overtimeRatePerHour)){
        const computed=n(data.overtimePaidMinutes)/60*n(data.overtimeRatePerHour), extra=n(data.manualAdjustment?.overtimeExtra);
        formula=basis(`${duration(data.overtimePaidMinutes)} dibayar x ${rupiah(data.overtimeRatePerHour)}/jam`+(extra?` + tambahan non-kas ${rupiah(extra)}`:''),computed+extra,amount);
      }
    }else if(label==='Bonus penjualan'){
      if(Array.isArray(data.bonusDays)&&finite(data.bonusAmount))formula=basis(`${data.bonusDays.length} hari memenuhi target`+(finite(data.bonusThreshold)?` (${num(data.bonusThreshold)} pcs/hari)`:'')+` x ${rupiah(data.bonusAmount)}/hari`,data.bonusDays.length*n(data.bonusAmount),amount);
      else formula='Nominal bonus tersimpan; rincian target atau tanggal bonus belum tersedia.';
    }
    row(label,formula,amount);
  }
  doc.y+=5;
  line(doc,'TOTAL HAK / PENGHASILAN (sesuai halaman ringkasan)',signedRp(summary.gross),{bold:true});
  const gap=summary.gross-summary.earnings.reduce((a,r)=>a+n(r[1]),0);
  if(Math.abs(gap)>.01)line(doc,'Selisih komponen hak historis (verifikasi admin)',signedRp(gap),{small:true,color:'#a16207'});
  heading(doc,'PENYESUAIAN DAN HAK BERSIH');
  for(const [label,amount] of summary.deductions)line(doc,label,signedRp(amount),{small:true});
  if(data.historicalImport){
    notes('Penyesuaian gaji pokok menggunakan nominal arsip; formula jam kerja saat ini tidak digunakan untuk menghitung ulang potongan historis.');
  }else if(available(data.workedDays,data.dailyNormalMinutes,data.baseDailyRate,data.totalRegularMinutes)&&n(data.dailyNormalMinutes)>0){
    const target=n(data.workedDays)*n(data.dailyNormalMinutes), regular=n(data.totalRegularMinutes);
    const original=Math.round(Math.max(0,n(data.baseTotal)-regular*n(data.baseDailyRate)/n(data.dailyNormalMinutes)));
    notes(`Dasar penyesuaian gapok: target ${duration(target)}, reguler diakui ${duration(regular)}; tarif ${rupiah(data.baseDailyRate)} per ${duration(data.dailyNormalMinutes)}. Hasil formula sebelum koreksi: ${rupiah(original)}. Keterlambatan sudah diperhitungkan dalam durasi diakui.`);
    const a=data.manualAdjustment||{};
    if(n(a.lateCorrection)||n(a.lateDeferred)||n(a.lateCarryIn))notes(`Koreksi terlambat ${rupiah(a.lateCorrection)}; ditunda ${rupiah(a.lateDeferred)}; bawaan periode lalu ${rupiah(a.lateCarryIn)}.`);
  }
  line(doc,'Total potongan',signedRp(summary.total),{bold:true});
  if(Math.abs(summary.difference)>.01)line(doc,'Selisih net tersimpan (verifikasi admin)',signedRp(summary.difference),{small:true,color:'#a16207'});
  line(doc,'TAKE HOME PAY (sesuai halaman ringkasan)',signedRp(summary.net),{bold:true});
  if(data.historicalImport)notes('Arsip historis: nominal mengikuti snapshot. Tunjangan dibayar terpisah: '+rupiah(data.historicalAllowanceAlreadyPaid)+'. Rincian yang tidak tersimpan tidak dibuat ulang.');
  else if(data.legacyWithoutSnapshot)notes('Arsip tanpa snapshot: dasar perhitungan dapat berasal dari data sekarang. Nominal gaji tetap mengikuti payroll tersimpan.');
  else if(data.status&&data.status!=='PAID'&&data.status!=='CANCELED')notes('Dasar perhitungan preview mengikuti data saat ini; nominal tetap mengikuti payroll tersimpan.');
  if(weeks.some(w=>Array.isArray(w.dates)&&w.dates.length)){
    heading(doc,'TANGGAL HAK TUNJANGAN');
    for(const w of weeks)if(Array.isArray(w.dates)&&w.dates.length)line(doc,`Minggu ${w.number} - ${w.dates.join(', ')}`,`${w.days??w.dates.length} hari`,{small:true});
  }
  if(Array.isArray(data.bonusDays)&&data.bonusDays.length){
    heading(doc,'DETAIL BONUS PENJUALAN');
    for(const b of data.bonusDays)line(doc,`${b.date||'-'} | ${finite(b.pcs)?num(b.pcs)+' pcs':'Jumlah pcs tidak tersimpan'}`,finite(data.bonusAmount)?rupiah(data.bonusAmount):'-',{small:true});
  }
}

// Ledger columns share the same 8pt edge inset as the section band. Use
// Helvetica-safe ASCII minus, a fixed right edge and a measured common row height.
const LEDGER_COLUMNS = [
  {header:'Tanggal',width:72,align:'left'},
  {header:'Jenis / penyelesaian',width:145,align:'left'},
  {header:'Keterangan',width:184,align:'left'},
  {header:'Nominal',width:98,align:'right'},
];
function ledgerRowHeight(doc,cells,bold=false){
  doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(8.5);
  return Math.max(15,...LEDGER_COLUMNS.map((c,i)=>doc.heightOfString(String(cells[i]),{width:c.width-16,align:c.align})+4));
}
function ledgerRow(doc,cells,{header=false,alternating=false}={}){
  const h=ledgerRowHeight(doc,cells,header), y=doc.y;
  doc.fillColor(header?HEADER_GREY:alternating?SOFT:'#FFFFFF').rect(LEFT,y,WIDTH,h).fill();
  let x=LEFT;
  LEDGER_COLUMNS.forEach((c,i)=>{
    doc.font(header?'Helvetica-Bold':'Helvetica').fontSize(8.5).fillColor(INK)
      .text(String(cells[i]),x+8,y+2,{width:c.width-16,align:c.align});
    x+=c.width;
  });
  doc.x=LEFT;doc.y=y+h;
}
function ledgerTable(doc,data,items,total){
  const title='RIWAYAT UTILITIES DAN PENYELESAIAN';
  const header=LEDGER_COLUMNS.map(c=>c.header);
  const cells=i=>[i.date||'-',itemLabel(i),i.description||i.category||'-',signedRp(i.amount)];
  const start=(continued=false)=>{
    modernHeading(doc,title+(continued?' (LANJUTAN)':''));ledgerRow(doc,header,{header:true});
  };
  const newPage=()=>{doc.addPage();brandHeader(doc,data,true);start(true);};
  if(doc.y+28+ledgerRowHeight(doc,header,true)+ledgerRowHeight(doc,cells(items[0]))>doc.page.height-CONTENT_BOTTOM_RESERVE){doc.addPage();brandHeader(doc,data,true);}
  start();
  items.forEach((i,index)=>{
    const row=cells(i);
    // Keep the final total together with the final detail row where possible.
    if(doc.y+ledgerRowHeight(doc,row)+(index===items.length-1?22:0)>doc.page.height-CONTENT_BOTTOM_RESERVE)newPage();
    ledgerRow(doc,row,{alternating:index%2===1});
  });
  line(doc,'Total diperhitungkan pada payroll',signedRp(total),{bold:true,inset:8});
}
function debtTable(doc,data,d){
  const rows=[['Saldo awal',d.opening],['Tagihan periode ini',d.charges],
    ['Pelunasan langsung (kas)',-d.cashRepayment],['Pelunasan melalui tunjangan (non-kas)',-d.allowanceRepayment],
    ['Potongan melalui payroll',-d.deducted],['Saldo akhir',d.remaining]];
  // Both debt categories show identical component order, including zero rows.
  if(doc.y+120>doc.page.height-CONTENT_BOTTOM_RESERVE){doc.addPage();brandHeader(doc,data,true);}
  modernHeading(doc,`RINCIAN ${d.label.toUpperCase()}`);
  rows.forEach(([label,amount],index)=>line(doc,label,signedRp(amount),{inset:8,compact:true,bold:index===rows.length-1,alternating:index%2===1}));
}

function modernPayslip(doc,data){
  const s=summaryForPayslip(data), weekly=data.weeklyAllowance||{};
  brandHeader(doc,data);summaryTable(doc,data);
  rightsAppendix(doc,data);
  const hasAppendix=weekly.weeks?.length||s.debtStatement.some(d=>[d.opening,d.charges,d.cashRepayment,d.allowanceRepayment,d.deducted,d.remaining].some(x=>Math.abs(x)>0.001))||(data.utilityDeductionItems||[]).length||['overtimeExtra','lateCorrection','lateDeferred','kasbonDeferred','lateCarryIn'].some(k=>Number(data.manualAdjustment?.[k]||0));
  if(hasAppendix){doc.addPage();brandHeader(doc,data,true);}
  if(weekly.weeks?.length){
    modernHeading(doc,'F. RINCIAN TUNJANGAN MINGGUAN');
    const columns=[{header:'Minggu / periode',width:99},{header:'Hari',width:30},{header:'UM',width:59},{header:'Transport',width:62},{header:'Hak total',width:62},{header:'Non-kas',width:62},{header:'Kas bersih',width:62},{header:'Sisa hak',width:63}];
    const tableHeader=()=>paintAttendanceTableRow(doc,columns.map(c=>c.header),{isHeader:true,columns});
    tableHeader();
    weekly.weeks.forEach((w,index)=>{
      const cells=[`Minggu ${w.number}\n${w.from||'-'} s.d. ${w.to||'-'}`,String(w.days??'-'),w.meal==null?'-':rupiah(w.meal),w.transport==null?'-':rupiah(w.transport),rupiah(w.total),signedRp(w.offsetPaid),signedRp(Number(w.paid||0)-Number(w.offsetPaid||0)),signedRp(Number(w.total||0)-Number(w.paid||0))];
      if(doc.y+attendanceRowHeight(doc,cells,false,columns)>doc.page.height-CONTENT_BOTTOM_RESERVE){doc.addPage();brandHeader(doc,data,true);modernHeading(doc,'F. RINCIAN TUNJANGAN MINGGUAN (LANJUTAN)');tableHeader();}
      paintAttendanceTableRow(doc,cells,{alternating:index%2===1,columns});
    });
    doc.y+=5;
    line(doc,'Total hak tunjangan',rupiah(s.rights),{bold:true,inset:8});
    line(doc,'Total penyelesaian tunjangan',rupiah(s.settled),{bold:true,inset:8});
    if(Math.abs(Number(weekly.unallocatedRefund||0))>0.001||Math.abs(Number(weekly.unallocatedPaid||0))>0.001||Math.abs(Number(weekly.variance||0))>0.001)
      line(doc,'Sebagian rincian belum dapat dipetakan ke minggu; gunakan total periode','Perlu verifikasi',{small:true,color:'#a16207'});
  }
  for(const d of s.debtStatement){
    if(![d.opening,d.charges,d.cashRepayment,d.allowanceRepayment,d.deducted,d.remaining].some(x=>Math.abs(x)>0.001))continue;
    debtTable(doc,data,d);
  }
  const adjustment=data.manualAdjustment||{};
  if(['overtimeExtra','lateCorrection','lateDeferred','kasbonDeferred','lateCarryIn'].some(k=>Number(adjustment[k]||0))){
    modernHeading(doc,'PENYESUAIAN PAYROLL KHUSUS');
    for(const [k,label] of [['overtimeExtra','Tambahan lembur'],['lateCorrection','Koreksi keterlambatan'],['lateDeferred','Keterlambatan ditunda'],['kasbonDeferred','Kasbon ditunda'],['lateCarryIn','Tagihan keterlambatan bawaan']])if(Number(adjustment[k]||0))line(doc,label,rupiah(adjustment[k]),{small:true});
  }
  const items=data.utilityDeductionItems||[];
  if(items.length)ledgerTable(doc,data,items,s.utilities);
  attendanceTable(doc,data.dailyBreakdown||[],data);
}
/** Prepare the complete PDF before sending HTTP headers.  This lets the route return
 * an actionable JSON error if PDFKit fails, instead of sending a truncated PDF.
 */
function generatePayslipPdf(data, {simulation=false}={}) {
  return new Promise((resolve, reject) => {
    let doc;
    let settled = false;
    const rejectOnce = (err) => {
      if (!settled) { settled = true; reject(err); }
    };
    try {
      doc = new PDFDocument({ size: 'A4', margins: {top:46, bottom:46, left:LEFT, right:48}, bufferPages: true });
      const chunks = [];
      let totalBytes = 0;
      doc.on('data', (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes > 12 * 1024 * 1024) {
          rejectOnce(new Error('Ukuran payslip melebihi batas 12 MB.'));
          doc.destroy();
          return;
        }
        chunks.push(chunk);
      });
      doc.once('error', rejectOnce);
      doc.once('end', () => {
        if (!settled) { settled = true; resolve(Buffer.concat(chunks)); }
      });
  if(data.payslipFormatVersion===3&&!data.historicalImport){modernPayslip(doc,data);}else{
  brandHeader(doc,data);summaryTable(doc,data);
  rightsAppendix(doc,data);
  const daily = Array.isArray(data.dailyBreakdown) ? data.dailyBreakdown : [];
  doc.addPage();brandHeader(doc,data,true);
  heading(doc,'RINCIAN PERHITUNGAN JAM');
  line(doc,'Kelebihan di atas jam reguler',duration(data.totalOvertimeMinutes));
  line(doc,'Tarif gaji pokok harian',rupiah(data.baseDailyRate));
  line(doc,'Tarif lembur per jam',rupiah(data.overtimeRatePerHour));
  const weekly = data.historicalImport ? null : data.weeklyAllowance;
  if (weekly && Array.isArray(weekly.weeks) && weekly.weeks.length) {
    divider(doc);
    heading(doc, 'B.1. RINCIAN UM & TRANSPORT PER MINGGU');
    for (const week of weekly.weeks) {
      line(doc, `Minggu ${week.number}: ${week.from} s.d. ${week.to} (${week.days} hari)`,
        rupiah(week.total), {bold:true, small:true});
      const weekStatus = data.status === 'PAID' && week === weekly.weeks.at(-1) &&
        week.total > 0 && week.paid === 0
        ? 'Dialokasikan bersama gaji bulanan (PAID)' : week.status;
      line(doc, `  UM ${rupiah(week.meal)} + transport ${rupiah(week.transport)}`,
        weekStatus, {small:true});
      if (week.payments?.length || week.refunds?.length || week.paid > 0) {
        for (const payment of week.payments || []) {
          line(doc, `  Sudah dibayar terpisah ${payment.date}`, rupiah(payment.amount), {small:true});
        }
        for (const refund of week.refunds || []) {
          line(doc, `  Pengembalian tunjangan ${refund.date}`, `-${rupiah(refund.amount)}`, {small:true});
        }
        if (Math.abs(Number(week.paid)-Number(week.total)) > 0.01) {
          line(doc, '  Selisih pembayaran terhadap hak minggu ini',
            `${week.paid > week.total ? '+' : '-'}${rupiah(Math.abs(week.paid - week.total))}`,
            {small:true, color:'#a16207'});
        }
      }
    }
    line(doc, 'Total hak tunjangan menurut rincian minggu', rupiah(weekly.weeklyTotal), {bold:true});
    if (Number(weekly.refundTotal||0)>0) line(doc, 'Pengembalian tunjangan (KREDIT)', `-${rupiah(weekly.refundTotal)}`);
    if (Number(weekly.unallocatedRefund||0)>0) line(doc, 'KREDIT tanpa pemetaan minggu (total dihitung bersih)', rupiah(weekly.unallocatedRefund), {small:true});
    line(doc, 'Sudah dibayar terpisah (Utilities)', rupiah(weekly.prepaidTotal));
    line(doc, 'Sisa hak tunjangan menurut rincian mingguan', rupiah(weekly.remainingWeekly), {bold:true});
    if (Math.abs(Number(weekly.variance || 0)) > 0.01) {
      line(doc, 'Selisih terhadap hak tunjangan pada payroll bulanan',
        `${weekly.variance < 0 ? '-' : '+'}${rupiah(Math.abs(weekly.variance))}`,
        {small:true, color:'#a16207'});
      ensure(doc, 44);
      doc.fillColor('#a16207').font('Helvetica').fontSize(8)
        .text('Selisih terhadap komponen payroll tersimpan. Jika belum PAID, batalkan dan Generate ulang setelah memeriksa tanggal absensi. Payslip PAID tetap memakai snapshot historis.', LEFT, doc.y, {width:WIDTH});
      doc.moveDown(0.35);
    }
  }
  divider(doc);
  heading(doc, 'C. UTILITIES');
  line(doc, 'Penyesuaian gapok (jam diakui kurang dari target)', rupiah(data.lateDeductionTotal));
  const manualAdjustment=data.manualAdjustment||{};
  if (Number(manualAdjustment.overtimeExtra||0) || Number(manualAdjustment.lateCorrection||0) ||
    Number(manualAdjustment.lateDeferred||0) || Number(manualAdjustment.kasbonDeferred||0) ||
    Number(manualAdjustment.lateCarryIn||0)) {
    line(doc,'Rekonsiliasi manual: tambahan lembur (non-kas)',rupiah(manualAdjustment.overtimeExtra||0),{small:true});
    line(doc,'Koreksi keterlambatan manual (non-kas)',rupiah(manualAdjustment.lateCorrection||0),{small:true});
    line(doc,'Denda terlambat ditunda ke bulan berikutnya',rupiah(manualAdjustment.lateDeferred||0),{small:true});
    line(doc,'Kasbon ditunda ke bulan berikutnya',rupiah(manualAdjustment.kasbonDeferred||0),{small:true});
    if (Number(manualAdjustment.lateCarryIn||0)>0)
      line(doc,'Sisa denda terlambat bulan sebelumnya',rupiah(manualAdjustment.lateCarryIn),{small:true});
  }

  const utilItems = Array.isArray(data.utilityDeductionItems) ? data.utilityDeductionItems : [];
  // Preserve internal reconciliation items in signed payroll snapshots and
  // consistency checks, but never show them as if they were cash transactions.
  const visibleUtilItems = utilItems.filter(u => u.type !== 'PENYESUAIAN_NON_KAS');
  const tunjanganExcessCredit = utilItems.filter(u => u.type === 'PENYESUAIAN_NON_KAS')
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const reportedUtilitiesTotal = Number(data.utilitiesDeductionTotal || 0);
  const itemizedTotal = utilItems.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  ensure(doc, 48);
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#30333a')
    .text('Utilities', LEFT, doc.y, {width:WIDTH});
  doc.moveDown(0.25);
  if (!visibleUtilItems.length) line(doc, 'Tidak ada transaksi / saldo Utilities', rupiah(0), {small:true});
  for (const item of visibleUtilItems) {
    const prefix = item.type === 'KREDIT' ? 'KREDIT' : (item.type === 'SALDO' ? 'SALDO' : (item.type === 'DITUNDA' ? 'DITUNDA' : 'DEBIT'));
    const itemLabel = `${item.date || '-'} | ${prefix} | ${item.category || 'Lainnya'} | ${item.description || 'Tanpa keterangan'}`;
    const value = Number(item.amount || 0);
    line(doc, itemLabel, `${value < 0 ? '-' : ''}${rupiah(Math.abs(value))}`, {small:true});
  }
  // Some legacy payslips have a summary amount without complete item records.
  // Show any difference explicitly instead of concealing it or changing net pay.
  if (Math.abs(itemizedTotal - reportedUtilitiesTotal) > 0.01) {
    line(doc, 'Selisih rincian historis (perlu verifikasi Admin)',
      rupiah(reportedUtilitiesTotal - itemizedTotal), {small:true, color:'#a16207'});
  }
  line(doc, 'Total DEBIT / saldo positif (tanpa penyesuaian non-kas)', rupiah(utilItems.filter(u=>u.amount>0 && u.type!=='PENYESUAIAN_NON_KAS').reduce((n,u)=>n+Number(u.amount),0)), {small:true});
  line(doc, 'Saldo pengurang (KREDIT / tertunda)', rupiah(utilItems.filter(u=>u.amount<0 && u.type!=='PENYESUAIAN_NON_KAS').reduce((n,u)=>n+Math.abs(Number(u.amount)),0)), {small:true});
  line(doc, 'Subtotal Utilities yang diperhitungkan pada gaji', `${reportedUtilitiesTotal < 0 ? '-' : ''}${rupiah(Math.abs(reportedUtilitiesTotal))}`, {bold:true});
  if (tunjanganExcessCredit > 0.001) {
    ensure(doc, 44);
    doc.font('Helvetica').fontSize(8).fillColor('#59656d')
      .text(`Catatan rekonsiliasi: kelebihan KREDIT Tunjangan ${rupiah(tunjanganExcessCredit)} tidak menambah Net Pay. Ini bukan transaksi Utilities baru.`, LEFT, doc.y, {width:WIDTH});
    doc.moveDown(0.3);
  }
  if (data.historicalUtilityNote) {ensure(doc,52);doc.font('Helvetica').fontSize(8).fillColor('#59656d').text(String(data.historicalUtilityNote),LEFT,doc.y,{width:WIDTH});doc.moveDown(0.4);}
  const totalDeductions=Number(data.lateDeductionTotal||0) + reportedUtilitiesTotal;
  line(doc, 'Total penyesuaian & Utilities',
    `${totalDeductions<0?'-':''}${rupiah(Math.abs(totalDeductions))}`, {bold:true});
  // Do not repeat the explanatory lateness sentence on the payslip.
  // The attendance detail is a dedicated table appendix on the next page.
  attendanceTable(doc, daily,data);
  }
  const pages = doc.bufferedPageRange();
  for (let i=0;i<pages.count;i++) {
    doc.switchToPage(i);
    // Only the local design verification script opts in to the simulation label.
    if (simulation) doc.fillColor('#777777').font('Helvetica-Bold').fontSize(8)
      .text('SIMULASI / BUKAN SLIP GAJI RESMI', LEFT, 18, {width:WIDTH});
    const y = doc.page.height - 77;
    doc.fillColor('#92959b').font('Helvetica').fontSize(8).text(`MAHADIMSUM POS  |  ${i+1}/${pages.count}`, LEFT,y,{width:WIDTH,align:'right'});
  }
      doc.end();
    } catch (err) {
      if (doc) doc.destroy();
      rejectOnce(err);
    }
  });
}
async function streamPayslipPdf(res, data, {inline=false}={}) {
  const buffer = await generatePayslipPdf(data);
  if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Generator tidak menghasilkan dokumen PDF yang valid.');
  }
  const file = `payslip-${String(data.employeeName || 'pegawai').replace(/[^a-z0-9_-]/gi, '_')}-${data.periodStart}_${data.periodEnd}.pdf`;
  res.setHeader('X-Payslip-Renderer', PAYSLIP_RENDERER_VERSION);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${file}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(buffer);
}
module.exports = { PAYSLIP_RENDERER_VERSION, streamPayslipPdf, generatePayslipPdf, isKasbon, duration, periodMonth, summaryRows };
