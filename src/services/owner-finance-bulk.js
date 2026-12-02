'use strict';
// Bulk entries are historical Owner ledger entries, NOT profit distributions.
// Never allow a spreadsheet to mark profit as transferred without the dedicated approval flow.
const {db}=require('../db');
const {createEntry}=require('./owner-finance');
const {logAudit}=require('./audit');

const TYPES=['CAPITAL','CAPITAL_RETURN','ADVANCE','ADVANCE_REPAYMENT','LOAN','LOAN_REPAYMENT'];
const ORIGINAL={CAPITAL_RETURN:'CAPITAL',ADVANCE_REPAYMENT:'ADVANCE',LOAN_REPAYMENT:'LOAN'};
const MAX_ROWS=200;

function parseOwnerCsv(csv){
 if(typeof csv!=='string'||!csv.trim())throw Error('File CSV kosong.');
 if(csv.length>2000000)throw Error('CSV terlalu besar (maksimal 2 MB).');
 const text=csv.replace(/^\uFEFF/,'');
 const table=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(ch==='"'){
   if(quoted&&text[i+1]==='"'){cell+='"';i++;}
   else if(quoted){quoted=false;}
   else if(!cell.trim()){quoted=true;}
   else throw Error('Format CSV tidak valid: tanda kutip salah.');
  }else if(ch===','&&!quoted){row.push(cell.trim());cell='';}
  else if((ch==='\n'||ch==='\r')&&!quoted){
   row.push(cell.trim());if(row.some(x=>x!==''))table.push(row);
   row=[];cell='';if(ch==='\r'&&text[i+1]==='\n')i++;
  }else cell+=ch;
 }
 if(quoted)throw Error('Format CSV tidak valid: tanda kutip belum ditutup.');
 row.push(cell.trim());if(row.some(x=>x!==''))table.push(row);
 if(table.length<2)throw Error('CSV harus memiliki header dan sedikitnya satu baris transaksi.');
 const headers=table.shift().map(h=>h.trim().toLowerCase().replace(/\s+/g,'_'));
 if(new Set(headers).size!==headers.length)throw Error('Nama kolom CSV duplikat.');
 return table.map((values,idx)=>{
  if(values.length!==headers.length)throw Error('Jumlah kolom CSV salah pada data ke-'+(idx+1)+'. Gunakan tanda kutip untuk deskripsi yang mengandung koma.');
  return Object.fromEntries(headers.map((h,i)=>[h,values[i]]));
 });
}
function dateValue(raw){
 const s=String(raw??'').trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s+'T00:00:00Z'))||new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s)
  throw Error('Tanggal harus YYYY-MM-DD dan benar-benar ada.');
 return s;
}
function amountValue(raw){
 const v=typeof raw==='number'?raw:String(raw??'').trim();
 // Excel formats supported: 150000, Rp150.000, 150.000, 150,000 (thousands only).
 const cleaned=typeof v==='number'?v:Number(String(v).replace(/\s/g,'').replace(/^Rp\.?/i,'').replace(/[.,](?=\d{3}(?:[.,]|$))/g,''));
 if(!Number.isSafeInteger(cleaned)||cleaned<=0||cleaned>1000000000000)throw Error('Nominal harus rupiah bulat positif (maksimal Rp1 triliun).');
 return cleaned;
}
function resolveOwner(raw, owners){
 const key=String(raw??'').trim().toLowerCase();
 const owner=owners.find(o=>[String(o.code),String(o.name),String(o.id)].some(x=>x.toLowerCase()===key));
 if(!owner)throw Error('Owner tidak ditemukan. Gunakan BOY atau YOGO sesuai master.');
 return owner;
}
function mapRow(raw, rowIndex, owners){
 const owner=resolveOwner(raw.owner ?? raw.owner_name ?? raw.owner_code,owners);
 const date=dateValue(raw.date);
 const entryType=String(raw.entry_type??'').trim().toUpperCase();
 if(!TYPES.includes(entryType))throw Error('Jenis harus CAPITAL, CAPITAL_RETURN, ADVANCE, ADVANCE_REPAYMENT, LOAN, atau LOAN_REPAYMENT.');
 const amount=amountValue(raw.amount);
 const description=String(raw.description??'').trim();
 if(description.length<4||description.length>500)throw Error('Keterangan wajib 4–500 karakter.');
 const rawRelated=String(raw.related_entry_id??'').trim();
 const relatedEntryId=rawRelated?Number(rawRelated):null;
 if(rawRelated&&(!Number.isSafeInteger(relatedEntryId)||relatedEntryId<=0))throw Error('ID transaksi asal harus berupa angka ID yang valid.');
 if(ORIGINAL[entryType]&&!relatedEntryId)throw Error('Pengembalian/pelunasan wajib mengisi related_entry_id dari riwayat Owner.');
 if(!ORIGINAL[entryType]&&relatedEntryId)throw Error('related_entry_id hanya untuk pengembalian atau pelunasan.');
 return {row:rowIndex,ownerId:owner.id,ownerName:owner.name,date,entryType,amount,description,relatedEntryId};
}
function uniqueKey(item){
 return [item.ownerId,item.date,item.entryType,item.amount,item.description.toLowerCase(),item.relatedEntryId||0].join('|');
}
function duplicateDb(item){
 return db.prepare(`SELECT id FROM owner_financial_entries
    WHERE owner_id=? AND entry_date=? AND entry_type=? AND amount=?
      AND LOWER(description)=LOWER(?) AND COALESCE(related_entry_id,0)=?
    ORDER BY id LIMIT 2`).all(item.ownerId,item.date,item.entryType,item.amount,item.description,item.relatedEntryId||0);
}
function reviewEntries(rows){
 if(!Array.isArray(rows)||rows.length<1)throw Error('Excel tidak memiliki transaksi.');
 if(rows.length>MAX_ROWS)throw Error('Maksimal 200 baris sekali upload. Pisahkan file untuk menjaga performa.');
 const required=['date','owner','entry_type','amount','description'];
 if(!required.every(key=>Object.hasOwn(rows[0],key)))throw Error('Kolom wajib: date, owner, entry_type, amount, description. Gunakan template Excel dari aplikasi.');
 const owners=db.prepare('SELECT id,code,name FROM business_owners ORDER BY code').all();
 const usedKeys=new Set(),repayments=new Map(), result=[],errors=[];
 for(let idx=0;idx<rows.length;idx++){
  const row=idx+2;
  try{
   const item=mapRow(rows[idx],row,owners);
   const key=uniqueKey(item);
   if(usedKeys.has(key))throw Error('Baris identik berulang di dalam file. Hapus duplikat sebelum upload.');
   usedKeys.add(key);
   const matches=duplicateDb(item);
   if(matches.length>1)throw Error('Terdapat beberapa transaksi identik di database. Periksa riwayat sebelum mengunggah.');
   const existingId=matches[0]?.id||null;
   if(ORIGINAL[item.entryType]){
    const original=db.prepare('SELECT id,owner_id,entry_type,amount FROM owner_financial_entries WHERE id=?').get(item.relatedEntryId);
    if(!original||String(original.owner_id)!==String(item.ownerId)||original.entry_type!==ORIGINAL[item.entryType])
     throw Error('ID transaksi asal tidak sesuai Owner atau jenis pengembalian.');
    const paid=Number(db.prepare(`SELECT COALESCE(SUM(amount),0) AS total FROM owner_financial_entries
      WHERE related_entry_id=? AND entry_type IN ('CAPITAL_RETURN','ADVANCE_REPAYMENT','LOAN_REPAYMENT','LOAN_PROFIT_OFFSET')`).get(item.relatedEntryId)?.total||0);
    // Existing identical rows are already reflected in settledTotal; do not count twice.
    const pending=repayments.get(item.relatedEntryId)||0;
    if(!existingId && item.amount+paid+pending>Number(original.amount))throw Error('Total pengembalian melebihi sisa transaksi asal.');
    if(!existingId)repayments.set(item.relatedEntryId,pending+item.amount);
   }
   result.push({...item,status:existingId?'SUDAH_ADA':'BARU',existingId});
  }catch(e){errors.push({row,error:e.message});result.push({row,status:'ERROR',error:e.message});}
 }
 return {totalRows:rows.length,createdCount:result.filter(x=>x.status==='BARU').length,
  skippedCount:result.filter(x=>x.status==='SUDAH_ADA').length,errors,rows:result,
  ready:errors.length===0&&result.some(x=>x.status==='BARU')};
}
const importEntries=db.transaction((rows,actorId)=>{
 const review=reviewEntries(rows);
 if(review.errors.length)throw Error('Ada '+review.errors.length+' baris tidak valid. Perbaiki file berdasarkan preview; tidak ada transaksi disimpan.');
 if(!review.createdCount)return {createdCount:0,skippedCount:review.skippedCount,createdIds:[],message:'Semua transaksi dalam file sudah tercatat.'};
 const createdIds=[];
 for(const item of review.rows){
  if(item.status!=='BARU')continue;
  const entry=createEntry({ownerId:item.ownerId,date:item.date,entryType:item.entryType,
   amount:item.amount,description:item.description,relatedEntryId:item.relatedEntryId},actorId);
  createdIds.push(entry.id);
 }
 logAudit({actorId,action:'CREATE',module:'owner_finance_bulk',newValue:{createdCount:createdIds.length,
  skippedCount:review.skippedCount,createdIds:createdIds.slice(0,50)}});
 return {createdCount:createdIds.length,skippedCount:review.skippedCount,createdIds};
});
module.exports={reviewEntries,importEntries,parseOwnerCsv,MAX_ROWS,amountValue,dateValue};
