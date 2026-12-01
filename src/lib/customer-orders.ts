import { PRODUCTS, imageFor, resolveProductAsset } from "@/lib/products";
import {
  classifyCourierScanMilestone,
  normalizeCustomerTrackingStage,
  sanitizeCarrierUrl,
  type CanonicalCustomerStage,
} from "@/lib/tracking";
import type {
  OrderStatusHistoryDTO,
  TrackingEventDTO,
  TrackingShipmentDTO,
} from "@/server/shiprocket";

export type MyOrdersFilterKey =
  "all" | "processing" | "shipped" | "out_for_delivery" | "delivered" | "cancelled" | "returned";

export interface OrderLineItemDTO {
  productSlug: string | null;
  name: string;
  size: string | null;
  color: string | null;
  qty: number;
  price: number;
  lineTotal: number;
  image: string | null;
}

export interface OrderDeliveryAddressDTO {
  fullName: string | null;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  landmark: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
}

export interface CustomerOrderSummaryDTO {
  id: string;
  order_number: string | null;
  created_at: string;
  updated_at: string | null;
  delivered_at: string | null;
  return_requested_at: string | null;
  status: string;
  shipment_status: string | null;
  payment_method: string | null;
  payment_status: string | null;
  razorpay_payment_id: string | null;
  subtotal: number;
  discount: number;
  shipping_fee: number;
  shipping_charge: number | null;
  taxes: number;
  total: number;
  items: OrderLineItemDTO[];
  delivery_address: OrderDeliveryAddressDTO | null;
  awb_number: string | null;
  awb_code: string | null;
  courier_partner: string | null;
  courier_name: string | null;
  tracking_url: string | null;
  pickup_status: string | null;
  shiprocket_order_id: string | null;
  shiprocket_shipment_id: string | null;
  estimated_delivery: string | null;
  pickup_date: string | null;
  delivered_date: string | null;
  actual_delivery_date: string | null;
  shiprocket_origin: string | null;
  shiprocket_destination: string | null;
  current_tracking_location: string | null;
  last_tracking_synced_at: string | null;
  ndr_status: string | null;
  ndr_reason: string | null;
  return_status: string | null;
  return_number: string | null;
}

export interface CustomerOrderDetailDTO {
  order: CustomerOrderSummaryDTO;
  shipment: TrackingShipmentDTO | null;
  trackingStage: CanonicalCustomerStage;
  trackingStageLabel: string;
  trackingException: { key: string; label: string } | null;
  providerStatus: "connected" | "pending_credentials";
  syncSource: "live" | "cached" | "database";
  lastSyncedAt: string | null;
  events: TrackingEventDTO[];
  history: OrderStatusHistoryDTO[];
}

export type OrderStatusTone = "delivered" | "in_transit" | "processing" | "exception" | "cancelled";

export interface OrderDisplayPresentation {
  filterCategory: Exclude<MyOrdersFilterKey, "all">;
  badgeLabel: string;
  tone: OrderStatusTone;
  detailSubtitle: string;
  hasHandoverToCourier: boolean;
  isCancelled: boolean;
  isReturnedOrRto: boolean;
  isDelivered: boolean;
  stepIndex: number;
}

export interface PaymentPresentation {
  methodLabel: string;
  statusLabel: string;
  isPaidVerified: boolean;
  isCod: boolean;
  isFailed: boolean;
  isRefunded: boolean;
  referenceText: string | null;
}

