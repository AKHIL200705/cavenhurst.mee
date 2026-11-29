-- ==============================================================================
-- CAVENHUSRT - MIGRATION 20261129000001: ENABLE SUPABASE REALTIME FOR ALL DOMAIN TABLES
-- ==============================================================================
-- Ensures all canonical storefront, customer, inventory, order, logistics, and
-- admin tables are added to the `supabase_realtime` publication idempotently.
-- Security note: `email_verification_otps` remains excluded (service_role only),
-- and every enabled table remains strictly gated by Row-Level Security policies.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'admin_audit_logs',
    'admin_roles',
    'admin_users',
    'admin_whitelist',
    'audit_logs',
    'banners',
    'cart_items',
    'carts',
    'contact_messages',
    'coupon_redemptions',
    'coupons',
    'customer_addresses',
    'customer_auth_providers',
    'customer_carts',
    'customer_profiles',
    'customer_welcome',
    'customers',
    'email_delivery_diagnostics',
    'inventory',
    'inventory_items',
    'inventory_movements',
    'inventory_reservations',
    'inventory_transactions',
    'newsletter_subscribers',
    'notifications',
    'order_addresses',
    'order_items',
    'order_notes',
    'order_status_history',
    'orders',
    'payment_refunds',
    'payment_webhook_events',
    'payment_webhooks',
    'payments',
    'product_categories',
    'product_images',
    'product_reviews',
    'product_tag_assignments',
    'product_tags',
    'product_variants',
    'products',
    'profiles',
    'promotional_sections',
    'refunds',
    'return_items',
    'returns',
    'shipment_tracking_events',
    'shipments',
    'shipping_addresses',
    'shipping_rates',
    'shipping_settings',
    'shipping_tracking',
    'shipping_webhook_events',
    'shipping_zones',
    'site_settings',
    'support_messages',
    'support_tickets',
    'system_settings',
    'user_roles',
    'wishlist_items',
    'wishlists'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = v_table
        AND c.relkind = 'r'
    ) AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables pt
      WHERE pt.pubname = 'supabase_realtime'
        AND pt.schemaname = 'public'
        AND pt.tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END $$;

COMMIT;
