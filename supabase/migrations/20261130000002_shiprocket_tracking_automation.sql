-- ==============================================================================
-- CAVENHURST - MIGRATION 20261130000002: SHIPROCKET REAL-TIME TRACKING & AUTOMATION
-- ==============================================================================
-- Additive, non-destructive migration enhancing shipments, orders,
-- shipment_tracking_events, shipping_webhook_events, and notifications for full
-- Shiprocket tracking, backup cron sync, NDR/RTO handling, COD remittance, and
-- deduplicated customer notifications.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Shipments: detailed tracking fields, NDR/RTO metadata, & COD remittance
-- ------------------------------------------------------------------------------
ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS shipment_status_id integer,
  ADD COLUMN IF NOT EXISTS shiprocket_origin text,
  ADD COLUMN IF NOT EXISTS shiprocket_destination text,
  ADD COLUMN IF NOT EXISTS current_tracking_location text,
  ADD COLUMN IF NOT EXISTS pickup_date timestamp with time zone,
  ADD COLUMN IF NOT EXISTS delivered_date timestamp with time zone,
  ADD COLUMN IF NOT EXISTS actual_delivery_date timestamp with time zone,
  ADD COLUMN IF NOT EXISTS last_tracking_synced_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS ndr_status text,
  ADD COLUMN IF NOT EXISTS ndr_reason text,
  ADD COLUMN IF NOT EXISTS ndr_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cod_remittance_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS cod_remitted_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS cod_remittance_reference text;

-- Index active in-transit shipments for background cron synchronization
CREATE INDEX IF NOT EXISTS idx_shipments_active_sync
  ON public.shipments (last_tracking_synced_at ASC NULLS FIRST)
  WHERE status NOT IN ('delivered', 'cancelled', 'rto_delivered', 'failed');

-- ------------------------------------------------------------------------------
-- 2. Orders: sync metadata & COD remittance status
-- ------------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS last_tracking_synced_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS cod_remittance_status text DEFAULT 'pending';

-- ------------------------------------------------------------------------------
-- 3. Tracking events: courier scan code, timeline indexes & dedup safety
-- ------------------------------------------------------------------------------
ALTER TABLE public.shipment_tracking_events
  ADD COLUMN IF NOT EXISTS courier_scan_code text;

CREATE INDEX IF NOT EXISTS idx_tracking_events_shipment_time
  ON public.shipment_tracking_events (shipment_id, event_time DESC);

CREATE INDEX IF NOT EXISTS idx_tracking_events_order_time
  ON public.shipment_tracking_events (order_id, event_time DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipment_tracking_event_dedup
  ON public.shipment_tracking_events (awb_number, status, COALESCE(location, ''), event_time)
  WHERE awb_number IS NOT NULL AND event_time IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 4. Webhook events: shipment ID matching & explicit received timestamp
-- ------------------------------------------------------------------------------
ALTER TABLE public.shipping_webhook_events
  ADD COLUMN IF NOT EXISTS shipment_id text,
  ADD COLUMN IF NOT EXISTS received_at timestamp with time zone NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_shipping_webhook_events_shipment_id
  ON public.shipping_webhook_events (shipment_id)
  WHERE shipment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shipping_webhook_events_processed_created
  ON public.shipping_webhook_events (processed, created_at DESC);

-- ------------------------------------------------------------------------------
-- 5. Notifications: order linkage & idempotent per-event deduplication
-- ------------------------------------------------------------------------------
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS event_key text;

CREATE INDEX IF NOT EXISTS idx_notifications_order_id
  ON public.notifications (order_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_customer_uid_created
  ON public.notifications (customer_auth_uid, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_order_event_key
  ON public.notifications (order_id, event_key)
  WHERE order_id IS NOT NULL AND event_key IS NOT NULL;

COMMIT;
