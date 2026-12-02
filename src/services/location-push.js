'use strict';
const { db } = require('../db');
function vapidKeys() {
  const publicKey=process.env.LOCATION_VAPID_PUBLIC_KEY || '';
  const privateKey=process.env.LOCATION_VAPID_PRIVATE_KEY || '';
  return { publicKey,privateKey,configured:!!(process.env.MAHA_V2_ALLOW_TEST_PUSH==='1' && publicKey && privateKey && process.env.LOCATION_VAPID_SUBJECT) };
}
function getWebPush() {
  const keys=vapidKeys();
  if (!keys.configured) return null;
  const webpush=require('web-push');
  webpush.setVapidDetails(process.env.LOCATION_VAPID_SUBJECT,keys.publicKey,keys.privateKey);
  return webpush;
}
async function deliverLocationEvent(event) {
  if (!event) return;
  const webpush=getWebPush();
  if (!webpush) return;
  const row=db.prepare('SELECT name FROM employees WHERE id=?').get(event.employee_id);
  const title=event.event_type==='EXIT_RADIUS' ? 'Pegawai keluar radius tenant' : 'Pegawai kembali ke tenant';
  const body=`${row?.name||'Pegawai'} · ${Math.round(event.distance_meters)} m dari tenant`;
  const payload=JSON.stringify({title,body,tag:`location-${event.id}`,url:'/admin.html#monitor'});
  const subs=db.prepare(`SELECT s.id, s.subscription FROM employee_location_push_subscriptions s
    JOIN users u ON u.id=s.user_id AND u.active=1
    JOIN role_permissions rp ON rp.role_id=u.role_id
    JOIN permissions p ON p.id=rp.permission_id AND p.code='attendance.correct'`).all();
  await Promise.allSettled(subs.map(async sub=>{
    try { await webpush.sendNotification(typeof sub.subscription==='string'?JSON.parse(sub.subscription):sub.subscription,payload,{TTL:3600}); }
    catch(e) {
      if ([404,410].includes(e.statusCode)) db.prepare('DELETE FROM employee_location_push_subscriptions WHERE id=?').run(sub.id);
      else console.warn('[location-push] Delivery failed:',e.statusCode||'unknown');
    }
  }));
}
module.exports={vapidKeys,deliverLocationEvent};
