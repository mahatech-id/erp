/* MAHADIMSUM — reusable two-calendar date range picker.
 * UI-only enhancement: retains original from/to input IDs, values and existing filter handlers.
 * Operational dates use Asia/Jakarta regardless of the browser timezone.
 */
(() => {
  'use strict';
  const view = document.getElementById('view');
  if (!view) return;

  const WEEKDAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const MONTHS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  const PRESETS = [
    ['today', 'Hari Ini'], ['yesterday', 'Kemarin'], ['last7', '7 Hari Terakhir'],
    ['last30', '30 Hari Terakhir'], ['thisMonth', 'Bulan Ini'],
    ['lastMonth', 'Bulan Lalu'], ['custom', 'Custom Range']
  ];
  let active = null;
  const dialog = document.createElement('section');
  dialog.className = 'maha-drp-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Pilih rentang tanggal');
  dialog.setAttribute('aria-modal', 'false');
  dialog.hidden = true;
  document.body.appendChild(dialog);

  function isISO(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && toDate(s) !== null; }
  function toDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
    const [y,m,d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt : null;
  }
  function iso(dt) { return [dt.getUTCFullYear(), String(dt.getUTCMonth()+1).padStart(2,'0'), String(dt.getUTCDate()).padStart(2,'0')].join('-'); }
  function addDays(ymd, days) { const d = toDate(ymd); d.setUTCDate(d.getUTCDate()+days); return iso(d); }
  function currentJakartaDate() {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const val = type => parts.find(p => p.type === type).value;
    return `${val('year')}-${val('month')}-${val('day')}`;
  }
  function human(ymd) {
    const dt = toDate(ymd);
    return dt ? `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()].slice(0,3)} ${dt.getUTCFullYear()}` : '—';
  }
  function startMonth(ymd) { const d = toDate(ymd); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); }
  function shiftMonth(d, delta) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1)); }
  function presetRange(key) {
    const today = currentJakartaDate();
    const t = toDate(today);
    const y = t.getUTCFullYear(), m = t.getUTCMonth();
    switch(key) {
      case 'today': return [today, today];
      case 'yesterday': { const d = addDays(today, -1); return [d,d]; }
      case 'last7': return [addDays(today, -6), today];
      case 'last30': return [addDays(today, -29), today];
      case 'thisMonth': return [iso(new Date(Date.UTC(y,m,1))), today];
      case 'lastMonth': return [iso(new Date(Date.UTC(y,m-1,1))), iso(new Date(Date.UTC(y,m,0)))];
      default: return null;
    }
  }
  function rangeLabel(a,b) { return a && b ? `${human(a)} — ${human(b)}` : 'Pilih rentang tanggal'; }
  function renderTrigger(trigger, from, to) {
    const val = trigger.querySelector('.maha-drp-value');
    val.textContent = rangeLabel(from.value, to.value);
    trigger.classList.toggle('maha-drp-empty', !(isISO(from.value) && isISO(to.value)));
  }
  function enhance() {
    for (const parent of view.querySelectorAll('.date-range-filter:not(.maha-drp-ready)')) {
      const fields = [...parent.querySelectorAll(':scope > .date-range-field')];
      if (fields.length !== 2) continue;
      const inputs = fields.map(f => f.querySelector('input[type="date"]'));
      if (!inputs[0] || !inputs[1]) continue;
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'maha-drp-trigger';
      trigger.setAttribute('aria-haspopup','dialog');
      trigger.setAttribute('aria-expanded','false');
      trigger.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg><span class="maha-drp-value"></span><span class="maha-drp-chevron" aria-hidden="true">▾</span>`;
      trigger.setAttribute('aria-label', 'Pilih rentang tanggal');
      renderTrigger(trigger, inputs[0], inputs[1]);
      parent.insertBefore(trigger, fields[0]);
      parent.classList.add('maha-drp-ready');
      trigger.addEventListener('click', () => {
        if (active && active.trigger === trigger) { close(); return; }
        open(trigger, inputs[0], inputs[1]);
      });
    }
  }
  function close() {
    if (active && active.trigger.isConnected) active.trigger.setAttribute('aria-expanded','false');
    active = null;
    dialog.hidden = true;
    dialog.innerHTML = '';
  }
  function open(trigger, from, to) {
    close();
    const today = currentJakartaDate();
    const begin = isISO(from.value) ? from.value : null;
    const end = isISO(to.value) ? to.value : null;
    active = {trigger, from, to, start: begin, end, choosingEnd:false,
      month: startMonth(begin || today), preset:'custom'};
    trigger.setAttribute('aria-expanded','true');
    dialog.hidden = false;
    render();
  }
  function monthCalendar(month, index) {
    const y = month.getUTCFullYear(), m = month.getUTCMonth();
    const firstWeekday = new Date(Date.UTC(y,m,1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(y,m+1,0)).getUTCDate();
    let body = '';
    for (const name of WEEKDAYS) body += `<span class="maha-drp-weekday">${name}</span>`;
    const total = Math.ceil((firstWeekday + daysInMonth)/7)*7;
    for(let n=0; n<total; n++) {
      const dt = new Date(Date.UTC(y,m,1+n-firstWeekday));
      const day = iso(dt);
      const other = dt.getUTCMonth() !== m;
      const inRange = active.start && active.end && day > active.start && day < active.end;
      const edge = day === active.start || day === active.end;
      const isToday = day === currentJakartaDate();
      body += `<button type="button" class="maha-drp-day${other?' is-outside':''}${inRange?' is-between':''}${edge?' is-selected':''}${isToday?' is-today':''}" data-day="${day}" aria-label="${human(day)}" aria-pressed="${Boolean(edge)}">${dt.getUTCDate()}</button>`;
    }
    return `<div class="maha-drp-month"><div class="maha-drp-month-title">${MONTHS[m]} ${y}</div><div class="maha-drp-days">${body}</div></div>`;
  }
  function render() {
    if (!active) return;
    const presets = PRESETS.map(([key,label]) =>
      `<button type="button" class="maha-drp-preset${active.preset===key?' is-active':''}" data-preset="${key}">${label}</button>`).join('');
    dialog.innerHTML = `<div class="maha-drp-body">
      <aside class="maha-drp-presets" aria-label="Pilihan tanggal cepat">${presets}</aside>
      <div class="maha-drp-calendar-area">
        <div class="maha-drp-navigation"><button type="button" class="maha-drp-nav" data-nav="prev" aria-label="Bulan sebelumnya">‹</button><div class="maha-drp-navigation-caption">Pilih tanggal awal dan akhir</div><button type="button" class="maha-drp-nav" data-nav="next" aria-label="Bulan berikutnya">›</button></div>
        <div class="maha-drp-months">${monthCalendar(active.month,0)}${monthCalendar(shiftMonth(active.month,1),1)}</div>
      </div>
    </div>
    <footer class="maha-drp-footer"><span class="maha-drp-selection" aria-live="polite">${rangeLabel(active.start, active.end)}</span><div class="maha-drp-footer-actions"><button type="button" class="maha-drp-cancel" data-action="cancel">Cancel</button><button type="button" class="maha-drp-apply" data-action="apply" ${active.start && active.end?'':'disabled'}>Apply</button></div></footer>`;
    placeDialog();
  }
  function placeDialog() {
    if (!active || dialog.hidden) return;
    const rect = active.trigger.getBoundingClientRect();
    if (window.innerWidth <= 680) {
      dialog.style.top=''; dialog.style.left=''; dialog.style.right='';
      return;
    }
    const width = dialog.getBoundingClientRect().width;
    const height = dialog.getBoundingClientRect().height;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = window.innerHeight - rect.bottom;
    const top = (below >= Math.min(height,320) || below >= rect.top) ? rect.bottom+8 : Math.max(8,rect.top-height-8);
    dialog.style.left=`${left}px`;
    dialog.style.top=`${Math.max(8, Math.min(top, window.innerHeight - Math.min(height,window.innerHeight-16)-8))}px`;
  }
  function applyRange() {
    if (!active || !isISO(active.start) || !isISO(active.end)) return;
    const {from,to,trigger} = active;
    from.value = active.start;
    to.value = active.end;
    for (const input of [from,to]) {
      input.dispatchEvent(new Event('input', {bubbles:true}));
      input.dispatchEvent(new Event('change', {bubbles:true}));
    }
    renderTrigger(trigger,from,to);
    close();
    trigger.focus();
  }
  dialog.addEventListener('click', (event) => {
    if (!active) return;
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.nav) {
      active.month = shiftMonth(active.month, button.dataset.nav==='prev'?-1:1);
      render(); return;
    }
    if (button.dataset.preset) {
      const key = button.dataset.preset;
      const pair = presetRange(key);
      active.preset = key;
      active.choosingEnd = key === 'custom' ? Boolean(active.start && !active.end) : false;
      if (pair) {
        [active.start,active.end] = pair;
        active.month = startMonth(pair[0]);
      }
      render(); return;
    }
    if (button.dataset.day) {
      const day = button.dataset.day;
      if (!active.choosingEnd || !active.start) {
        active.start = day; active.end = null; active.choosingEnd = true;
      } else {
        if (day < active.start) [active.start,active.end] = [day,active.start];
        else active.end = day;
        active.choosingEnd = false;
      }
      active.preset = 'custom';
      render(); return;
    }
    if (button.dataset.action === 'apply') applyRange();
    if (button.dataset.action === 'cancel') close();
  });
  document.addEventListener('pointerdown', (e) => {
    if (active && !dialog.contains(e.target) && !active.trigger.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => { if(e.key === 'Escape' && active) {const trigger=active.trigger;close();trigger.focus();} });
  window.addEventListener('resize',placeDialog);
  window.addEventListener('scroll',placeDialog,true);
  window.addEventListener('hashchange',close);
  // Views are replaced by existing Admin/Staff route functions via innerHTML.
  // Only observe direct children, avoiding observer feedback when adding the picker controls.
  const observer = new MutationObserver(() => { if(active && !active.trigger.isConnected) close(); enhance(); });
  observer.observe(view, {childList:true,subtree:false});
  enhance();
  window.MahaDateRangePicker = Object.freeze({enhance, close});
})();
