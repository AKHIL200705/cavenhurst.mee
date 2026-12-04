-- ============================================================================
-- CAVENHURST: Security Hardening, Verified Reviews & Men's T-Shirts Only
-- Preserves all genuine customer accounts, orders, payments & archival history.
-- ============================================================================

-- 1. Track OTP & email diagnostic tables explicitly in migrations
CREATE TABLE IF NOT EXISTS public.email_verification_otps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  otp_hash text NOT NULL,
  purpose text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  attempts integer NOT NULL DEFAULT 0,
  resend_count integer NOT NULL DEFAULT 0,
  last_sent_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_delivery_diagnostics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_masked text NOT NULL,
  purpose text NOT NULL,
  otp_generated boolean NOT NULL DEFAULT true,
  backend_status text NOT NULL,
  emailjs_status text,
  emailjs_http_status integer,
  error_category text,
  diagnostic_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.email_verification_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_delivery_diagnostics ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'email_verification_otps'
      AND policyname = 'email_verification_otps_service_only'
  ) THEN
    CREATE POLICY email_verification_otps_service_only
      ON public.email_verification_otps
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'email_delivery_diagnostics'
      AND policyname = 'email_delivery_diagnostics_admin_select'
  ) THEN
    CREATE POLICY email_delivery_diagnostics_admin_select
      ON public.email_delivery_diagnostics
      FOR SELECT
      TO authenticated
      USING ((SELECT public.is_admin()));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_email_otps_lookup
  ON public.email_verification_otps (lower(email), purpose);

