'use strict';
const { db } = require('../db');
const { runBranch, validSchema } = require('../db/branch-context');
const bcrypt = require('bcryptjs');
const fs = require('node:fs');
const path = require('node:path');
function listBranches(){return db.prepare('SELECT id,code,name,schema_name,active,address FROM public.maha_branches ORDER BY id').all();}
function getBranch(code){return db.prepare('SELECT id,code,name,schema_name,active,address FROM public.maha_branches WHERE code=?').get(code);}
const q = s=>{if(!validSchema(s))throw Error('Invalid schema');return '"'+s+'"';};
const safeKeys = new Set(['CLOCK_IN_TIME','OPENING_TIME','CLOSING_TIME','MINIMUM_WORK_HOURS_PER_DAY','MINIMUM_OVERTIME_MINUTES','OVERTIME_RATE_PER_HOUR','BONUS_THRESHOLD_PCS','BONUS_AMOUNT','ATTENDANCE_RADIUS_METERS','LOCATION_MONITOR_RADIUS_METERS','LOCATION_MONITOR_RETENTION_DAYS','RECEIPT_FOOTER','RECEIPT_SHOW_LOGO','RECEIPT_PAPER_WIDTH','RECEIPT_FONT_SIZE']);
const defaults={CLOCK_IN_TIME:'13:30',OPENING_TIME:'13:00',CLOSING_TIME:'21:00',BONUS_THRESHOLD_PCS:'150',BONUS_AMOUNT:'25000',OVERTIME_RATE_PER_HOUR:'5000',MINIMUM_OVERTIME_MINUTES:'60',MINIMUM_WORK_HOURS_PER_DAY:'8',LOCATION_MONITOR_RETENTION_DAYS:'90',QRIS_MERCHANT_NAME:'',QRIS_MERCHANT_ID:'',QRIS_STATIC_PAYLOAD:'',QRIS_CHANNEL_ID:'',QRIS_TERMINAL_ID:'',QRIS_EXPIRY_SECONDS:'300',QRIS_POLL_INTERVAL_SECONDS:'4',QRIS_RECONCILE_SECONDS:'20',QRIS_INTERACTIVE_USERNAME:'',QRIS_INTERACTIVE_PASSWORD:'',QRIS_INTERACTIVE_MERCHANT_ID:'',QRIS_SETTLEMENT_LABEL:'',QRIS_INTERACTIVE_AUTO_RECONCILE:'false'};
const receiptDefaults={RECEIPT_FOOTER:'Terima kasih telah berbelanja!',RECEIPT_SHOW_LOGO:'1',RECEIPT_PAPER_WIDTH:'80',RECEIPT_FONT_SIZE:'12'};
// Configuration clone copies nonsecret *values* only, never references and never
// outlet identity, QRIS merchant credentials, settlement, or GPS coordinates.
// Every existing nonsecret Admin setting may be cloned independent of the
// much narrower SUPERADMIN mass-distribution allowlist.
function canCloneSetting(key) {
 return /^[A-Z][A-Z0-9_]{1,99}$/.test(key)
   && !/^(QRIS_|ATTENDANCE_LAT$|ATTENDANCE_LNG$|LOCATION_VAPID_|MERCHANT_|PAYMENT_ACCOUNT_)/.test(key)
   && !/(PASSWORD|SECRET|TOKEN|CREDENTIAL|PRIVATE_KEY|API_KEY)/.test(key);
}

