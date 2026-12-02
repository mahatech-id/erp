'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../public/admin.html'),'utf8');
const start=html.indexOf('// Switch to the Monitoring page BEFORE waiting');
const end=html.indexOf('function applyLocationFilters()',start);
assert.ok(start>0 && end>start,'Monitoring renderer exists');
assert.match(html,/href="#monitor" data-tab="monitor"/,'nav linked to monitor');
assert.match(html,/monitor:\s*\(\)\s*=>\s*renderMonitor\(true\)/,'monitor route registered');
const code=html.slice(start,end);
const overview={config:{enabled:true,return_radius_meters:100,exit_radius_meters:1000},rows:[]};
const build=(failOverview=false,failHistory=false)=>{
  const view={innerHTML:'<h2>Halaman Lama</h2>'};
  const context={
    location:{hash:'#monitor'},
    window:{addEventListener:()=>{},matchMedia:()=>({matches:false})},
    navigator:{userAgent:'Test'},
    document:{getElementById:(id)=>id==='view'?view:null},
    monitorFilters:{from:'2026-10-31',to:'2026-10-31',employeeId:''},
    escapeHtml:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;'),
    formatJakartaDateTime:s=>String(s), locationStatusLabel:()=>'',
    locationMapUrl:()=>'',locationHistoryRow:()=>'',
    api:async(_method,url)=>{
      if(url.includes('overview')){
        if(failOverview)throw Object.assign(Error('relation employee_location_events does not exist'),{status:500});
        return overview;
      }
      if(url.includes('events')){
        if(failHistory)throw Object.assign(Error('relation employee_location_events does not exist'),{status:500});
        return [];
      }
      return [];
    }
  };
  vm.createContext(context);
  vm.runInContext(code,context);
  return {view,context};
};
(async()=>{
  for(const [name,overviewFails,historyFails] of [
    ['normal',false,false],['overview and history missing migration',true,true],['history only failure',false,true]
  ]) {
    const {view,context}=build(overviewFails,historyFails);
    const rendering=vm.runInContext('renderMonitor(true)',context);
    assert.match(view.innerHTML,/Memuat monitoring/,'click immediately changes view even with pending API');
    await rendering;
    assert.match(view.innerHTML,/Monitoring Lokasi Pegawai/);
    assert.match(view.innerHTML,/Historical Lokasi Pegawai/,'history remains accessible');
    if(overviewFails)assert.match(view.innerHTML,/Gagal memuat status pegawai/);
    if(historyFails)assert.match(view.innerHTML,/Gagal memuat histori lokasi/);
    if(overviewFails||historyFails)assert.match(view.innerHTML,/migrasi Supabase/,'migration advice shown');
    if(!overviewFails)assert.match(view.innerHTML,/100 m.*1000 m/,'loaded config remains visible');
    console.log('PASS Monitoring Admin navigation:',name);
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