-- 2. Verified-purchase review linkage & one-review-per-order-product uniqueness
ALTER TABLE public.product_reviews
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_reviews_order_product_unique
  ON public.product_reviews (order_id, product_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_status_created
  ON public.product_reviews (product_id, status, created_at DESC);

-- 3. Unpublish legacy hoodies & prohibited items WITHOUT deleting archival DB rows or order FKs
UPDATE public.products
SET is_published = false,
    is_featured = false,
    updated_at = now()
WHERE (
  lower(coalesce(category_slug, '')) NOT IN (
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
  )
  OR slug IN ('classic-hoodie', 'urban-motion-hoodie', 'midnight-zip-hoodie')
  OR name ~* '\m(women|woman|womens|ladies|lady|girl|girls|kids|kid|child|children|unisex|hoodies?|sweatshirts?|trousers?|jeans|chinos?|jackets?|coats?|outerwear|sweaters?|cardigans?|joggers?|tracksuits?|polos?|kurtas?|shorts?|blazers?)\M'
)
AND (is_published IS DISTINCT FROM false OR is_featured IS DISTINCT FROM false);

-- Update legacy CAVENHUSRT spelling in stored product descriptions & dispatch hub name
UPDATE public.products
SET description = replace(replace(description, 'CAVENHUSRT', 'CAVENHURST'), 'cavenhusrt', 'CAVENHURST'),
    updated_at = now()
WHERE description ~* 'cavenhusrt';

UPDATE public.shipping_settings
SET pickup_address_name = 'CAVENHURST Dispatch Hub',
    updated_at = now()
WHERE pickup_address_name = 'CAVENHUSRT Dispatch Hub';

-- Ensure all approved Men's T-shirt categories exist cleanly
INSERT INTO public.product_categories (slug, name, description)
VALUES
  ('t-shirts', 'Men''s T-Shirts', 'All CAVENHURST men''s T-shirts in 200, 210, and 240 GSM cotton.'),
  ('regular-fit', 'Men''s Regular-Fit T-Shirts', 'Tailored everyday regular-fit men''s T-shirts.'),
  ('oversized', 'Men''s Oversized T-Shirts', 'Drop-shoulder boxy men''s oversized silhouettes.'),
  ('heavyweight', 'Men''s Heavyweight T-Shirts', 'Structured 240 GSM combed cotton men''s T-shirts.'),
  ('graphic', 'Men''s Printed T-Shirts', 'High-density screen and puff-printed men''s graphic tees.'),
  ('essentials', 'Men''s Basic T-Shirts', 'Clean everyday core cotton men''s essentials.'),
  ('minimal', 'Men''s Minimal T-Shirts', 'Minimal refined men''s tees built for repeat wear.'),
  ('fan-edition', 'Men''s Fan Edition Tees', 'Limited men''s matchday crest T-shirts.')
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description;

-- Enforce Men's T-Shirts Only at database constraint level for published products
ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_published_mens_tshirt_only_check;

ALTER TABLE public.products
  ADD CONSTRAINT products_published_mens_tshirt_only_check
  CHECK (
    (NOT COALESCE(is_published, true))
    OR (
      lower(coalesce(category_slug, 't-shirts')) IN (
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
      )
      AND name !~* '\m(women|woman|womens|ladies|lady|girl|girls|kids|kid|child|children|unisex|hoodies?|sweatshirts?|trousers?|jeans|chinos?|jackets?|coats?|outerwear|sweaters?|cardigans?|joggers?|tracksuits?|polos?|kurtas?|shorts?|blazers?)\M'
    )
  );

-- Prevent adding new prohibited product_categories while preserving archival FK row 'hoodies'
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
    RAISE EXCEPTION 'CAVENHURST strictly sells Men''s T-shirts Only. Category "%" is prohibited.', NEW.slug;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_categories_mens_tshirt_only ON public.product_categories;
CREATE TRIGGER trg_product_categories_mens_tshirt_only
  BEFORE INSERT OR UPDATE ON public.product_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_approved_mens_tshirt_category();

-- Deactivate non-T-shirt legacy promotional banners
UPDATE public.banners
SET is_active = false,
    updated_at = now()
WHERE is_active = true
  AND (
    coalesce(title, '') || ' ' || coalesce(subtitle, '') || ' ' || coalesce(link_url, '')
  ) ~* '\m(outerwear|cashmere|heritage|hoodies?|jackets?|women|womens|unisex|shirts?)\M';

-- 4. Update branding & consistent shipping config in site_settings & system_settings
UPDATE public.site_settings
SET value = jsonb_set(
      jsonb_set(
        jsonb_set(
          coalesce(value, '{}'::jsonb),
          '{brandName}',
          '"CAVENHURST"'::jsonb
        ),
        '{contactEmail}',
        '"support@cavenhusrt.in"'::jsonb
      ),
      '{tagline}',
      '"Men''s T-Shirts Crafted in India"'::jsonb
    ),
    updated_at = now()
WHERE key = 'general';

INSERT INTO public.site_settings (key, value, description, updated_at)
VALUES (
  'social',
  '{}'::jsonb,
  'Official CAVENHURST social media profile URLs',
  now()
)
ON CONFLICT (key) DO NOTHING;

UPDATE public.system_settings
SET value = jsonb_set(
      jsonb_set(
        jsonb_set(
          coalesce(value, '{}'::jsonb),
          '{brandName}',
          '"CAVENHURST"'::jsonb
        ),
        '{contactEmail}',
        '"support@cavenhusrt.in"'::jsonb
      ),
      '{tagline}',
      '"Men''s T-Shirts Crafted in India"'::jsonb
    ),
    updated_at = now()
WHERE key = 'general';

UPDATE public.system_settings
SET value = jsonb_build_object(
      'enabled', true,
      'link', '/shop',
      'text', 'Complimentary shipping across India on orders above ₹1,999 — Use CAVEN10 on orders ₹1,500+'
    ),
    updated_at = now()
WHERE key = 'announcement';

DELETE FROM public.system_settings WHERE key = 'shipping';

-- 5. Tighten RLS policies & prevent direct non-admin column spoofing
DROP POLICY IF EXISTS returns_insert_policy ON public.returns;
CREATE POLICY returns_insert_policy
  ON public.returns
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.is_admin())
    OR (
      lower(coalesce(status, 'requested')) IN ('requested', 'pending')
      AND refund_amount IS NULL
      AND admin_notes IS NULL
      AND awb_number IS NULL
      AND courier_partner IS NULL
      AND EXISTS (
        SELECT 1 FROM public.orders o
        WHERE o.id = returns.order_id
          AND (
            o.user_id = ((SELECT auth.uid())::text)
            OR o.customer_id = (SELECT auth.uid())
            OR EXISTS (
              SELECT 1 FROM public.customers c
              WHERE c.id = o.customer_id
                AND (
                  c.id = (SELECT auth.uid())
                  OR c.auth_provider_uid = ((SELECT auth.uid())::text)
                )
            )
          )
      )
    )
  );

