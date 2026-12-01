-- Non-destructively restrict active storefront catalog sizes to S, M, L, XL
-- Preserves existing variant rows and historical order_items references.

UPDATE public.product_variants
SET
  is_available = false,
  stock_quantity = 0,
  updated_at = now()
WHERE size NOT IN ('S', 'M', 'L', 'XL');

UPDATE public.inventory i
SET
  stock_quantity = 0,
  updated_at = now()
FROM public.product_variants v
WHERE i.variant_id = v.id
  AND v.size NOT IN ('S', 'M', 'L', 'XL');

UPDATE public.products
SET
  stock = (COALESCE(stock, '{}'::jsonb) - 'XS' - 'XXL'),
  updated_at = now()
WHERE stock ? 'XS' OR stock ? 'XXL';
