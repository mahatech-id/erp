/**
 * Transaction identifiers use the actual sale date, not the server/upload date.
 * Keep the sequence independent for each date and continue after existing rows.
 */
function normalizeTransactionDate(value, fallback) {
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  const date = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error('Tanggal transaksi harus menggunakan format YYYY-MM-DD (contoh: 2026-08-15).');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const actual = new Date(Date.UTC(year, month - 1, day));
  if (actual.getUTCFullYear() !== year || actual.getUTCMonth() + 1 !== month || actual.getUTCDate() !== day) {
    throw new Error(`Tanggal transaksi "${date}" tidak valid.`);
  }
  return date;
}

function nextTrxNo(db, transactionDate) {
  const dayKey = transactionDate.replace(/-/g, '');
  const prefix = `TRX-${dayKey}-`;
  // MAX, not COUNT: deleted/imported gaps must not cause duplicate numbers.
  const result = db.prepare(`SELECT COALESCE(MAX(CAST(SUBSTRING(trx_no FROM '[0-9]+$') AS BIGINT)), 0) AS last_seq
    FROM transactions WHERE trx_no LIKE ?`).get(`${prefix}%`);
  const seq = Number(result?.last_seq || 0) + 1;
  if (!Number.isSafeInteger(seq)) throw new Error('Nomor urut transaksi melewati batas aman.');
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

module.exports = { normalizeTransactionDate, nextTrxNo };
