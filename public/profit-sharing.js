'use strict';
function profitRupiah(v){return 'Rp'+Math.round(Number(v)||0).toLocaleString('id-ID');}
function profitEscape(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
let profitPage=1,profitOwnerFilter='',profitTypeFilter='';
let profitBulkFile=null,profitBulkPreview=null,profitPaymentBusy=false;
let profitRows=[];
const OWNER_ENTRY_TYPES={CAPITAL:'Setoran Modal',CAPITAL_RETURN:'Pengembalian Modal',ADVANCE:'Dana Talangan',ADVANCE_REPAYMENT:'Pengembalian Talangan',LOAN:'Kasbon/Pinjaman Owner',LOAN_REPAYMENT:'Pelunasan Pinjaman Owner',LOAN_PROFIT_OFFSET:'Pinjaman Dipotong Bagi Hasil',PROFIT_PAYOUT:'Bagi Hasil Ditransfer',PROFIT_SHARE:'Bagi Hasil'};
async function renderProfitSharing(){
 const view=document.getElementById('view');
 view.innerHTML='<div class="card">Memuat ringkasan Profit Sharing...</div>';
 try{
  const [data,history,cash]=await Promise.all([api('GET','/admin/profit-sharing/summary'),api('GET',`/admin/profit-sharing/obligations?page=${profitPage}&pageSize=10&ownerId=${encodeURIComponent(profitOwnerFilter)}&type=${encodeURIComponent(profitTypeFilter)}`),api('GET','/admin/profit-sharing/cash-summary').catch(e=>({error:e.message}))]);
  window.mahaProfitOwners=data.owners;
  profitRows=history.entries;
  const kpi=[['Modal Disetor',data.totals.capital],['Dana Talangan Dikeluarkan',data.totals.advances],['Sudah Dikembalikan',data.totals.advancesReturned],['Sisa Dana Talangan',data.totals.advanceOutstanding],['Pinjaman Owner',data.totals.loanOutstanding],['Pinjaman Telah Dilunasi',data.totals.loanRepaid],['Modal Dikembalikan',data.totals.capitalReturned],['Total Bagi Hasil Dibayar',data.totals.profitPayout]];
  const ownerOptions=data.owners.map(o=>`<option value="${o.id}" ${String(profitOwnerFilter)===String(o.id)?'selected':''}>${profitEscape(o.name)}</option>`).join('');
  const typeOptions=Object.entries(OWNER_ENTRY_TYPES).filter(([key])=>['CAPITAL','ADVANCE','LOAN','PROFIT_SHARE'].includes(key)).map(([key,label])=>`<option value="${key}" ${profitTypeFilter===key?'selected':''}>${profitEscape(label)}</option>`).join('');
  view.innerHTML=`<section class="maha-profit-page" aria-label="Dashboard Profit Sharing">
   <header class="maha-profit-header"><h2>Profit Sharing</h2>
   <p class="maha-profit-help">Monitoring modal, dana talangan, pinjaman Owner, dan distribusi profit. Kepemilikan Boy dan Yogo tetap 50:50. Semua angka berasal dari transaksi Owner yang tercatat, bukan saldo rekening bank.</p></header>
   <div class="maha-profit-actions maha-profit-toolbar"><button onclick="profitNewEntry()">+ Catat Transaksi Owner</button><button class="secondary" onclick="profitBulkUpload()">Upload Bulk Excel</button><button class="secondary" onclick="profitSimulation()">Simulasi Bagi Hasil 50:50</button><button class="secondary" onclick="profitPostDistribution()">Tetapkan Bagi Hasil</button></div>
   <div id="profitBulkPreview" class="maha-profit-bulk-preview" hidden></div>
   ${profitCashCard(cash)}
   <div class="maha-profit-grid">${kpi.map(([label,value])=>`<div class="maha-profit-card"><div class="maha-profit-label">${profitEscape(label)}</div><div class="maha-profit-number">${profitRupiah(value)}</div></div>`).join('')}</div>
   <details class="maha-profit-owner-details"><summary>Rincian saldo per Owner</summary><div class="maha-profit-owner-grid">${data.owners.map(o=>`<div class="maha-profit-card"><h3>${profitEscape(o.name)} <small style="font-size:12px;font-weight:500;color:#6a736f">${o.equity_percent}% — ${profitEscape(o.role_title)}</small></h3>
    ${[['Modal Disetor',o.capital],['Modal Dikembalikan',o.capitalReturned],['Dana Talangan Dikeluarkan',o.advances],['Dana Talangan Sudah Diganti',o.advancesReturned],['Sisa Talangan',o.advanceOutstanding],['Pinjaman Owner',o.loanOutstanding],['Pinjaman Sudah Dilunasi',o.loanRepaid],['Bagi Hasil Telah Ditransfer',o.profitPayout]].map(([l,n])=>`<div class="maha-profit-kv"><span>${profitEscape(l)}</span><strong>${profitRupiah(n)}</strong></div>`).join('')}</div>`).join('')}</div></details>
   <div class="maha-profit-card maha-profit-ledger"><h3>Dana Talangan, Modal, Pinjaman & Bagi Hasil</h3>
     <p class="maha-profit-help">Catat pembayaran yang benar-benar terjadi melalui tombol Bayar. Untuk pinjaman Owner, Bayar berarti penerimaan pelunasan. Tanggal dibayarkan adalah tanggal pembayaran aktual terakhir; detail memuat seluruh angsuran.</p>
     <div class="maha-profit-filters"><label for="psOwnerFilter">Owner<select id="psOwnerFilter" onchange="profitChangeFilter()"><option value="">Semua Owner</option>${ownerOptions}</select></label><label for="psTypeFilter">Jenis transaksi<select id="psTypeFilter" onchange="profitChangeFilter()"><option value="">Semua Jenis</option>${typeOptions}</select></label></div>
     <div class="maha-profit-table-wrap"><table class="maha-profit-table maha-profit-obligations"><colgroup><col class="ps-col-transaction"><col class="ps-col-money"><col class="ps-col-money"><col class="ps-col-date"><col class="ps-col-money"><col class="ps-col-action"></colgroup><thead><tr><th scope="col">Transaksi</th><th scope="col">Nominal</th><th scope="col">Nominal<br>Dibayarkan</th><th scope="col">Tanggal<br>Dibayarkan</th><th scope="col">Sisa<br>Kewajiban</th><th scope="col">Aksi</th></tr></thead><tbody>
     ${history.entries.map((t,i)=>`<tr><td><strong class="ps-type">${profitEscape(OWNER_ENTRY_TYPES[t.entry_type]||t.entry_type)}</strong><div class="ps-meta">${profitEscape(t.owner_name)} · ${profitEscape(String(t.entry_date).slice(0,10))}</div><div class="ps-description">${profitEscape(t.description||'—')}</div><div class="ps-meta">${t.row_kind==='PROFIT_ITEM'?'Hak bagi hasil':'#'+profitEscape(t.id)}</div>${profitHistory(t)}</td><td class="ps-money">${profitRupiah(t.amount)}</td><td class="ps-money">${profitRupiah(t.paid_amount)}</td><td class="ps-date">${profitEscape(t.paid_date||'—')}</td><td class="ps-money"><strong>${profitRupiah(t.remaining)}</strong>${profitOffset(t)}</td><td class="ps-action">${profitPayAction(t,i)}</td></tr>`).join('')||'<tr><td colspan="6">Belum ada transaksi.</td></tr>'}</tbody></table></div>
     <div class="maha-profit-mobile-records">${history.entries.map((t,i)=>`<div class="maha-profit-record"><div class="maha-profit-record-head"><strong>${profitEscape(t.owner_name)} · ${profitEscape(OWNER_ENTRY_TYPES[t.entry_type]||t.entry_type)}</strong><strong>${profitRupiah(t.amount)}</strong></div><div class="maha-profit-help">${profitEscape(String(t.entry_date).slice(0,10))} · ${profitEscape(t.description)}</div><div class="maha-profit-payment-grid"><div><span>Nominal Dibayarkan</span><strong>${profitRupiah(t.paid_amount)}</strong></div><div><span>Tanggal Dibayarkan</span><strong>${profitEscape(t.paid_date||'—')}</strong></div><div><span>Sisa Kewajiban</span><strong>${profitRupiah(t.remaining)}</strong>${profitOffset(t)}</div><div>${profitPayAction(t,i)}</div></div>${profitHistory(t)}</div>`).join('')||'<p>Belum ada transaksi.</p>'}</div>
     <div class="maha-profit-pagination"><button class="secondary" ${history.page<=1?'disabled':''} onclick="profitGoPage(${history.page-1})">Sebelumnya</button><span class="maha-profit-help">Halaman ${history.page} dari ${Math.max(1,Math.ceil(history.total/history.pageSize))} (${history.total} transaksi)</span><button class="secondary" ${history.page*history.pageSize>=history.total?'disabled':''} onclick="profitGoPage(${history.page+1})">Berikutnya</button></div>
   </div><div class="maha-profit-safe maha-profit-help" style="margin-top:12px"><strong>Aturan keuangan:</strong> Talangan tidak mengubah kepemilikan. Pengembalian talangan boleh sebagian/lunas. Pinjaman Owner mengurangi hak bagi hasil Owner terkait. Simulasi bukan bukti laba sudah tersedia; pembagian riil wajib dikonfirmasi Admin setelah balik modal dan kas aman. Untuk pembelian stok gunakan <strong>Riwayat Restock</strong> dan pilih Dana Talangan Owner. Jangan input ulang talangan otomatis. Pengembalian talangan mengurangi Kas Profit Sharing pada tanggal pembayaran, bukan Pendapatan Bersih Dashboard. Utilities yang terhubung tidak dihitung dua kali. Untuk pengeluaran lain, gunakan flag Dana Talangan Owner pada form Utilities.</div>
   </section>`;
 }catch(e){view.innerHTML=`<div class="card error"><h2>Profit Sharing</h2><p>${profitEscape(e.message)}</p><p>Pastikan migrasi SQL Profit Sharing telah dijalankan di Supabase, lalu muat ulang.</p><button onclick="renderProfitSharing()">Coba Lagi</button></div>`;}
}
function profitCashCard(c){
 if(!c||c.error||c.balance==null)return `<div class="maha-profit-card maha-profit-cash"><div class="maha-profit-label">Kas</div><p role="alert">Saldo kas belum dapat dimuat. ${profitEscape(c?.error||'Muat ulang untuk mencoba lagi.')}</p></div>`;
 const r=c.review||{},reviewCount=Object.values(r).reduce((n,ids)=>n+(Array.isArray(ids)?ids.length:0),0);
 const rows=[['Penjualan Cash',c.salesCash],['Penjualan QRIS',c.salesQris],['Pengeluaran Utilities bersih',-c.utilityNet],['Transfer payroll di luar Utilities',-c.payrollCash],['Pengembalian dana talangan',-c.advanceRepayments],['Bagi hasil ditransfer',-c.profitPayout],['Pengembalian modal',-c.capitalReturn],['Pinjaman Owner dicairkan',-c.ownerLoans],['Pelunasan pinjaman Owner (kas)',c.ownerLoanRepayments]];
 const rupiah=v=>(v<0?'-':'')+profitRupiah(Math.abs(v));
 const reviewLabels={unlinkedRepayments:'Pembayaran talangan tanpa relasi Utilities (cek pencatatan manual)',unmatchedRepaymentUtilities:'Utilities pengembalian tanpa relasi pembayaran pada periode',possibleDuplicates:'Kandidat pembayaran tercatat ganda (ID pembayaran)',linkedMismatch:'Relasi pembayaran tidak cocok',payrollUnreviewed:'Payroll belum direkonsiliasi',unclassifiedOwnerAdvances:'Talangan tanpa relasi pembelian (cek apakah ada transfer masuk)'};
 return `<div class="maha-profit-card maha-profit-cash"><div class="maha-profit-label">Kas</div><div class="maha-profit-number">${rupiah(c.balance)}</div><p class="maha-profit-help">Estimasi kas hasil penjualan · ${profitEscape(c.from||'Belum ada penjualan')} s/d ${profitEscape(c.to)} · seluruh Owner. Bukan saldo bank terverifikasi.</p><details><summary>Rincian perhitungan Kas</summary>${rows.map(([l,v])=>`<div class="maha-profit-kv"><span>${profitEscape(l)}</span><strong>${rupiah(v)}</strong></div>`).join('')}<div class="maha-profit-kv"><strong>Kas tercatat</strong><strong>${rupiah(c.balance)}</strong></div><p class="maha-profit-help">Tidak memasukkan setoran modal, saldo awal, atau dana masuk Owner yang belum dikonfirmasi sebagai penerimaan rekening. Tidak menganggap offset bagi hasil sebagai kas.</p></details>${reviewCount?`<details class="maha-profit-help"><summary>Perlu rekonsiliasi data historis</summary>${Object.entries(reviewLabels).filter(([k])=>r[k]?.length).map(([k,l])=>`<p>${profitEscape(l)}: ${profitEscape(r[k].join(', '))}</p>`).join('')}</details>`:''}</div>`;
}
function profitOffset(t){return Number(t.offset_amount)>0?`<div class="maha-profit-help">${t.entry_type==='PROFIT_SHARE'?'Potongan pinjaman sebelum transfer':'Potongan non-kas'}: ${profitRupiah(t.offset_amount)}</div>`:'';}
function profitHistory(t){
 const history=Array.isArray(t.payment_history)?t.payment_history:[];
 return history.length?`<details class="maha-profit-history"><summary>Riwayat (${history.length})</summary>${history.map(p=>`<div>${profitEscape(p.date)} · ${profitRupiah(p.amount)}${p.type==='LOAN_PROFIT_OFFSET'?' (potong bagi hasil, non-kas)':''}<div class="maha-profit-help">#${profitEscape(p.id)} · ${profitEscape(p.description||'')}</div></div>`).join('')}</details>`:'';
}
function profitPayAction(t,i){
 return Number(t.remaining)>0 && ['ENTRY','PROFIT_ITEM'].includes(t.row_kind)?`<button type="button" class="maha-profit-pay" onclick="profitPay(${i})">Bayar</button>`:'<span class="maha-profit-paid">Lunas</span>';
}
async function profitPay(index){
 if(profitPaymentBusy)return;
 const row=profitRows[index];if(!row||Number(row.remaining)<=0)return;
 profitPaymentBusy=true;
 try{
  const incoming=row.entry_type==='LOAN', due=Number(row.remaining);
  const v=await promptDialog(incoming?'Catat Pelunasan Pinjaman Owner':'Catat Pembayaran',[
    {name:'amount',label:'Nominal Dibayarkan (Rp)',type:'number',value:String(due)},
    {name:'date',label:'Tanggal Dibayarkan',type:'date',value:jakartaISODate()}
  ]);
  if(!v)return;
  const amount=Number(v.amount);
  if(!Number.isSafeInteger(amount)||amount<=0||amount>due)throw Error('Nominal harus positif dan tidak melebihi sisa '+profitRupiah(due)+'.');
  if(!v.date)throw Error('Tanggal pembayaran wajib diisi.');
  if(!await confirmDialog(`${incoming?'Penerimaan pelunasan':'Pembayaran'} ${profitRupiah(amount)} · ${row.owner_name} · ${v.date}. Pastikan uang benar-benar ${incoming?'diterima':'dibayarkan'}. Simpan?`))return;
  const endpoint=row.row_kind==='PROFIT_ITEM'?'profit-batch-items':'entries';
  await api('POST',`/admin/profit-sharing/${endpoint}/${encodeURIComponent(row.id)}/pay`,{amount,date:v.date,expectedRemaining:due,paymentConfirmed:true});
  await alertDialog('Pembayaran berhasil dicatat.');
  await renderProfitSharing();
 }catch(e){await alertDialog(e.message);await renderProfitSharing();}
 finally{profitPaymentBusy=false;}
}
function profitChangeFilter(){profitOwnerFilter=document.getElementById('psOwnerFilter').value;profitTypeFilter=document.getElementById('psTypeFilter').value;profitPage=1;void renderProfitSharing();}
function profitGoPage(n){profitPage=n;void renderProfitSharing();}
async function profitNewEntry(){
 try{
  const owners=window.mahaProfitOwners||[];
  const ownerChoices=owners.map(o=>({value:String(o.id),label:o.name}));
  if(!ownerChoices.length)throw Error('Master Owner belum tersedia.');
  const typeChoices=['CAPITAL','ADVANCE','LOAN'].map(v=>({value:v,label:OWNER_ENTRY_TYPES[v]}));
  const value=await promptDialog('Catat Transaksi Owner',[
    {name:'ownerId',label:'Owner',type:'select',options:ownerChoices,value:ownerChoices[0].value},
    {name:'entryType',label:'Jenis',type:'select',options:typeChoices,value:'ADVANCE'},
    {name:'date',label:'Tanggal',type:'date',value:jakartaISODate()},
    {name:'amount',label:'Nominal Rupiah',type:'number',value:''},
    {name:'description',label:'Keterangan',value:''}
  ]);
  if(!value)return;
  const data={...value,ownerId:Number(value.ownerId),amount:Number(value.amount)};
  await api('POST','/admin/profit-sharing/entries',data);
  await alertDialog('Transaksi Owner berhasil dicatat.');renderProfitSharing();
 }catch(e){await alertDialog(e.message);}
}
async function profitSimulation(){
 try{
  const v=await promptDialog('Simulasi Bagi Hasil 50:50',[
    {name:'grossProfit',label:'Total profit yang layak dibagikan (bukan omzet)',type:'number',value:''},
    {name:'reserve',label:'Saldo kas operasional yang wajib ditahan',type:'number',value:'0'}
  ]);if(!v)return;
  const s=await api('POST','/admin/profit-sharing/simulate',{grossProfit:Number(v.grossProfit),reserve:Number(v.reserve)});
  const lines=s.shares.map(x=>`${x.owner}: Hak ${profitRupiah(x.grossShare)} - Pinjaman ${profitRupiah(x.loanOffset)} = Transfer ${profitRupiah(x.netPayout)}`);
  await alertDialog(`Simulasi (bukan transfer nyata):\n${lines.join('\n')}\nTotal transfer ${profitRupiah(s.totalTransfer)}. Verifikasi balik modal dan kas tetap wajib.`);
 }catch(e){await alertDialog(e.message);}
}
async function profitPostDistribution(){
 try{
  const v=await promptDialog('Tetapkan Bagi Hasil',[
   {name:'date',label:'Tanggal Persetujuan',type:'date',value:jakartaISODate()},
   {name:'periodLabel',label:'Periode Unik (contoh: Oktober 2026 - Distribusi 1)',value:''},
   {name:'grossProfit',label:'Total profit siap dibagi dan disetujui (Rp)',type:'number',value:''},
   {name:'reserve',label:'Kas operasional ditahan (Rp)',type:'number',value:'0'},
   {name:'note',label:'Dasar persetujuan/laporan keuangan',type:'textarea',value:''}
  ]);if(!v)return;
  const yes=await confirmDialog('Pastikan laba sudah balik modal dan kas cukup setelah kewajiban & cadangan. Setujui hak bagi hasil 50:50 dan pemotongan pinjaman Owner terkait? Transfer aktual dicatat terpisah melalui tombol Bayar.');
  if(!yes)return;
  const s=await api('POST','/admin/profit-sharing/profit-batches/approve',{...v,grossProfit:Number(v.grossProfit),reserve:Number(v.reserve),capitalRecoveredConfirmed:true,cashConfirmed:true,allocationConfirmed:true});
  await alertDialog('Hak bagi hasil #'+s.batchId+' disetujui. Transfer belum dicatat; gunakan tombol Bayar per Owner. Potongan pinjaman adalah non-kas.');profitPage=1;profitTypeFilter='PROFIT_SHARE';renderProfitSharing();
 }catch(e){await alertDialog(e.message);}
}

// Import is reviewed first and committed atomically; upload does not bypass profit distribution approval.
async function profitBulkUpload(){
 try{
  profitBulkFile=null;profitBulkPreview=null;
  const file=await uploadExcelDialog('Upload Bulk Transaksi Owner',
   'Gunakan template untuk mengisi tanggal, Owner, jenis transaksi, nominal, dan keterangan. Untuk pengembalian historis, isi related_entry_id. Maksimal 200 baris; periksa preview sebelum menyimpan. Bagi hasil dicatat melalui Tetapkan Bagi Hasil.',
   '/api/admin/profit-sharing/entries/bulk/template.xlsx');
  if(!file)return;
  await profitBulkStage({xlsxBase64:file});
 }catch(e){profitBulkUploadError(e);}
}
async function profitBulkStage(payload){
 try{
  const panel=document.getElementById('profitBulkPreview');
  if(!panel){await alertDialog('Menu Profit Sharing berubah. Buka kembali dan ulangi upload.');return;}
  panel.hidden=false;panel.innerHTML='<p>Memeriksa file dan kemungkinan transaksi duplikat...</p>';
  const preview=await api('POST','/admin/profit-sharing/entries/bulk/preview',payload);
  profitBulkFile=payload;profitBulkPreview=preview;
  profitShowBulkPreview();
 }catch(e){profitBulkUploadError(e);}
}
async function profitBulkUploadError(e){
 profitBulkFile=null;profitBulkPreview=null;
  const panel=document.getElementById('profitBulkPreview');
  if(panel){panel.hidden=false;panel.innerHTML=`<p role="alert">${profitEscape(e.message)}</p><button class="secondary" onclick="profitBulkCancel()">Tutup</button>`;}
  else await alertDialog('Gagal membaca file: '+e.message);
}
function profitShowBulkPreview(){
 const p=profitBulkPreview,panel=document.getElementById('profitBulkPreview');
 if(!p||!panel)return;
 const badge=status=>status==='BARU'?'Akan disimpan':status==='SUDAH_ADA'?'Sudah ada (dilewati)':'Perlu diperbaiki';
 const details=p.rows.slice(0,25).map(r=>`<tr><td data-label="Baris Excel">${r.row}</td><td data-label="Owner">${profitEscape(r.ownerName||'-')}</td><td data-label="Tanggal">${profitEscape(r.date||'-')}</td><td data-label="Jenis">${profitEscape(OWNER_ENTRY_TYPES[r.entryType]||r.entryType||'-')}</td><td data-label="Nominal">${profitRupiah(r.amount)}</td><td data-label="Status">${profitEscape(badge(r.status))}</td><td data-label="Catatan">${profitEscape(r.error||'—')}</td></tr>`).join('');
 panel.hidden=false;
 panel.innerHTML=`<h3>Periksa hasil upload sebelum menyimpan</h3>
  <p class="maha-profit-help">Total ${p.totalRows} baris · <strong>${p.createdCount} baru</strong> · ${p.skippedCount} sudah ada (tidak diimpor ulang) · ${p.errors.length} bermasalah. ${p.errors.length?'Perbaiki Excel lalu upload ulang. Belum ada data disimpan.':'Tidak ada data yang disimpan sebelum Anda menekan Konfirmasi Simpan.'}</p>
  <div class="maha-profit-table-wrap"><table class="maha-profit-table"><thead><tr><th>Baris Excel</th><th>Owner</th><th>Tanggal</th><th>Jenis</th><th>Nominal</th><th>Status</th><th>Catatan</th></tr></thead><tbody>${details}</tbody></table></div>
  ${p.rows.length>25?`<p class="maha-profit-help">Menampilkan 25 baris pertama dari ${p.rows.length} baris; semua baris tetap diperiksa.</p>`:''}
  ${p.errors.length?`<div class="maha-profit-bulk-errors" role="alert">${p.errors.slice(0,20).map(e=>`<p>Baris ${e.row}: ${profitEscape(e.error)}</p>`).join('')}${p.errors.length>20?'<p>Perbaiki seluruh baris bermasalah lalu periksa ulang file.</p>':''}</div>`:''}
  <div class="maha-profit-actions"><button onclick="profitBulkConfirm()" ${!p.ready?'disabled':''}>Konfirmasi Simpan ${p.createdCount} Transaksi</button><button class="secondary" onclick="profitBulkCancel()">Batal</button></div>`;
 panel.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function profitBulkCancel(){profitBulkFile=null;profitBulkPreview=null;const el=document.getElementById('profitBulkPreview');if(el){el.hidden=true;el.innerHTML='';}}
async function profitBulkConfirm(){
 if(!profitBulkPreview?.ready||!profitBulkFile){await alertDialog('File belum lolos pemeriksaan.');return;}
 const yes=await confirmDialog(`Simpan ${profitBulkPreview.createdCount} transaksi Owner baru? Semua baris harus valid. Tindakan ini hanya mencatat transaksi Owner yang sudah terjadi, bukan transfer otomatis.`);
 if(!yes)return;
 const file=profitBulkFile;
 try{
  const button=document.querySelector('#profitBulkPreview button:not(.secondary)');if(button)button.disabled=true;
  const result=await api('POST','/admin/profit-sharing/entries/bulk',{...file,confirmed:true});
  profitBulkFile=null;profitBulkPreview=null;
  await alertDialog(`${result.createdCount} transaksi Owner berhasil disimpan. ${result.skippedCount} transaksi yang sudah ada dilewati. Tidak ada transaksi ganda dibuat.`);
  profitPage=1;await renderProfitSharing();
 }catch(e){profitBulkFile=null;profitBulkPreview=null;
  await alertDialog('Gagal menyimpan: '+e.message+' Semua transaksi pada upload yang gagal dibatalkan. Mohon lakukan preview ulang.');
  await renderProfitSharing();
 }
}
