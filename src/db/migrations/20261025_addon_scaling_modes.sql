-- MAHADIMSUM: Existing catalog: safe, repeatable. NO historical movements changed.
-- Make a database backup; apply before deploying source. 1 qty Chili Oil or Saus Pedas = 15 gram.
-- Nori = 1 gram per dimsum piece, hence 6g for a 6-piece menu.
BEGIN;
ALTER TABLE public.addons ADD COLUMN IF NOT EXISTS scale_mode TEXT NOT NULL DEFAULT 'PER_PCS';
DO $$
DECLARE n RECORD; grams NUMERIC; mode TEXT; current_unit TEXT;
BEGIN
 FOR n IN SELECT a.id,a.name,ii.unit FROM public.addons a
     JOIN public.inventory_items ii ON ii.id=a.inventory_item_id
     WHERE LOWER(BTRIM(a.name)) IN ('chili oil','saus pedas','nori')
 LOOP
   current_unit:=LOWER(BTRIM(n.unit));
   IF current_unit NOT IN ('g','kg') THEN
     RAISE NOTICE '%: inventory unit % bukan gram; TIDAK diperbarui. Konversi unit & harga stok Nori melalui query konversi terpisah bila diperlukan.',n.name,n.unit;
     CONTINUE;
   END IF;
   grams:= CASE WHEN LOWER(BTRIM(n.name))='nori' THEN 6 ELSE 15 END;
   mode:= CASE WHEN LOWER(BTRIM(n.name))='nori' THEN 'PER_PCS' ELSE 'FIXED' END;
   UPDATE public.addons SET scale_mode=mode,
     quantity_per_addon=CASE WHEN current_unit='kg' THEN grams/1000 ELSE grams END,
     unit=n.unit WHERE id=n.id;
 END LOOP;
END $$;
COMMIT;
SELECT a.name,a.quantity_per_addon,a.unit,a.scale_mode,ii.unit AS inventory_unit
FROM public.addons a JOIN public.inventory_items ii ON ii.id=a.inventory_item_id
WHERE LOWER(BTRIM(a.name)) IN ('chili oil','saus pedas','nori') ORDER BY a.name;
