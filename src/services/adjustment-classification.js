// Per-transaction classification of the DIFFERENCE between gross menu + addon price
// and the actual PAID grand_total. No transaction amounts or inventory are changed.
const CATEGORIES = Object.freeze({ PROMO: 'Diskon Promo', MERCHANT: 'Penyesuaian Merchant', OTHER: 'Penyesuaian Lainnya' });

function inferCategory({ explicit, notes = '' } = {}) {
  if (explicit && CATEGORIES[explicit]) return explicit;
  // Only EXPLICIT markers, never the payment method or the sign, may infer a purpose.
  if (/\[\[ADJUSTMENT:PROMO\]\]/i.test(notes)) return 'PROMO';
  if (/(?:^|\s|\|)Merchant\s*:/i.test(notes) || /\[\[ADJUSTMENT:MERCHANT\]\]/i.test(notes)) return 'MERCHANT';
  return 'OTHER';
}

function signedAdjustment(net, gross) {
  return Math.round((Number(net || 0) - Number(gross || 0)) * 100) / 100;
}

function getAdjustmentReportRows(db, from, to, filters = {}) {
  const { sql, params } = require('./reporting').paidScope(from, to, filters);
  const rows = db.prepare(`WITH gross_items AS (
      SELECT ti.transaction_id, SUM(ti.quantity*ti.price)::numeric AS menu_gross,
        STRING_AGG(m.name || ' x' || ti.quantity::text, ', ' ORDER BY ti.id) AS menu_summary,
        STRING_AGG(COALESCE(ti.notes,''), ' | ') AS notes
      FROM transaction_items ti JOIN menu m ON m.id=ti.menu_id GROUP BY ti.transaction_id
    ), gross_addons AS (
      SELECT ti.transaction_id, SUM(a.quantity*a.unit_price)::numeric AS addon_gross
      FROM transaction_item_addons a JOIN transaction_items ti ON ti.id=a.transaction_item_id
      GROUP BY ti.transaction_id
    )
    SELECT t.id,t.trx_no,t.date,t.type,t.payment_method,
      COALESCE(g.menu_summary,'-') AS menu_summary, COALESCE(g.notes,'') AS notes,
      COALESCE(g.menu_gross,0)::numeric AS menu_gross,
      COALESCE(ad.addon_gross,0)::numeric AS addon_gross,
      t.grand_total::numeric AS actual_revenue,
      ac.category AS explicit_category, COALESCE(ac.reason,'') AS reason,
      COALESCE(ac.category,
        CASE WHEN COALESCE(g.notes,'') ~* '\\[\\[ADJUSTMENT:PROMO\\]\\]' THEN 'PROMO'
             WHEN COALESCE(g.notes,'') ~* 'Merchant[[:space:]]*:' OR COALESCE(g.notes,'') ~* '\\[\\[ADJUSTMENT:MERCHANT\\]\\]' THEN 'MERCHANT'
             ELSE 'OTHER' END) AS category
    FROM transactions t LEFT JOIN gross_items g ON g.transaction_id=t.id
      LEFT JOIN gross_addons ad ON ad.transaction_id=t.id
      LEFT JOIN transaction_adjustment_classifications ac ON ac.transaction_id=t.id
    WHERE ${sql} ORDER BY t.date, t.trx_no`).all(...params);
  return rows.map(r => ({
    ...r, id: Number(r.id), menu_gross: Number(r.menu_gross || 0),
    addon_gross: Number(r.addon_gross || 0), actual_revenue: Number(r.actual_revenue || 0),
    adjustment: signedAdjustment(r.actual_revenue, Number(r.menu_gross || 0) + Number(r.addon_gross || 0)),
  })).filter(r => Math.abs(r.adjustment) > 0.009);
}

function summarizeAdjustments(rows) {
  const summary = { PROMO: 0, MERCHANT: 0, OTHER: 0, total: 0, unreviewed: 0 };
  for (const row of rows) {
    const category = CATEGORIES[row.category] ? row.category : 'OTHER';
    summary[category] += Number(row.adjustment || 0);
    summary.total += Number(row.adjustment || 0);
    if (!row.explicit_category && category === 'OTHER') summary.unreviewed += 1;
  }
  for (const key of ['PROMO','MERCHANT','OTHER','total']) summary[key] = Math.round(summary[key]*100)/100;
  return summary;
}
module.exports = { CATEGORIES, inferCategory, signedAdjustment, getAdjustmentReportRows, summarizeAdjustments };
