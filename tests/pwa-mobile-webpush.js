'use strict';
// Regression tests for cross-platform installability and Admin Web Push.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const manifest=JSON.parse(read('public/manifest.webmanifest'));
assert.equal(manifest.display,'standalone');
assert.ok(manifest.id && manifest.start_url && manifest.scope);
assert.ok(manifest.start_url.startsWith('/'));
for (const [type,size] of [['any','192x192'],['any','512x512'],['maskable','512x512']]) {
  const icon=manifest.icons.find(e=>e.purpose===type&&e.sizes===size);
  assert.ok(icon,`Missing ${type} ${size} icon`);
  assert.ok(fs.statSync(path.join(root,'public',icon.src.replace(/^\//,''))).size>1000);
  const blob=fs.readFileSync(path.join(root,'public',icon.src.replace(/^\//,'')));
  assert.equal(blob.subarray(1,4).toString(),'PNG');
}
assert.ok(fs.statSync(path.join(root,'public/icons/mahadimsum-180.png')).size>1000);
for (const name of ['index','admin','staff']) {
  const html=read(`public/${name}.html`);
  assert.match(html,/rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html,/rel="apple-touch-icon" sizes="180x180"/);
  assert.match(html,/name="theme-color"/);
  assert.match(html,/apple-mobile-web-app-capable/);
}
const admin=read('public/admin.html');
const sw=read('public/location-admin-sw.js');
assert.match(admin,/beforeinstallprompt/);
assert.match(admin,/Android Chrome/);
assert.match(admin,/Tambahkan ke Layar Utama/);
assert.match(admin,/Pasang Aplikasi/);
assert.match(admin,/isIOSMahadimsum\(\)&&!isStandaloneMahadimsum\(\)/);
assert.match(admin,/monitorPushConfig=pushKeyResult\.status==='fulfilled'/);
assert.match(admin,/navigator\.serviceWorker\.register\('\/location-admin-sw\.js'/);
assert.match(admin,/api\('POST','\/location\/admin\/subscribe'/);
assert.match(admin,/api\('POST','\/location\/admin\/unsubscribe'/);
const fn=admin.match(/async function enableLocationPush\(\) \{[\s\S]*?\n\}/);
assert.ok(fn,'Admin push activation handler missing');
const call=fn[0].indexOf('Notification.requestPermission()');
const firstAwait=fn[0].indexOf('await ');
assert.ok(call>=0 && call<firstAwait,'iOS permission must be requested from the user gesture before first await');
assert.match(fn[0],/getSubscription\(\)/);
assert.match(sw,/addEventListener\('push'/);
assert.match(sw,/showNotification/);
assert.match(sw,/addEventListener\('notificationclick'/);
assert.match(sw,/clients\.openWindow/);
assert.doesNotMatch(sw,/addEventListener\('fetch'/,'Never cache sensitive POS/employee location data offline');
// The inline scripts must remain valid JS.
for (const name of ['index','admin','staff']) {
  const content=read(`public/${name}.html`);
  for (const [i,script] of [...content.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].entries()) {
    assert.doesNotThrow(()=>new vm.Script(script[1],{filename:`${name}.html:inline${i}`}));
  }
}
console.log('PASS PWA manifest/install icons, iPhone Safari, Android Chrome, VAPID registration, push handler, inline JS');
