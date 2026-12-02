'use strict';
// A linked allowance credit pays employee debt using earned allowance, not cash.
const DEBT_KINDS = ['KASBON','MINES','LAINNYA'];
function utilityKind(row) {
  if (!row || row.payroll_id != null) return 'NON_PAYROLL';
  if (row.payroll_kind && row.payroll_kind !== 'AUTO') return row.payroll_kind;
  const label = `${row.category || ''} ${row.description || ''}`.toLowerCase();
  if (/\bpayroll\b|pembayaran gaji|transfer gaji/.test(label)) return 'NON_PAYROLL';
  if (/kasbon|pinjam|cicilan|advance/.test(label)) return 'KASBON';
  if (/mines|selisih penjualan|kekurangan penjualan/.test(label)) return 'MINES';
  if (/uang makan|uang transport|um\s*(&|dan|\+|\/|-)\s*transport|tunjangan makan|tunjangan transport/.test(label)) return 'TUNJANGAN';
  return 'LAINNYA';
}
function allowanceIntent(row) {
  return row?.payroll_kind==='TUNJANGAN' || (row?.payroll_kind!=='NON_PAYROLL' && /^tunjangan(?:\s|$)/i.test(String(row?.category||'').trim()));
}
// Ambiguous historical categories are not automatically treated as employee debt:
// an AUTO row labelled Tunjangan may be a mislabeled refund/purchase. Explicit
// payroll kinds take precedence; an unknown AUTO expense is not evidence of debt.
function offsetDebtKind(row) {
  const k=utilityKind(row);
  if(!DEBT_KINDS.includes(k))return null;
  if(row.payroll_kind===k)return k;
  if(/^tunjangan(?:\s|$)/i.test(String(row.category||'').trim()))return null;
  return ['KASBON','MINES'].includes(k)?k:null;
}
function isAllowanceOffset(credit, source) {
  return !!(credit && source && credit.type==='KREDIT' && credit.payroll_id==null && allowanceIntent(credit) &&
    source.type==='DEBIT' && source.payroll_id==null && offsetDebtKind(source)!=null &&
    String(credit.related_utility_id)===String(source.id) && String(credit.employee_id)===String(source.employee_id) &&
    credit.employee_id!=null && source.date<=credit.date);
}
// SQL mirrors utilityKind and allowanceIntent for cash reporting. No schema changes.
function sqlKind(a) {
  const label=`LOWER(COALESCE(${a}.category,'') || ' ' || COALESCE(${a}.description,''))`;
  return `(CASE WHEN ${a}.payroll_id IS NOT NULL THEN 'NON_PAYROLL'
    WHEN COALESCE(${a}.payroll_kind,'AUTO') <> 'AUTO' THEN ${a}.payroll_kind
    WHEN ${label} ~ '(^|[^a-z0-9_])payroll([^a-z0-9_]|$)|pembayaran gaji|transfer gaji' THEN 'NON_PAYROLL'
    WHEN ${label} ~ 'kasbon|pinjam|cicilan|advance' THEN 'KASBON'
    WHEN ${label} ~ 'mines|selisih penjualan|kekurangan penjualan' THEN 'MINES'
    WHEN ${label} ~ 'uang makan|uang transport|um[[:space:]]*(&|dan|[+]|/|-)[[:space:]]*transport|tunjangan makan|tunjangan transport' THEN 'TUNJANGAN'
    ELSE 'LAINNYA' END)`;
}
function nonCashSql(a='utilities') {
  return `(${a}.type='KREDIT' AND ${a}.payroll_id IS NULL AND ${a}.employee_id IS NOT NULL
    AND (COALESCE(${a}.payroll_kind,'AUTO')='TUNJANGAN' OR (COALESCE(${a}.payroll_kind,'AUTO') <> 'NON_PAYROLL' AND LOWER(TRIM(COALESCE(${a}.category,''))) ~ '^tunjangan([[:space:]]|$)'))
    AND EXISTS (SELECT 1 FROM utilities allowance_source WHERE allowance_source.id=${a}.related_utility_id
      AND allowance_source.type='DEBIT' AND allowance_source.payroll_id IS NULL
      AND allowance_source.employee_id=${a}.employee_id AND allowance_source.date<=${a}.date
      AND (${sqlKind('allowance_source')} IN ('KASBON','MINES','LAINNYA'))
      AND (allowance_source.payroll_kind IN ('KASBON','MINES','LAINNYA') OR (${sqlKind('allowance_source')} IN ('KASBON','MINES') AND LOWER(TRIM(COALESCE(allowance_source.category,''))) !~ '^tunjangan([[:space:]]|$)'))))`;
}
function cashNetSql(a='utilities') {return `CASE WHEN ${nonCashSql(a)} THEN 0 WHEN ${a}.type='DEBIT' THEN ${a}.amount ELSE -${a}.amount END`;}
module.exports={DEBT_KINDS,utilityKind,allowanceIntent,offsetDebtKind,isAllowanceOffset,sqlKind,nonCashSql,cashNetSql};
