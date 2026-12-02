'use strict';
// A branch belongs to this browser tab URL, not a mutable shared session.
function currentBranchCode(){return new URLSearchParams(location.search).get('branch')||'';}
function scopedDownload(url){const b=currentBranchCode();if(!b||b==='all')return url;const u=new URL(url,location.origin);if(u.origin!==location.origin)throw Error('URL must be local');u.searchParams.set('branch',b);return u.pathname+u.search;}
const bEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function initBranchShell(user){
 const header=document.querySelector('.topbar');if(!header)return;
 if(user.role!=='SUPERADMIN'){
   const label=document.createElement('div');label.textContent=user.branchName+' ('+user.branchCode+')';label.style.cssText='padding:6px;font-size:12px;overflow-wrap:anywhere';header.after(label);
   document.querySelector('[data-tab="profit-sharing"]')?.remove();return true;
 }
 const all=await api('GET','/branches');const selected=currentBranchCode();
 const row=document.createElement('div');row.style.cssText='padding:10px;display:flex;flex-wrap:wrap;align-items:center;gap:8px';
 const select=document.createElement('select');select.style.cssText='max-width:100%;width:auto;margin:0';select.append(new Option('Pilih cabang…',''),new Option('Semua Cabang','all'));
 all.forEach(b=>select.append(new Option(b.name+' ('+b.code+')'+(b.active?'':' — nonaktif'),b.code)));select.value=selected;
 const go=document.createElement('button');go.textContent='Buka';go.onclick=()=>{if(!select.value)return;if(!confirm('Berpindah cabang? Form belum disimpan akan dibuang.'))return;location.href='/admin.html?branch='+encodeURIComponent(select.value)+'#dashboard';};row.append(document.createTextNode('SUPERADMIN · '),select,go);header.after(row);
 if(!selected||selected==='all'){
   const sidebar=document.getElementById('sidebar');if(sidebar)sidebar.hidden=true;
   await renderBranchCenter(all,selected==='all');return false;
 }
 if(!all.some(b=>b.code===selected)){location.replace('/admin.html');return false;}
 if(selected!=='MHD-001')document.querySelector('[data-tab="profit-sharing"]')?.remove();
 return true;
}
async function renderBranchCenter(all,showSummary){
 const view=document.getElementById('view');view.innerHTML=`<h2>${showSummary?'Dashboard Konsolidasi':'Pilih cabang untuk memulai'}</h2><p>Pilih Semua Cabang atau cabang tertentu melalui selector di atas.</p>`;
 if(!showSummary)return;
 const summary=document.createElement('div');summary.className='card';view.append(summary);
 const dateControls=document.createElement('div');dateControls.className='card';dateControls.innerHTML='<label>Periode mulai</label><input id="branchFrom" type="date"><label>Periode akhir</label><input id="branchTo" type="date"><button id="branchFilter">Tampilkan</button>';view.insertBefore(dateControls,summary);
 async function refresh(){const from=document.getElementById('branchFrom').value,to=document.getElementById('branchTo').value;const result=await api('GET','/branches/summary?'+new URLSearchParams({...(from?{from}:{}),...(to?{to}:{})}));summary.innerHTML=`<h3>Penjualan PAID ${rupiah(result.total.revenue)}</h3><p>Transaksi: ${result.total.transactions} · CASH ${rupiah(result.total.cash)} · QRIS ${rupiah(result.total.qris)}</p>${result.branches.map(b=>`<p><b>${bEsc(b.name)}</b> · ${rupiah(Number(b.revenue))} · ${bEsc(b.transactions)} transaksi</p>`).join('')}`;}
 document.getElementById('branchFilter').onclick=()=>refresh().catch(e=>alert(e.message));await refresh();
 const manage=document.createElement('div');manage.className='card';manage.innerHTML=`<h3>Manajemen Cabang</h3>${all.map(b=>`<p>${bEsc(b.code)} — ${bEsc(b.name)} (${b.active?'Aktif':'Nonaktif'}) <button class="secondary" data-edit="${bEsc(b.code)}">Edit</button></p>`).join('')}<h4>Cabang Baru</h4><label>Kode unik</label><input id="bcCode" maxlength="20" placeholder="MHD-002"><label>Nama</label><input id="bcName"><label>Alamat</label><input id="bcAddress"><label>Username Admin</label><input id="bcUser"><label>Password Admin (min. 12 karakter)</label><input type="password" id="bcPass" autocomplete="new-password"><label>Template</label><select id="bcSource"><option value="">Kosong</option>${all.map(b=>`<option value="${bEsc(b.code)}">${bEsc(b.name)}</option>`).join('')}</select><button id="bcCreate">Buat cabang</button>`;view.append(manage);
 manage.querySelectorAll('[data-edit]').forEach(btn=>btn.onclick=async()=>{const b=all.find(x=>x.code===btn.dataset.edit);const name=prompt('Nama cabang',b.name);if(name===null)return;const address=prompt('Alamat',b.address);if(address===null)return;const active=confirm('OK = Aktif; Cancel = Nonaktif');try{await api('PUT','/branches/'+b.code,{name,address,active});location.reload();}catch(e){alert(e.message);}});
 document.getElementById('bcCreate').onclick=async()=>{const val=id=>document.getElementById(id).value;try{await api('POST','/branches',{code:val('bcCode'),name:val('bcName'),address:val('bcAddress'),adminUsername:val('bcUser'),adminPassword:val('bcPass'),sourceCode:val('bcSource')});location.reload();}catch(e){alert(e.message);}};
 const config=document.createElement('div');config.className='card';config.innerHTML=`<h3>Configuration Distribution</h3><p>Distribusi field aman saja; QRIS, GPS koordinat dan data transaksi tidak disalin.</p><label>Field</label><select id="bcField">${['RECEIPT_FOOTER','RECEIPT_SHOW_LOGO','RECEIPT_PAPER_WIDTH','RECEIPT_FONT_SIZE','CLOCK_IN_TIME','OPENING_TIME','CLOSING_TIME','BONUS_THRESHOLD_PCS','BONUS_AMOUNT','MINIMUM_WORK_HOURS_PER_DAY','MINIMUM_OVERTIME_MINUTES','OVERTIME_RATE_PER_HOUR','ATTENDANCE_RADIUS_METERS','LOCATION_MONITOR_RADIUS_METERS','LOCATION_MONITOR_RETENTION_DAYS'].map(k=>`<option>${k}</option>`).join('')}</select><label>Nilai baru</label><input id="bcValue"><label><input type="checkbox" id="bcAll"> Semua cabang aktif</label>${all.map(b=>`<label><input type="checkbox" class="bcTarget" value="${bEsc(b.code)}"> ${bEsc(b.name)}${b.active?'':' (nonaktif)'}</label>`).join('')}<button id="bcPreview">Preview</button><pre id="bcDiff" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre><button id="bcApply" disabled>Terapkan perubahan</button><h4>Histori distribusi</h4><div id="bcHistory"></div>`;view.append(config);
 let preview=null;const apply=config.querySelector('#bcApply');config.querySelectorAll('input,select').forEach(el=>el.addEventListener('change',()=>{preview=null;apply.disabled=true;}));
 config.querySelector('#bcAll').onchange=e=>{config.querySelectorAll('.bcTarget').forEach(x=>{x.checked=e.target.checked&&all.find(b=>b.code===x.value).active;});};
 config.querySelector('#bcPreview').onclick=async()=>{try{const codes=[...config.querySelectorAll('.bcTarget:checked')].map(x=>x.value);const patch={[config.querySelector('#bcField').value]:config.querySelector('#bcValue').value};const expected=await api('POST','/branches/config/preview',{codes,patch});preview={codes,patch,expected};config.querySelector('#bcDiff').textContent=JSON.stringify(expected,null,2);apply.disabled=false;}catch(e){alert(e.message);}};
 apply.onclick=async()=>{if(!preview||!confirm('Terapkan hanya field dan target yang tampil dalam preview?'))return;apply.disabled=true;try{await api('POST','/branches/config/apply',preview);location.reload();}catch(e){alert(e.message);preview=null;}};
 const hist=await api('GET','/branches/config/history');config.querySelector('#bcHistory').textContent=hist.map(x=>`${x.created_at} · ${x.target_code} · ${JSON.stringify(x.patch)}`).join('\n');config.querySelector('#bcHistory').style.whiteSpace='pre-wrap';
}
