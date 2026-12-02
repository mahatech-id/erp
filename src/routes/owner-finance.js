'use strict';
const express=require('express');
// Export the Router immediately, before loading services that may have circular imports.
const router=express.Router();
module.exports=router;
const {requirePermission}=require('../middleware/rbac');
const {db}=require('../db');
const finance=require('../services/owner-finance');
const {ownerSalesCashSummary}=require('../services/owner-sales-cash');
const ownerBulk=require('../services/owner-finance-bulk');
const {readExcelRows,sendMultiSheetXlsx}=require('../services/excel');
const error=(res,e)=>res.status(e.code==='42P01'?503:400).json({error:e.code==='42P01'?'Migrasi Profit Sharing belum dijalankan di Supabase.':e.message});
router.get('/cash-summary',requirePermission('utilities.view'),(_req,res)=>{try{res.set('Cache-Control','no-store');res.json(ownerSalesCashSummary(db));}catch(e){error(res,e);}});
router.get('/summary',requirePermission('utilities.view'),(_req,res)=>{try{res.json(finance.ownerSummary());}catch(e){error(res,e);}});
router.get('/entries',requirePermission('utilities.view'),(req,res)=>{try{res.json(finance.listEntries(req.query));}catch(e){error(res,e);}});
router.get('/obligations',requirePermission('utilities.view'),(req,res)=>{try{res.json(finance.listObligations(req.query));}catch(e){error(res,e);}});
router.get('/profit-batches',requirePermission('utilities.view'),(_req,res)=>{try{res.json(db.prepare(`SELECT b.*,i.owner_id,i.gross_share,i.loan_offset,i.net_payout,o.name AS owner_name FROM owner_profit_batches b JOIN owner_profit_batch_items i ON i.batch_id=b.id JOIN business_owners o ON o.id=i.owner_id ORDER BY b.id DESC LIMIT 100`).all());}catch(e){error(res,e);}});
router.get('/entries/bulk/template.xlsx',requirePermission('utilities.manage'),async (_req,res)=>{
 try{await sendMultiSheetXlsx(res,'template_bulk_profit_sharing.xlsx',[{name:'Transaksi Owner',columns:[
  {header:'date',key:'date',width:16},
  {header:'owner',key:'owner',width:17},
  {header:'entry_type',key:'entry_type',width:26},
  {header:'amount',key:'amount',width:18},
  {header:'description',key:'description',width:48},
  {header:'related_entry_id',key:'related_entry_id',width:23}
 ],rows:[]},{name:'Panduan',columns:[{header:'Kolom / Jenis',key:'field',width:28},{header:'Penjelasan',key:'help',width:100}],rows:[
 {field:'date',help:'Tanggal transaksi, contoh 2026-10-25 (YYYY-MM-DD).'},
 {field:'owner',help:'BOY atau YOGO, sesuai daftar Owner pada aplikasi.'},
 {field:'amount',help:'Nominal rupiah positif tanpa pecahan. Bisa 150000 atau 150.000.'},
 {field:'description',help:'Keterangan 4–500 karakter.'},
 {field:'related_entry_id',help:'Isi ID transaksi asal yang sudah tercatat jika melakukan pengembalian/pelunasan.'},
 {field:'CAPITAL',help:'Setoran Modal.'},
 {field:'CAPITAL_RETURN',help:'Pengembalian Modal, wajib ID setoran modal asal.'},
 {field:'ADVANCE',help:'Dana Talangan yang dikeluarkan Owner.'},
 {field:'ADVANCE_REPAYMENT',help:'Pengembalian Dana Talangan, wajib ID talangan asal.'},
 {field:'LOAN',help:'Pinjaman/Kasbon Owner.'},
 {field:'LOAN_REPAYMENT',help:'Pelunasan pinjaman Owner, wajib ID pinjaman asal.'},
 {field:'PROFIT_PAYOUT',help:'Tidak diizinkan lewat bulk. Gunakan Tetapkan Bagi Hasil, lalu Bayar untuk mencatat transfer aktual.'},
 {field:'ATURAN',help:'Maksimal 200 transaksi per upload. Periksa preview sebelum Simpan.'},
 {field:'DUPLIKAT',help:'Data identik yang sudah ada akan dilewati tanpa membuat transaksi ganda.'}
 ]}]);}catch(e){error(res,e);}
});
async function readBulkUpload(req){
 if(req.body?.csv!=null)throw Error('Upload CSV Profit Sharing tidak tersedia. Gunakan Excel (.xlsx).');
 const content=req.body?.xlsxBase64;
 if(typeof content!=='string'||!content)throw Error('Pilih file Excel (.xlsx).');
 if(content.length>2700000)throw Error('Ukuran Excel terlalu besar (maksimal sekitar 2 MB).');
 return readExcelRows(content);
}
router.post('/entries/bulk/preview',requirePermission('utilities.manage'),async (req,res)=>{
 try{res.json(ownerBulk.reviewEntries(await readBulkUpload(req)));}catch(e){error(res,e);}
});
router.post('/entries/bulk',requirePermission('utilities.manage'),async (req,res)=>{
 try{
  if(req.body?.confirmed!==true)throw Error('Konfirmasi upload diperlukan. Periksa preview terlebih dahulu.');
  res.json(ownerBulk.importEntries(await readBulkUpload(req),req.session.userId));
 }catch(e){error(res,e);}
});
router.post('/entries',requirePermission('utilities.manage'),(req,res)=>{try{res.json(finance.postEntry(req.body||{},req.session.userId));}catch(e){error(res,e);}});
router.post('/simulate',requirePermission('utilities.view'),(req,res)=>{try{res.json(finance.simulateProfit(req.body||{}));}catch(e){error(res,e);}});
router.post('/profit-batches',requirePermission('utilities.manage'),requirePermission('payroll.approve'),(req,res)=>{try{res.json(finance.recordProfitBatch(req.body||{},req.session.userId));}catch(e){error(res,e);}});

router.post('/entries/:id/pay',requirePermission('utilities.manage'),(req,res)=>{try{res.json(finance.payEntry(req.params.id,req.body||{},req.session.userId));}catch(e){error(res,e);}});
router.post('/profit-batch-items/:id/pay',requirePermission('utilities.manage'),requirePermission('payroll.approve'),(req,res)=>{try{res.json(finance.payProfitItem(req.params.id,req.body||{},req.session.userId));}catch(e){error(res,e);}});
router.post('/profit-batches/approve',requirePermission('utilities.manage'),requirePermission('payroll.approve'),(req,res)=>{try{res.json(finance.approveProfitBatch(req.body||{},req.session.userId));}catch(e){error(res,e);}});
