-- ==============================================================================
-- CAVENHURST - MIGRATION 20261202000001: PRODUCT GSM & VARIANT WEIGHT CONFIGURATION
-- ==============================================================================
-- Adds GSM and individual garment weight (grams) configuration to products and
-- product_variants, adds packaging_weight_grams to shipping_settings, and records
-- actual vs volumetric vs chargeable weights separately on new shipments while
-- preserving existing customer orders and shipments untouched.
-- ==============================================================================

BEGIN;

-- 1. Products: explicit GSM column + backfill from fabric specification
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS gsm integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_products_gsm_range'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_gsm_range
      CHECK (gsm IS NULL OR (gsm >= 50 AND gsm <= 1000));
  END IF;
END $$;

UPDATE public.products
SET gsm = CASE
  WHEN fabric ~* '(\d{2,3})\s*GSM'
    THEN (regexp_match(fabric, '(\d{2,3})\s*GSM', 'i'))[1]::integer
  WHEN lower(coalesce(category_slug, '')) = 'hoodies' THEN 360
  WHEN lower(coalesce(fit, '')) = 'oversized' AND lower(coalesce(category_slug, '')) = 't-shirts' THEN 240
  ELSE 200
END
WHERE gsm IS NULL;

-- 2. Product Variants: store GSM and individual garment weight (grams) per variant
ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS gsm integer,
  ADD COLUMN IF NOT EXISTS weight_grams integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_product_variants_gsm_range'
      AND conrelid = 'public.product_variants'::regclass
  ) THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT chk_product_variants_gsm_range
      CHECK (gsm IS NULL OR (gsm >= 50 AND gsm <= 1000));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_product_variants_weight_grams_positive'
      AND conrelid = 'public.product_variants'::regclass
  ) THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT chk_product_variants_weight_grams_positive
      CHECK (weight_grams IS NULL OR (weight_grams > 0 AND weight_grams <= 10000));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_product_variants_product_size
  ON public.product_variants USING btree (product_id, size);

UPDATE public.product_variants v
SET gsm = p.gsm
FROM public.products p
WHERE v.product_id = p.id
  AND v.gsm IS NULL
  AND p.gsm IS NOT NULL;

UPDATE public.product_variants v
SET weight_grams = CASE COALESCE(v.gsm, p.gsm)
  WHEN 200 THEN CASE upper(btrim(v.size))
    WHEN 'S' THEN 220
    WHEN 'M' THEN 250
    WHEN 'L' THEN 280
    WHEN 'XL' THEN 310
    ELSE 250
  END
  WHEN 240 THEN CASE upper(btrim(v.size))
    WHEN 'S' THEN 280
    WHEN 'M' THEN 310
    WHEN 'L' THEN 340
    WHEN 'XL' THEN 370
    ELSE 310
  END
  WHEN 220 THEN CASE upper(btrim(v.size))
    WHEN 'S' THEN 250
    WHEN 'M' THEN 280
    WHEN 'L' THEN 310
    WHEN 'XL' THEN 340
    ELSE 280
  END
  WHEN 230 THEN CASE upper(btrim(v.size))
    WHEN 'S' THEN 265
    WHEN 'M' THEN 295
    WHEN 'L' THEN 325
    WHEN 'XL' THEN 355
    ELSE 295
  END
  WHEN 360 THEN CASE upper(btrim(v.size))
    WHEN 'S' THEN 520
    WHEN 'M' THEN 560
    WHEN 'L' THEN 610
    WHEN 'XL' THEN 660
    ELSE 560
  END
  WHEN 400 THEN CASE upper(btrim(v.size))
    WHEN 'S' THEN 580
    WHEN 'M' THEN 630
    WHEN 'L' THEN 680
    WHEN 'XL' THEN 730
    ELSE 630
  END
  ELSE CASE WHEN lower(coalesce(p.category_slug, '')) = 'hoodies' THEN 560 ELSE 250 END
END
FROM public.products p
WHERE v.product_id = p.id
  AND v.weight_grams IS NULL;

-- 3. Shipping Settings: separate actual packaging weight configuration (grams)
ALTER TABLE public.shipping_settings
  ADD COLUMN IF NOT EXISTS packaging_weight_grams integer NOT NULL DEFAULT 20;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_shipping_settings_packaging_weight'
      AND conrelid = 'public.shipping_settings'::regclass
  ) THEN
    ALTER TABLE public.shipping_settings
      ADD CONSTRAINT chk_shipping_settings_packaging_weight
      CHECK (packaging_weight_grams >= 0 AND packaging_weight_grams <= 5000);
  END IF;
END $$;

-- 4. Shipments: record packaging, volumetric & chargeable weights separately from actual weight
ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS packaging_weight_grams integer DEFAULT 20,
  ADD COLUMN IF NOT EXISTS volumetric_weight numeric(8,3),
  ADD COLUMN IF NOT EXISTS chargeable_weight numeric(8,3);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_shipments_volumetric_chargeable_weights'
      AND conrelid = 'public.shipments'::regclass
  ) THEN
    ALTER TABLE public.shipments
      ADD CONSTRAINT chk_shipments_volumetric_chargeable_weights
      CHECK (
        (packaging_weight_grams IS NULL OR packaging_weight_grams >= 0)
        AND (volumetric_weight IS NULL OR volumetric_weight > 0)
        AND (chargeable_weight IS NULL OR chargeable_weight > 0)
      );
  END IF;
END $$;

COMMIT;
