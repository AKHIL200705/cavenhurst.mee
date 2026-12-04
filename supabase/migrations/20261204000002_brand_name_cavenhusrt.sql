-- ============================================================================
-- CAVENHUSRT: Consistent Brand Identity & Discovery Configuration
-- Official Brand: CAVENHUSRT | Official Domain: https://cavenhusrt.in
-- Preserves all genuine customer accounts, orders, products, reviews & RLS.
-- ============================================================================

-- 1. Ensure site_settings & system_settings use official brand CAVENHUSRT
UPDATE public.site_settings
SET value = jsonb_set(
      jsonb_set(
        jsonb_set(
          coalesce(value, '{}'::jsonb),
          '{brandName}',
          '"CAVENHUSRT"'::jsonb
        ),
        '{contactEmail}',
        '"support@cavenhusrt.in"'::jsonb
      ),
      '{tagline}',
      '"Men''s T-Shirts Crafted in India"'::jsonb
    ),
    updated_at = now()
WHERE key = 'general';

UPDATE public.site_settings
SET description = 'Official CAVENHUSRT social media profile URLs',
    updated_at = now()
WHERE key = 'social';

UPDATE public.system_settings
SET value = jsonb_set(
      jsonb_set(
        jsonb_set(
          coalesce(value, '{}'::jsonb),
          '{brandName}',
          '"CAVENHUSRT"'::jsonb
        ),
        '{contactEmail}',
        '"support@cavenhusrt.in"'::jsonb
      ),
      '{tagline}',
      '"Men''s T-Shirts Crafted in India"'::jsonb
    ),
    updated_at = now()
WHERE key = 'general';

-- 2. Update shipping hub display name & default
UPDATE public.shipping_settings
SET pickup_address_name = 'CAVENHUSRT Dispatch Hub',
    updated_at = now()
WHERE pickup_address_name = 'CAVENHURST Dispatch Hub';

ALTER TABLE public.shipping_settings
  ALTER COLUMN pickup_address_name SET DEFAULT 'CAVENHUSRT Dispatch Hub';

-- 3. Update category and published men's T-shirt descriptions to CAVENHUSRT
UPDATE public.product_categories
SET description = 'All CAVENHUSRT men''s T-shirts in 200, 210, and 240 GSM cotton.'
WHERE slug = 't-shirts';

UPDATE public.products
SET description = replace(replace(description, 'CAVENHURST', 'CAVENHUSRT'), 'Cavenhurst', 'CAVENHUSRT'),
    updated_at = now()
WHERE description ~* 'cavenhurst';

UPDATE public.products
SET description = CASE slug
      WHEN 'signature-oversized-tee' THEN
        'CAVENHUSRT signature men''s heavyweight tee with a dropped shoulder and a boxy, relaxed silhouette.'
      WHEN 'relaxed-essential-tee' THEN
        'A soft, relaxed everyday CAVENHUSRT men''s tee designed to be worn on repeat.'
      WHEN 'mythic-graphic-tee' THEN
        'Classical sculpture artwork screen-printed on a CAVENHUSRT men''s heavyweight oversized base.'
      WHEN 'fan-edition-18-tee' THEN
        'CAVENHUSRT stadium-night men''s fan edition tee with a bold No.18 crest in heavyweight 240 GSM.'
      WHEN 'logo-classic-tee' THEN
        'Clean regular-fit men''s classic tee with the CAVENHUSRT wordmark.'
      WHEN 'racer-panel-tee' THEN
        'CAVENHUSRT sport-inspired men''s panelled tee with contrast piping along the sleeves.'
      WHEN 'flow-print-tee' THEN
        'Abstract flowing-fabric print on a CAVENHUSRT men''s heavyweight tee.'
      WHEN 'fan-edition-crest-tee' THEN
        'CAVENHUSRT men''s matchday crest tee for the stands and the streets.'
      WHEN 'sky-essential-tee' THEN
        'Everyday CAVENHUSRT men''s basic tee in a soft sky tone.'
      ELSE description
    END,
    updated_at = now()
WHERE is_published = true
  AND description !~* 'cavenhusrt'
  AND slug IN (
    'signature-oversized-tee',
    'relaxed-essential-tee',
    'mythic-graphic-tee',
    'fan-edition-18-tee',
    'logo-classic-tee',
    'racer-panel-tee',
    'flow-print-tee',
    'fan-edition-crest-tee',
    'sky-essential-tee'
  );

-- 4. Update category guard message to use CAVENHUSRT consistently
CREATE OR REPLACE FUNCTION public.enforce_approved_mens_tshirt_category()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  clean_slug text := lower(coalesce(trim(NEW.slug), ''));
  combined_text text := coalesce(NEW.slug, '') || ' ' || coalesce(NEW.name, '') || ' ' || coalesce(NEW.description, '');
BEGIN
  IF TG_OP = 'UPDATE' AND lower(coalesce(trim(OLD.slug), '')) = 'hoodies' AND clean_slug = 'hoodies' THEN
    RETURN NEW;
  END IF;

  IF clean_slug NOT IN (
    't-shirts',
    'mens-t-shirts',
    'regular-fit',
    'regular-fit-t-shirts',
    'oversized',
    'oversized-t-shirts',
    'heavyweight',
    'heavyweight-t-shirts',
    'graphic',
    'printed-t-shirts',
    'essentials',
    'basic-t-shirts',
    'minimal',
    'minimal-t-shirts',
    'fan-edition'
  ) OR combined_text ~* '\m(women|woman|womens|ladies|lady|girl|girls|kids|kid|child|children|unisex|hoodies?|sweatshirts?|trousers?|jeans|chinos?|jackets?|coats?|outerwear|sweaters?|cardigans?|joggers?|tracksuits?|polos?|kurtas?|shorts?|blazers?)\M' THEN
    RAISE EXCEPTION 'CAVENHUSRT strictly sells Men''s T-shirts Only. Category "%" is prohibited.', NEW.slug;
  END IF;

  RETURN NEW;
END;
$$;
