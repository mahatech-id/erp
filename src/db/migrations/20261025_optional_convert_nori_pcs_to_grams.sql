-- OPTIONAL: ONLY if current Nori INVENTORY is in pcs and you KNOW physical grams per stock unit.
-- STOP if a stock 'pcs' represents a sheet or packet whose mass is unknown.
-- Set v_grams_per_old_stock_piece to actual measured grams per old stock unit. Default 0 = abort.
-- Converts inventory, its recipe quantities, historical stock movement quantities,
-- and Add On snapshots for the SAME inventory ID, preserving physical mass.
-- Backup before use. Never use this on Nori inventory already in grams.
BEGIN;
DO $$
DECLARE
  v_grams_per_old_stock_piece NUMERIC := 0; -- TODO: specify ACTUAL grams per existing inventory pcs
  v_inv_id BIGINT;
  v_unit TEXT;
BEGIN
  IF v_grams_per_old_stock_piece <= 0 THEN RAISE EXCEPTION 'ISI berat nyata satu unit Nori stok lama dalam gram; tidak boleh mengasumsikan 1 pcs=1 gram!'; END IF;
  SELECT id,unit INTO v_inv_id,v_unit FROM public.inventory_items
   WHERE LOWER(BTRIM(name))='nori' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inventory Nori tidak ditemukan'; END IF;
  IF LOWER(BTRIM(v_unit)) <> 'pcs' THEN RAISE EXCEPTION 'Unit Nori saat ini %, hanya konversi dari pcs didukung',v_unit; END IF;
  UPDATE public.inventory_items SET
    current_stock=current_stock*v_grams_per_old_stock_piece,
    minimum_stock=minimum_stock*v_grams_per_old_stock_piece,
    target_stock=target_stock*v_grams_per_old_stock_piece,
    unit_price=unit_price/v_grams_per_old_stock_piece,
    unit='g' WHERE id=v_inv_id;
  UPDATE public.recipe_items SET quantity=quantity*v_grams_per_old_stock_piece,unit='g'
    WHERE inventory_item_id=v_inv_id;
  UPDATE public.stock_movements SET quantity=quantity*v_grams_per_old_stock_piece,
    before_stock=before_stock*v_grams_per_old_stock_piece,
    after_stock=after_stock*v_grams_per_old_stock_piece WHERE inventory_item_id=v_inv_id;
  UPDATE public.transaction_item_addons SET
    quantity_per_addon=quantity_per_addon*v_grams_per_old_stock_piece,unit='g'
    WHERE inventory_item_id=v_inv_id;
  UPDATE public.addons SET unit='g',quantity_per_addon=6,scale_mode='PER_PCS'
    WHERE inventory_item_id=v_inv_id AND LOWER(BTRIM(name))='nori';
END $$;
COMMIT;
