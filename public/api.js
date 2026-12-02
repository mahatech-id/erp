async function api(method, url, body) {
  const payload = body ? JSON.stringify(body) : undefined;
  if (payload && new Blob([payload]).size > 4 * 1024 * 1024) {
    throw new Error('Ukuran permintaan melebihi batas Vercel (4 MB). Perkecil foto atau pisahkan upload Excel.');
  }
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), url.includes('/qris/') ? 30000 : 20000);
  try {
    const res = await fetch('/api' + url, {
      method, headers: { 'Content-Type': 'application/json', ...(location.pathname==='/admin.html'&&new URLSearchParams(location.search).get('branch')?{'X-Maha-Branch':new URLSearchParams(location.search).get('branch')}:{}) }, body: payload,
      credentials: 'same-origin', cache: 'no-store', signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Permintaan gagal (HTTP ${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutError = new Error('Koneksi terlalu lama. Coba lagi atau periksa Riwayat sebelum mengulang pembayaran.');
      timeoutError.code = 'NETWORK_TIMEOUT';
      throw timeoutError;
    }
    throw err;
  } finally { clearTimeout(timeout); }
}
function rupiah(n) { return 'Rp' + Math.round(n || 0).toLocaleString('id-ID'); }

/**
 * Full QRIS dynamic-QR payment flow, shared by staff.html (Kasir) and admin.html (POS).
 * Both pages already define identical #modalOverlay/#modalBody elements and a
 * closeModal() function, which this re-uses directly.
 *
 * Call this AFTER the transaction has been created via /pos/checkout with
 * payment.method === 'QRIS' (so it already exists as PENDING). Resolves with the
 * final transaction once it's PAID, or null after verified cancellation/close on terminal error.
 */
function payWithQris(transactionId, trxNo, grandTotal) {
  return new Promise(async resolve => {
    window.qrisPaymentModalActive = true;
    const overlay = document.getElementById('modalOverlay');
    const closeButton = document.getElementById('modalCloseBtn');
    if (closeButton) closeButton.style.display = 'none';
    // Keep QR dismissible without canceling the payment/invoice.
    // The provider and server remain the source of truth for PENDING -> PAID.
    if (overlay) overlay.onclick = event => {
      if (event.target === overlay) window.dismissQrisPayment();
    };
    let pollTimeout, clockTimer, completeTimer;
    let stopped = false, checking = false, cancelling = false, terminalShown = false, qr = null;
    let expiresAtMs = 0;
    let secondsLeft = 0;

    const escapeQris = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const body = () => document.getElementById('modalBody');
    function setStatus(message, error = false) {
      const status = document.getElementById('qrisStatusLine');
      if (status) {
        status.textContent = message;
        status.style.color = error ? '#b45309' : '';
      }
    }
    function finish(result) {
      if (stopped) return;
      stopped = true;
      clearTimeout(pollTimeout);
      clearTimeout(completeTimer);
      clearInterval(clockTimer);
      window.qrisPaymentModalActive = false;
      if (closeButton) closeButton.style.display = '';
      if (overlay) overlay.onclick = event => { if (event.target === overlay) closeModal(event); };
      closeModal();
      resolve(result);
    }
    // Closing the QR is only a UI action. Never call /qris/cancel on dismiss.
    // During an explicit cancellation request, wait for its server result.
    window.dismissQrisPayment = () => { if (!cancelling) finish(null); };
    window.closeQrisPayment = () => finish(null);
    window.cancelQrisPayment = async () => {
      if (stopped || cancelling || terminalShown) return;
      const approved = typeof confirmDialog === 'function'
        ? await confirmDialog('Batalkan transaksi QRIS ini? Pastikan pelanggan belum membayar. QR yang sudah diterbitkan mungkin tetap dapat dibayar sampai kedaluwarsa.')
        : window.confirm('Batalkan transaksi QRIS? Pastikan pelanggan belum membayar.');
      if (!approved || stopped || cancelling || terminalShown) return;
      cancelling = true;
      clearTimeout(pollTimeout);
      const button = document.getElementById('qrisCancelButton');
      if (button) { button.disabled = true; button.textContent = 'Memeriksa & membatalkan…'; }
      setStatus('Memeriksa pembayaran ke provider sebelum pembatalan…');
      try {
        const result = await api('POST', `/pos/${transactionId}/qris/cancel`, {});
        if (result.payment_status === 'PAID') return confirmPaid(result);
        if (['CANCELED', 'CANCELLED'].includes(result.payment_status)) {
          finish(null);
          if (typeof alertDialog === 'function') await alertDialog('Transaksi CANCELED. Bila QR lama terbayar, pembayaran valid akan direkonsiliasi ke PAID.');
          return;
        }
        setStatus('Pembatalan belum selesai; status transaksi tetap PENDING.', true);
      } catch (err) {
        setStatus('Tidak dapat membatalkan: ' + err.message + '. Status tetap PENDING.', true);
      } finally {
        cancelling = false;
        if (button && !stopped) { button.disabled = false; button.textContent = 'Batalkan Transaksi'; }
        if (!stopped && !terminalShown) pollTimeout = setTimeout(checkPayment, 5000);
      }
    };
    function render(inner) {
      body().innerHTML = `<h3>Pembayaran QRIS</h3>
        <p class="muted" style="margin:0 0 10px">${escapeQris(trxNo)} — ${rupiah(grandTotal)}</p>${inner}`;
      document.getElementById('modalOverlay').style.display = 'block';
    }
    function confirmPaid(trx) {
      if (stopped || terminalShown) return;
      terminalShown = true;
      clearTimeout(pollTimeout);
      clearInterval(clockTimer);
      render('<p style="font-size:40px;text-align:center;margin:12px">✅</p><p style="text-align:center;font-weight:700;color:var(--success)">Pembayaran terkonfirmasi oleh provider.</p>');
      completeTimer = setTimeout(() => finish(trx), 1100);
    }
    async function checkPayment() {
      if (stopped || checking || cancelling) return;
      checking = true;
      try {
        // Verify against the actual Interactive QRIS invoice every cycle while
        // the modal is open. The old 60s throttle caused paid notifications to
        // precede POS status by up to a minute. Keep requests sequential.
        const result = await api('GET', `/pos/${transactionId}/qris/status?verify=1`);
        if (stopped) return; // Dismissed while the request was in flight.
        const trx = result.transaction;
        if (trx?.payment_status === 'PAID') return confirmPaid(trx);
        if (trx && ['VOID', 'CANCELED', 'CANCELLED', 'FAILED'].includes(trx.payment_status)) {
          render(`<p class="muted">Transaksi berstatus ${escapeQris(trx.payment_status === 'CANCELLED' ? 'CANCELED' : trx.payment_status)}.</p>
            <button class="secondary" onclick="closeQrisPayment()">Tutup</button>`);
          terminalShown = true;
          clearTimeout(pollTimeout);
          return;
        }
        setStatus(secondsLeft <= 0 ? 'QR kedaluwarsa. Menunggu verifikasi akhir dari provider; transaksi tetap PENDING.' : 'Menunggu konfirmasi pembayaran dari provider…', secondsLeft <= 0);
      } catch (e) {
        // Timeout / server hiccup is NOT a PAID/FAILED/CANCELLED event.
        if (stopped) return;
        setStatus('Koneksi QRIS terganggu. Transaksi tetap PENDING; akan diperiksa lagi.', true);
      } finally {
        checking = false;
        if (!stopped && !terminalShown && !cancelling) pollTimeout = setTimeout(checkPayment, 5000);
      }
    }

    render('<p class="muted">Membuat QR pembayaran…</p>');
    try { qr = await api('POST', `/pos/${transactionId}/qris/generate`, {}); }
    catch (e) {
      render(`<p class="error">Gagal menampilkan QR: ${escapeQris(e.message)}</p>
        <p class="muted">Transaksi tetap PENDING. Periksa Riwayat sebelum membuat transaksi baru.</p>
        <button class="secondary" onclick="closeQrisPayment()">Tutup & periksa Riwayat</button>`);
      return;
    }
    if (stopped) return;
    // Backend derives this from the stored provider expiry. Reopening must not reset the clock.
    secondsLeft = Math.max(0, Math.floor(Number(qr.expiresInSeconds) || 0));
    expiresAtMs = Date.now() + secondsLeft * 1000;
    const qrHtml = qr.qrUrl
      ? `<img src="${escapeQris(qr.qrUrl)}" alt="QRIS pembayaran" style="width:100%;max-width:260px;display:block;margin:auto;border-radius:10px">`
      : qr.qrContent ? '<div id="qrisRawContainer" style="width:260px;height:260px;margin:auto"></div>'
        : '<p class="error">QR tidak tersedia dari provider.</p>';
    render(`<div style="display:grid;gap:12px">
      <div style="text-align:center"><div class="muted">Merchant</div><strong>${escapeQris(qr.merchantName || 'MAHADIMSUM')}</strong></div>
      <div id="qrisQrVisual">${qrHtml}</div>
      <p id="qrisExpiredNote" class="muted" style="display:none;text-align:center;color:#b45309;margin:0">QR tidak dapat dipindai lagi karena sudah kedaluwarsa. Sistem sedang memverifikasi status akhir.</p>
      <div style="text-align:center;padding:10px;border:1px solid #ddd;border-radius:10px"><div class="muted">Nominal</div><strong style="font-size:25px">${rupiah(grandTotal)}</strong></div>
      <p id="qrisStatusLine" class="muted" style="text-align:center;margin:0" role="status">Menunggu pembayaran…</p>
      <p class="muted" style="text-align:center;font-size:12px;margin:0">Menutup QR tidak membatalkan transaksi PENDING. Pembayaran tetap dapat dikonfirmasi kemudian lewat Riwayat. Gunakan Batalkan Transaksi hanya jika memang ingin membatalkan.</p>
      <button id="qrisDismissButton" type="button" class="secondary" style="width:100%" onclick="dismissQrisPayment()">Tutup QR · Tetap PENDING</button>
      <button id="qrisCancelButton" type="button" class="secondary" style="width:100%;border-color:#c0392b;color:#b42318" onclick="cancelQrisPayment()">Batalkan Transaksi</button>
    </div>`);

    function drawQr() {
      const target = document.getElementById('qrisRawContainer');
      if (target && qr?.qrContent && window.QRCode && !target.children.length) {
        new QRCode(target, { text: qr.qrContent, width: 260, height: 260 });
      }
    }
    if (qr.qrContent && !qr.qrUrl) {
      if (window.QRCode) drawQr();
      else {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
        script.onload = drawQr;
        script.onerror = () => setStatus('Gagal memuat gambar QR. Periksa koneksi dan buka ulang transaksi.', true);
        document.head.appendChild(script);
      }
    }
    clockTimer = setInterval(() => {
      secondsLeft = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      if (!checking) {
        const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
        const ss = String(secondsLeft % 60).padStart(2, '0');
        setStatus(secondsLeft ? `Menunggu pembayaran… (${mm}:${ss})` : 'QR kedaluwarsa. Menunggu verifikasi akhir pembayaran.', secondsLeft === 0);
      }
      if (secondsLeft === 0) {
        const visual = document.getElementById('qrisQrVisual');
        const note = document.getElementById('qrisExpiredNote');
        if (visual) visual.style.display = 'none';
        if (note) note.style.display = 'block';
        clearInterval(clockTimer);
      }
    }, 1000);
    pollTimeout = setTimeout(checkPayment, 3000);
  });
}


/**
 * Keep locally stored PENDING invoices reconciling while Staff/Admin is visible,
 * even if a QR modal was dismissed. This is a bounded fallback for deployments
 * whose Vercel cron does not run every minute. No client-authorized PAID updates.
 */
function startQrisBackgroundVerifier() {
  if (window.qrisBackgroundVerifierStarted) return;
  window.qrisBackgroundVerifierStarted = true;
  let ids = [];
  let cursor = 0;
  let lastListRefresh = 0;
  let busy = false;

  async function checkOnePendingInvoice() {
    if (busy || document.hidden || window.qrisPaymentModalActive) return;
    busy = true;
    try {
      if (!lastListRefresh || Date.now() - lastListRefresh >= 30000 || ids.length === 0) {
        // Avoid re-fetching an empty list on every 10-second tick.
        lastListRefresh = Date.now();
        const overview = await api('GET', '/pos/qris/pending-active');
        ids = (overview.rows || []).map(r => Number(r.id))
          .filter(id => Number.isSafeInteger(id) && id > 0);
        cursor = ids.length ? cursor % ids.length : 0;
      }
      if (!ids.length || document.hidden || window.qrisPaymentModalActive) return;
      const id = ids[cursor++ % ids.length];
      const result = await api('GET', `/pos/${id}/qris/status?verify=1`);
      if (result.transaction?.payment_status === 'PAID') {
        ids = ids.filter(value => value !== id);
        // Notify existing pages so their displayed transaction list can refresh.
        document.dispatchEvent(new CustomEvent('mahadimsum:qris-paid', {
          detail: { transaction: result.transaction }
        }));
      } else if (result.transaction && result.transaction.payment_status !== 'PENDING') {
        ids = ids.filter(value => value !== id);
      }
    } catch (_) {
      // Network/provider errors never mean PAID or CANCELED. Retry next tick.
    } finally { busy = false; }
  }
  setInterval(() => { void checkOnePendingInvoice(); }, 10000);
  void checkOnePendingInvoice();
}

async function requireSession(allowedRoles) {
  try {
    const me = await api('GET', '/auth/me');
    if (allowedRoles && !allowedRoles.includes(me.role)) {
      window.location.href = ['ADMIN','SUPERADMIN'].includes(me.role) ? '/admin.html' : '/staff.html';
      return null;
    }
    return me;
  } catch (e) {
    if (e.status === 401) {
      window.location.href = '/index.html';
      return null;
    }
    // Server 5xx, timeout and offline are not a logout. Preserve cookies.
    const view = document.getElementById('view');
    if (view) view.innerHTML = `<div class="card"><h3>Koneksi sementara terganggu</h3>
      <p>Session tidak dihapus. Periksa jaringan lalu coba lagi.</p>
      <button onclick="location.reload()">Coba Lagi</button></div>`;
    return null;
  }
}
