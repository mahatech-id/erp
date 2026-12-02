/* Progressive UI enhancements. No business APIs, state, form values or checkout logic are changed. */
(function () {
  'use strict';
  const labels = {
    dashboard:['Dashboard','Ringkasan kinerja penjualan dan operasional.'],
    pos:['Point of Sale','Kelola keranjang, pembayaran, dan input transaksi.'],
    transactions:['Transaksi','Telusuri, filter, dan ekspor transaksi.'],
    reports:['Laporan','Analisis penjualan dan profit usaha.'],
    inventory:['Stok & Inventori','Pantau persediaan dan pergerakan bahan.'],
    recipe:['Resep','Kelola komposisi dan kebutuhan bahan menu.'],
    addons:['Add On','Atur pilihan tambahan untuk setiap menu.'],
    utilities:['Utilities','Catat pengeluaran dan pemasukan operasional.'],
    employees:['Karyawan','Informasi dan pengelolaan anggota tim.'],
    schedule:['Jadwal','Jadwal operasional dan shift kerja.'],
    attendance:['Absensi','Pantau kehadiran dan jam kerja.'],
    payroll:['Payroll','Penggajian dan slip gaji karyawan.'],
    menu:['Master Menu','Kelola menu, kategori, dan harga jual.'],
    users:['Pengguna','Kelola akun yang dapat mengakses aplikasi.'],
    roles:['Hak Akses','Atur peran dan izin pengguna.'],
    settings:['Pengaturan','Konfigurasi sistem MAHADIMSUM.'],
    audit:['Audit Log','Riwayat aktivitas dan perubahan data.'],
    home:['Beranda','Ringkasan penjualan dan aktivitas hari ini.'],
    kasir:['Kasir','Pilih menu, varian, dan Add On.'],
    riwayat:['Riwayat Transaksi','Lihat transaksi berdasarkan periode.'],
    absen:['Absensi','Check-in dan check-out kerja.'],
    jadwal:['Jadwal Kerja','Informasi shift dan jam operasional.'],
    profile:['Profil','Informasi akun dan riwayat pekerjaan.']
  };
  const admin = Boolean(document.querySelector('.app.wide'));
  const sidebar = document.querySelector('#sidebar');
  const overlay = document.createElement('div');
  let busy = false;
  function tabKey() { return (location.hash || (admin ? '#dashboard' : '#home')).slice(1); }
  function currentLabel() { return labels[tabKey()] || ['MAHADIMSUM','Kelola operasional usaha Anda.']; }
  function safeDate() {
    try { return new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',weekday:'short',day:'numeric',month:'short',year:'numeric'}).format(new Date()); }
    catch (_) { return 'WIB'; }
  }
  function closeSidebar() {
    sidebar?.classList.remove('is-open'); overlay.classList.remove('is-visible');
    document.getElementById('mobileMenuToggle')?.setAttribute('aria-expanded','false');
  }
  function openSidebar() {
    sidebar?.classList.add('is-open'); overlay.classList.add('is-visible');
    document.getElementById('mobileMenuToggle')?.setAttribute('aria-expanded','true');
  }
  const topbar = document.querySelector('header.topbar');
  if (topbar) {
    const brand = topbar.querySelector('.brand');
    const logout = topbar.querySelector('button[onclick="logout()"]');
    if (brand) {
      const line = document.createElement('small'); line.className='brand-subline';
      line.textContent = admin ? 'Business Management' : 'Point of Sale & Operasional';
      // Keep original H1 node and its image, avoiding changes to existing references.
      brand.appendChild(line);
      // Put subtitle on its own line under the text instead of affecting icon layout.
      const image=brand.querySelector('img');
      if (image) {
        const textNodes=[...brand.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE && n.textContent.trim());
        if (textNodes.length) {
          const span=document.createElement('span'); span.className='brand-text';
          for (const t of textNodes) span.appendChild(t);
          span.appendChild(line); brand.appendChild(span);
        } else {
          const titleSpan=brand.querySelector('#pageTitleText');
          if (titleSpan) { const inner=document.createElement('span'); inner.className='brand-text'; titleSpan.replaceWith(inner); inner.appendChild(titleSpan); inner.appendChild(line); }
        }
      }
    }
    const actions=document.createElement('div'); actions.className='topbar-right';
    if (admin) {
      const toggle=document.createElement('button');
      toggle.type='button'; toggle.id='mobileMenuToggle'; toggle.className='sidebar-toggle';
      toggle.setAttribute('aria-label','Buka navigasi'); toggle.setAttribute('aria-controls','sidebar');
      toggle.setAttribute('aria-expanded','false'); toggle.textContent='☰';
      topbar.insertBefore(toggle,topbar.firstChild); toggle.addEventListener('click',()=>sidebar?.classList.contains('is-open') ? closeSidebar() : openSidebar());
    }
    const date=document.createElement('span'); date.className='topbar-date'; date.textContent=safeDate(); actions.appendChild(date);
    const role=document.createElement('span'); role.className='topbar-role'; role.textContent=admin?'ADMIN':'STAFF'; actions.appendChild(role);
    if(logout){logout.classList.add('topbar-logout');logout.textContent='Keluar';actions.appendChild(logout);}
    topbar.appendChild(actions);
  }
  if (sidebar) {
    overlay.className='sidebar-backdrop'; document.body.appendChild(overlay);
    overlay.addEventListener('click',closeSidebar);
    sidebar.addEventListener('click',e=>{if(e.target.closest('a[data-tab]')) closeSidebar();});
    const search=document.createElement('div'); search.className='sidebar-search';
    const input=document.createElement('input'); input.type='search'; input.placeholder='Cari menu navigasi...';
    input.setAttribute('aria-label','Cari menu navigasi');
    search.appendChild(input); sidebar.prepend(search);
    input.addEventListener('input',()=>{
      const query=input.value.trim().toLowerCase();
      const anchors=[...sidebar.querySelectorAll('a[data-tab]')];
      anchors.forEach(a=>a.classList.toggle('nav-filter-hidden',Boolean(query) && !a.textContent.toLowerCase().includes(query)));
      // Group labels stay visible when at least one section link remains.
      let lastGroup=null, groupLinks=[];
      const commit=()=>{if(lastGroup)lastGroup.classList.toggle('nav-filter-hidden',Boolean(query) && groupLinks.every(a=>a.classList.contains('nav-filter-hidden')));};
      for(const el of [...sidebar.children]) {
        if(el.classList?.contains('muted')) {commit();lastGroup=el;groupLinks=[];}
        else if(el.matches?.('a[data-tab]')) groupLinks.push(el);
      }
      commit();
    });
    document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSidebar();});
  }
  // Staff nav uses six responsive grid columns. No scroll handling is needed;
  // all tabs remain visible at every supported mobile viewport width.
  const view=document.querySelector('#view');
  function decorate() {
    if(!view) return;
    // Headings are returned by existing route functions and remain untouched where possible.
    const info=currentLabel();
    const title=view.querySelector(':scope > h2');
    const existing=view.querySelector(':scope > .page-intro');
    if(existing && existing.dataset.tab!==tabKey()) existing.remove();
    if(title && !title.closest('.page-intro')) {
      const intro=document.createElement('div'); intro.className='page-intro'; intro.dataset.tab=tabKey();
      const copy=document.createElement('div'); copy.className='page-intro-copy';
      const eyebrow=document.createElement('span'); eyebrow.className='page-eyebrow'; eyebrow.textContent=admin?'Workspace / Admin':'Workspace / Staff';
      const subtitle=document.createElement('p'); subtitle.textContent=info[1];
      const chip=document.createElement('span'); chip.className='page-intro-chip'; chip.textContent=safeDate();
      title.parentNode.insertBefore(intro,title); copy.append(eyebrow,title,subtitle); intro.append(copy,chip);
    }
    // Staff pages have no H2 in most render functions. Use a compact intro for those pages.
    if(!admin && !view.querySelector(':scope > .page-intro')) {
      const intro=document.createElement('div'); intro.className='page-intro'; intro.dataset.tab=tabKey();
      intro.innerHTML=`<div class="page-intro-copy"><span class="page-eyebrow">MAHADIMSUM / STAFF</span><h2></h2><p></p></div>`;
      intro.querySelector('h2').textContent=info[0]; intro.querySelector('p').textContent=info[1];
      view.prepend(intro);
    }
    view.querySelectorAll('table').forEach(table=>{
      table.setAttribute('role','table');
      if(!table.getAttribute('aria-label')) table.setAttribute('aria-label',info[0]);
    });
  }
  if(view){
    const observer=new MutationObserver(()=>{
      if(busy)return;
      busy=true;
      try{decorate();}finally{busy=false;}
    });
    observer.observe(view,{childList:true,subtree:false});
    decorate();
  }
  window.addEventListener('hashchange',()=>{closeSidebar();window.requestAnimationFrame(decorate);});
})();
