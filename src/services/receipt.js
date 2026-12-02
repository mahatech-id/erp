'use strict';
const { db,getSetting }=require('../db');
const { receiptDefaults }=require('./branches');
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>'Rp'+Number(n||0).toLocaleString('id-ID');
function receiptHtml(id,branch){
 const trx=db.prepare('SELECT t.*,u.username AS cashier FROM transactions t LEFT JOIN users u ON u.id=t.cashier_id WHERE t.id=?').get(id);if(!trx)return null;
 const items=db.prepare('SELECT ti.*,m.name AS menu_name FROM transaction_items ti JOIN menu m ON m.id=ti.menu_id WHERE transaction_id=?').all(id);
 const cfg=Object.fromEntries(Object.entries(receiptDefaults).map(([k,v])=>[k,getSetting(k)??v]));const w=cfg.RECEIPT_PAPER_WIDTH==='58'?58:80;const font=Math.max(8,Math.min(20,Number(cfg.RECEIPT_FONT_SIZE)||12));
 return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt ${escape(trx.trx_no)}</title><style>body{font-family:system-ui,sans-serif;font-size:${font}px;max-width:${w}mm;margin:12px auto;padding:8px;overflow-wrap:anywhere}h2,p{text-align:center}table{width:100%;border-collapse:collapse}td{padding:3px 0}td:last-child{text-align:right}hr{border:0;border-top:1px dashed #777}@media print{button{display:none}}</style>${cfg.RECEIPT_SHOW_LOGO==='1'?'<img src="/logo-mahadimsum.PNG" alt="MAHADIMSUM" style="display:block;width:55px;margin:auto">':''}<h2>${escape(branch.name)}</h2><p>${escape(branch.address)}</p><hr>${escape(trx.trx_no)}<br>${escape(trx.date)} ${escape(trx.time)}<br>Kasir: ${escape(trx.cashier)}<hr><table>${items.map(i=>`<tr><td>${escape(i.menu_name)} × ${escape(i.quantity)}</td><td>${money(i.price*i.quantity)}</td></tr>${db.prepare('SELECT * FROM transaction_item_addons WHERE transaction_item_id=?').all(i.id).map(a=>`<tr><td>+ ${escape(a.addon_name)} × ${escape(a.quantity)}</td><td>${money(a.unit_price*a.quantity)}</td></tr>`).join('')}`).join('')}</table><hr><b>Total: ${money(trx.grand_total)}</b><br>Metode: ${escape(trx.payment_method)}<br>Status: ${escape(trx.payment_status)}<hr><p style="white-space:pre-wrap">${escape(cfg.RECEIPT_FOOTER)}</p><button onclick="window.print()">Cetak / Simpan PDF</button></html>`;
}
module.exports={receiptHtml};
