'use strict';
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const owners=[{id:1,code:'BOY',name:'Boy'},{id:2,code:'YOGO',name:'Yogo'}];
const entries=[{id:10,owner_id:1,entry_date:'2026-10-01',entry_type:'LOAN',amount:200000,description:'Pinjaman lama',related_entry_id:null}];
let auditCount=0;
const db={
 prepare(sql){return{
  all(...args){
   if(sql.includes('FROM business_owners'))return owners;
   if(sql.includes('FROM owner_financial_entries')&&sql.includes('LOWER(description)')){
    const [id,date,type,amount,desc,related]=args;
    return entries.filter(e=>String(e.owner_id)===String(id)&&e.entry_date===date&&e.entry_type===type&&Number(e.amount)===amount&&e.description.toLowerCase()===String(desc).toLowerCase()&&Number(e.related_entry_id||0)===Number(related)).map(e=>({id:e.id}));
   }
   throw Error('Unexpected SELECT ALL '+sql);
  },
  get(...args){
   if(sql.includes('SUM(amount)'))return{total:entries.filter(e=>e.related_entry_id===args[0]).reduce((n,e)=>n+e.amount,0)};
   if(sql.includes('FROM owner_financial_entries WHERE id='))return entries.find(e=>e.id===args[0]);
   throw Error('Unexpected SELECT GET '+sql);
  }
 };},
 transaction(fn){return(...args)=>{const before=entries.map(e=>({...e})),count=auditCount;
  try{return fn(...args);}catch(e){entries.splice(0,entries.length,...before);auditCount=count;throw e;}
 };}
};
const source=fs.readFileSync(path.join(root,'src/services/owner-finance-bulk.js'),'utf8');
const sandboxModule={exports:{}};
vm.runInNewContext('(function(require,module,exports){'+source+'\n})',{Object,Number,String,Map,Set,Date,Error}, {filename:'owner-finance-bulk.js'})(name=>{
 if(name==='../db')return{db};
 if(name==='./audit')return{logAudit:()=>{auditCount++;}};
 if(name==='./owner-finance')return{createEntry:(item)=>{
  const row={id:entries.length+10,owner_id:item.ownerId,entry_date:item.date,entry_type:item.entryType,amount:item.amount,description:item.description,related_entry_id:item.relatedEntryId};
  entries.push(row);return{id:row.id};
 }};
 throw Error('Unexpected module '+name);
},sandboxModule,sandboxModule.exports);
const bulk=sandboxModule.exports;
const rows=[
 {date:'2026-10-13',owner:'BOY',entry_type:'CAPITAL',amount:'Rp1.000.000',description:'Setoran modal tahap dua'},
 {date:'2026-10-14',owner:'YOGO',entry_type:'ADVANCE',amount:'200.000',description:'Talangan bahan'},
 {date:'2026-10-15',owner:'Boy',entry_type:'LOAN_REPAYMENT',amount:'30000',description:'Angsuran pinjaman lama',related_entry_id:'10'}
];
assert.equal(bulk.amountValue('Rp1.000.000'),1000000);
const csv=bulk.parseOwnerCsv('date,owner,entry_type,amount,description,related_entry_id\r\n2026-10-13,BOY,CAPITAL,100000,\"Setoran, tambahan\",\r\n');
assert.equal(csv.length,1);assert.equal(csv[0].description,'Setoran, tambahan');
assert.throws(()=>bulk.parseOwnerCsv('date,owner\nabc,\"bad'),/kutip/);
assert.equal(bulk.amountValue('1,000,000'),1000000);
assert.throws(()=>bulk.dateValue('2026-02-30'),/Tanggal/);
assert.equal(bulk.reviewEntries(rows).createdCount,3);
assert.equal(entries.length,1,'Preview must not write');
const first=bulk.importEntries(rows,9);
assert.equal(first.createdCount,3);assert.equal(first.skippedCount,0);
assert.equal(entries.length,4);assert.equal(auditCount,1);
const second=bulk.importEntries(rows,9);
assert.equal(second.createdCount,0);assert.equal(second.skippedCount,3);assert.equal(entries.length,4);
const duplicate=bulk.reviewEntries([rows[0],rows[0]]);
assert.equal(duplicate.errors.length,1);
assert.throws(()=>bulk.importEntries([rows[0],rows[0]],9),/tidak valid/);
const tooMuch=bulk.reviewEntries([{...rows[2],amount:'200000',description:'Pelunasan berlebihan'}]);
assert.equal(tooMuch.errors.length,1);assert.match(tooMuch.errors[0].error,/melebihi sisa/);
const wrongOwner=bulk.reviewEntries([{...rows[2],owner:'YOGO'}]);assert.equal(wrongOwner.errors.length,1);
const invalidPayout=bulk.reviewEntries([{...rows[0],entry_type:'PROFIT_PAYOUT'}]);assert.equal(invalidPayout.errors.length,1);
const badAmount=bulk.reviewEntries([{...rows[0],amount:'-20000'}]);assert.equal(badAmount.errors.length,1);
const noRelation=bulk.reviewEntries([{...rows[2],related_entry_id:''}]);assert.equal(noRelation.errors.length,1);
assert.throws(()=>bulk.reviewEntries(Array(201).fill(rows[0])),/200/);
assert.equal(entries.length,4,'Invalid import must not change database');
const route=fs.readFileSync(path.join(root,'src/routes/owner-finance.js'),'utf8');
const ui=fs.readFileSync(path.join(root,'public/profit-sharing.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
assert.match(route,/router\.get\('\/entries\/bulk\/template\.xlsx',requirePermission\('utilities\.manage'\)/);
assert.match(route,/sendMultiSheetXlsx\(res,'template_bulk_profit_sharing\.xlsx'/);
assert.doesNotMatch(route,/\/entries\/bulk\/template\.csv/);
assert.doesNotMatch(ui,/profitBulkUploadCsv|template\.csv/);
assert.match(ui,/uploadExcelDialog\([\s\S]*?'\/api\/admin\/profit-sharing\/entries\/bulk\/template\.xlsx'\)/);
assert.match(route,/Upload CSV Profit Sharing tidak tersedia/);
assert.match(route,/\/entries\/bulk\/preview/);
assert.match(route,/confirmed!==true/);
assert.match(route,/requirePermission\('utilities\.manage'\)/);
assert.match(ui,/profitBulkUpload\(\)/);
assert.match(ui,/profitBulkConfirm\(\)/);
assert.match(html,/profit-sharing\.js\?v=20261118-sales-cash-v1/);
const auditUi=fs.readFileSync(path.join(root,'public/audit-view.js'),'utf8');
assert.match(auditUi,/owner_finance_bulk: 'Impor keuangan pemilik'/);
console.log('PASS Profit Sharing Excel bulk preview, atomic import, duplicate protection, repayment guard, 200 row cap, and UI');

// Exercise the restored XLSX endpoint through the actual route module; stub only transport and workbook writer.
(async()=>{
 const handlers=new Map(); let workbook; const router={get:(p,...h)=>handlers.set('GET '+p,h),post:(p,...h)=>handlers.set('POST '+p,h)};
 const m={exports:{}};
 vm.runInNewContext('(function(require,module,exports){'+route+'\n})')((name)=>{
  if(name==='express')return{Router:()=>router};
  if(name==='../middleware/rbac')return{requirePermission:permission=>permission};
  if(name==='../services/excel')return{readExcelRows:()=>[],sendMultiSheetXlsx:async(res,filename,sheets)=>{workbook={filename,sheets};}};
  return {};
 },m,m.exports);
 const registered=handlers.get('GET /entries/bulk/template.xlsx');
 assert.equal(registered[0],'utilities.manage');
 await registered[1]({},{});
 assert.equal(workbook.filename,'template_bulk_profit_sharing.xlsx');
 assert.deepEqual(Array.from(workbook.sheets[0].columns,c=>c.header),['date','owner','entry_type','amount','description','related_entry_id']);
 assert.equal(workbook.sheets[0].rows.length,0);
 assert.equal(workbook.sheets[1].name,'Panduan');
 assert(!handlers.has('GET /entries/bulk/template.csv'));
 const ctx=vm.createContext({uploadExcelDialog:async(...args)=>{assert.equal(args[2],'/api/admin/profit-sharing/entries/bulk/template.xlsx');return null;}});
 vm.runInContext(ui,ctx);await vm.runInContext('profitBulkUpload()',ctx);
 console.log('PASS Profit Sharing template endpoint, permission, blank data sheet, guide and upload dialog URL.');
})().catch(e=>{console.error(e);process.exitCode=1;});