function createBranch({code,name,address='',adminUsername,adminPassword,sourceCode='MHD-001'}){
 code=String(code||'').trim().toUpperCase(); name=String(name||'').trim(); adminUsername=String(adminUsername||'').trim();
 if(code==='MHD-001'||!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code)||!name||name.length>100||!adminUsername||adminUsername.length>100||adminUsername.toLowerCase()==='superadmin'||typeof adminPassword!=='string'||adminPassword.length<12) throw Error('Kode, nama, username dan password Admin minimal 12 karakter wajib valid.');
 const source=sourceCode?getBranch(sourceCode):null; if(sourceCode&&!source)throw Error('Cabang sumber tidak ditemukan.');
 return runBranch('public',()=>db.transaction(()=>{
   const owner=db.prepare("SELECT u.id,r.id AS role_id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.username='superadmin' AND r.name='SUPERADMIN' AND u.active=1").get();if(!owner)throw Error('SUPERADMIN belum dibuat');
   const id=db.prepare("SELECT nextval(pg_get_serial_sequence('public.maha_branches','id')) AS id").get().id;
   const schema='maha_branch_'+id, dest=q(schema);
   db.prepare('INSERT INTO public.maha_branches(id,code,name,schema_name,address) VALUES(?,?,?,?,?)').run(id,code,name,schema,String(address));
   db.exec(`CREATE SCHEMA ${dest}; REVOKE ALL ON SCHEMA ${dest} FROM PUBLIC,anon,authenticated`);
   // Canonical DDL contains the full foreign-key graph. All qualified public references must be redirected.
   const ddl=fs.readFileSync(path.join(__dirname,'../db/schema.postgres.sql'),'utf8').replace(/--[^\n]*/g,'').replace(/\bpublic\./g,`${dest}.`);
   // Transaction remains public; set local path for the provisioning statements only.
   db.exec(`SET LOCAL search_path TO ${dest}, pg_catalog`);
   db.exec(ddl);
   db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_utilities_payroll_recovery ON utilities(payroll_id) WHERE payroll_id IS NOT NULL');
   db.exec(`CREATE TABLE qris_provider_sessions(provider TEXT PRIMARY KEY,payload TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE TABLE background_job_locks(job_key TEXT PRIMARY KEY,locked_until TIMESTAMPTZ NOT NULL DEFAULT to_timestamp(0))`);
   db.exec('SET LOCAL search_path TO public, pg_catalog');
   // Clone only whitelisted master rows. IDs are schema-local and preserve BOM links, never shared rows.
   const baseline=q('public');
   for(const t of ['roles','permissions','role_permissions']) db.exec(`INSERT INTO ${dest}.${t} SELECT * FROM ${baseline}.${t}`);
   if(source){const src=q(source.schema_name);for(const t of ['inventory_items','menu','recipes','recipe_items','addons','menu_addons']){const cols=db.prepare("SELECT column_name FROM information_schema.columns WHERE table_schema=? AND table_name=? ORDER BY ordinal_position").all(schema,t).map(r=>'"'+r.column_name.replaceAll('"','""')+'"').join(',');db.exec(`INSERT INTO ${dest}.${t} (${cols}) SELECT ${cols} FROM ${src}.${t}`);}db.exec(`UPDATE ${dest}.inventory_items SET current_stock=0`);const rows=db.prepare(`SELECT key,value,description FROM ${src}.settings`).all();for(const row of rows){if(canCloneSetting(row.key))db.prepare(`INSERT INTO ${dest}.settings(key,value,description) VALUES(?,?,?)`).run(row.key,row.value,row.description);}}
   for(const [k,v] of Object.entries({...defaults,...receiptDefaults,LOCATION_MONITOR_ENABLED:'0',ATTENDANCE_LAT:'',ATTENDANCE_LNG:'',ATTENDANCE_RADIUS_METERS:'100',LOCATION_MONITOR_RADIUS_METERS:'1000',QRIS_INTERACTIVE_APP_EMAIL:'',QRIS_INTERACTIVE_APP_PIN:'',QRIS_INTERACTIVE_APP_MID:''})) db.prepare(`INSERT INTO ${dest}.settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING RETURNING 1 AS affected`).run(k,v);
   const adminRole=db.prepare(`SELECT id FROM ${dest}.roles WHERE name='ADMIN'`).get();
   db.prepare(`INSERT INTO ${dest}.users(id,username,password_hash,role_id,active) VALUES(?,'superadmin',?,?,0)`).run(owner.id,bcrypt.hashSync(require('crypto').randomBytes(32).toString('hex'),12),owner.role_id);
   for(const t of ['roles','permissions','inventory_items','menu','recipes','recipe_items','addons','users']) db.prepare(`SELECT setval(pg_get_serial_sequence(?, 'id'), GREATEST(COALESCE((SELECT max(id) FROM ${dest}.${t}),0),1),true)`).get(`${schema}.${t}`);
   db.prepare(`INSERT INTO ${dest}.users(username,password_hash,role_id,active) VALUES(?,?,?,1)`).run(adminUsername,bcrypt.hashSync(adminPassword,12),adminRole.id);
   db.exec(`REVOKE ALL ON ALL TABLES IN SCHEMA ${dest} FROM PUBLIC,anon,authenticated; REVOKE ALL ON ALL SEQUENCES IN SCHEMA ${dest} FROM PUBLIC,anon,authenticated`);
   return getBranch(code);
 })());
}
function validatePatch(patch, current){
 if(!patch||typeof patch!=='object'||Array.isArray(patch)||!Object.keys(patch).length)throw Error('Pilih pengaturan');
 for(const [k,v] of Object.entries(patch)){
   if(!safeKeys.has(k)||typeof v!=='string'||v.length>1000)throw Error('Pengaturan tidak dapat didistribusikan: '+k);
   if(['CLOCK_IN_TIME','OPENING_TIME','CLOSING_TIME'].includes(k)&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))throw Error('Jam tidak valid');
   if(k==='RECEIPT_SHOW_LOGO'&&!['0','1'].includes(v))throw Error('Logo tidak valid');
   if(k==='RECEIPT_PAPER_WIDTH'&&!['58','80'].includes(v))throw Error('Lebar tidak valid');
   if(k==='RECEIPT_FONT_SIZE'&&(!Number.isInteger(+v)||+v<8||+v>20))throw Error('Font tidak valid');
   if(/^(BONUS_|MINIMUM_|OVERTIME_RATE)/.test(k)&&(!Number.isFinite(+v)||+v<0||v.trim()===''||(k==='MINIMUM_WORK_HOURS_PER_DAY'&&(+v<=0||+v>24))))throw Error('Nominal/durasi tidak valid');
 }
 const final={...current,...patch};const a=+(final.ATTENDANCE_RADIUS_METERS||100), b=+(final.LOCATION_MONITOR_RADIUS_METERS||1000);
 if(!Number.isInteger(a)||a<=0||!Number.isInteger(b)||b<30||b>2000||a>=b)throw Error('Radius tidak valid');
 if(final.LOCATION_MONITOR_RETENTION_DAYS&&(!Number.isInteger(+final.LOCATION_MONITOR_RETENTION_DAYS)||+final.LOCATION_MONITOR_RETENTION_DAYS<7||+final.LOCATION_MONITOR_RETENTION_DAYS>365))throw Error('Retensi tidak valid');
}
function preview(codes,patch){if(!Array.isArray(codes)||!codes.length||new Set(codes).size!==codes.length)throw Error('Target tidak valid');return codes.map(code=>{const b=getBranch(code);if(!b)throw Error('Cabang tidak valid');const rows=db.prepare(`SELECT key,value FROM ${q(b.schema_name)}.settings`).all();const current=Object.fromEntries(rows.map(r=>[r.key,r.value]));validatePatch(patch,current);return {code,old:Object.fromEntries(Object.keys(patch).map(k=>[k,current[k]??null])),next:patch};});}
function apply(actor,codes,patch,expected){if(!Array.isArray(codes)||!codes.length||new Set(codes).size!==codes.length)throw Error('Target tidak valid');return runBranch('public',()=>db.transaction(()=>{for(const code of [...codes].sort()){const b=getBranch(code);if(!b)throw Error('Cabang tidak valid');db.exec(`LOCK TABLE ${q(b.schema_name)}.settings IN SHARE ROW EXCLUSIVE MODE`);}const targets=preview(codes,patch);if(JSON.stringify(targets)!==JSON.stringify(expected))throw Error('Preview kedaluwarsa; ulangi.');for(const t of targets){const b=getBranch(t.code);for(const [k,v] of Object.entries(patch))db.prepare(`INSERT INTO ${q(b.schema_name)}.settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value RETURNING 1 AS affected`).run(k,v);db.prepare('INSERT INTO public.maha_config_history(actor_id,target_code,patch,previous) VALUES(?,?,?::jsonb,?::jsonb)').run(actor,t.code,JSON.stringify(patch),JSON.stringify(t.old));}return targets;})());}
module.exports={listBranches,getBranch,createBranch,safeKeys,receiptDefaults,preview,apply,validatePatch,canCloneSetting};