DROP POLICY IF EXISTS return_items_insert_policy ON public.return_items;
CREATE POLICY return_items_insert_policy
  ON public.return_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.is_admin())
    OR (
      coalesce(quantity, 0) > 0
      AND EXISTS (
        SELECT 1 FROM public.returns r
        WHERE r.id = return_items.return_id
          AND lower(coalesce(r.status, 'requested')) IN ('requested', 'pending')
          AND (
            r.customer_auth_uid = ((SELECT auth.uid())::text)
            OR r.customer_id = (SELECT auth.uid())
            OR EXISTS (
              SELECT 1 FROM public.customers c
              WHERE c.id = r.customer_id
                AND (
                  c.id = (SELECT auth.uid())
                  OR c.auth_provider_uid = ((SELECT auth.uid())::text)
                )
            )
          )
          AND (
            return_items.order_item_id IS NULL
            OR EXISTS (
              SELECT 1 FROM public.order_items oi
              WHERE oi.id = return_items.order_item_id
                AND oi.order_id = r.order_id
            )
          )
      )
    )
  );

DROP POLICY IF EXISTS support_tickets_insert_policy ON public.support_tickets;
CREATE POLICY support_tickets_insert_policy
  ON public.support_tickets
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.is_admin())
    OR (
      lower(coalesce(status, 'open')) = 'open'
      AND lower(coalesce(priority, 'normal')) IN ('low', 'normal', 'medium')
      AND (
        customer_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1 FROM public.customers c
          WHERE c.id = support_tickets.customer_id
            AND (
              c.id = (SELECT auth.uid())
              OR c.auth_provider_uid = ((SELECT auth.uid())::text)
            )
        )
      )
    )
  );

DROP POLICY IF EXISTS support_messages_insert_policy ON public.support_messages;
CREATE POLICY support_messages_insert_policy
  ON public.support_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.is_admin())
    OR (
      lower(coalesce(sender_type, 'customer')) = 'customer'
      AND (sender_id IS NULL OR sender_id = (SELECT auth.uid()))
      AND EXISTS (
        SELECT 1 FROM public.support_tickets t
        WHERE t.id = support_messages.ticket_id
          AND (
            t.customer_id = (SELECT auth.uid())
            OR EXISTS (
              SELECT 1 FROM public.customers c
              WHERE c.id = t.customer_id
                AND (
                  c.id = (SELECT auth.uid())
                  OR c.auth_provider_uid = ((SELECT auth.uid())::text)
                )
            )
          )
      )
    )
  );

-- Column-integrity guards for direct authenticated PostgREST updates
CREATE OR REPLACE FUNCTION public.guard_customer_client_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT (SELECT public.is_admin()) THEN
    NEW.id := OLD.id;
    NEW.auth_provider_uid := OLD.auth_provider_uid;
    NEW.account_status := OLD.account_status;
    NEW.registration_date := OLD.registration_date;
    IF OLD.email IS NOT NULL AND btrim(OLD.email) <> '' THEN
      NEW.email := OLD.email;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_customers_client_update ON public.customers;
CREATE TRIGGER trg_guard_customers_client_update
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_customer_client_update();

CREATE OR REPLACE FUNCTION public.guard_profile_client_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT (SELECT public.is_admin()) THEN
    NEW.id := OLD.id;
    NEW.account_status := OLD.account_status;
    IF OLD.email IS NOT NULL AND btrim(OLD.email) <> '' THEN
      NEW.email := OLD.email;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profiles_client_update ON public.profiles;
CREATE TRIGGER trg_guard_profiles_client_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_client_update();

CREATE OR REPLACE FUNCTION public.guard_notification_client_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT (SELECT public.is_admin()) THEN
    NEW.id := OLD.id;
    NEW.customer_id := OLD.customer_id;
    NEW.customer_auth_uid := OLD.customer_auth_uid;
    NEW.title := OLD.title;
    NEW.message := OLD.message;
    NEW.type := OLD.type;
    NEW.link := OLD.link;
    NEW.order_id := OLD.order_id;
    NEW.event_key := OLD.event_key;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_notifications_client_update ON public.notifications;
CREATE TRIGGER trg_guard_notifications_client_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_notification_client_update();
