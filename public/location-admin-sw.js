// Admin-only push: shows an event that was saved by the trusted server.
self.addEventListener('push', event => {
  if (!event.data) return;
  let payload;
  try { payload=event.data.json(); } catch (_) {return;}
  event.waitUntil(self.registration.showNotification(String(payload.title||'Monitoring Pegawai'), {
    body: String(payload.body||''), icon:'/icons/mahadimsum-192.png', badge:'/icons/mahadimsum-192.png',
    tag: String(payload.tag||'maha-location'), data:{url:'/admin.html#monitor'}
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target=new URL('/admin.html#monitor',self.location.origin).href;
  event.waitUntil((async()=>{
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    const active=windows.find(w=>new URL(w.url).origin===self.location.origin && /\/admin\.html(?:#|$)/.test(new URL(w.url).pathname+new URL(w.url).hash));
    if(active){if('navigate' in active) await active.navigate(target);return active.focus();}
    return clients.openWindow(target);
  })());
});
