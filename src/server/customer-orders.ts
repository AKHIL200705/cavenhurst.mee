import {
  mergeDeduplicatedTrackingEvents,
  normalizeOrderAddress,
  normalizeOrderItems,
  safeTrackingCarrierUrl,
  type CustomerOrderDetailDTO,
  type CustomerOrderSummaryDTO,
} from "@/lib/customer-orders";
import { classifyCourierScanMilestone, normalizeCustomerTrackingStage } from "@/lib/tracking";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";
import {
  isShiprocketConfigured,
  mapShiprocketStatus,
  trackShiprocketShipment,
  type OrderStatusHistoryDTO,
  type TrackOrderResponseDTO,
  type TrackingEventDTO,
  type TrackingShipmentDTO,
} from "@/server/shiprocket";

export interface AuthenticatedCustomerIdentity {
  id: string;
  customerUuid?: string | undefined;
  email?: string | undefined;
}

export interface CustomerOrdersServerDeps {
  getDb?: typeof getDb;
  supabaseAdmin?: typeof supabaseAdmin;
  trackShiprocketShipment?: typeof trackShiprocketShipment;
  isShiprocketConfigured?: typeof isShiprocketConfigured;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANUAL_REFRESH_MIN_GAP_MS = 30 * 1000;

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  const str = String(val).trim();
  if (!str) return null;
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString();
}

function asIntOrZero(val: unknown): number {
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function asNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}

function asNullableString(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const t = val.trim();
  return t.length > 0 ? t : null;
}

