-- ==============================================================================
-- CAVENHURST - MIGRATION 20261130000001: SHIPROCKET MIGRATION (ADDITIVE & SAFE)
-- ==============================================================================
-- Replaces ShipMaxx360 logistics provider metadata with full Shiprocket support
-- across orders, shipments, shipping_settings, and shipping_webhook_events while
-- preserving all historical shipment and customer order records.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Shipments table: add Shiprocket fields, dimensions, charges & pickup state
-- ------------------------------------------------------------------------------
ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS shiprocket_order_id text,
  ADD COLUMN IF NOT EXISTS shiprocket_shipment_id text,
  ADD COLUMN IF NOT EXISTS awb_code text,
  ADD COLUMN IF NOT EXISTS courier_name text,
  ADD COLUMN IF NOT EXISTS courier_company_id integer,
  ADD COLUMN IF NOT EXISTS tracking_url text,
  ADD COLUMN IF NOT EXISTS shipment_status text NOT NULL DEFAULT 'created',
  ADD COLUMN IF NOT EXISTS shipping_charge numeric(10,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS package_weight numeric(8,3) DEFAULT 0.500,
  ADD COLUMN IF NOT EXISTS package_length_cm numeric(8,2) DEFAULT 30,
  ADD COLUMN IF NOT EXISTS package_breadth_cm numeric(8,2) DEFAULT 25,
  ADD COLUMN IF NOT EXISTS package_height_cm numeric(8,2) DEFAULT 4,
  ADD COLUMN IF NOT EXISTS pickup_location text,
  ADD COLUMN IF NOT EXISTS pickup_status text DEFAULT 'unscheduled',
  ADD COLUMN IF NOT EXISTS pickup_scheduled_date timestamp with time zone,
  ADD COLUMN IF NOT EXISTS pickup_token_number text,
  ADD COLUMN IF NOT EXISTS label_url text,
  ADD COLUMN IF NOT EXISTS manifest_url text,
  ADD COLUMN IF NOT EXISTS estimated_delivery text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamp with time zone;

ALTER TABLE public.shipments
  ALTER COLUMN provider SET DEFAULT 'shiprocket';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_shipments_non_negative_charge_weight'
      AND conrelid = 'public.shipments'::regclass
  ) THEN
    ALTER TABLE public.shipments
      ADD CONSTRAINT chk_shipments_non_negative_charge_weight
      CHECK (
        COALESCE(shipping_charge, 0) >= 0
        AND COALESCE(package_weight, 0.5) > 0
      );
  END IF;
END $$;

-- Non-destructive column sync on existing shipment records
UPDATE public.shipments s
SET
  customer_id = COALESCE(s.customer_id, o.customer_id),
  awb_code = COALESCE(s.awb_code, s.awb_number),
  courier_name = COALESCE(s.courier_name, s.courier_partner),
  shipment_status = COALESCE(NULLIF(btrim(s.status), ''), s.shipment_status, 'created'),
  label_url = COALESCE(s.label_url, s.shipping_label_url),
  package_weight = COALESCE(
    s.package_weight,
    ROUND((GREATEST(COALESCE(s.package_weight_grams, 500), 1)::numeric / 1000.0), 3)
  )
FROM public.orders o
WHERE s.order_id = o.id
  AND (
    s.awb_code IS NULL
    OR s.courier_name IS NULL
    OR s.label_url IS NULL
    OR s.customer_id IS NULL
    OR (s.status IS NOT NULL AND s.shipment_status IS DISTINCT FROM s.status)
  );

-- ------------------------------------------------------------------------------
-- 2. Orders table: add Shiprocket columns & support ready_to_ship order status
-- ------------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shiprocket_order_id text,
  ADD COLUMN IF NOT EXISTS shiprocket_shipment_id text,
  ADD COLUMN IF NOT EXISTS awb_code text,
  ADD COLUMN IF NOT EXISTS courier_name text,
  ADD COLUMN IF NOT EXISTS shipping_charge numeric(10,2),
  ADD COLUMN IF NOT EXISTS package_weight numeric(8,3),
  ADD COLUMN IF NOT EXISTS pickup_status text,
  ADD COLUMN IF NOT EXISTS label_url text,
  ADD COLUMN IF NOT EXISTS manifest_url text;

