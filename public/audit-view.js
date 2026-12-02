// Audit Log: hanya tampilkan ringkasan ramah pengguna. Rincian diambil ketika dibuka.
// Nama fungsi global dipakai menu navigasi admin.html.
const auditUi = { module: '', before: null, hasMore: false, loading: false, revision: 0 };
const auditModules = {
  transactions: 'Transaksi', transactions_bulk: 'Impor transaksi', qris_generate: 'Pembayaran QRIS',
  qris_paid: 'Pembayaran QRIS', qris_paid_after_cancel: 'Pembayaran QRIS',
  qris_expired_unpaid: 'Pembayaran QRIS', qris_amount_mismatch: 'Pembayaran QRIS',
  qris_reconcile_error: 'Pembayaran QRIS', attendance: 'Absensi', attendance_manual: 'Absensi',
  schedule: 'Jadwal kerja', payroll: 'Penggajian', historical_payroll: 'Penggajian lama',
  utilities: 'Utilities', utilities_bulk: 'Impor Utilities', inventory: 'Stok',
  inventory_adjustment: 'Stok', inventory_bulk: 'Impor stok', restock: 'Penambahan stok',
  menu: 'Daftar menu', addon: 'Tambahan menu', recipe: 'Resep', employees: 'Karyawan',
  users: 'Akun pengguna', roles: 'Hak akses', settings: 'Pengaturan',
  profit_sharing: 'Pembagian keuntungan', owner_finance: 'Keuangan pemilik',
  owner_finance_bulk: 'Impor keuangan pemilik',
  location_history: 'Riwayat lokasi', location_monitor: 'Pemantauan lokasi',
};
const auditActions = {
  CREATE: 'Ditambahkan', UPDATE: 'Diubah', DELETE: 'Dihapus',
  VOID: 'Dibatalkan', CANCEL: 'Dibatalkan', APPROVE: 'Disetujui',
  CHECK_IN: 'Mulai bekerja', CHECK_OUT: 'Selesai bekerja',
  VIEW: 'Dilihat', LOGIN: 'Masuk ke aplikasi', LOGOUT: 'Keluar dari aplikasi',
  PAID: 'Dibayar', ADJUST: 'Disesuaikan',
};
function auditLabel(log) {
  const category = auditModules[log.module] || 'Aktivitas lainnya';
  if (log.action === 'CHECK_IN' || log.action === 'CHECK_OUT') return auditActions[log.action];
  if (log.action === 'LOGIN' || log.action === 'LOGOUT') return auditActions[log.action];
  if (log.module === 'qris_paid' || log.module === 'qris_paid_after_cancel') return 'Pembayaran QRIS dikonfirmasi';
  if (log.module === 'qris_expired_unpaid') return 'Pembayaran QRIS kedaluwarsa';
  if (log.module === 'qris_reconcile_error') return 'Pemeriksaan QRIS mengalami gangguan';
  if (log.module === 'qris_generate') return 'Kode QR pembayaran dibuat';
  const verb = auditActions[String(log.action || '').toUpperCase()] || 'Dicatat';
  return `${category} ${verb.toLowerCase()}`;
}
function auditActor(log) {
  const account = log.actor_username || (log.actor_id ? `Akun #${log.actor_id}` : 'Sistem otomatis');
  const employee = log.actor_employee_name && log.actor_employee_name !== account ? ` (${log.actor_employee_name})` : '';
  return account + employee;
}
function auditEntryHtml(l) {
  const esc = escapeHtml;
  const id = String(l.id);
  const kind = auditModules[l.module] || 'Aktivitas lainnya';
  return `<article class="audit-entry">
    <div class="audit-entry-top">
      <div class="audit-entry-heading">
        <span class="audit-kind">${esc(kind)}</span>
        <strong>${esc(auditLabel(l))}</strong>
        <span class="muted audit-actor">Oleh ${esc(auditActor(l))}</span>
      </div>
      <div class="audit-timestamp"><span class="muted">Tanggal &amp; Jam (WIB)</span><span>${esc(formatJakartaDateTime(l.timestamp))}</span></div>
    </div>
    <div class="audit-entry-bottom">
      <span class="muted">Aktivitas #${esc(id)}${l.record_id ? ` · Data #${esc(l.record_id)}` : ''}</span>
      <button type="button" class="secondary audit-detail-button" id="audit-btn-${esc(id)}" aria-expanded="false" onclick="toggleAuditDetail('${esc(id)}')">Lihat detail</button>
    </div>
    <div class="audit-detail" id="audit-detail-${esc(id)}" hidden></div>
  </article>`;
}
function auditNotice(error) {
  if (error && error.status === 403) return 'Akun ini belum memiliki izin melihat Riwayat Aktivitas. Hubungi admin pengelola hak akses.';
  if (error && error.status === 401) return 'Sesi login berakhir. Silakan masuk kembali.';
  return 'Riwayat belum dapat dimuat. Periksa koneksi lalu coba lagi.';
}
async function renderAudit() {
  auditUi.revision++;
  auditUi.module = '';
  auditUi.before = null;
  auditUi.hasMore = false;
  auditUi.loading = false;
  const view = document.getElementById('view');
  view.innerHTML = `<h2>Riwayat Aktivitas</h2>
    <div class="card audit-panel">
      <p class="muted audit-intro">Lihat siapa yang melakukan perubahan dan kapan. Tekan <b>Lihat detail</b> jika perlu memeriksa informasi tambahannya.</p>
      <div class="audit-controls">
        <label for="auditModuleFilter">Jenis aktivitas</label>
        <select id="auditModuleFilter" onchange="applyAuditFilter()">
          <option value="">Semua aktivitas</option>
          <option value="transactions">Transaksi</option>
          <option value="attendance">Absensi</option>
          <option value="payroll">Penggajian</option>
          <option value="utilities">Utilities</option>
          <option value="owner_finance_bulk">Impor keuangan pemilik</option>
          <option value="inventory">Stok</option>
          <option value="settings">Pengaturan</option>
          <option value="users">Akun pengguna</option>
        </select>
        <button type="button" class="secondary" onclick="refreshAudit()">Muat ulang</button>
      </div>
      <p id="auditStatus" class="muted" role="status">Memuat riwayat aktivitas…</p>
      <div id="auditEntries" class="audit-feed"></div>
      <button id="auditMore" type="button" class="secondary" onclick="loadAuditPage()" style="display:none;">Tampilkan aktivitas sebelumnya</button>
    </div>`;
  await loadAuditPage();
}
function applyAuditFilter() {
  const select = document.getElementById('auditModuleFilter');
  if (!select) return;
  auditUi.module = select.value;
  refreshAudit();
}
function refreshAudit() {
  auditUi.revision++;
  auditUi.before = null;
  auditUi.hasMore = false;
  auditUi.loading = false;
  const entries = document.getElementById('auditEntries');
  if (entries) entries.innerHTML = '';
  const more = document.getElementById('auditMore');
  if (more) more.style.display = 'none';
  const status = document.getElementById('auditStatus');
  if (status) status.textContent = 'Memuat riwayat aktivitas…';
  void loadAuditPage();
}
async function loadAuditPage() {
  if (auditUi.loading || location.hash !== '#audit') return;
  auditUi.loading = true;
  const revision = auditUi.revision;
  const params = new URLSearchParams();
  if (auditUi.module) params.set('module', auditUi.module);
  if (auditUi.before) params.set('before', auditUi.before);
  const status = document.getElementById('auditStatus');
  const more = document.getElementById('auditMore');
  if (status) status.textContent = 'Memuat riwayat aktivitas…';
  if (more) more.disabled = true;
  try {
    const data = await api('GET', `/admin/audit-log?${params}`);
    if (revision !== auditUi.revision || location.hash !== '#audit') return;
    const entries = document.getElementById('auditEntries');
    if (!entries) return;
    const items = Array.isArray(data.items) ? data.items : [];
    entries.insertAdjacentHTML('beforeend', items.map(auditEntryHtml).join(''));
    auditUi.before = data.nextCursor || null;
    auditUi.hasMore = !!data.hasMore;
    if (status) status.textContent = entries.children.length
      ? `Menampilkan ${entries.children.length} aktivitas terbaru.`
      : 'Belum ada riwayat untuk pilihan ini.';
    if (more) more.style.display = auditUi.hasMore ? '' : 'none';
  } catch (error) {
    if (revision !== auditUi.revision || location.hash !== '#audit') return;
    if (status) status.innerHTML = `<span class="error">${escapeHtml(auditNotice(error))}</span> <button type="button" class="secondary" onclick="loadAuditPage()">Coba lagi</button>`;
    console.warn('Audit Log:', error);
  } finally {
    if (revision === auditUi.revision) {
      auditUi.loading = false;
      if (more) more.disabled = false;
    }
  }
}
async function toggleAuditDetail(id) {
  if (!/^\d+$/.test(String(id))) return;
  const panel = document.getElementById(`audit-detail-${id}`);
  const button = document.getElementById(`audit-btn-${id}`);
  if (!panel || !button) return;
  if (panel.dataset.loaded === 'true') {
    panel.hidden = !panel.hidden;
    button.textContent = panel.hidden ? 'Lihat detail' : 'Tutup detail';
    button.setAttribute('aria-expanded', String(!panel.hidden));
    return;
  }
  panel.hidden = false;
  panel.textContent = 'Memuat detail…';
  button.disabled = true;
  try {
    const data = await api('GET', `/admin/audit-log/${id}`);
    // Avoid writing into another page after navigation.
    if (location.hash !== '#audit' || !document.getElementById(`audit-detail-${id}`)) return;
    const fields = Array.isArray(data.rows) ? data.rows : [];
    panel.innerHTML = data.secret
      ? '<p class="muted">Rincian rahasia tidak ditampilkan demi keamanan.</p>'
      : fields.length
        ? `<div class="audit-detail-list">${fields.map(field => `<div class="audit-detail-item"><strong>${escapeHtml(field.label)}</strong><span>${escapeHtml(field.before) !== '—' ? `${escapeHtml(field.before)} → ` : ''}${escapeHtml(field.after)}</span></div>`).join('')}</div>${data.extraCount ? `<p class="muted">${Number(data.extraCount)} informasi teknis lainnya disimpan dalam riwayat asli.</p>` : ''}`
        : '<p class="muted">Tidak ada rincian tambahan yang perlu ditampilkan.</p>';
    panel.dataset.loaded = 'true';
    button.textContent = 'Tutup detail';
    button.setAttribute('aria-expanded', 'true');
  } catch (error) {
    panel.innerHTML = `<span class="error">Detail belum dapat dibuka.</span> <button type="button" class="secondary" onclick="toggleAuditDetail('${id}')">Coba lagi</button>`;
  } finally {
    button.disabled = false;
  }
}
