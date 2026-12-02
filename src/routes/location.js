'use strict';
const express=require('express');
const { db }=require('../db');
const { logAudit }=require('../services/audit');
const { requirePermission }=require('../middleware/rbac');
const monitor=require('../services/location-monitor');
const {validCoords}=require('../services/location-logic');
const { vapidKeys,deliverLocationEvent }=require('../services/location-push');
const router=express.Router();
// Coordinates and subscriptions must not be cached by browsers or intermediaries.
router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
// GPS permission is granted by the device, never by the server. This endpoint
// accepts a current one-time fix for Staff API access; outside a shift, it does
// not store coordinates or add an event to the location-monitor history.
router.post('/staff/access',requirePermission('attendance.self'),(req,res)=>{
  if (req.session.roleName !== 'STAFF') return res.json({ok:true,admin:true});
  if (!req.session.employeeId) return res.status(403).json({error:'Akun belum terhubung dengan pegawai.'});
  const {latitude,longitude,accuracy_meters}=req.body||{};
  const lat=Number(latitude),lng=Number(longitude),accuracy=Number(accuracy_meters);
  if (latitude==null || longitude==null || accuracy_meters==null || !validCoords(lat,lng) ||
      !Number.isFinite(accuracy) || accuracy<=0 || accuracy>5000) {
    return res.status(400).json({error:'Verifikasi GPS tidak valid.',code:'STAFF_GPS_INVALID'});
  }
  req.session.gpsAccessVerifiedAt=Date.now();
  req.session.save(err=>err
    ? res.status(503).json({error:'Verifikasi GPS belum tersimpan.'})
    : res.json({ok:true,expires_in_seconds:120}));
});
router.get('/staff/status',requirePermission('attendance.self'),(req,res)=>{
  if (!req.session.employeeId) return res.status(403).json({error:'Akun tidak terhubung dengan karyawan.'});
  res.json(monitor.staffStatus(req.session.employeeId));
});
router.post('/staff/point',requirePermission('attendance.self'),async (req,res)=>{
  if (!req.session.employeeId) return res.status(403).json({error:'Akun tidak terhubung dengan karyawan.'});
  try {
    const result=monitor.acceptPoint(req.session.employeeId,req.body);
    // Persist first; notification failure cannot roll back a verified GPS transition.
    if(result.event) {
      try { await deliverLocationEvent(result.event); }
      catch(e) {console.warn('[location-push]',e.message);}
    }
    res.json(result);
  } catch(e) {res.status(e.status||400).json({error:e.message});}
});
router.get('/admin/overview',requirePermission('attendance.correct'),(_req,res)=>res.json(monitor.adminOverview()));
router.get('/admin/events',requirePermission('attendance.correct'),(req,res)=>{
  if (req.query.audit === '1') {
    logAudit({actorId:req.session.userId,action:'VIEW',module:'location_history',recordId:null,
      newValue:{from:req.query.from||null,to:req.query.to||null,employeeId:req.query.employeeId||null}});
  }
  res.json(monitor.adminEvents(req.query));
});
router.get('/admin/push-key',requirePermission('attendance.correct'),(_req,res)=>{
  const keys=vapidKeys();res.json({enabled:keys.configured,publicKey:keys.configured?keys.publicKey:null});
});
router.post('/admin/subscribe',requirePermission('attendance.correct'),(req,res)=>{
  if (!vapidKeys().configured) return res.status(503).json({error:'VAPID belum dikonfigurasi.'});
  const sub=req.body?.subscription;
  if (!sub || typeof sub.endpoint!=='string' || !/^https:\/\//i.test(sub.endpoint) || sub.endpoint.length>2000 ||
      !sub.keys?.p256dh || !sub.keys?.auth || JSON.stringify(sub).length > 4096) return res.status(400).json({error:'Push subscription tidak valid.'});
  db.prepare(`INSERT INTO employee_location_push_subscriptions(user_id,endpoint,subscription)
    VALUES (?,?,?::jsonb) ON CONFLICT(user_id,endpoint) DO UPDATE SET subscription=EXCLUDED.subscription`)
    .run(req.session.userId,sub.endpoint,JSON.stringify(sub));
  res.json({ok:true});
});
// Diagnostics and a real test delivery to the signed-in admin's device(s).
router.get('/admin/push-diagnostics',requirePermission('attendance.correct'),(req,res)=>{
  const count=db.prepare('SELECT COUNT(*)::integer AS total FROM employee_location_push_subscriptions WHERE user_id=?').get(req.session.userId)?.total||0;
  const cfg=monitor.adminOverview().config;
  res.json({vapid_configured:vapidKeys().configured,monitor_enabled:cfg.enabled,monitor_valid:cfg.valid,
    registered_devices:count,notice:'Web Push harus diaktifkan sekali pada setiap browser admin. GPS staff hanya diperbarui selama halaman Staff aktif.'});
});
router.post('/admin/test-push',requirePermission('attendance.correct'),async(req,res)=>{
  if(!vapidKeys().configured)return res.status(503).json({error:'VAPID belum dikonfigurasi di environment Vercel.'});
  const endpoint=String(req.body?.endpoint||'');
  if(!endpoint)return res.status(400).json({error:'Subscription perangkat belum tersedia. Aktifkan notifikasi dahulu.'});
  const sub=db.prepare('SELECT id,subscription FROM employee_location_push_subscriptions WHERE user_id=? AND endpoint=?').get(req.session.userId,endpoint);
  if(!sub)return res.status(404).json({error:'Perangkat ini belum terdaftar pada server.'});
  try {
    const webpush=require('web-push');const key=vapidKeys();
    webpush.setVapidDetails(process.env.LOCATION_VAPID_SUBJECT,key.publicKey,key.privateKey);
    await webpush.sendNotification(typeof sub.subscription==='string'?JSON.parse(sub.subscription):sub.subscription,
      JSON.stringify({title:'Tes Notifikasi MAHADIMSUM',body:'Push perangkat Admin berhasil dikirim dari server.',tag:'maha-push-test',url:'/admin.html#monitor'}),{TTL:120});
    res.json({ok:true,message:'Push diterima oleh layanan push. Periksa notifikasi pada perangkat.'});
  }catch(e){
    if([404,410].includes(e.statusCode))db.prepare('DELETE FROM employee_location_push_subscriptions WHERE id=?').run(sub.id);
    console.warn('[location-push-test]',e.statusCode||e.message);
    res.status(502).json({error:`Push gagal (${e.statusCode||'provider error'}). Aktifkan ulang notifikasi atau periksa VAPID.`});
  }
});
router.post('/admin/unsubscribe',requirePermission('attendance.correct'),(req,res)=>{
  const endpoint=String(req.body?.endpoint||'');
  db.prepare('DELETE FROM employee_location_push_subscriptions WHERE user_id=? AND endpoint=?').run(req.session.userId,endpoint);
  res.json({ok:true});
});
module.exports=router;
