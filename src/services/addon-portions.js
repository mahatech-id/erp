// Master Add On modes: PER_PCS = base formula for 6 dimsum pieces;
// FIXED = exactly the entered amount per addon qty, independent of menu size.
// Stock and HPP use the snapshot captured at checkout; Bulk never changes stock.
const BASE_PORTION_PCS = 6;
const MODES = Object.freeze({ PER_PCS: 'PER_PCS', FIXED: 'FIXED' });
function menuPiecesPerUnit(menu) {
  const name = String(menu?.name || '');
  if (/dimsum\s+satuan/i.test(name)) return 1;
  const explicit = name.match(/\b(\d+)\s*pcs?\b/i);
  if (explicit && Number(explicit[1]) > 0) return Number(explicit[1]);
  const configured = Number(menu?.pcs_per_unit);
  return Number.isFinite(configured) && configured > 0 ? configured : BASE_PORTION_PCS;
}
function scaledAddonQuantityPerUnit(addonFormula, menu, mode = MODES.PER_PCS) {
  const base = Number(addonFormula);
  if (!Number.isFinite(base) || base <= 0) throw new Error('Takaran formula Add On harus lebih besar dari 0.');
  if (!Object.values(MODES).includes(mode)) throw new Error('Mode takaran Add On tidak valid.');
  const quantity = mode === MODES.FIXED ? base : base * menuPiecesPerUnit(menu) / BASE_PORTION_PCS;
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Takaran Add On tidak valid.');
  return quantity;
}
// Gram-based addon policy: unit conversions are forbidden unless dimensions agree.
function assertStandardAddonUnit(addon) {
  const name = String(addon?.name || '').trim().toLowerCase();
  if (name !== 'nori' && name !== 'chili oil' && name !== 'saus pedas') return;
  const unit = String(addon?.unit || '').trim().toLowerCase();
  if (unit !== 'g' && unit !== 'kg') throw new Error(`Add On ${addon.name} harus memakai inventory gram (g) atau kilogram (kg), bukan ${addon.unit}. Konversi stok dan harga modal dahulu.`);
}
function assertStandardAddonFormula(addon) {
  assertStandardAddonUnit(addon);
  const name = String(addon?.name || '').trim().toLowerCase();
  if (!['nori','chili oil','saus pedas'].includes(name)) return;
  const mode = addon.scale_mode || MODES.PER_PCS;
  const unit = String(addon.unit).trim().toLowerCase();
  const expected = (name === 'nori' ? 6 : 15) * (unit === 'kg' ? .001 : 1);
  const expectedMode = name === 'nori' ? MODES.PER_PCS : MODES.FIXED;
  const actual = Number(addon.quantity_per_addon);
  if (mode !== expectedMode || !Number.isFinite(actual) || Math.abs(actual - expected) > 1e-8) {
    throw new Error(`Formula ${addon.name} wajib ${expected} ${unit} / Add On, mode ${expectedMode}. Jalankan migrasi Master Add On atau perbarui formulanya.`);
  }
}
module.exports = { BASE_PORTION_PCS, MODES, menuPiecesPerUnit, scaledAddonQuantityPerUnit, assertStandardAddonUnit, assertStandardAddonFormula };
