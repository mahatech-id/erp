'use strict';
const router=require('express').Router();
const { db }=require('../db');
const { runBranch }=require('../db/branch-context');
const { requirePrincipal,requireSuperadmin }=require('../middleware/branch-access');
const branch=require('../services/branches');
router.use(requirePrincipal,requireSuperadmin);
router.get('/',(_req,res)=>res.json(branch.listBranches().map(({schema_name,...b})=>b)));
router.post('/',(req,res)=>{try {const {schema_name,...b}=branch.createBranch(req.body||{});res.status(201).json(b);}catch(e){console.error('[branch-create]',e.code||'validation');res.status(400).json({error:'Pembuatan cabang gagal. Periksa kode unik, data Admin, template, dan schema staging.'});}});
router.put('/:code',(req,res)=>{const b=branch.getBranch(req.params.code);if(!b)return res.status(404).json({error:'Cabang tidak ditemukan'});if(req.body.active!==undefined&&typeof req.body.active!=='boolean')return res.status(400).json({error:'Status tidak valid'});if(b.schema_name==='public'&&req.body.active===false)return res.status(400).json({error:'Cabang utama tidak dapat dinonaktifkan pada staging'});if(req.body.active===false){const blocked=runBranch(b.schema_name,()=>db.prepare("SELECT (SELECT count(*) FROM transactions WHERE payment_status='PENDING')+(SELECT count(*) FROM attendance WHERE check_out IS NULL) AS n").get());if(+blocked.n)return res.status(409).json({error:'Selesaikan transaksi dan shift aktif dahulu'});}db.prepare('UPDATE public.maha_branches SET name=?,address=?,active=? WHERE code=?').run(String(req.body.name||b.name).slice(0,100),String(req.body.address??b.address),req.body.active??b.active,b.code);res.json({ok:true});});
router.get('/summary', (req,res)=>{
 const from=String(req.query.from||'0001-01-01'),to=String(req.query.to||'9999-12-31');if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to)return res.status(400).json({error:'Tanggal tidak valid'});
 const data=branch.listBranches().map(b=>runBranch(b.schema_name,()=>({code:b.code,name:b.name,active:b.active,...db.prepare("SELECT COUNT(*) AS transactions,COALESCE(SUM(grand_total),0) AS revenue,COALESCE(SUM(CASE WHEN payment_method='CASH' THEN grand_total ELSE 0 END),0) AS cash,COALESCE(SUM(CASE WHEN payment_method='QRIS' THEN grand_total ELSE 0 END),0) AS qris FROM transactions WHERE payment_status='PAID' AND date BETWEEN ? AND ?").get(from,to)})));
 res.json({from,to,branches:data,total:data.reduce((a,b)=>({revenue:a.revenue+Number(b.revenue),transactions:a.transactions+Number(b.transactions),cash:a.cash+Number(b.cash),qris:a.qris+Number(b.qris)}),{revenue:0,transactions:0,cash:0,qris:0})});
});
router.post('/config/preview',(req,res)=>{try{res.json(branch.preview(req.body.codes,req.body.patch));}catch(e){res.status(400).json({error:e.message});}});
router.post('/config/apply',(req,res)=>{try{res.json(branch.apply(req.principal.id,req.body.codes,req.body.patch,req.body.expected));}catch(e){res.status(409).json({error:e.message});}});
router.get('/config/history',(_req,res)=>res.json(db.prepare('SELECT id,target_code,patch,previous,created_at FROM public.maha_config_history ORDER BY id DESC LIMIT 100').all()));
module.exports=router;