export const MY_ORDERS_FILTERS: ReadonlyArray<{ key: MyOrdersFilterKey; label: string }> = [
  { key: "all", label: "All" },
  { key: "processing", label: "Processing" },
  { key: "shipped", label: "Shipped" },
  { key: "out_for_delivery", label: "Out for Delivery" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
  { key: "returned", label: "Returned" },
];

function asNonEmptyString(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asNumber(val: unknown, fallback = 0): number {
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function resolveOrderItemImage(
  rawImage?: string | null,
  productSlug?: string | null,
  color?: string | null,
): string | null {
  const direct = resolveProductAsset(rawImage);
  if (direct) return direct;

  if (productSlug) {
    const product = PRODUCTS.find((p) => p.slug === productSlug);
    if (product) {
      const photo = imageFor(product, color || undefined);
      if (photo) return photo;
    }
  }
  return null;
}

export function normalizeOrderItems(
  rawItems: unknown,
  orderItemRows?: ReadonlyArray<Record<string, unknown>> | null,
): OrderLineItemDTO[] {
  const source =
    orderItemRows && orderItemRows.length > 0
      ? orderItemRows
      : Array.isArray(rawItems)
        ? (rawItems as Array<Record<string, unknown>>)
        : [];

  return source
    .filter((entry): entry is Record<string, unknown> =>
      Boolean(entry && typeof entry === "object"),
    )
    .map((entry) => {
      const productSlug =
        asNonEmptyString(entry["product_slug"]) || asNonEmptyString(entry["slug"]) || null;
      const color = asNonEmptyString(entry["color"]) || null;
      const size = asNonEmptyString(entry["size"]) || null;
      const qty = Math.max(1, Math.floor(asNumber(entry["qty"] ?? entry["quantity"], 1)));
      const price = Math.max(0, Math.round(asNumber(entry["price"], 0)));
      const name =
        asNonEmptyString(entry["name"]) || asNonEmptyString(entry["title"]) || "CAVENHURST Piece";
      const image = resolveOrderItemImage(asNonEmptyString(entry["image"]), productSlug, color);

      return {
        productSlug,
        name,
        size,
        color,
        qty,
        price,
        lineTotal: price * qty,
        image,
      };
    });
}

export function normalizeOrderAddress(
  rawShippingJson: unknown,
  rawAddressRow?: Record<string, unknown> | null,
): OrderDeliveryAddressDTO | null {
  const jsonObj =
    rawShippingJson && typeof rawShippingJson === "object" && !Array.isArray(rawShippingJson)
      ? (rawShippingJson as Record<string, unknown>)
      : {};
  const rowObj = rawAddressRow && typeof rawAddressRow === "object" ? rawAddressRow : {};

  const fullName =
    asNonEmptyString(rowObj["full_name"]) ||
    asNonEmptyString(jsonObj["name"]) ||
    asNonEmptyString(jsonObj["full_name"]);
  const phone =
    asNonEmptyString(rowObj["phone"]) ||
    asNonEmptyString(jsonObj["phone"]) ||
    asNonEmptyString(jsonObj["customer_phone"]);
  const email =
    asNonEmptyString(rowObj["email"]) ||
    asNonEmptyString(jsonObj["email"]) ||
    asNonEmptyString(jsonObj["customer_email"]);
  const addressLine1 =
    asNonEmptyString(rowObj["address_line1"]) ||
    asNonEmptyString(jsonObj["address"]) ||
    asNonEmptyString(jsonObj["address_line1"]) ||
    asNonEmptyString(jsonObj["line1"]);
  const addressLine2 =
    asNonEmptyString(rowObj["address_line2"]) ||
    asNonEmptyString(jsonObj["address_line2"]) ||
    asNonEmptyString(jsonObj["line2"]);
  const landmark = asNonEmptyString(jsonObj["landmark"]);
  const city = asNonEmptyString(rowObj["city"]) || asNonEmptyString(jsonObj["city"]);
  const state = asNonEmptyString(rowObj["state"]) || asNonEmptyString(jsonObj["state"]);
  const postalCode =
    asNonEmptyString(rowObj["postal_code"]) ||
    asNonEmptyString(rowObj["pincode"]) ||
    asNonEmptyString(jsonObj["pin"]) ||
    asNonEmptyString(jsonObj["pincode"]) ||
    asNonEmptyString(jsonObj["postal_code"]);
  const country =
    asNonEmptyString(rowObj["country"]) || asNonEmptyString(jsonObj["country"]) || "India";

  if (!fullName && !addressLine1 && !city && !postalCode) {
    return null;
  }

  return {
    fullName,
    phone,
    email,
    addressLine1,
    addressLine2,
    landmark,
    city,
    state,
    postalCode,
    country,
  };
}

export function resolveOrderDisplayState(
  order: Pick<
    CustomerOrderSummaryDTO,
    | "status"
    | "shipment_status"
    | "pickup_status"
    | "ndr_status"
    | "return_status"
    | "return_requested_at"
    | "awb_code"
    | "awb_number"
    | "current_tracking_location"
  >,
): OrderDisplayPresentation {
  const orderStatusLower = (order.status || "").trim().toLowerCase();
  const shipStatusLower = (order.shipment_status || "").trim().toLowerCase();
  const ndrLower = (order.ndr_status || "").trim().toLowerCase();
  const returnLower = (order.return_status || "").trim().toLowerCase();

  const isRtoOrReturned =
    orderStatusLower === "returned" ||
    Boolean(order.return_requested_at) ||
    (returnLower.length > 0 && returnLower !== "rejected") ||
    shipStatusLower.includes("rto") ||
    orderStatusLower.includes("rto") ||
    shipStatusLower.includes("return to origin");

  const isCancelled =
    !isRtoOrReturned &&
    (orderStatusLower.includes("cancel") ||
      orderStatusLower === "refunded" ||
      shipStatusLower.includes("cancel"));

  if (isRtoOrReturned) {
    const label = shipStatusLower.includes("rto_delivered")
      ? "RTO delivered"
      : shipStatusLower.includes("rto_in_transit")
        ? "RTO in transit"
        : shipStatusLower.includes("rto")
          ? "RTO initiated"
          : returnLower === "completed" || returnLower === "refunded"
            ? "Returned"
            : "Return requested";
    return {
      filterCategory: "returned",
      badgeLabel: label,
      tone: "exception",
      detailSubtitle:
        "Shipment is in return / RTO handling. Latest courier scan details appear in the timeline below.",
      hasHandoverToCourier: true,
      isCancelled: false,
      isReturnedOrRto: true,
      isDelivered: false,
      stepIndex: -1,
    };
  }

  if (isCancelled) {
    return {
      filterCategory: "cancelled",
      badgeLabel: orderStatusLower === "refunded" ? "Cancelled · Refunded" : "Cancelled",
      tone: "cancelled",
      detailSubtitle: "This order has been cancelled.",
      hasHandoverToCourier: Boolean(order.awb_code || order.awb_number),
      isCancelled: true,
      isReturnedOrRto: false,
      isDelivered: false,
      stepIndex: -1,
    };
  }

  if (orderStatusLower === "pending_payment") {
    return {
      filterCategory: "processing",
      badgeLabel: "Payment pending",
      tone: "exception",
      detailSubtitle:
        "Checkout payment has not been verified yet. Confirm your online payment or place a fresh order.",
      hasHandoverToCourier: false,
      isCancelled: false,
      isReturnedOrRto: false,
      isDelivered: false,
      stepIndex: 0,
    };
  }

  const normalized = normalizeCustomerTrackingStage(order.status, order.shipment_status);

  // Exception priority (delay, NDR, address issue, pickup failed, customer unavailable)
  const scanCheck = ndrLower
    ? classifyCourierScanMilestone(ndrLower)
    : shipStatusLower
      ? classifyCourierScanMilestone(shipStatusLower)
      : null;

  if (scanCheck?.isException && normalized.stage !== "delivered") {
    const isPreHandoverException = scanCheck.key === "pickup_failed";
    return {
      filterCategory: isPreHandoverException ? "processing" : "shipped",
      badgeLabel: scanCheck.label,
      tone: "exception",
      detailSubtitle: isPreHandoverException
        ? "Courier pickup encountered a scheduling exception and is being re-attempted."
        : "Courier reported an exception scan. See the latest scan event below.",
      hasHandoverToCourier: !isPreHandoverException && Boolean(order.awb_code || order.awb_number),
      isCancelled: false,
      isReturnedOrRto: false,
      isDelivered: false,
      stepIndex: normalized.stepIndex,
    };
  }

  if (normalized.stage === "delivered") {
    return {
      filterCategory: "delivered",
      badgeLabel: "Delivered",
      tone: "delivered",
      detailSubtitle: "Package delivered to your delivery address.",
      hasHandoverToCourier: true,
      isCancelled: false,
      isReturnedOrRto: false,
      isDelivered: true,
      stepIndex: 6,
    };
  }

  if (
    normalized.stage === "out_for_delivery" ||
    normalized.stage === "in_transit" ||
    normalized.stage === "shipped"
  ) {
    return {
      filterCategory: "shipped",
      badgeLabel: normalized.label,
      tone: "in_transit",
      detailSubtitle:
        normalized.stage === "out_for_delivery"
          ? "Your parcel is out for delivery with the local courier executive."
          : order.current_tracking_location
            ? `Currently at ${order.current_tracking_location}.`
            : "Handed over to courier partner.",
      hasHandoverToCourier: true,
      isCancelled: false,
      isReturnedOrRto: false,
      isDelivered: false,
      stepIndex: normalized.stepIndex,
    };
  }

  // Confirmed / Processing / Ready to ship (pre-handover states)
  const pickupLower = (order.pickup_status || "").trim().toLowerCase();
  const preHandoverLabel =
    pickupLower === "scheduled" || shipStatusLower.includes("pickup_scheduled")
      ? "Pickup scheduled"
      : shipStatusLower === "packed" || orderStatusLower === "packed"
        ? "Packed"
        : normalized.stage === "ready_to_ship"
          ? "Ready for dispatch"
          : normalized.stage === "processing"
            ? "Processing"
            : "Order confirmed";

  return {
    filterCategory: "processing",
    badgeLabel: preHandoverLabel,
    tone: "processing",
    detailSubtitle:
      preHandoverLabel === "Pickup scheduled" || preHandoverLabel === "Ready for dispatch"
        ? "Packed and scheduled for courier pickup."
        : "Order confirmed and being prepared at our dispatch studio.",
    hasHandoverToCourier: false,
    isCancelled: false,
    isReturnedOrRto: false,
    isDelivered: false,
    stepIndex: normalized.stepIndex,
  };
}

export function formatOrderStatusLabel(status?: string | null): string {
  const s = (status || "").trim().toLowerCase();
  switch (s) {
    case "pending_payment":
      return "Payment Pending";
    case "confirmed":
      return "Confirmed";
    case "processing":
      return "Processing";
    case "packed":
      return "Packed";
    case "shipped":
      return "Shipped";
    case "delivered":
      return "Delivered";
    case "cancelled":
      return "Cancelled";
    case "refunded":
      return "Refunded";
    case "returned":
      return "Returned";
    default:
      return s ? s.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()) : "Confirmed";
  }
}

export function formatShipmentStatusLabel(
  order: Pick<CustomerOrderSummaryDTO, "status" | "shipment_status" | "pickup_status">,
): string {
  const s = (order.shipment_status || "").trim().toLowerCase();
  if (!s || s === "unfulfilled") {
    const orderLower = (order.status || "").trim().toLowerCase();
    if (orderLower === "cancelled" || orderLower === "refunded") return "Not Dispatched";
    if ((order.pickup_status || "").trim().toLowerCase() === "scheduled") return "Pickup Scheduled";
    return "Awaiting Dispatch";
  }
  const classified = classifyCourierScanMilestone(s);
  if (classified.key !== "order_placed") return classified.label;
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

export function filterCustomerOrders(
  orders: ReadonlyArray<CustomerOrderSummaryDTO>,
  filter: MyOrdersFilterKey,
): CustomerOrderSummaryDTO[] {
  if (filter === "all") return [...orders];
  if (filter === "out_for_delivery") {
    return orders.filter(
      (order) =>
        normalizeCustomerTrackingStage(order.status, order.shipment_status).stage ===
        "out_for_delivery",
    );
  }
  return orders.filter((order) => resolveOrderDisplayState(order).filterCategory === filter);
}

export function formatPaymentPresentation(
  paymentMethod?: string | null,
  paymentStatus?: string | null,
  razorpayPaymentId?: string | null,
): PaymentPresentation {
  const method = (paymentMethod || "").trim().toLowerCase();
  const status = (paymentStatus || "").trim().toLowerCase();
  const isCod = method === "cod" || method === "cash_on_delivery" || status === "cod_pending";

  if (isCod) {
    const isCollected = status === "paid" || status === "collected" || status === "remitted";
    const isCancelled = status === "cancelled";
    return {
      methodLabel: "Cash on Delivery",
      statusLabel: isCollected ? "Collected" : isCancelled ? "Cancelled" : "Pay on Delivery (COD)",
      isPaidVerified: isCollected,
      isCod: true,
      isFailed: false,
      isRefunded: status === "refunded",
      referenceText: null,
    };
  }

  const isPaid = status === "paid" || status === "captured" || status === "verified";
  const isRefunded = status === "refunded";
  const isFailed = status === "failed" || status === "cancelled";
  const cleanRef = asNonEmptyString(razorpayPaymentId);

  return {
    methodLabel: "Secure Online Payment",
    statusLabel: isPaid
      ? "Paid · Verified"
      : isRefunded
        ? "Refunded"
        : isFailed
          ? "Payment Failed"
          : "Verification Pending",
    isPaidVerified: isPaid,
    isCod: false,
    isFailed,
    isRefunded,
    referenceText: cleanRef ? `Ref ${cleanRef}` : null,
  };
}

function eventSortTimestamp(ev: Pick<TrackingEventDTO, "event_time" | "created_at">): number {
  const raw = ev.event_time || ev.created_at;
  if (!raw) return 0;
  const ts = new Date(raw).getTime();
  return Number.isFinite(ts) ? ts : 0;
}

function buildEventDedupKey(ev: TrackingEventDTO): string {
  const awb = (ev.awb_number || "").trim().toUpperCase();
  const status = (ev.status || ev.current_status || "").trim().toLowerCase();
  const location = (ev.location || ev.status_location || "").trim().toLowerCase();
  const time = ev.event_time || "";
  const details = (ev.details || ev.activity || "").trim().toLowerCase();
  if (time) {
    return `${awb}|${status}|${location}|${time}`;
  }
  return ev.id || `${awb}|${status}|${location}|${details}`;
}

/**
 * Merges incoming Shiprocket webhook / API events into an existing event list
 * strictly removing duplicates and preserving newest-first real scan order.
 */
export function mergeDeduplicatedTrackingEvents(
  existing: ReadonlyArray<TrackingEventDTO>,
  incoming: ReadonlyArray<TrackingEventDTO>,
): TrackingEventDTO[] {
  const byKey = new Map<string, TrackingEventDTO>();

  for (const ev of [...incoming, ...existing]) {
    const classified =
      ev.classified_label && ev.classified_key
        ? {
            key: ev.classified_key,
            label: ev.classified_label,
            category: ev.category || "milestone",
            isException: Boolean(ev.is_exception),
          }
        : classifyCourierScanMilestone(ev.status || ev.current_status, ev.details || ev.activity);

    const enriched: TrackingEventDTO = {
      ...ev,
      classified_key: classified.key,
      classified_label: classified.label,
      category: classified.category,
      is_exception: classified.isException,
    };

    const key = buildEventDedupKey(enriched);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, enriched);
    } else if (!prev.details && enriched.details) {
      byKey.set(key, enriched);
    }
  }

  return Array.from(byKey.values()).sort((a, b) => eventSortTimestamp(b) - eventSortTimestamp(a));
}

export function safeTrackingCarrierUrl(url?: string | null): string | null {
  return sanitizeCarrierUrl(url);
}

export function formatOrderDate(value?: string | null): string | null {
  if (!value) return null;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatOrderDateTime(value?: string | null): string | null {
  if (!value) return null;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
