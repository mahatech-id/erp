const {nonCashSql}=require('./allowance-offsets');
// Safe, parameterized filters for Admin > Utilities. An empty filter means ALL.
function buildUtilitiesQuery(filters = {}) {
  const { from = '', to = '', category = '', type = '', employeeId = '' } = filters;
  const sql = [`SELECT u.*, e.name AS employee_name, ${nonCashSql('u')} AS allowance_offset FROM utilities u
    LEFT JOIN employees e ON e.id = u.employee_id WHERE 1=1`];
  const params = [];
  for (const [field, val] of [['from', from], ['to', to]]) {
    if (val && !/^\d{4}-\d{2}-\d{2}$/.test(String(val))) throw new Error(`Tanggal ${field} tidak valid.`);
  }
  if (from && to && from > to) throw new Error('Tanggal awal tidak boleh setelah tanggal akhir.');
  if (from) { sql.push('AND u.date >= ?'); params.push(from); }
  if (to) { sql.push('AND u.date <= ?'); params.push(to); }
  if (category === '__UNCATEGORIZED__') sql.push("AND (u.category IS NULL OR TRIM(u.category) = '')");
  else if (category) { sql.push('AND u.category = ?'); params.push(category); }
  if (type) {
    if (!['DEBIT','KREDIT'].includes(type)) throw new Error('Tipe utilities tidak valid.');
    sql.push('AND u.type = ?'); params.push(type);
  }
  if (employeeId) {
    if (employeeId === 'none') sql.push('AND u.employee_id IS NULL');
    else {
      if (!/^\d+$/.test(String(employeeId)) || Number(employeeId) <= 0) throw new Error('Karyawan tidak valid.');
      sql.push('AND u.employee_id = ?'); params.push(employeeId);
    }
  }
  sql.push('ORDER BY u.date DESC, u.id DESC');
  return { sql: sql.join(' '), params };
}
function sumUtilities(items) {
  return items.reduce((total,u) => {
    const amount = Number(u.amount) || 0;
    if (u.type === 'DEBIT') total.debit += amount;
    if (u.type === 'KREDIT' && !u.allowance_offset) total.kredit += amount;
    total.net = total.debit - total.kredit;
    return total;
  }, { debit:0, kredit:0, net:0 });
}
module.exports = { buildUtilitiesQuery, sumUtilities };
