-- ==============================================================================
-- CAVENHURST - MIGRATION 20261130000003: MY ORDERS RLS & INDEX HARDENING
-- ==============================================================================
-- Preserves all existing production orders and customers.
-- 1. Hardens shipment_tracking_events_select_policy to allow owner reads whether
--    linked via order_id OR via shipment_id -> shipments.order_id.
-- 2. Adds missing composite index idx_orders_customer_created_at and
--    idx_payments_order_id for fast newest-first My Orders & detail queries.
-- ==============================================================================

BEGIN;

DROP POLICY IF EXISTS "shipment_tracking_events_select_policy" ON public.shipment_tracking_events;
CREATE POLICY "shipment_tracking_events_select_policy" ON public.shipment_tracking_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = shipment_tracking_events.order_id
        AND (
          o.user_id = (SELECT auth.uid())::text
          OR o.customer_id = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1
            FROM public.customers c
            WHERE c.id = o.customer_id
              AND (
                c.id = (SELECT auth.uid())
                OR c.auth_provider_uid = (SELECT auth.uid())::text
              )
          )
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.shipments s
      JOIN public.orders o ON o.id = s.order_id
      WHERE s.id = shipment_tracking_events.shipment_id
        AND (
          o.user_id = (SELECT auth.uid())::text
          OR o.customer_id = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1
            FROM public.customers c
            WHERE c.id = o.customer_id
              AND (
                c.id = (SELECT auth.uid())
                OR c.auth_provider_uid = (SELECT auth.uid())::text
              )
          )
        )
    )
    OR (SELECT public.is_admin())
  );

CREATE INDEX IF NOT EXISTS idx_orders_customer_created_at
  ON public.orders (customer_id, created_at DESC)
  WHERE customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_order_id
  ON public.payments (order_id);

COMMIT;
