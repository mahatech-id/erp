'use strict';
const {db} = require('../db');
const {logAudit} = require('./audit');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TYPES = ['CAPITAL','CAPITAL_RETURN','ADVANCE','ADVANCE_REPAYMENT','LOAN','LOAN_REPAYMENT'];
const ROOT = new Set(['CAPITAL','ADVANCE','LOAN']);
const REVERSE = { CAPITAL_RETURN:'CAPITAL', ADVANCE_REPAYMENT:'ADVANCE', LOAN_REPAYMENT:'LOAN', LOAN_PROFIT_OFFSET:'LOAN' };
function dateValue(s) { const d=String(s||''); if(!DATE.test(d)||Number.isNaN(Date.parse(d+'T00:00:00Z'))||new Date(d+'T00:00:00Z').toISOString().slice(0,10)!==d)throw Error('Tanggal harus YYYY-MM-DD.');return d; }
function positiveAmount(n) { const v=Number(n); if(!Number.isSafeInteger(v)||v<=0||v>1000000000000)throw Error('Nominal harus rupiah positif bulat, maksimum Rp1 triliun.');return v; }
function ownerById(id) {const owner=db.prepare('SELECT * FROM business_owners WHERE id=?').get(id);if(!owner)throw Error('Owner tidak ditemukan.');return owner;}
function settledTotal(rootId) { const r=db.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM owner_financial_entries WHERE related_entry_id=? AND entry_type IN ('CAPITAL_RETURN','ADVANCE_REPAYMENT','LOAN_REPAYMENT','LOAN_PROFIT_OFFSET')").get(rootId);return Number(r?.total||0); }
function outstanding(rootId) {const root=db.prepare("SELECT *,TO_CHAR(entry_date,'YYYY-MM-DD') AS origin_date FROM owner_financial_entries WHERE id=? FOR UPDATE").get(rootId);if(!root)throw Error('Transaksi asal tidak ditemukan.');return {...root,remaining:Math.max(0,Number(root.amount)-settledTotal(rootId))};}
function createEntry(input, actorId) {
  const type=String(input.entryType||'').toUpperCase();
  if(!TYPES.includes(type))throw Error('Jenis transaksi Owner tidak dikenal.');
  const owner=ownerById(input.ownerId), amount=positiveAmount(input.amount), date=dateValue(input.date);
  const description=String(input.description||'').trim();
  if(description.length<4||description.length>500)throw Error('Deskripsi wajib 4–500 karakter.');
  let related=null;
  if(REVERSE[type]) {
    related=outstanding(input.relatedEntryId);
    if(related.entry_type!==REVERSE[type]||String(related.owner_id)!==String(owner.id))throw Error('Referensi transaksi tidak sesuai Owner atau jenis.');
    if(amount>related.remaining)throw Error('Pengembalian melebihi sisa saldo transaksi asal.');
  }
  const info=db.prepare(`INSERT INTO owner_financial_entries(owner_id,entry_date,entry_type,amount,description,related_entry_id,created_by)
    VALUES (?,?,?,?,?,?,?)`).run(owner.id,date,type,amount,description,related?.id||null,actorId);
  if(type==='ADVANCE_REPAYMENT' && related?.restock_event_id) {
    const origin = String(related.origin_date||related.entry_date).slice(0,10);
    if(date<origin)throw Error('Tanggal pembayaran tidak boleh sebelum tanggal transaksi asal.');
    const u=db.prepare(`INSERT INTO utilities (date,description,category,type,amount,created_by,payroll_kind,funding_source,restock_event_id)
      VALUES (?,?,'Pengembalian Dana Talangan','DEBIT',?,?,'NON_PAYROLL','BUSINESS',?)`)
      .run(date,`Pengembalian Restock #${related.restock_event_id} — ${owner.name}`,amount,actorId,related.restock_event_id);
    db.prepare('UPDATE owner_financial_entries SET utility_id=? WHERE id=?').run(u.lastInsertRowid,info.lastInsertRowid);
    logAudit({actorId,action:'CREATE',module:'utilities',recordId:u.lastInsertRowid,newValue:{restock_event_id:related.restock_event_id,owner_payment_id:info.lastInsertRowid,amount}});
  }
  logAudit({actorId,action:'CREATE',module:'owner_finance',recordId:info.lastInsertRowid,newValue:{ownerId:owner.id,type,amount,date,description,relatedEntryId:related?.id||null}});
  return db.prepare('SELECT * FROM owner_financial_entries WHERE id=?').get(info.lastInsertRowid);
}
const postEntry=db.transaction(createEntry);
function checkUtilityAdvance(utilityId, body, actorId, utilityBefore=null) {
  const fundingSource=body.funding_source==='OWNER_ADVANCE'?'OWNER_ADVANCE':'BUSINESS';
  const ownerId=fundingSource==='OWNER_ADVANCE'?Number(body.funding_owner_id):null;
  if(fundingSource==='OWNER_ADVANCE') {
    ownerById(ownerId);
    if(String(body.type)!=='DEBIT')throw Error('Dana talangan Owner hanya boleh untuk pengeluaran DEBIT Utilities.');
  }
  const existing=db.prepare("SELECT * FROM owner_financial_entries WHERE utility_id=? AND entry_type='ADVANCE' FOR UPDATE").get(utilityId);
  if(existing&&settledTotal(existing.id)>0) {
    if(fundingSource!=='OWNER_ADVANCE'||Number(existing.owner_id)!==ownerId||Number(existing.amount)!==Number(body.amount))
      throw Error('Talangan telah dikembalikan sebagian/seluruhnya. Tidak boleh mengganti Owner, nominal, atau sumber dana. Koreksi melalui transaksi dan audit.');
  }
  if(existing && fundingSource!=='OWNER_ADVANCE') db.prepare('DELETE FROM owner_financial_entries WHERE id=?').run(existing.id);
  else if(existing) db.prepare('UPDATE owner_financial_entries SET owner_id=?,amount=?,entry_date=?,description=? WHERE id=?')
    .run(ownerId,body.amount,body.date,String(body.description||'Pengeluaran Owner'),existing.id);
  else if(fundingSource==='OWNER_ADVANCE') db.prepare(`INSERT INTO owner_financial_entries(owner_id,entry_date,entry_type,amount,description,utility_id,created_by)
      VALUES (?,?,'ADVANCE',?,?,?,?)`).run(ownerId,body.date,body.amount,body.description||'Talangan Utilities',utilityId,actorId);
  db.prepare('UPDATE utilities SET funding_source=?,funding_owner_id=? WHERE id=?').run(fundingSource,ownerId,utilityId);
}
function deleteUtilityAdvance(utilityId) {
 const row=db.prepare("SELECT id FROM owner_financial_entries WHERE utility_id=? AND entry_type='ADVANCE' FOR UPDATE").get(utilityId);
 if(!row)return;
 if(settledTotal(row.id)>0)throw Error('Utilities punya talangan yang sudah dibayar. Tidak dapat dihapus.');
 db.prepare('DELETE FROM owner_financial_entries WHERE id=?').run(row.id);
}
function ownerSummary() {
 const owners=db.prepare('SELECT * FROM business_owners ORDER BY code').all();
 const raw=db.prepare(`SELECT owner_id, entry_type, SUM(amount) AS total FROM owner_financial_entries
   GROUP BY owner_id,entry_type`).all();
 const agg=(id,type)=>Number(raw.find(r=>String(r.owner_id)===String(id)&&r.entry_type===type)?.total||0);
 const items=owners.map(o=>{
   const capital=agg(o.id,'CAPITAL'), capitalReturned=agg(o.id,'CAPITAL_RETURN');
   const advances=agg(o.id,'ADVANCE'), advancesReturned=agg(o.id,'ADVANCE_REPAYMENT');
   const loans=agg(o.id,'LOAN'), loanRepaid=agg(o.id,'LOAN_REPAYMENT')+agg(o.id,'LOAN_PROFIT_OFFSET');
   return {...o, capital,capitalReturned,capitalOutstanding:capital-capitalReturned,advances,advancesReturned,
      advanceOutstanding:advances-advancesReturned,loans,loanRepaid,loanOutstanding:loans-loanRepaid,
      profitPayout:agg(o.id,'PROFIT_PAYOUT')};
 });
 return {owners:items,totals:items.reduce((sum,o)=>{
   for(const key of ['capital','capitalReturned','capitalOutstanding','advances','advancesReturned','advanceOutstanding','loans','loanRepaid','loanOutstanding','profitPayout'])sum[key]=(sum[key]||0)+o[key];return sum;
 },{})};
}
function listEntries({ownerId,type,page=1,pageSize=10}) {
 const pg=Math.min(10000,Math.max(1,Number(page)||1)),size=Math.min(25,Math.max(1,Number(pageSize)||10));
 const filters=[],args=[];
 if(ownerId){ownerById(ownerId);filters.push('f.owner_id=?');args.push(ownerId);}
 if(type){if(![...TYPES,'LOAN_PROFIT_OFFSET','PROFIT_PAYOUT'].includes(type))throw Error('Tipe filter tidak valid.');filters.push('f.entry_type=?');args.push(type);}
 const where=filters.length?' WHERE '+filters.join(' AND '):'';
 const total=Number(db.prepare('SELECT COUNT(*) AS n FROM owner_financial_entries f'+where).get(...args)?.n||0);
 const entries=db.prepare(`SELECT f.*,TO_CHAR(f.entry_date,'YYYY-MM-DD') AS entry_date,o.name AS owner_name,
     CASE WHEN f.entry_type IN ('CAPITAL','ADVANCE','LOAN') THEN
       f.amount-COALESCE((SELECT SUM(x.amount) FROM owner_financial_entries x WHERE x.related_entry_id=f.id),0) ELSE NULL END AS remaining
     FROM owner_financial_entries f JOIN business_owners o ON o.id=f.owner_id${where}
     ORDER BY f.entry_date DESC,f.id DESC LIMIT ? OFFSET ?`).all(...args,size,(pg-1)*size);
 return {entries,page:pg,pageSize:size,total};
}
// Each obligation is displayed once; repayments remain individual immutable ledger entries.
const PAY_TYPE = {CAPITAL:'CAPITAL_RETURN',ADVANCE:'ADVANCE_REPAYMENT',LOAN:'LOAN_REPAYMENT'};
function listObligations({ownerId,type,page=1,pageSize=10}={}) {
 const pg=Math.min(10000,Math.max(1,Math.floor(Number(page)||1))), size=Math.min(25,Math.max(1,Math.floor(Number(pageSize)||10)));
 const filters=[],args=[];
 if(ownerId){ownerById(ownerId);filters.push('q.owner_id=?');args.push(ownerId);}
 if(type){if(!['CAPITAL','ADVANCE','LOAN','PROFIT_SHARE'].includes(type))throw Error('Tipe filter tidak valid.');filters.push('q.entry_type=?');args.push(type);}
 const where=filters.length?' WHERE '+filters.join(' AND '):'';
 const base=`WITH obligations AS (
  SELECT f.id,f.owner_id,f.entry_date,f.entry_type,f.amount,f.description,'ENTRY'::text AS row_kind,
    GREATEST(0,f.amount-COALESCE(p.settled,0)) AS remaining,
    COALESCE(p.paid,0) AS paid_amount,p.paid_date,COALESCE(p.offset_amount,0) AS offset_amount,
    COALESCE(p.history,'[]'::jsonb) AS payment_history
  FROM owner_financial_entries f
  LEFT JOIN LATERAL (
    SELECT SUM(x.amount) AS settled,
      SUM(x.amount) FILTER (WHERE x.entry_type IN ('CAPITAL_RETURN','ADVANCE_REPAYMENT','LOAN_REPAYMENT')) AS paid,
      MAX(x.entry_date) FILTER (WHERE x.entry_type IN ('CAPITAL_RETURN','ADVANCE_REPAYMENT','LOAN_REPAYMENT')) AS paid_date,
      SUM(x.amount) FILTER (WHERE x.entry_type='LOAN_PROFIT_OFFSET') AS offset_amount,
      jsonb_agg(jsonb_build_object('id',x.id,'date',TO_CHAR(x.entry_date,'YYYY-MM-DD'),'amount',x.amount,'type',x.entry_type,'description',x.description) ORDER BY x.entry_date,x.id) AS history
    FROM owner_financial_entries x WHERE x.related_entry_id=f.id AND x.entry_type IN ('CAPITAL_RETURN','ADVANCE_REPAYMENT','LOAN_REPAYMENT','LOAN_PROFIT_OFFSET')
  ) p ON TRUE WHERE f.entry_type IN ('CAPITAL','ADVANCE','LOAN')
  UNION ALL
  SELECT i.id,i.owner_id,b.distribution_date,'PROFIT_SHARE',i.net_payout,'Bagi hasil '||b.period_label,'PROFIT_ITEM',
    GREATEST(0,i.net_payout-COALESCE(p.paid,0)),COALESCE(p.paid,0),p.paid_date,i.loan_offset,COALESCE(p.history,'[]'::jsonb)
  FROM owner_profit_batch_items i JOIN owner_profit_batches b ON b.id=i.batch_id
  LEFT JOIN LATERAL (
    SELECT SUM(x.amount) AS paid,MAX(x.entry_date) AS paid_date,
      jsonb_agg(jsonb_build_object('id',x.id,'date',TO_CHAR(x.entry_date,'YYYY-MM-DD'),'amount',x.amount,'type',x.entry_type,'description',x.description) ORDER BY x.entry_date,x.id) AS history
    FROM owner_financial_entries x WHERE x.profit_batch_id=i.batch_id AND x.owner_id=i.owner_id AND x.entry_type='PROFIT_PAYOUT'
  ) p ON TRUE
  UNION ALL
  -- Preserve any older direct payout that has no matching batch item.
  SELECT f.id,f.owner_id,f.entry_date,'PROFIT_SHARE',f.amount,f.description,'LEGACY',0::numeric,f.amount,f.entry_date,0::numeric,
    jsonb_build_array(jsonb_build_object('id',f.id,'date',TO_CHAR(f.entry_date,'YYYY-MM-DD'),'amount',f.amount,'type',f.entry_type,'description',f.description))
  FROM owner_financial_entries f WHERE f.entry_type='PROFIT_PAYOUT' AND NOT EXISTS (
    SELECT 1 FROM owner_profit_batch_items i WHERE i.batch_id=f.profit_batch_id AND i.owner_id=f.owner_id)
 )`;
 const total=Number(db.prepare(base+' SELECT COUNT(*) AS n FROM obligations q'+where).get(...args)?.n||0);
 const entries=db.prepare(base+` SELECT q.id,q.owner_id,q.entry_type,q.amount,q.description,q.row_kind,q.remaining,q.paid_amount,q.offset_amount,q.payment_history,
   TO_CHAR(q.entry_date,'YYYY-MM-DD') AS entry_date,TO_CHAR(q.paid_date,'YYYY-MM-DD') AS paid_date,o.name AS owner_name FROM obligations q JOIN business_owners o ON o.id=q.owner_id${where}
   ORDER BY q.entry_date DESC,q.row_kind,q.id DESC LIMIT ? OFFSET ?`).all(...args,size,(pg-1)*size);
 return {entries,page:pg,pageSize:size,total};
}
function checkPayment(input,remaining,originDate) {
 if(input.paymentConfirmed!==true)throw Error('Konfirmasi pembayaran aktual diperlukan.');
 const amount=positiveAmount(input.amount), date=dateValue(input.date);
 if(input.expectedRemaining==null||!Number.isFinite(Number(input.expectedRemaining))||Number(input.expectedRemaining)!==remaining)
   throw Error('Sisa pembayaran berubah. Muat ulang laporan sebelum mencatat pembayaran.');
 if(amount>remaining)throw Error('Nominal melebihi sisa pembayaran.');
 const origin=originDate instanceof Date?originDate.toISOString().slice(0,10):String(originDate).slice(0,10);
 if(date<origin)throw Error('Tanggal pembayaran tidak boleh sebelum tanggal transaksi asal.');
 return {amount,date};
}
const payEntry=db.transaction((id,input,actorId)=>{
 const root=outstanding(id),type=PAY_TYPE[root.entry_type];
 if(!type)throw Error('Hanya transaksi asal modal, talangan atau pinjaman yang dapat dibayar.');
 const {amount,date}=checkPayment(input,root.remaining,root.origin_date||root.entry_date);
 return createEntry({ownerId:root.owner_id,entryType:type,amount,date,relatedEntryId:root.id,
   description:({CAPITAL_RETURN:'Pengembalian modal',ADVANCE_REPAYMENT:'Pengembalian dana talangan',LOAN_REPAYMENT:'Pelunasan pinjaman Owner'})[type]+' #'+root.id},actorId);
});
const payProfitItem=db.transaction((id,input,actorId)=>{
 const item=db.prepare(`SELECT i.*,TO_CHAR(b.distribution_date,'YYYY-MM-DD') AS distribution_date,b.period_label
 FROM owner_profit_batch_items i JOIN owner_profit_batches b ON b.id=i.batch_id WHERE i.id=? FOR UPDATE OF i`).get(id);
 if(!item)throw Error('Hak bagi hasil tidak ditemukan.');
 const paid=Number(db.prepare(`SELECT COALESCE(SUM(amount),0) AS total FROM owner_financial_entries
   WHERE profit_batch_id=? AND owner_id=? AND entry_type='PROFIT_PAYOUT'`).get(item.batch_id,item.owner_id)?.total||0);
 const {amount,date}=checkPayment(input,Math.max(0,Number(item.net_payout)-paid),item.distribution_date);
 const info=db.prepare(`INSERT INTO owner_financial_entries(owner_id,entry_date,entry_type,amount,description,profit_batch_id,created_by)
   VALUES (?,?,'PROFIT_PAYOUT',?,?,?,?)`).run(item.owner_id,date,amount,'Pembayaran bagi hasil '+item.period_label,item.batch_id,actorId);
 logAudit({actorId,action:'CREATE',module:'profit_sharing',recordId:info.lastInsertRowid,newValue:{batchId:item.batch_id,ownerId:item.owner_id,amount,date,profitBatchItemId:item.id}});
 return db.prepare('SELECT * FROM owner_financial_entries WHERE id=?').get(info.lastInsertRowid);
});
function simulateProfit(input) {
 const gross=Number(input.grossProfit||0),reserve=Number(input.reserve||0);
 if(!Number.isSafeInteger(gross)||gross<0||!Number.isSafeInteger(reserve)||reserve<0)throw Error('Nominal simulasi tidak valid.');
 const {owners}=ownerSummary();
 if(owners.length!==2||owners.reduce((n,o)=>n+Number(o.equity_percent),0)!==100)throw Error('Konfigurasi kepemilikan Owner tidak berjumlah 100%.');
 let allocated=0;
 const shares=owners.map((o,i)=>{
  const share=i===owners.length-1?gross-allocated:Math.floor(gross*Number(o.equity_percent)/100);
  allocated+=share;
  const offset=Math.min(share,Math.max(0,o.loanOutstanding));
  return {ownerId:o.id,owner:o.name,equityPercent:Number(o.equity_percent),grossShare:share,loanOffset:offset,netPayout:share-offset};
 });
 return {grossProfit:gross,reserve,shares,totalTransfer:shares.reduce((n,s)=>n+s.netPayout,0),
    ready:Boolean(input.capitalRecoveredConfirmed&&input.cashConfirmed),
    note:'Simulasi: jumlah laba yang layak dibagi harus ditetapkan dan dikonfirmasi Admin. Tidak otomatis membuktikan balik modal atau kecukupan kas.'};
}
function persistProfitBatch(input,actorId,recordTransfer){
 if(input.capitalRecoveredConfirmed!==true||input.cashConfirmed!==true||(recordTransfer&&input.transferConfirmed!==true)||(!recordTransfer&&input.allocationConfirmed!==true))
   throw Error('Wajib konfirmasi balik modal, kas aman dan '+(recordTransfer?'transfer aktual.':'persetujuan pembagian serta pemotongan pinjaman.'));
 // Lock in a fixed order across approvals, then calculate the offset against current debts.
 db.prepare('SELECT id FROM business_owners ORDER BY id FOR UPDATE').all();
 db.prepare("SELECT id FROM owner_financial_entries WHERE entry_type='LOAN' ORDER BY id FOR UPDATE").all();
 const simulated=simulateProfit({grossProfit:input.grossProfit,reserve:input.reserve,capitalRecoveredConfirmed:true,cashConfirmed:true});
 if(simulated.grossProfit<=0)throw Error('Jumlah profit dibagikan harus positif.');
 const when=dateValue(input.date), note=String(input.note||'').trim(),label=String(input.periodLabel||'').trim();
 if(note.length<8||note.length>500||label.length<4||label.length>100)throw Error('Periode dan alasan pembagian wajib diisi.');
 // Serialized per owner; concurrent distributions cannot settle the same loan twice.
 for(const s of simulated.shares)ownerById(s.ownerId);
 const batch=db.prepare(`INSERT INTO owner_profit_batches(distribution_date,period_label,total_gross,operational_reserve,cash_confirmed,capital_recovered_confirmed,note,created_by)
   VALUES(?,?,?,?,true,true,?,?)`).run(when,label,simulated.grossProfit,simulated.reserve,note,actorId);
 const batchId=batch.lastInsertRowid;
 for(const share of simulated.shares){
   const loans=db.prepare(`SELECT f.* FROM owner_financial_entries f
      WHERE f.owner_id=? AND f.entry_type='LOAN' ORDER BY f.entry_date,f.id FOR UPDATE`).all(share.ownerId);
   let toOffset=share.loanOffset;
   for(const loan of loans){
     const due=Math.max(0,Number(loan.amount)-settledTotal(loan.id));
     const offset=Math.min(due,toOffset);
     if(offset){db.prepare(`INSERT INTO owner_financial_entries(owner_id,entry_date,entry_type,amount,description,related_entry_id,profit_batch_id,created_by)
       VALUES (?,?,'LOAN_PROFIT_OFFSET',?,?,?,?,?)`).run(share.ownerId,when,offset,'Pelunasan pinjaman melalui bagi hasil',loan.id,batchId,actorId);toOffset-=offset;}
     if(!toOffset)break;
   }
   if(toOffset>0.01)throw Error('Saldo pinjaman berubah saat pembagian profit, transaksi dibatalkan.');
   db.prepare(`INSERT INTO owner_profit_batch_items(batch_id,owner_id,gross_share,loan_offset,net_payout) VALUES (?,?,?,?,?)`)
     .run(batchId,share.ownerId,share.grossShare,share.loanOffset,share.netPayout);
   if(recordTransfer&&share.netPayout>0)db.prepare(`INSERT INTO owner_financial_entries(owner_id,entry_date,entry_type,amount,description,profit_batch_id,created_by)
     VALUES (?,?,'PROFIT_PAYOUT',?,?,?,?)`).run(share.ownerId,when,share.netPayout,`Pembagian profit ${label}`,batchId,actorId);
 }
 logAudit({actorId,action:'CREATE',module:'profit_sharing',recordId:batchId,newValue:{...simulated,note,periodLabel:label,date:when,transferRecorded:recordTransfer}});
 return {batchId,...simulated,transferRecorded:recordTransfer};
}
const recordProfitBatch=db.transaction((input,actorId)=>persistProfitBatch(input,actorId,true));
const approveProfitBatch=db.transaction((input,actorId)=>persistProfitBatch(input,actorId,false));
module.exports={postEntry,createEntry,checkUtilityAdvance,deleteUtilityAdvance,ownerSummary,listEntries,listObligations,payEntry,payProfitItem,simulateProfit,recordProfitBatch,approveProfitBatch,outstanding};