function postgrestLiteral(val: string): string {
  return `"${val.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function toCustomerOrderSummaryDTO(
  row: Record<string, unknown>,
  orderItemRows?: ReadonlyArray<Record<string, unknown>> | null,
  addressRow?: Record<string, unknown> | null,
  shipmentRow?: Record<string, unknown> | null,
  returnRow?: Record<string, unknown> | null,
): CustomerOrderSummaryDTO {
  const awbCode = asNullableString(shipmentRow?.["awb_code"]) || asNullableString(row["awb_code"]);
  const awbNumber =
    asNullableString(shipmentRow?.["awb_number"]) || asNullableString(row["awb_number"]) || awbCode;

  const estimatedDeliveryRaw =
    asNullableString(shipmentRow?.["estimated_delivery"]) ||
    asNullableString(row["estimated_delivery"]);

  const items = normalizeOrderItems(row["items"], orderItemRows);
  const computedSubtotalFromItems = items.reduce((acc, item) => acc + item.lineTotal, 0);
  const rawSubtotal = asIntOrZero(row["subtotal"]);
  const total = asIntOrZero(row["total"]);
  const discount = Math.max(0, asIntOrZero(row["discount"]));
  const shippingFee = Math.max(0, asIntOrZero(row["shipping_fee"]));
  const taxes = Math.max(0, asIntOrZero(row["taxes"]));
  const subtotal =
    rawSubtotal > 0
      ? rawSubtotal
      : computedSubtotalFromItems > 0
        ? computedSubtotalFromItems
        : Math.max(0, total + discount - shippingFee - taxes);

  return {
    id: String(row["id"] || ""),
    order_number: asNullableString(row["order_number"]),
    created_at: toIsoOrNull(row["created_at"]) || new Date().toISOString(),
    updated_at: toIsoOrNull(row["updated_at"]),
    delivered_at:
      toIsoOrNull(row["delivered_at"]) ||
      toIsoOrNull(shipmentRow?.["actual_delivery_date"]) ||
      toIsoOrNull(shipmentRow?.["delivered_date"]),
    return_requested_at: toIsoOrNull(row["return_requested_at"]),
    status: asNullableString(row["status"]) || "confirmed",
    shipment_status:
      asNullableString(shipmentRow?.["shipment_status"]) ||
      asNullableString(row["shipment_status"]),
    payment_method: asNullableString(row["payment_method"]) || "online",
    payment_status: asNullableString(row["payment_status"]) || "pending",
    razorpay_payment_id: asNullableString(row["razorpay_payment_id"]),
    subtotal,
    discount,
    shipping_fee: shippingFee,
    shipping_charge:
      asNullableNumber(shipmentRow?.["shipping_charge"]) ??
      asNullableNumber(row["shipping_charge"]),
    taxes,
    total,
    items,
    delivery_address: normalizeOrderAddress(row["shipping"], addressRow),
    awb_number: awbNumber,
    awb_code: awbCode,
    courier_partner:
      asNullableString(shipmentRow?.["courier_partner"]) ||
      asNullableString(row["courier_partner"]),
    courier_name:
      asNullableString(shipmentRow?.["courier_name"]) ||
      asNullableString(row["courier_name"]) ||
      asNullableString(shipmentRow?.["courier_partner"]) ||
      asNullableString(row["courier_partner"]),
    tracking_url: safeTrackingCarrierUrl(
      asNullableString(shipmentRow?.["tracking_url"]) || asNullableString(row["tracking_url"]),
    ),
    pickup_status:
      asNullableString(shipmentRow?.["pickup_status"]) || asNullableString(row["pickup_status"]),
    shiprocket_order_id:
      asNullableString(shipmentRow?.["shiprocket_order_id"]) ||
      asNullableString(row["shiprocket_order_id"]),
    shiprocket_shipment_id:
      asNullableString(shipmentRow?.["shiprocket_shipment_id"]) ||
      asNullableString(row["shiprocket_shipment_id"]),
    estimated_delivery: estimatedDeliveryRaw,
    pickup_date: toIsoOrNull(shipmentRow?.["pickup_date"] ?? row["pickup_date"]),
    delivered_date: toIsoOrNull(shipmentRow?.["delivered_date"] ?? row["delivered_date"]),
    actual_delivery_date: toIsoOrNull(
      shipmentRow?.["actual_delivery_date"] ?? row["actual_delivery_date"],
    ),
    shiprocket_origin:
      asNullableString(shipmentRow?.["shiprocket_origin"]) ||
      asNullableString(row["shiprocket_origin"]),
    shiprocket_destination:
      asNullableString(shipmentRow?.["shiprocket_destination"]) ||
      asNullableString(row["shiprocket_destination"]),
    current_tracking_location:
      asNullableString(shipmentRow?.["current_tracking_location"]) ||
      asNullableString(row["current_tracking_location"]),
    last_tracking_synced_at: toIsoOrNull(
      shipmentRow?.["last_tracking_synced_at"] ?? row["last_tracking_synced_at"],
    ),
    ndr_status:
      asNullableString(shipmentRow?.["ndr_status"]) || asNullableString(row["ndr_status"]),
    ndr_reason:
      asNullableString(shipmentRow?.["ndr_reason"]) || asNullableString(row["ndr_reason"]),
    return_status:
      asNullableString(returnRow?.["status"]) || asNullableString(row["return_status"]),
    return_number:
      asNullableString(returnRow?.["return_number"]) || asNullableString(row["return_number"]),
  };
}

function toSafeShipmentDTO(raw: Record<string, unknown> | null): TrackingShipmentDTO | null {
  if (!raw || !raw["id"]) return null;
  return {
    id: String(raw["id"]),
    order_id: String(raw["order_id"] || ""),
    order_number: String(raw["order_number"] || ""),
    provider: asNullableString(raw["provider"]) || "shiprocket",
    shiprocket_order_id: asNullableString(raw["shiprocket_order_id"]),
    shiprocket_shipment_id: asNullableString(raw["shiprocket_shipment_id"]),
    awb_number: asNullableString(raw["awb_number"]),
    awb_code: asNullableString(raw["awb_code"]),
    courier_partner: asNullableString(raw["courier_partner"]),
    courier_name: asNullableString(raw["courier_name"]),
    status: asNullableString(raw["status"]) || "processing",
    shipment_status: asNullableString(raw["shipment_status"]),
    shipment_status_id:
      typeof raw["shipment_status_id"] === "number" ? raw["shipment_status_id"] : null,
    pickup_status: asNullableString(raw["pickup_status"]),
    pickup_pincode: asNullableString(raw["pickup_pincode"]) || "",
    delivery_pincode: asNullableString(raw["delivery_pincode"]) || "",
    shiprocket_origin: asNullableString(raw["shiprocket_origin"]),
    shiprocket_destination: asNullableString(raw["shiprocket_destination"]),
    current_tracking_location: asNullableString(raw["current_tracking_location"]),
    shipping_charge: asNullableNumber(raw["shipping_charge"]),
    estimated_delivery: asNullableString(raw["estimated_delivery"]),
    pickup_date: toIsoOrNull(raw["pickup_date"]),
    delivered_date: toIsoOrNull(raw["delivered_date"]),
    actual_delivery_date: toIsoOrNull(raw["actual_delivery_date"]),
    last_tracking_synced_at: toIsoOrNull(raw["last_tracking_synced_at"]),
    ndr_status: asNullableString(raw["ndr_status"]),
    ndr_reason: asNullableString(raw["ndr_reason"]),
    ndr_attempts: typeof raw["ndr_attempts"] === "number" ? raw["ndr_attempts"] : null,
    cod_remittance_status: asNullableString(raw["cod_remittance_status"]),
    cod_remitted_at: toIsoOrNull(raw["cod_remitted_at"]),
    cod_remittance_reference: asNullableString(raw["cod_remittance_reference"]),
    tracking_url: safeTrackingCarrierUrl(asNullableString(raw["tracking_url"])),
    created_at: toIsoOrNull(raw["created_at"]) || "",
    updated_at: toIsoOrNull(raw["updated_at"]) || "",
  };
}

function toSafeEventDTO(ev: Record<string, unknown>): TrackingEventDTO {
  const status = asNullableString(ev["status"]) || "Status update";
  const details = asNullableString(ev["details"]) || asNullableString(ev["activity"]);
  const location = asNullableString(ev["location"]) || asNullableString(ev["status_location"]);
  const classified = classifyCourierScanMilestone(status, details);
  const eventTime = toIsoOrNull(ev["event_time"] ?? ev["status_time"]);
  const createdAt = toIsoOrNull(ev["created_at"]) || eventTime || "";

  return {
    id: String(ev["id"] || ""),
    shipment_id: asNullableString(ev["shipment_id"]),
    order_id: asNullableString(ev["order_id"]),
    awb_number: asNullableString(ev["awb_number"]) || "",
    status,
    current_status: status,
    location,
    status_location: location,
    details,
    activity: details,
    courier_scan_code: asNullableString(ev["courier_scan_code"]),
    classified_key: classified.key,
    classified_label: classified.label,
    category: classified.category,
    is_exception: classified.isException,
    event_time: eventTime,
    status_time: eventTime,
    created_at: createdAt,
  };
}

function validCustUuid(custUuid?: string): string | null {
  return custUuid && UUID_PATTERN.test(custUuid) ? custUuid : null;
}

/**
 * Lists all orders belonging exclusively to the authenticated customer, enriched
 * with latest shipment delivery estimates, payment breakdown, normalized items,
 * and sanitized delivery address for zero-wait detail rendering.
 */
export async function listAuthenticatedCustomerOrders(
  auth: AuthenticatedCustomerIdentity | null,
  deps: CustomerOrdersServerDeps = {},
): Promise<CustomerOrderSummaryDTO[]> {
  if (!auth?.id) {
    return [];
  }

  const custUuid = validCustUuid(auth.customerUuid);
  const resolveDb = deps.getDb ?? getDb;
  const adminClient = deps.supabaseAdmin ?? supabaseAdmin;
  const sql = resolveDb();

  if (sql) {
    try {
      const rows = await sql<Array<Record<string, unknown>>>`
        SELECT
          o.id,
          o.order_number,
          o.created_at,
          o.updated_at,
          o.delivered_at,
          o.return_requested_at,
          o.status,
          o.shipment_status,
          o.payment_method,
          o.payment_status,
          o.razorpay_payment_id,
          o.subtotal,
          o.discount,
          o.shipping_fee,
          o.shipping_charge,
          o.taxes,
          o.total,
          o.items,
          o.shipping,
          o.awb_number,
          o.awb_code,
          o.courier_partner,
          o.courier_name,
          o.tracking_url,
          o.pickup_status,
          o.shiprocket_order_id,
          o.shiprocket_shipment_id,
          o.last_tracking_synced_at,
          s.estimated_delivery,
          s.pickup_date,
          s.delivered_date,
          s.actual_delivery_date,
          s.shiprocket_origin,
          s.shiprocket_destination,
          s.current_tracking_location,
          s.last_tracking_synced_at AS shipment_last_synced_at,
          s.ndr_status,
          s.ndr_reason,
          s.shipment_status AS joined_shipment_status,
          s.awb_number AS joined_awb_number,
          s.awb_code AS joined_awb_code,
          s.shiprocket_order_id AS joined_shiprocket_order_id,
          s.shiprocket_shipment_id AS joined_shiprocket_shipment_id,
          s.courier_partner AS joined_courier_partner,
          s.courier_name AS joined_courier_name,
          s.tracking_url AS joined_tracking_url,
          s.pickup_status AS joined_pickup_status,
          s.shipping_charge AS joined_shipping_charge,
          r.status AS return_status,
          r.return_number AS return_number,
          COALESCE(oi.items_json, '[]'::jsonb) AS joined_order_items,
          sa.addr_json AS joined_shipping_addr,
          oa.addr_json AS joined_order_addr
        FROM public.orders o
        LEFT JOIN LATERAL (
          SELECT
            estimated_delivery, pickup_date, delivered_date, actual_delivery_date,
            shiprocket_origin, shiprocket_destination, current_tracking_location,
            last_tracking_synced_at, ndr_status, ndr_reason, shipment_status,
            awb_number, awb_code, shiprocket_order_id, shiprocket_shipment_id,
            courier_partner, courier_name, tracking_url,
            pickup_status, shipping_charge
          FROM public.shipments
          WHERE order_id = o.id
          ORDER BY created_at DESC
          LIMIT 1
        ) s ON true
        LEFT JOIN LATERAL (
          SELECT status, return_number
          FROM public.returns
          WHERE order_id = o.id
          ORDER BY created_at DESC
          LIMIT 1
        ) r ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_build_object(
            'full_name', full_name,
            'phone', phone,
            'email', email,
            'address_line1', address_line1,
            'address_line2', address_line2,
            'city', city,
            'state', state,
            'postal_code', pincode,
            'country', country
          ) AS addr_json
          FROM public.shipping_addresses
          WHERE order_id = o.id
          ORDER BY created_at DESC
          LIMIT 1
        ) sa ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_build_object(
            'full_name', full_name,
            'phone', phone,
            'email', email,
            'address_line1', address_line1,
            'address_line2', address_line2,
            'city', city,
            'state', state,
            'postal_code', postal_code,
            'country', country
          ) AS addr_json
          FROM public.order_addresses
          WHERE order_id = o.id
          ORDER BY created_at DESC
          LIMIT 1
        ) oa ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_agg(
            jsonb_build_object(
              'product_slug', product_slug,
              'name', name,
              'size', size,
              'color', color,
              'price', price,
              'qty', qty,
              'image', image
            )
            ORDER BY id
          ) AS items_json
          FROM public.order_items
          WHERE order_id = o.id
        ) oi ON true
        WHERE o.user_id = ${auth.id}
           OR (${custUuid ? sql`o.customer_id = ${custUuid}::uuid OR o.user_id = ${custUuid}` : sql`false`})
           OR EXISTS (
             SELECT 1
             FROM public.customers c
             WHERE c.id = o.customer_id
               AND c.auth_provider_uid = ${auth.id}
           )
        ORDER BY o.created_at DESC
      `;

      return Array.from(rows || []).map((row) => {
        const mergedShipment: Record<string, unknown> | null =
          row["estimated_delivery"] ||
          row["joined_shipment_status"] ||
          row["joined_awb_code"] ||
          row["joined_awb_number"] ||
          row["joined_shiprocket_order_id"] ||
          row["joined_shiprocket_shipment_id"] ||
          row["shipment_last_synced_at"]
            ? {
                estimated_delivery: row["estimated_delivery"],
                pickup_date: row["pickup_date"],
                delivered_date: row["delivered_date"],
                actual_delivery_date: row["actual_delivery_date"],
                shiprocket_origin: row["shiprocket_origin"],
                shiprocket_destination: row["shiprocket_destination"],
                current_tracking_location: row["current_tracking_location"],
                last_tracking_synced_at: row["shipment_last_synced_at"],
                ndr_status: row["ndr_status"],
                ndr_reason: row["ndr_reason"],
                shipment_status: row["joined_shipment_status"],
                awb_number: row["joined_awb_number"],
                awb_code: row["joined_awb_code"],
                shiprocket_order_id: row["joined_shiprocket_order_id"],
                shiprocket_shipment_id: row["joined_shiprocket_shipment_id"],
                courier_partner: row["joined_courier_partner"],
                courier_name: row["joined_courier_name"],
                tracking_url: row["joined_tracking_url"],
                pickup_status: row["joined_pickup_status"],
                shipping_charge: row["joined_shipping_charge"],
              }
            : null;
        const orderItemRows = Array.isArray(row["joined_order_items"])
          ? (row["joined_order_items"] as Array<Record<string, unknown>>)
          : null;
        const addrRow =
          row["joined_shipping_addr"] && typeof row["joined_shipping_addr"] === "object"
            ? (row["joined_shipping_addr"] as Record<string, unknown>)
            : row["joined_order_addr"] && typeof row["joined_order_addr"] === "object"
              ? (row["joined_order_addr"] as Record<string, unknown>)
              : null;
        const returnRow =
          row["return_status"] || row["return_number"]
            ? { status: row["return_status"], return_number: row["return_number"] }
            : null;

        return toCustomerOrderSummaryDTO(row, orderItemRows, addrRow, mergedShipment, returnRow);
      });
    } catch (dbErr) {
      console.warn("[Customer Orders] Direct DB query error, falling back to admin client:", dbErr);
    }
  }

  const orClauses: string[] = [];
  if (custUuid) {
    orClauses.push(`customer_id.eq.${postgrestLiteral(custUuid)}`);
    orClauses.push(`user_id.eq.${postgrestLiteral(custUuid)}`);
  }
  orClauses.push(`user_id.eq.${postgrestLiteral(auth.id)}`);

  const { data: orders, error } = await adminClient
    .from("orders")
    .select(
      "id,order_number,created_at,updated_at,delivered_at,return_requested_at,status,shipment_status,payment_method,payment_status,razorpay_payment_id,subtotal,discount,shipping_fee,shipping_charge,taxes,total,items,shipping,awb_number,awb_code,courier_partner,courier_name,tracking_url,pickup_status,shiprocket_order_id,shiprocket_shipment_id,last_tracking_synced_at",
    )
    .or(orClauses.join(","))
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[Customer Orders] REST fetch error:", error);
    throw new Error("Unable to load your orders right now. Please try again.");
  }

  return ((orders as Array<Record<string, unknown>>) || []).map((row) =>
    toCustomerOrderSummaryDTO(row, null, null, null, null),
  );
}

/**
 * Fetches full verified order details, delivery address, shipment status,
 * Shiprocket tracking scan timeline, and order history exclusively for the owner.
 * Rejects unauthenticated callers and non-owners with explicit errors.
 */
export async function fetchAuthenticatedCustomerOrderDetails(
  auth: AuthenticatedCustomerIdentity | null,
  params: {
    orderId: string;
    syncTracking?: boolean | undefined;
    forceSync?: boolean | undefined;
  },
  deps: CustomerOrdersServerDeps = {},
): Promise<CustomerOrderDetailDTO> {
  if (!auth?.id) {
    throw new Error("Authentication required to view order details.");
  }

  const cleanRef = (params.orderId || "").trim().slice(0, 64);
  if (!cleanRef) {
    throw new Error("Order identifier is required.");
  }

  const custUuid = validCustUuid(auth.customerUuid);
  const isUuidRef = UUID_PATTERN.test(cleanRef);
  const resolveDb = deps.getDb ?? getDb;
  const adminClient = deps.supabaseAdmin ?? supabaseAdmin;
  const runShiprocketSync = deps.trackShiprocketShipment ?? trackShiprocketShipment;
  const checkShiprocketConfigured = deps.isShiprocketConfigured ?? isShiprocketConfigured;
  const sql = resolveDb();

  let rawOrder: Record<string, unknown> | null = null;
  let rawShipment: Record<string, unknown> | null = null;
  let rawAddress: Record<string, unknown> | null = null;
  let rawReturn: Record<string, unknown> | null = null;
  let rawOrderItems: Array<Record<string, unknown>> = [];
  let rawEvents: Array<Record<string, unknown>> = [];
  let rawHistory: Array<Record<string, unknown>> = [];

  if (sql) {
    try {
      const orderRows = await sql<Array<Record<string, unknown>>>`
        SELECT
          o.id, o.user_id, o.customer_id, o.order_number, o.created_at, o.updated_at,
          o.delivered_at, o.return_requested_at, o.status, o.shipment_status,
          o.payment_method, o.payment_status, o.razorpay_payment_id,
          o.subtotal, o.discount, o.shipping_fee, o.shipping_charge, o.taxes, o.total,
          o.items, o.shipping, o.awb_number, o.awb_code, o.courier_partner, o.courier_name,
          o.tracking_url, o.pickup_status, o.shiprocket_order_id, o.shiprocket_shipment_id,
          o.last_tracking_synced_at
        FROM public.orders o
        WHERE (
          (${isUuidRef ? sql`o.id = ${cleanRef}::uuid` : sql`upper(o.order_number) = upper(${cleanRef})`})
          OR upper(o.order_number) = upper(${cleanRef})
        )
          AND (
            o.user_id = ${auth.id}
            OR (${custUuid ? sql`o.customer_id = ${custUuid}::uuid OR o.user_id = ${custUuid}` : sql`false`})
            OR EXISTS (
              SELECT 1
              FROM public.customers c
              WHERE c.id = o.customer_id
                AND c.auth_provider_uid = ${auth.id}
            )
          )
        ORDER BY o.created_at DESC
        LIMIT 1
      `;
      rawOrder = orderRows[0] || null;
    } catch (err) {
      console.warn("[Customer Order Detail] Direct DB lookup error:", err);
      rawOrder = null;
    }
  }

  if (!sql) {
    const orOwnerClauses: string[] = [];
    if (custUuid) {
      orOwnerClauses.push(`customer_id.eq.${postgrestLiteral(custUuid)}`);
      orOwnerClauses.push(`user_id.eq.${postgrestLiteral(custUuid)}`);
    }
    orOwnerClauses.push(`user_id.eq.${postgrestLiteral(auth.id)}`);

    const { data: orderRow } = await adminClient
      .from("orders")
      .select("*")
      .eq(isUuidRef ? "id" : "order_number", cleanRef)
      .or(orOwnerClauses.join(","))
      .maybeSingle();

    if (orderRow) {
      // Defense-in-depth in JS even if mock REST client ignores `.or(...)`
      const ownerUserId = asNullableString((orderRow as Record<string, unknown>)["user_id"]);
      const ownerCustomerId = asNullableString(
        (orderRow as Record<string, unknown>)["customer_id"],
      );
      const isOwner =
        ownerUserId === auth.id ||
        (Boolean(custUuid) && (ownerCustomerId === custUuid || ownerUserId === custUuid));
      if (isOwner) {
        rawOrder = orderRow as Record<string, unknown>;
      }
    }
  }

  if (!rawOrder) {
    throw new Error("Order not found or you do not have permission to view it.");
  }

  const orderId = String(rawOrder["id"]);
  const orderNumber = asNullableString(rawOrder["order_number"]);

  // Optional rate-limited Shiprocket refresh (never fails order summary rendering)
  let syncedTracking: TrackOrderResponseDTO | null = null;
  const trackQueryRef =
    asNullableString(rawOrder["awb_code"]) ||
    asNullableString(rawOrder["awb_number"]) ||
    orderNumber;

  const shouldTrySync =
    params.syncTracking !== false &&
    Boolean(
      trackQueryRef &&
      (rawOrder["shiprocket_shipment_id"] || rawOrder["awb_code"] || rawOrder["awb_number"]),
    );

  if (shouldTrySync && trackQueryRef) {
    let allowForce = Boolean(params.forceSync);
    if (allowForce && rawOrder["last_tracking_synced_at"]) {
      const lastSyncMs = new Date(String(rawOrder["last_tracking_synced_at"])).getTime();
      if (Number.isFinite(lastSyncMs) && Date.now() - lastSyncMs < MANUAL_REFRESH_MIN_GAP_MS) {
        allowForce = false;
      }
    }
    try {
      const trackRes = await runShiprocketSync(trackQueryRef, { forceSync: allowForce });
      if (trackRes?.found) {
        syncedTracking = trackRes;
      }
    } catch {
      // Preserve verified Supabase order summary + cached events when upstream API is unavailable
    }
  }

  if (sql) {
    try {
      const [itemRows, shipRows, shipAddrRows, orderAddrRows, returnRows, histRows] =
        await Promise.all([
          sql<Array<Record<string, unknown>>>`
            SELECT id, product_slug, name, size, color, price, qty, image
            FROM public.order_items
            WHERE order_id = ${orderId}::uuid
            ORDER BY id ASC
          `,
          sql<Array<Record<string, unknown>>>`
            SELECT
              id, order_id, order_number, provider, shiprocket_order_id, shiprocket_shipment_id,
              awb_number, awb_code, courier_partner, courier_name, status, shipment_status,
              shipment_status_id, pickup_status, pickup_pincode, delivery_pincode,
              shiprocket_origin, shiprocket_destination, current_tracking_location,
              shipping_charge, estimated_delivery, pickup_date, delivered_date,
              actual_delivery_date, last_tracking_synced_at, ndr_status, ndr_reason,
              ndr_attempts, cod_remittance_status, cod_remitted_at, cod_remittance_reference,
              tracking_url, created_at, updated_at
            FROM public.shipments
            WHERE order_id = ${orderId}::uuid
            ORDER BY created_at DESC
            LIMIT 1
          `,
          sql<Array<Record<string, unknown>>>`
            SELECT full_name, phone, email, address_line1, address_line2, city, state, pincode, country
            FROM public.shipping_addresses
            WHERE order_id = ${orderId}::uuid
            ORDER BY created_at DESC
            LIMIT 1
          `,
          sql<Array<Record<string, unknown>>>`
            SELECT full_name, phone, email, address_line1, address_line2, city, state, postal_code, country
            FROM public.order_addresses
            WHERE order_id = ${orderId}::uuid
            ORDER BY created_at DESC
            LIMIT 1
          `,
          sql<Array<Record<string, unknown>>>`
            SELECT status, return_number
            FROM public.returns
            WHERE order_id = ${orderId}::uuid
            ORDER BY created_at DESC
            LIMIT 1
          `,
          sql<Array<Record<string, unknown>>>`
            SELECT id, order_id, status, comment, changed_by, created_at
            FROM public.order_status_history
            WHERE order_id = ${orderId}::uuid
            ORDER BY created_at ASC
          `,
        ]);

      rawOrderItems = Array.from(itemRows || []);
      rawShipment = shipRows[0] || null;
      rawAddress = shipAddrRows[0] || orderAddrRows[0] || null;
      rawReturn = returnRows[0] || null;
      rawHistory = Array.from(histRows || []);

      const resolvedShipmentId = asNullableString(rawShipment?.["id"]);
      const resolvedAwb =
        asNullableString(rawShipment?.["awb_code"]) ||
        asNullableString(rawShipment?.["awb_number"]) ||
        asNullableString(rawOrder["awb_code"]) ||
        asNullableString(rawOrder["awb_number"]) ||
        null;

      const evRows = await sql<Array<Record<string, unknown>>>`
        SELECT id, shipment_id, order_id, awb_number, status, location, details, courier_scan_code, event_time, created_at
        FROM public.shipment_tracking_events
        WHERE order_id = ${orderId}::uuid
           OR (${resolvedShipmentId ? sql`shipment_id = ${resolvedShipmentId}::uuid` : sql`false`})
           OR (${resolvedAwb ? sql`awb_number = ${resolvedAwb}` : sql`false`})
        ORDER BY event_time DESC NULLS LAST, created_at DESC
      `;
      rawEvents = Array.from(evRows || []);

      // Refresh rawOrder status fields in case live sync just updated them in Postgres
      const refreshedOrders = await sql<Array<Record<string, unknown>>>`
        SELECT
          status, shipment_status, awb_number, awb_code, courier_partner, courier_name,
          tracking_url, pickup_status, shiprocket_order_id, shiprocket_shipment_id,
          last_tracking_synced_at, delivered_at, return_requested_at
        FROM public.orders
        WHERE id = ${orderId}::uuid
        LIMIT 1
      `;
      if (refreshedOrders[0]) {
        rawOrder = { ...rawOrder, ...refreshedOrders[0] };
      }
    } catch (err) {
      console.warn("[Customer Order Detail] Direct DB child lookup notice:", err);
    }
  } else {
    const [
      { data: shipRow },
      { data: itemRows },
      { data: addrRow },
      { data: evRows },
      { data: histRows },
    ] = await Promise.all([
      adminClient
        .from("shipments")
        .select("*")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      adminClient.from("order_items").select("*").eq("order_id", orderId),
      adminClient
        .from("shipping_addresses")
        .select("*")
        .eq("order_id", orderId)
        .limit(1)
        .maybeSingle(),
      adminClient
        .from("shipment_tracking_events")
        .select("*")
        .eq("order_id", orderId)
        .order("event_time", { ascending: false }),
      adminClient
        .from("order_status_history")
        .select("id,order_id,status,comment,changed_by,created_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: true }),
    ]);

    rawShipment = (shipRow as Record<string, unknown> | null) || null;
    rawOrderItems = (itemRows as Array<Record<string, unknown>> | null) || [];
    rawAddress = (addrRow as Record<string, unknown> | null) || null;
    rawEvents = (evRows as Array<Record<string, unknown>> | null) || [];
    rawHistory = (histRows as Array<Record<string, unknown>> | null) || [];
  }

  const shipmentDto =
    toSafeShipmentDTO(rawShipment) ||
    (syncedTracking?.shipment
      ? {
          ...syncedTracking.shipment,
          tracking_url: safeTrackingCarrierUrl(syncedTracking.shipment.tracking_url),
        }
      : null);

  const orderSummary = toCustomerOrderSummaryDTO(
    rawOrder,
    rawOrderItems,
    rawAddress,
    shipmentDto ? (shipmentDto as unknown as Record<string, unknown>) : null,
    rawReturn,
  );

  const dbEvents = rawEvents.map(toSafeEventDTO);
  const syncedEvents = syncedTracking?.events || [];
  const mergedEvents = mergeDeduplicatedTrackingEvents(dbEvents, syncedEvents);

  const historyMap = new Map<string, OrderStatusHistoryDTO>();
  for (const row of rawHistory) {
    const id = String(row["id"] || `${row["status"]}-${row["created_at"]}`);
    historyMap.set(id, {
      id,
      order_id: String(row["order_id"] || orderId),
      status: String(row["status"] || "confirmed"),
      comment: asNullableString(row["comment"]),
      changed_by: asNullableString(row["changed_by"]),
      created_at: toIsoOrNull(row["created_at"]),
    });
  }
  for (const h of syncedTracking?.history || []) {
    if (!historyMap.has(h.id)) {
      historyMap.set(h.id, h);
    }
  }
  const mergedHistory = Array.from(historyMap.values()).sort((a, b) => {
    const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
    const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
    return ta - tb;
  });

  const isTerminalCancelOrReturn = ["cancelled", "refunded", "returned"].includes(
    orderSummary.status.toLowerCase(),
  );
  const normalizedFallback = normalizeCustomerTrackingStage(
    orderSummary.status,
    shipmentDto?.shipment_status || orderSummary.shipment_status,
  );
  const mappedFallback = mapShiprocketStatus(
    isTerminalCancelOrReturn
      ? orderSummary.status
      : shipmentDto?.shipment_status || orderSummary.shipment_status || orderSummary.status,
  );
  const resolvedStage =
    (syncedTracking?.trackingStage as typeof normalizedFallback.stage | undefined) ||
    (mappedFallback?.stage as typeof normalizedFallback.stage | undefined) ||
    normalizedFallback.stage;
  const resolvedLabel =
    syncedTracking?.trackingStageLabel || mappedFallback?.label || normalizedFallback.label;

  const firstMergedEvent = mergedEvents[0];
  const latestScanClassified = firstMergedEvent
    ? classifyCourierScanMilestone(firstMergedEvent.status, firstMergedEvent.details)
    : shipmentDto?.ndr_status
      ? classifyCourierScanMilestone(shipmentDto.ndr_status, shipmentDto.ndr_reason)
      : null;

  return {
    order: orderSummary,
    shipment: shipmentDto,
    trackingStage: resolvedStage,
    trackingStageLabel: resolvedLabel,
    trackingException:
      latestScanClassified && latestScanClassified.isException
        ? { key: latestScanClassified.key, label: latestScanClassified.label }
        : null,
    providerStatus:
      syncedTracking?.providerStatus ??
      (checkShiprocketConfigured() ? "connected" : "pending_credentials"),
    syncSource: syncedTracking?.syncSource ?? "database",
    lastSyncedAt:
      syncedTracking?.lastSyncedAt ||
      shipmentDto?.last_tracking_synced_at ||
      orderSummary.last_tracking_synced_at ||
      null,
    events: mergedEvents,
    history: mergedHistory,
  };
}
