// Shared interpretation of sold finished-good pieces. READ ONLY.
// Prefer the stored per-item variant snapshot; fallback to the menu category
// and pcs_per_unit (same convention used by the sales summary).
const MATERIALS = ['dimsum', 'ekado', 'lumpia'];
const countedCategories = new Set(MATERIALS);

function itemMaterialCounts(item) {
  const counts = { dimsum: 0, ekado: 0, lumpia: 0 };
  const notes = String(item.notes || '');
  const units = Number(item.quantity || 0);
  const marker = notes.match(/\[\[VARIANTS:([^\]]+)\]\]/);
  if (marker) {
    try {
      const variants = JSON.parse(decodeURIComponent(marker[1]));
      if (Array.isArray(variants) && variants.length) {
        const factor = notes.includes('[[SINGLE_UNIT]]') ? 1 : units;
        let valid = true;
        for (const variant of variants) {
          const category = String(variant.name || variant.category || '').trim().toLowerCase();
          const amount = Number(variant.quantity);
          if (!countedCategories.has(category) || !Number.isSafeInteger(amount) || amount < 0) { valid = false; break; }
          counts[category] += amount * factor;
        }
        if (valid && Number.isSafeInteger(factor) && factor >= 0) return { counts, resolved: true, source: 'variant_snapshot' };
      }
    } catch (_) { /* malformed variant snapshot is not reliable */ }
    return { counts: { dimsum: 0, ekado: 0, lumpia: 0 }, resolved: false, source: 'invalid_variant_snapshot' };
  }
  let category = String(item.category || '').trim().toLowerCase();
  // A direct name fallback is safe only for an explicitly named Dimsum menu.
  if (!countedCategories.has(category) && /^dimsum\s+(?:satuan|\d+\s*pcs?)\b/i.test(String(item.name || ''))) category = 'dimsum';
  if (countedCategories.has(category)) {
    const perUnit = Number(item.pcs_per_unit || 0);
    // Explicit menu label takes precedence over an outdated pcs_per_unit.
    const name = String(item.name || '');
    const label = name.match(/\b(\d+)\s*pcs?\b/i);
    const pieces = /dimsum\s+satuan/i.test(name) ? 1 : label ? Number(label[1]) : perUnit;
    if (Number.isSafeInteger(units) && units > 0 && Number.isSafeInteger(pieces) && pieces > 0) {
      counts[category] = units * pieces;
      return { counts, resolved: true, source: 'menu_category_fallback' };
    }
  }
  return { counts, resolved: false, source: 'unknown_variant' };
}

module.exports = { MATERIALS, countedCategories, itemMaterialCounts };
