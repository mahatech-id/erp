// Ringkasan khusus tampilan Admin. Catatan audit asli di database tidak diubah.
// Jangan kirim payload JSON besar maupun kredensial ke browser.
const SECRET = /(?:password|passwd|pin|secret|token|api.?key|authorization|cookie|session|credential|database.?url|private.?key|hash|access.?key)/i;
const MAX_FIELDS = 12;
const FIELD_LABELS = {
  status: 'Status', payment_status: 'Status pembayaran', name: 'Nama', username: 'Nama akun',
  date: 'Tanggal', time: 'Jam', check_in: 'Jam masuk', check_out: 'Jam pulang',
  employeeId: 'Pegawai', employee_id: 'Pegawai', description: 'Keterangan',
  reason: 'Alasan', note: 'Catatan', category: 'Kategori', type: 'Jenis',
  amount: 'Nominal', paid_amount: 'Jumlah dibayar', grandTotal: 'Total transaksi',
  grand_total: 'Total transaksi', total: 'Total', trxNo: 'Nomor transaksi',
  trx_no: 'Nomor transaksi', lateMinutes: 'Menit terlambat', late_minutes: 'Menit terlambat',
  overtimeMinutes: 'Menit lembur', overtime_minutes: 'Menit lembur',
  base_salary: 'Gaji harian', meal_rate: 'Uang makan', transport_rate: 'Transport',
  overtime_rate: 'Tarif lembur', netPay: 'Gaji bersih', net_pay: 'Gaji bersih',
  active: 'Status akun', quantity: 'Jumlah', createdCount: 'Jumlah ditambahkan',
  updatedCount: 'Jumlah diperbarui', errorsCount: 'Jumlah gagal',
  skippedCount: 'Jumlah transaksi sudah ada', createdIds: 'Daftar ID transaksi baru',
  before: 'Sebelum', after: 'Sesudah', source: 'Sumber',
  shiftDate: 'Tanggal kerja', transferAmount: 'Jumlah transfer',
  transferConfirmed: 'Transfer dikonfirmasi',
};
const PRIORITY = ['status','payment_status','trxNo','trx_no','date','time','name','username',
  'description','reason','note','category','type','amount','grandTotal','grand_total',
  'netPay','net_pay','paid_amount','quantity','lateMinutes','overtimeMinutes'];
function safeParse(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (_) { return value; }
}
function safeText(s) { return String(s == null ? '' : s).replace(/[\r\n\t]+/g,' ').trim(); }
function prettyKey(key) {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  const spaced = safeText(key).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
function prettyValue(key, value) {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  if (Array.isArray(value)) return `${value.length} data`;
  if (typeof value === 'object') return `${Object.keys(value).length} informasi`;
  if (typeof value === 'number') {
    if (/amount|salary|price|total|pay|cost|revenue|profit|rate/i.test(key)) return 'Rp' + value.toLocaleString('id-ID');
    return value.toLocaleString('id-ID');
  }
  const status = { PAID:'Sudah dibayar', APPROVED:'Disetujui', PENDING:'Menunggu',
    CANCELED:'Dibatalkan', CANCELLED:'Dibatalkan', VOID:'Dibatalkan',
    ACTIVE:'Aktif', LATE:'Terlambat', PRESENT:'Hadir' };
  const string = safeText(value);
  return (status[string] || string).slice(0, 180) + (string.length > 180 ? '…' : '');
}
function buildDetailRows(entry) {
  const recordId = String(entry.record_id || '');
  if (SECRET.test(recordId)) return { rows: [], extraCount: 0, secret: true };
  const oldData = safeParse(entry.old_value), newData = safeParse(entry.new_value);
  if (oldData === null && newData === null) return { rows: [], extraCount: 0 };
  const isPlain = v => v && typeof v === 'object' && !Array.isArray(v);
  const before = isPlain(oldData) ? oldData : {};
  const after = isPlain(newData) ? newData : {};
  let rows = [];
  if (!isPlain(oldData) && !isPlain(newData)) {
    rows = [{label:'Keterangan', before: prettyValue('description', oldData), after:prettyValue('description', newData)}];
  } else {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter(k => !SECRET.test(k))
      .filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    keys.sort((a,b) => {
      const ia = PRIORITY.indexOf(a), ib = PRIORITY.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    });
    rows = keys.map(k => ({ label: prettyKey(k), before:prettyValue(k,before[k]), after:prettyValue(k,after[k]) }));
  }
  return { rows: rows.slice(0, MAX_FIELDS), extraCount: Math.max(0,rows.length-MAX_FIELDS), secret: false };
}
module.exports = { buildDetailRows, safeParse, prettyValue };