UPDATE public.orders
SET
  awb_code = COALESCE(awb_code, awb_number),
  courier_name = COALESCE(courier_name, courier_partner),
  shipping_charge = COALESCE(shipping_charge, COALESCE(shipping_fee, 0)::numeric(10,2))
WHERE awb_code IS NULL
   OR courier_name IS NULL
   OR shipping_charge IS NULL;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_status_valid;
ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_status_valid
  CHECK (
    status = ANY (
      ARRAY[
        'pending'::text,
        'pending_payment'::text,
        'confirmed'::text,
        'processing'::text,
        'packed'::text,
        'ready_to_ship'::text,
        'shipped'::text,
        'in_transit'::text,
        'out_for_delivery'::text,
        'delivered'::text,
        'cancelled'::text,
        'refunded'::text,
        'rto'::text,
        'returned'::text,
        'return_requested'::text,
        'failed'::text
      ]
    )
  );

-- ------------------------------------------------------------------------------
-- 3. Shipping settings & webhook events: Shiprocket defaults + dimensions
-- ------------------------------------------------------------------------------
ALTER TABLE public.shipping_settings
  ADD COLUMN IF NOT EXISTS shiprocket_pickup_location text,
  ADD COLUMN IF NOT EXISTS default_length_cm numeric(8,2) NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS default_breadth_cm numeric(8,2) NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS default_height_cm numeric(8,2) NOT NULL DEFAULT 4;

ALTER TABLE public.shipping_webhook_events
  ALTER COLUMN provider SET DEFAULT 'shiprocket';

-- ------------------------------------------------------------------------------
-- 4. Indexes & DB-level idempotency constraints
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_shipments_customer_id
  ON public.shipments USING btree (customer_id);

CREATE INDEX IF NOT EXISTS idx_shipments_shipment_status
  ON public.shipments USING btree (shipment_status);

CREATE INDEX IF NOT EXISTS idx_orders_shiprocket_order_id
  ON public.orders USING btree (shiprocket_order_id)
  WHERE shiprocket_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_shiprocket_shipment_id
  ON public.orders USING btree (shiprocket_shipment_id)
  WHERE shiprocket_shipment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_awb_code
  ON public.orders USING btree (awb_code)
  WHERE awb_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipments_order_active
  ON public.shipments (order_id)
  WHERE status NOT IN ('cancelled', 'rto', 'rto_delivered', 'failed');

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipments_shiprocket_order_id
  ON public.shipments (shiprocket_order_id)
  WHERE shiprocket_order_id IS NOT NULL AND btrim(shiprocket_order_id) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipments_shiprocket_shipment_id
  ON public.shipments (shiprocket_shipment_id)
  WHERE shiprocket_shipment_id IS NOT NULL AND btrim(shiprocket_shipment_id) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipments_awb_code
  ON public.shipments (awb_code)
  WHERE awb_code IS NOT NULL AND btrim(awb_code) <> '';

-- ------------------------------------------------------------------------------
-- 5. Strengthen RLS on shipping_webhook_events (explicit admin CRUD only)
-- ------------------------------------------------------------------------------
ALTER TABLE public.shipping_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shipping_webhook_events_admin_insert ON public.shipping_webhook_events;
CREATE POLICY shipping_webhook_events_admin_insert
  ON public.shipping_webhook_events
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.is_admin()));

DROP POLICY IF EXISTS shipping_webhook_events_admin_update ON public.shipping_webhook_events;
CREATE POLICY shipping_webhook_events_admin_update
  ON public.shipping_webhook_events
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_admin()))
  WITH CHECK ((SELECT public.is_admin()));

DROP POLICY IF EXISTS shipping_webhook_events_admin_delete ON public.shipping_webhook_events;
CREATE POLICY shipping_webhook_events_admin_delete
  ON public.shipping_webhook_events
  FOR DELETE
  TO authenticated
  USING ((SELECT public.is_admin()));

COMMIT;
