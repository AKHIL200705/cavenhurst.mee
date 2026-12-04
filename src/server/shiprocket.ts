import { timingSafeEqual, createHash } from "node:crypto";
import { PRODUCTS } from "@/lib/products";
import {
  DEFAULT_PACKAGING_WEIGHT_GRAMS,
  applyCourierMinimumSlab,
  calculateVolumetricWeightKg,
  gramsToKilograms,
} from "@/lib/weights";
import {
  classifyCourierScanMilestone,
  SHIPROCKET_COURIER_STATUS_IDS,
  sanitizeCarrierUrl,
} from "@/lib/tracking";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";
import { getRedis } from "@/server/redis";
import { extractErrorMessage, logStructuredServerError } from "./logger";
import {
  buildCustomerTrackingNotificationCopy,
  notifyOrderShippingMilestone,
  type ShippingNotificationEventKey,
} from "./notifications";
import { resolveServerOrderParcelWeight } from "./parcel-weight";
import type { Database, Json } from "@/integrations/supabase/types";

export type OrderTrackingStage =
  | "confirmed"
  | "processing"
  | "ready_to_ship"
  | "shipped"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "cancelled"
  | "rto";

export interface ShiprocketConfig {
  baseUrl: string;
  email?: string | undefined;
  password?: string | undefined;
  webhookSecret?: string | undefined;
  pickupPincode: string;
  pickupLocation?: string | undefined;
  channelId?: number | undefined;
}

export interface CourierOption {
  courierCompanyId: number;
  courierName: string;
  rate: number;
  freightCharge: number;
  codCharges: number;
  etd: string;
  estimatedDeliveryDays: number | null;
  codSupported: boolean;
  rating: number | null;
  isRecommended: boolean;
  minWeightKg?: number | null | undefined;
  actualWeightKg?: number | undefined;
  volumetricWeightKg?: number | undefined;
  chargeableWeightKg?: number | undefined;
  slabApplied?: boolean | undefined;
}

export interface ServiceabilityCheckParams {
  pickupPincode?: string | undefined;
  deliveryPincode: string;
  paymentMode: "prepaid" | "cod";
  weightGrams?: number | undefined;
  weightKg?: number | undefined;
  lengthCm?: number | undefined;
  breadthCm?: number | undefined;
  heightCm?: number | undefined;
  courierMinSlabKg?: number | undefined;
  declaredValue?: number | undefined;
  courierCompanyId?: number | undefined;
}

export interface ServiceabilityResult {
  valid: boolean;
  serviceable: boolean;
  providerStatus: "connected" | "pending_credentials";
  pickupPincode: string;
  deliveryPincode: string;
  actualWeightGrams?: number | undefined;
  actualWeightKg?: number | undefined;
  volumetricWeightKg?: number | undefined;
  chargeableWeightKg?: number | undefined;
  packagingWeightGrams?: number | undefined;
  estimatedDays?: number | undefined;
  estimatedDelivery?: string | undefined;
  courier?: string | undefined;
  courierPartner?: string | undefined;
  courierCompanyId?: number | undefined;
  shippingCharge?: number | undefined;
  codAvailable?: boolean | undefined;
  couriers?: CourierOption[] | undefined;
  message: string;
}

export interface CreateShipmentAddressInput {
  line1: string;
  line2?: string | undefined;
  city: string;
  state: string;
  pincode: string;
  country?: string | undefined;
}

export interface CreateShipmentParams {
  orderId: string;
  orderNumber: string;
  userId?: string | undefined;
  customerId?: string | undefined;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress?: CreateShipmentAddressInput | undefined;
  address?: CreateShipmentAddressInput | undefined;
  items: Array<{
    productId?: string | undefined;
    slug?: string | undefined;
    productSlug?: string | undefined;
    name: string;
    sku?: string | undefined;
    size?: string | undefined;
    color?: string | undefined;
    qty: number;
    price: number;
    gsm?: number | undefined;
    weightGrams?: number | undefined;
  }>;
  paymentMode: "prepaid" | "cod";
  subTotal?: number | undefined;
  codAmount?: number | undefined;
  shippingCharge?: number | undefined;
  discount?: number | undefined;
  weightGrams?: number | undefined;
  packagingWeightGrams?: number | undefined;
  lengthCm?: number | undefined;
  breadthCm?: number | undefined;
  heightCm?: number | undefined;
  volumetricWeightKg?: number | undefined;
  courierMinSlabKg?: number | undefined;
  packageType?: string | undefined;
  courierCompanyId?: number | undefined;
  assignAwbImmediately?: boolean | undefined;
}

export interface TrackingOrderItemDTO {
  product_id?: string | number;
  title?: string;
  name?: string;
  qty: number;
  size?: string | null;
  color?: string | null;
  price?: number | null;
  image?: string | null;
}

export interface TrackingEventDTO {
  id: string;
  shipment_id: string | null;
  order_id: string | null;
  awb_number: string;
  status: string;
  current_status: string;
  location: string | null;
  status_location: string | null;
  details: string | null;
  activity: string | null;
  courier_scan_code?: string | null;
  classified_key?: string;
  classified_label?: string;
  category?: string;
  is_exception?: boolean;
  event_time: string | null;
  status_time: string | null;
  created_at: string;
}

export interface OrderStatusHistoryDTO {
  id: string;
  order_id: string;
  status: string;
  comment: string | null;
  changed_by: string | null;
  created_at: string | null;
}

export interface TrackingOrderDTO {
  id: string;
  order_number: string | null;
  status: string;
  payment_method: string | null;
  payment_status: string | null;
  shipment_status: string | null;
  awb_number: string | null;
  awb_code: string | null;
  courier_partner: string | null;
  courier_name: string | null;
  tracking_url: string | null;
  shipping_charge: number | null;
  subtotal?: number | null | undefined;
  discount?: number | null | undefined;
  shipping_fee?: number | null | undefined;
  total?: number | null | undefined;
  items?: TrackingOrderItemDTO[] | undefined;
  destination_city?: string | null | undefined;
  destination_state?: string | null | undefined;
  destination_pincode?: string | null | undefined;
  last_tracking_synced_at?: string | null | undefined;
  cod_remittance_status?: string | null | undefined;
  created_at: string;
  updated_at: string;
}

export interface TrackingShipmentDTO {
  id: string;
  order_id: string;
  order_number: string;
  provider: string;
  shiprocket_order_id: string | null;
  shiprocket_shipment_id: string | null;
  awb_number: string | null;
  awb_code: string | null;
  courier_partner: string | null;
  courier_name: string | null;
  status: string;
  shipment_status: string | null;
  shipment_status_id?: number | null;
  pickup_status: string | null;
  pickup_pincode: string;
  delivery_pincode: string;
  shiprocket_origin?: string | null;
  shiprocket_destination?: string | null;
  current_tracking_location?: string | null;
  shipping_charge: number | null;
  estimated_delivery: string | null;
  pickup_date?: string | null;
  delivered_date?: string | null;
  actual_delivery_date?: string | null;
  last_tracking_synced_at?: string | null;
  ndr_status?: string | null;
  ndr_reason?: string | null;
  ndr_attempts?: number | null;
  cod_remittance_status?: string | null;
  cod_remitted_at?: string | null;
  cod_remittance_reference?: string | null;
  tracking_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface TrackOrderResponseDTO {
  found: boolean;
  providerStatus: "connected" | "pending_credentials";
  message?: string | undefined;
  order?: TrackingOrderDTO | null | undefined;
  shipment?: TrackingShipmentDTO | null | undefined;
  trackingStage?: OrderTrackingStage | undefined;
  trackingStageLabel?: string | undefined;
  trackingException?: { key: string; label: string } | null | undefined;
  lastSyncedAt?: string | null | undefined;
  syncSource?: "live" | "cached" | "database" | undefined;
  events: TrackingEventDTO[];
  history: OrderStatusHistoryDTO[];
}

export interface ShipmentResponse {
  success: boolean;
  providerStatus: "connected" | "pending_credentials";
  idempotentReplay?: boolean | undefined;
  shipmentId?: string | undefined;
  shiprocketOrderId?: string | undefined;
  shiprocketShipmentId?: string | undefined;
  awbNumber?: string | undefined;
  awbCode?: string | undefined;
  courierPartner?: string | undefined;
  courierName?: string | undefined;
  courierCompanyId?: number | undefined;
  labelUrl?: string | undefined;
  manifestUrl?: string | undefined;
  trackingUrl?: string | undefined;
  pickupStatus?: string | undefined;
  shippingCharge?: number | undefined;
  packageWeightKg?: number | undefined;
  actualWeightKg?: number | undefined;
  volumetricWeightKg?: number | undefined;
  chargeableWeightKg?: number | undefined;
  shipmentStatus?: string | undefined;
  awbWarning?: string | undefined;
  error?: string | undefined;
}

export interface DispatchSettingsSnapshot {
  pickupPincode: string;
  pickupLocation: string;
  companyName: string;
  defaultWeightGrams: number;
  packagingWeightGrams: number;
  defaultLengthCm: number;
  defaultBreadthCm: number;
  defaultHeightCm: number;
  packageType: string;
  codEnabled: boolean;
}

export const SHIPROCKET_DEFAULTS = {
  BASE_URL: "https://apiv2.shiprocket.in/v1/external",
  PICKUP_PINCODE: "521212",
  DEFAULT_WEIGHT_GRAMS: 500,
  PACKAGING_WEIGHT_GRAMS: DEFAULT_PACKAGING_WEIGHT_GRAMS,
  DEFAULT_LENGTH_CM: 30,
  DEFAULT_BREADTH_CM: 25,
  DEFAULT_HEIGHT_CM: 4,
  DEFAULT_PACKAGE_TYPE: "One packed T-shirt",
  TOKEN_TTL_MS: 9 * 24 * 60 * 60 * 1000, // 9 days (Shiprocket tokens expire after 10 days)
  TOKEN_REDIS_KEY: "shiprocket:auth:token",
} as const;

let cachedAuthToken: string | null = null;
let cachedAuthEmail: string | null = null;
let cachedAuthExpiresAt = 0;
let inFlightLoginPromise: Promise<string> | null = null;
let cachedPickupLocation: { email: string; name: string; expiresAt: number } | null = null;

function cleanEnvValue(value: string | undefined): string {
  return (value || "").replace(/^["']|["']$/g, "").trim();
}

/**
 * Resets in-memory Shiprocket auth and pickup caches (primarily for test isolation).
 */
export function resetShiprocketCaches(): void {
  cachedAuthToken = null;
  cachedAuthEmail = null;
  cachedAuthExpiresAt = 0;
  inFlightLoginPromise = null;
  cachedPickupLocation = null;
}

/**
 * Reads sanitized Shiprocket configuration strictly from server environment variables.
 */
export function getShiprocketConfig(): ShiprocketConfig {
  const baseUrl = cleanEnvValue(process.env["SHIPROCKET_API_BASE"]) || SHIPROCKET_DEFAULTS.BASE_URL;
  const email = cleanEnvValue(process.env["SHIPROCKET_EMAIL"]) || undefined;
  const password = cleanEnvValue(process.env["SHIPROCKET_PASSWORD"]) || undefined;
  const webhookSecret = cleanEnvValue(process.env["SHIPROCKET_WEBHOOK_SECRET"]) || undefined;
  const pickupPincode =
    cleanEnvValue(process.env["SHIPROCKET_PICKUP_PINCODE"]) || SHIPROCKET_DEFAULTS.PICKUP_PINCODE;
  const pickupLocation = cleanEnvValue(process.env["SHIPROCKET_PICKUP_LOCATION"]) || undefined;
  const rawChannel = cleanEnvValue(process.env["SHIPROCKET_CHANNEL_ID"]);
  const channelId = rawChannel && /^\d+$/.test(rawChannel) ? Number(rawChannel) : undefined;

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    email,
    password,
    webhookSecret,
    pickupPincode,
    pickupLocation,
    channelId,
  };
}

/**
 * Checks whether Shiprocket API login credentials exist in server environment variables.
 */
export function isShiprocketConfigured(): boolean {
  const config = getShiprocketConfig();
  return Boolean(config.email && config.password);
}

export function isShiprocketDryRun(): boolean {
  return cleanEnvValue(process.env["E2E_DRY_RUN_SHIPROCKET"]) === "true";
}

function getShiprocketMutationBlockReason(actionLabel: string): {
  providerStatus: "connected" | "pending_credentials";
  error: string;
} | null {
  const configured = isShiprocketConfigured();
  if (isShiprocketDryRun()) {
    return {
      providerStatus: configured ? "connected" : "pending_credentials",
      error: `Shiprocket ${actionLabel} skipped in E2E dry-run mode.`,
    };
  }
  if (!configured) {
    return {
      providerStatus: "pending_credentials",
      error:
        "Shiprocket API credentials are not configured. Set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD to create live shipments.",
    };
  }
  return null;
}

/**
 * Validates standard 6-digit Indian pincode format (first digit 1-9).
 */
export function isValidIndianPincode(pincode: string): boolean {
  return /^[1-9]\d{5}$/.test(pincode.trim());
}

/**
 * Normalizes a tracking/shipment status string or numeric Shiprocket status ID
 * into canonical storefront stages and specific shipment statuses without fabricating events.
 */
export function mapShiprocketStatus(rawStatus: string | number | null | undefined): {
  stage: OrderTrackingStage;
  shipmentStatus: string;
  label: string;
} {
  const rawStr = String(rawStatus ?? "").trim();
  const numericId = /^\d+$/.test(rawStr) ? Number(rawStr) : null;
  const fromStatusId = numericId !== null ? SHIPROCKET_COURIER_STATUS_IDS[numericId] : undefined;

  const normalizedInput = fromStatusId ? fromStatusId.status : rawStr;
  const raw = normalizedInput.trim().toUpperCase();
  const s = raw.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();

  if (s.includes("RTO DELIVERED") || raw === "18_RTO_DELIVERED") {
    return { stage: "rto", shipmentStatus: "rto_delivered", label: "RTO delivered" };
  }
  if (s.includes("RTO IN TRANSIT") || s.includes("RTO OFD") || s.includes("RETURN IN TRANSIT")) {
    return { stage: "rto", shipmentStatus: "rto_in_transit", label: "RTO in transit" };
  }
  if (s.includes("RTO") || s.includes("RETURN TO ORIGIN") || s === "RETURNED") {
    return { stage: "rto", shipmentStatus: "rto_initiated", label: "RTO initiated" };
  }
  if (s.includes("CANCEL")) {
    return { stage: "cancelled", shipmentStatus: "cancelled", label: "Cancelled" };
  }

  // Exceptions that keep shipment active (or held/delayed/NDR) — never collapse to Delivered
  const classified = classifyCourierScanMilestone(normalizedInput);
  if (classified.isException && classified.category === "exception") {
    return {
      stage: classified.key === "pickup_failed" ? "ready_to_ship" : "in_transit",
      shipmentStatus: classified.key,
      label: classified.label,
    };
  }

  if (s.includes("OUT FOR DELIVERY") || s === "OFD") {
    return {
      stage: "out_for_delivery",
      shipmentStatus: "out_for_delivery",
      label: "Out for delivery",
    };
  }
  if (
    s.includes("IN TRANSIT") ||
    s.includes("REACHED") ||
    s.includes("DESTINATION HUB") ||
    s.includes("ORIGIN HUB") ||
    s.includes("TRANSIT HUB") ||
    s.includes("DELIVERY CENTRE") ||
    s.includes("DELIVERY CENTER") ||
    s.includes("DISPATCHED") ||
    raw === "18_TRANSIT" ||
    raw === "20_TRANSIT"
  ) {
    return { stage: "in_transit", shipmentStatus: "in_transit", label: "In transit" };
  }
  if ((/\bDELIVERED\b/.test(s) && !s.includes("OUT")) || s === "DLVD") {
    return { stage: "delivered", shipmentStatus: "delivered", label: "Delivered" };
  }
  if (
    s.includes("PICKED UP") ||
    s.includes("SHIPPED") ||
    s.includes("HANDED OVER") ||
    s.includes("PICKUP COMPLETED")
  ) {
    return { stage: "shipped", shipmentStatus: "shipped", label: "Shipped" };
  }
  if (
    s.includes("READY TO SHIP") ||
    s.includes("READY FOR DISPATCH") ||
    s.includes("PICKUP SCHEDULED") ||
    s.includes("PICKUP QUEUED") ||
    s.includes("PICKUP BOOKED") ||
    s.includes("PICKUP GENERATED") ||
    s.includes("OUT FOR PICKUP") ||
    s.includes("MANIFEST") ||
    s.includes("AWB ASSIGNED") ||
    s.includes("LABEL GENERATED") ||
    s === "PACKED" ||
    s === "SHIPMENT CREATED"
  ) {
    return { stage: "ready_to_ship", shipmentStatus: "ready_to_ship", label: "Ready to ship" };
  }
  if (
    s === "NEW" ||
    s === "INVOICED" ||
    s.includes("PROCESS") ||
    s === "CREATED" ||
    s === "PENDING"
  ) {
    return { stage: "processing", shipmentStatus: "created", label: "Processing" };
  }
  return { stage: "confirmed", shipmentStatus: "confirmed", label: "Order confirmed" };
}

async function invalidateShiprocketTokenCache(): Promise<void> {
  cachedAuthToken = null;
  cachedAuthEmail = null;
  cachedAuthExpiresAt = 0;
  try {
    const redis = getRedis();
    if (redis) {
      await redis.del(SHIPROCKET_DEFAULTS.TOKEN_REDIS_KEY);
    }
  } catch {
    // Non-fatal if Redis unavailable
  }
}

/**
 * Generates or returns a cached Shiprocket Bearer token using SHIPROCKET_EMAIL & SHIPROCKET_PASSWORD.
 * Handles concurrent calls safely with an in-flight deduplication promise.
 */
export async function getShiprocketAuthToken(forceRefresh = false): Promise<string> {
  const config = getShiprocketConfig();
  if (!config.email || !config.password) {
    throw new Error(
      "Shiprocket API credentials are not configured. Set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD.",
    );
  }

  const now = Date.now();
  if (
    !forceRefresh &&
    cachedAuthToken &&
    cachedAuthEmail === config.email &&
    cachedAuthExpiresAt > now + 60_000
  ) {
    return cachedAuthToken;
  }

  if (!forceRefresh) {
    try {
      const redis = getRedis();
      if (redis) {
        const stored = await redis.get<{ token: string; email: string; expiresAt: number }>(
          SHIPROCKET_DEFAULTS.TOKEN_REDIS_KEY,
        );
        if (
          stored &&
          typeof stored.token === "string" &&
          stored.email === config.email &&
          Number(stored.expiresAt) > now + 60_000
        ) {
          cachedAuthToken = stored.token;
          cachedAuthEmail = stored.email;
          cachedAuthExpiresAt = Number(stored.expiresAt);
          return stored.token;
        }
      }
    } catch {
      // Fall back to fresh API login if Redis fails
    }
  }

  if (inFlightLoginPromise) {
    return inFlightLoginPromise;
  }

  inFlightLoginPromise = (async () => {
    try {
      const response = await fetch(`${config.baseUrl}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          email: config.email,
          password: config.password,
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const payloadText = await response.text();
      let payload: Record<string, unknown> = {};
      try {
        payload = payloadText ? (JSON.parse(payloadText) as Record<string, unknown>) : {};
      } catch {
        payload = {};
      }

      if (response.status === 401 || response.status === 403) {
        await invalidateShiprocketTokenCache();
        throw new Error(
          "Shiprocket authentication failed. Verify SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD API user credentials.",
        );
      }
      if (response.status === 429) {
        throw new Error(
          "Shiprocket authentication rate limit reached. Please retry in a few moments.",
        );
      }
      if (!response.ok || typeof payload["token"] !== "string" || !payload["token"]) {
        const safeMsg =
          typeof payload["message"] === "string" ? payload["message"] : `HTTP ${response.status}`;
        throw new Error(`Shiprocket login failed: ${safeMsg}`);
      }

      const token = payload["token"];
      const expiresAt = Date.now() + SHIPROCKET_DEFAULTS.TOKEN_TTL_MS;
      cachedAuthToken = token;
      cachedAuthEmail = config.email || null;
      cachedAuthExpiresAt = expiresAt;

      try {
        const redis = getRedis();
        if (redis) {
          await redis.set(
            SHIPROCKET_DEFAULTS.TOKEN_REDIS_KEY,
            { token, email: config.email, expiresAt },
            { ex: Math.floor(SHIPROCKET_DEFAULTS.TOKEN_TTL_MS / 1000) },
          );
        }
      } catch {
        // Ignore Redis write failures
      }

      return token;
    } finally {
      inFlightLoginPromise = null;
    }
  })();

  return inFlightLoginPromise;
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractShiprocketError(payload: Record<string, unknown> | null, fallback: string): string {
  if (!payload) return fallback;
  if (typeof payload["message"] === "string" && payload["message"].trim()) {
    return payload["message"].trim();
  }
  const errors = payload["errors"];
  if (errors && typeof errors === "object") {
    const firstVal = Object.values(errors as Record<string, unknown>).find((v) =>
      Array.isArray(v) ? typeof v[0] === "string" : typeof v === "string",
    );
    if (Array.isArray(firstVal) && typeof firstVal[0] === "string") {
      return firstVal[0];
    }
    if (typeof firstVal === "string") {
      return firstVal;
    }
  }
  return fallback;
}

/**
 * Executes an authenticated Shiprocket API request with automatic token refresh on 401
 * and bounded backoff retry on 429 / transient 502-503 rate limits.
 */
async function shiprocketRequest<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    query?: Record<string, string | number | undefined>;
    body?: unknown;
  } = {},
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const config = getShiprocketConfig();
  const method = options.method || "GET";
  const url = new URL(`${config.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }

  let refreshedToken = false;
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const token = await getShiprocketAuthToken(refreshedToken);
    const response = await fetch(url.toString(), {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });

    if (response.status === 401 && !refreshedToken) {
      await invalidateShiprocketTokenCache();
      refreshedToken = true;
      continue;
    }

    if (
      (response.status === 429 || response.status === 502 || response.status === 503) &&
      attempt < maxAttempts
    ) {
      const retryAfterRaw = response.headers.get("retry-after");
      const retrySec = retryAfterRaw && /^\d+$/.test(retryAfterRaw) ? Number(retryAfterRaw) : 0;
      const waitMs = Math.min(2000, Math.max(250, retrySec ? retrySec * 1000 : attempt * 450));
      await delayMs(waitMs);
      continue;
    }

    const rawText = await response.text();
    let parsed: Record<string, unknown> | null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: parsed as T | null,
        error: extractShiprocketError(parsed, `Shiprocket API error (${response.status})`),
      };
    }

    return {
      ok: true,
      status: response.status,
      data: parsed as T | null,
    };
  }

  return {
    ok: false,
    status: 429,
    data: null,
    error: "Shiprocket API request exhausted retry attempts.",
  };
}

/**
 * Loads store logistics settings from Supabase shipping_settings with safe defaults.
 */
export async function loadDispatchSettings(): Promise<DispatchSettingsSnapshot> {
  const config = getShiprocketConfig();
  const fallback: DispatchSettingsSnapshot = {
    pickupPincode: config.pickupPincode || SHIPROCKET_DEFAULTS.PICKUP_PINCODE,
    pickupLocation: config.pickupLocation || "Primary",
    companyName: "CAVENHURST",
    defaultWeightGrams: SHIPROCKET_DEFAULTS.DEFAULT_WEIGHT_GRAMS,
    packagingWeightGrams: SHIPROCKET_DEFAULTS.PACKAGING_WEIGHT_GRAMS,
    defaultLengthCm: SHIPROCKET_DEFAULTS.DEFAULT_LENGTH_CM,
    defaultBreadthCm: SHIPROCKET_DEFAULTS.DEFAULT_BREADTH_CM,
    defaultHeightCm: SHIPROCKET_DEFAULTS.DEFAULT_HEIGHT_CM,
    packageType: SHIPROCKET_DEFAULTS.DEFAULT_PACKAGE_TYPE,
    codEnabled: true,
  };

  try {
    const sql = getDb();
    let row: Record<string, unknown> | null = null;
    if (sql) {
      const rows = await sql<Array<Record<string, unknown>>>`
        SELECT pickup_pincode, pickup_address_name, shiprocket_pickup_location,
               default_package_weight_grams, packaging_weight_grams,
               default_length_cm, default_breadth_cm,
               default_height_cm, package_type, cod_enabled
        FROM public.shipping_settings
        WHERE id = 'default'
        LIMIT 1
      `;
      row = rows?.[0] || null;
    } else {
      const { data } = await supabaseAdmin
        .from("shipping_settings")
        .select(
          "pickup_pincode, pickup_address_name, shiprocket_pickup_location, default_package_weight_grams, packaging_weight_grams, default_length_cm, default_breadth_cm, default_height_cm, package_type, cod_enabled",
        )
        .eq("id", "default")
        .maybeSingle();
      row = (data as Record<string, unknown> | null) || null;
    }

    if (!row) return fallback;
    const rawPkgWeight = row["packaging_weight_grams"];
    const packagingWeightGrams =
      rawPkgWeight !== undefined &&
      rawPkgWeight !== null &&
      Number.isFinite(Number(rawPkgWeight)) &&
      Number(rawPkgWeight) >= 0
        ? Math.round(Number(rawPkgWeight))
        : fallback.packagingWeightGrams;
    return {
      pickupPincode:
        cleanEnvValue(row["pickup_pincode"] as string | undefined) || fallback.pickupPincode,
      pickupLocation:
        config.pickupLocation ||
        cleanEnvValue(row["shiprocket_pickup_location"] as string | undefined) ||
        cleanEnvValue(row["pickup_address_name"] as string | undefined) ||
        fallback.pickupLocation,
      companyName:
        cleanEnvValue(row["pickup_address_name"] as string | undefined) || fallback.companyName,
      defaultWeightGrams:
        Number(row["default_package_weight_grams"]) || fallback.defaultWeightGrams,
      packagingWeightGrams,
      defaultLengthCm: Number(row["default_length_cm"]) || fallback.defaultLengthCm,
      defaultBreadthCm: Number(row["default_breadth_cm"]) || fallback.defaultBreadthCm,
      defaultHeightCm: Number(row["default_height_cm"]) || fallback.defaultHeightCm,
      packageType: cleanEnvValue(row["package_type"] as string | undefined) || fallback.packageType,
      codEnabled: row["cod_enabled"] !== false,
    };
  } catch {
    return fallback;
  }
}

/**
 * Resolves the exact Shiprocket warehouse pickup_location nickname for adhoc order creation.
 * Validates configured/stored nicknames against Shiprocket's registered pickup addresses so
 * mismatched defaults (e.g. "Primary" vs "Home") never cause order creation errors.
 */
async function resolvePickupLocationNickname(
  settings: DispatchSettingsSnapshot,
  forceRefresh = false,
): Promise<string> {
  const config = getShiprocketConfig();
  const preferredLocation = cleanEnvValue(config.pickupLocation || settings.pickupLocation);
  const emailKey = config.email || "";

  if (
    !forceRefresh &&
    cachedPickupLocation &&
    cachedPickupLocation.email === emailKey &&
    cachedPickupLocation.expiresAt > Date.now()
  ) {
    return cachedPickupLocation.name;
  }

  if (isShiprocketConfigured()) {
    try {
      const res = await shiprocketRequest<{
        data?:
          | {
              shipping_address?: Array<Record<string, unknown>>;
            }
          | Array<Record<string, unknown>>;
      }>("/settings/company/pickup");

      const rawData = res.data?.data;
      const addresses = Array.isArray(rawData)
        ? rawData
        : Array.isArray(rawData?.shipping_address)
          ? rawData.shipping_address
          : [];

      if (addresses.length > 0) {
        const byEnvName = preferredLocation
          ? addresses.find(
              (a) =>
                String(a["pickup_location"] || "")
                  .trim()
                  .toLowerCase() === preferredLocation.toLowerCase(),
            )
          : undefined;
        const byPincode = addresses.find(
          (a) => String(a["pin_code"] || a["pincode"] || "").trim() === settings.pickupPincode,
        );
        const primary = addresses.find(
          (a) => a["is_primary_location"] === 1 || a["is_primary_location"] === true,
        );
        const chosen = byEnvName || byPincode || primary || addresses[0];
        const label =
          chosen && typeof chosen["pickup_location"] === "string"
            ? chosen["pickup_location"].trim()
            : "";
        if (label) {
          cachedPickupLocation = {
            email: emailKey,
            name: label,
            expiresAt: Date.now() + 60 * 60 * 1000,
          };
          return label;
        }
      }
    } catch {
      // Fall back safely to stored pickupLocation
    }
  }

  return preferredLocation || "Primary";
}

function splitCustomerName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return { firstName: parts[0] || "Customer", lastName: "." };
  }
  return {
    firstName: parts[0] || "Customer",
    lastName: parts.slice(1).join(" "),
  };
}

function normalizePhone10(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits.padStart(10, "9");
}

function formatShiprocketOrderDate(date = new Date()): string {
  return date.toISOString().replace("T", " ").slice(0, 19);
}

/**
 * Checks courier serviceability & live shipping rates from Shiprocket API.
 * Never invents fake delivery dates or fabricated courier prices when offline/unconfigured.
 */
export async function checkShiprocketServiceability(
  params: ServiceabilityCheckParams,
): Promise<ServiceabilityResult> {
  const cleanDelivery = params.deliveryPincode.trim();
  const settings = await loadDispatchSettings();
  const pickupPincode = (params.pickupPincode || settings.pickupPincode).trim();
  const configured = isShiprocketConfigured();

  if (!isValidIndianPincode(cleanDelivery)) {
    return {
      valid: false,
      serviceable: false,
      providerStatus: configured ? "connected" : "pending_credentials",
      pickupPincode,
      deliveryPincode: cleanDelivery,
      message: "Invalid Indian pincode. Please enter a 6-digit pincode.",
    };
  }

  if (params.paymentMode === "cod" && !settings.codEnabled) {
    return {
      valid: true,
      serviceable: false,
      providerStatus: configured ? "connected" : "pending_credentials",
      pickupPincode,
      deliveryPincode: cleanDelivery,
      codAvailable: false,
      message: "Cash on Delivery is currently disabled by store settings.",
    };
  }

  if (!configured) {
    return {
      valid: true,
      serviceable: true,
      providerStatus: "pending_credentials",
      pickupPincode,
      deliveryPincode: cleanDelivery,
      codAvailable: params.paymentMode === "cod" ? settings.codEnabled : true,
      couriers: [],
      message: `PIN ${cleanDelivery} format is valid. Live courier rates and delivery estimates will display once Shiprocket credentials are configured.`,
    };
  }

  try {
    const rawWeightGrams =
      params.weightGrams && params.weightGrams > 0
        ? Math.round(params.weightGrams)
        : params.weightKg && params.weightKg > 0
          ? Math.round(params.weightKg * 1000)
          : settings.defaultWeightGrams;
    const actualWeightKg = gramsToKilograms(rawWeightGrams);
    const lengthCm = params.lengthCm || settings.defaultLengthCm;
    const breadthCm = params.breadthCm || settings.defaultBreadthCm;
    const heightCm = params.heightCm || settings.defaultHeightCm;
    const volumetricWeightKg = calculateVolumetricWeightKg({ lengthCm, breadthCm, heightCm });
    const baseSlab = applyCourierMinimumSlab({
      actualWeightKg,
      volumetricWeightKg,
      courierMinSlabKg: params.courierMinSlabKg,
    });
    const isCod = params.paymentMode === "cod" ? 1 : 0;

    const res = await shiprocketRequest<{
      status?: number;
      data?: {
        recommended_courier_company_id?: number;
        available_courier_companies?: Array<Record<string, unknown>>;
      };
    }>("/courier/serviceability/", {
      method: "GET",
      query: {
        pickup_postcode: pickupPincode,
        delivery_postcode: cleanDelivery,
        weight: actualWeightKg,
        cod: isCod,
        declared_value: params.declaredValue ? Math.round(params.declaredValue) : undefined,
        length: lengthCm,
        breadth: breadthCm,
        height: heightCm,
      },
    });

    if (!res.ok) {
      return {
        valid: true,
        serviceable: false,
        providerStatus: "connected",
        pickupPincode,
        deliveryPincode: cleanDelivery,
        actualWeightGrams: rawWeightGrams,
        actualWeightKg,
        volumetricWeightKg,
        chargeableWeightKg: baseSlab.chargeableWeightKg,
        packagingWeightGrams: settings.packagingWeightGrams,
        couriers: [],
        message: res.error || "Shiprocket serviceability check failed.",
      };
    }

    const recommendedId = Number(res.data?.data?.recommended_courier_company_id || 0);
    const rawList = Array.isArray(res.data?.data?.available_courier_companies)
      ? res.data.data.available_courier_companies
      : [];

    const mappedCouriers: CourierOption[] = rawList
      .filter((c) => {
        if (isCod === 1) {
          const codFlag = c["cod"];
          return codFlag === 1 || codFlag === true || codFlag === "1";
        }
        return true;
      })
      .map((c) => {
        const companyId = Number(c["courier_company_id"] || c["id"] || 0);
        const rate = Number(c["rate"] ?? c["freight_charge"] ?? 0);
        const freightCharge = Number(c["freight_charge"] ?? rate);
        const codCharges = Number(c["cod_charges"] ?? 0);
        const estDaysRaw = Number(c["estimated_delivery_days"] || 0);
        const etd = String(c["etd"] || "").trim();
        const rawMinSlab = Number(c["min_weight"] ?? 0);
        const courierMinSlabKg =
          Number.isFinite(rawMinSlab) && rawMinSlab > 0 ? Number(rawMinSlab.toFixed(3)) : null;
        const slab = applyCourierMinimumSlab({
          actualWeightKg,
          volumetricWeightKg,
          courierMinSlabKg,
        });
        return {
          courierCompanyId: companyId,
          courierName: String(c["courier_name"] || "Shiprocket Courier").trim(),
          rate: Number.isFinite(rate) ? rate : 0,
          freightCharge: Number.isFinite(freightCharge) ? freightCharge : 0,
          codCharges: Number.isFinite(codCharges) ? codCharges : 0,
          etd,
          estimatedDeliveryDays:
            Number.isFinite(estDaysRaw) && estDaysRaw > 0 ? Math.round(estDaysRaw) : null,
          codSupported: c["cod"] === 1 || c["cod"] === true || c["cod"] === "1",
          rating: typeof c["rating"] === "number" ? c["rating"] : null,
          isRecommended: companyId > 0 && companyId === recommendedId,
          minWeightKg: courierMinSlabKg,
          actualWeightKg,
          volumetricWeightKg,
          chargeableWeightKg: slab.chargeableWeightKg,
          slabApplied: slab.slabApplied,
        };
      })
      .filter((c) => c.courierCompanyId > 0 && c.rate >= 0);

    mappedCouriers.sort((a, b) => {
      if (a.isRecommended && !b.isRecommended) return -1;
      if (!a.isRecommended && b.isRecommended) return 1;
      return a.rate - b.rate;
    });

    if (mappedCouriers.length === 0) {
      return {
        valid: true,
        serviceable: false,
        providerStatus: "connected",
        pickupPincode,
        deliveryPincode: cleanDelivery,
        actualWeightGrams: rawWeightGrams,
        actualWeightKg,
        volumetricWeightKg,
        chargeableWeightKg: baseSlab.chargeableWeightKg,
        packagingWeightGrams: settings.packagingWeightGrams,
        codAvailable: params.paymentMode === "cod" ? false : undefined,
        couriers: [],
        message:
          params.paymentMode === "cod"
            ? "Cash on Delivery is not serviceable at this pincode via Shiprocket couriers."
            : "This delivery pincode is currently not serviceable by Shiprocket couriers.",
      };
    }

    const selected =
      (params.courierCompanyId
        ? mappedCouriers.find((c) => c.courierCompanyId === params.courierCompanyId)
        : undefined) || mappedCouriers[0];

    if (!selected) {
      return {
        valid: true,
        serviceable: false,
        providerStatus: "connected",
        pickupPincode,
        deliveryPincode: cleanDelivery,
        actualWeightGrams: rawWeightGrams,
        actualWeightKg,
        volumetricWeightKg,
        chargeableWeightKg: baseSlab.chargeableWeightKg,
        packagingWeightGrams: settings.packagingWeightGrams,
        couriers: [],
        message: "No serviceable Shiprocket courier partners found for this route.",
      };
    }

    const shippingCharge = Math.round(selected.rate);
    const estDays = selected.estimatedDeliveryDays ?? undefined;
    const estDelivery = selected.etd || (estDays ? `${estDays} days` : undefined);

    return {
      valid: true,
      serviceable: true,
      providerStatus: "connected",
      pickupPincode,
      deliveryPincode: cleanDelivery,
      actualWeightGrams: rawWeightGrams,
      actualWeightKg,
      volumetricWeightKg,
      chargeableWeightKg: selected.chargeableWeightKg ?? baseSlab.chargeableWeightKg,
      packagingWeightGrams: settings.packagingWeightGrams,
      courier: selected.courierName,
      courierPartner: selected.courierName,
      courierCompanyId: selected.courierCompanyId,
      shippingCharge,
      estimatedDays: estDays,
      estimatedDelivery: estDelivery,
      codAvailable: params.paymentMode === "cod" ? selected.codSupported : true,
      couriers: mappedCouriers.slice(0, 8),
      message: estDelivery
        ? `Serviceable via ${selected.courierName} · Est. delivery ${estDelivery} (₹${shippingCharge})`
        : `Serviceable via ${selected.courierName} (₹${shippingCharge})`,
    };
  } catch (error) {
    console.error("[Shipping Serviceability Error]:", error);
    return {
      valid: true,
      serviceable: false,
      providerStatus: "connected",
      pickupPincode,
      deliveryPincode: cleanDelivery,
      couriers: [],
      message: "Unable to verify delivery availability for this PIN code right now.",
    };
  }
}

interface ExistingShipmentRecord {
  id: string;
  shiprocket_order_id: string | null;
  shiprocket_shipment_id: string | null;
  awb_code: string | null;
  awb_number: string | null;
  courier_name: string | null;
  courier_partner: string | null;
  courier_company_id: number | null;
  label_url: string | null;
  shipping_label_url: string | null;
  manifest_url: string | null;
  tracking_url: string | null;
  pickup_status: string | null;
  shipping_charge: number | null;
  package_weight: number | null;
  shipment_status: string | null;
  status: string;
}

async function findActiveShipmentByOrderId(
  orderId: string,
): Promise<ExistingShipmentRecord | null> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql<ExistingShipmentRecord[]>`
        SELECT id, shiprocket_order_id, shiprocket_shipment_id, awb_code, awb_number,
               courier_name, courier_partner, courier_company_id, label_url, shipping_label_url,
               manifest_url, tracking_url, pickup_status, shipping_charge, package_weight,
               shipment_status, status
        FROM public.shipments
        WHERE order_id = ${orderId}::uuid
          AND status NOT IN ('cancelled', 'rto', 'rto_delivered', 'failed')
        ORDER BY created_at DESC
        LIMIT 1
      `;
      if (rows?.[0]) return rows[0];
    } catch {
      // Fall back to REST client
    }
  }

  const { data } = await supabaseAdmin
    .from("shipments")
    .select(
      "id, shiprocket_order_id, shiprocket_shipment_id, awb_code, awb_number, courier_name, courier_partner, courier_company_id, label_url, shipping_label_url, manifest_url, tracking_url, pickup_status, shipping_charge, package_weight, shipment_status, status",
    )
    .eq("order_id", orderId)
    .not("status", "in", "(cancelled,rto,rto_delivered,failed)")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return (data as ExistingShipmentRecord | null) || null;
}

const TRACKING_SYNC_COOLDOWN_MS = 180_000;

function safeIsoTimestamp(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseNumericStatusId(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

function toIsoStringOrNull(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  return null;
}

function parseJsonMaybe(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function sanitizeTrackingItems(rawItems: unknown): NonNullable<TrackingOrderDTO["items"]> {
  const parsed = parseJsonMaybe(rawItems);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((entry) => {
    const item = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const rawSlug = item["slug"] ?? item["productSlug"] ?? item["product_slug"];
    const rawName = String(item["title"] || item["name"] || "").trim();
    const productMeta = PRODUCTS.find(
      (p) =>
        (rawSlug !== undefined && rawSlug !== null && p.slug === String(rawSlug)) ||
        (rawName && p.name.toLowerCase() === rawName.toLowerCase()),
    );
    const resolvedTitle = rawName || productMeta?.name || "CAVENHURST T-Shirt";
    const rawImage =
      typeof item["image"] === "string" && item["image"].trim()
        ? item["image"].trim()
        : productMeta?.images?.[0] || null;
    const rawId = item["product_id"] ?? item["productId"] ?? item["id"];

    return {
      ...(rawId !== undefined && rawId !== null ? { product_id: String(rawId) } : {}),
      title: resolvedTitle,
      name: resolvedTitle,
      qty: Math.max(1, Number(item["qty"] ?? item["quantity"] ?? 1) || 1),
      size: typeof item["size"] === "string" ? item["size"] : null,
      color: typeof item["color"] === "string" ? item["color"] : null,
      price: item["price"] !== undefined && item["price"] !== null ? Number(item["price"]) : null,
      image: rawImage,
    };
  });
}

function extractSafeDestination(rawShipping: unknown): {
  city: string | null;
  state: string | null;
  pincode: string | null;
} {
  const parsed = parseJsonMaybe(rawShipping);
  if (!parsed || typeof parsed !== "object") {
    return { city: null, state: null, pincode: null };
  }
  const s = parsed as Record<string, unknown>;
  const city = typeof s["city"] === "string" && s["city"].trim() ? s["city"].trim() : null;
  const state = typeof s["state"] === "string" && s["state"].trim() ? s["state"].trim() : null;
  const pincode =
    typeof s["pincode"] === "string" && s["pincode"].trim()
      ? s["pincode"].trim()
      : typeof s["zip"] === "string" && s["zip"].trim()
        ? s["zip"].trim()
        : null;
  return { city, state, pincode };
}

async function emitTrackingMilestoneNotification(params: {
  orderId: string;
  orderNumber: string;
  eventKey: ShippingNotificationEventKey;
  courierName?: string | null | undefined;
  awbCode?: string | null | undefined;
  location?: string | null | undefined;
  trackingUrl?: string | null | undefined;
}): Promise<void> {
  const copy = buildCustomerTrackingNotificationCopy({
    eventKey: params.eventKey,
    orderNumber: params.orderNumber,
    courierName: params.courierName ?? null,
    awbCode: params.awbCode ?? null,
    location: params.location ?? null,
  });

  await notifyOrderShippingMilestone({
    orderId: params.orderId,
    eventKey: params.eventKey,
    title: copy.title,
    message: copy.message,
    orderNumber: params.orderNumber,
    awbCode: params.awbCode ?? null,
    courierName: params.courierName ?? null,
    location: params.location ?? null,
    trackingUrl: params.trackingUrl ?? null,
  });
}

async function insertOrderStatusHistory(entry: {
  orderId: string;
  status: string;
  comment: string;
  changedBy: string;
}): Promise<void> {
  const sql = getDb();
  if (sql) {
    try {
      await sql`
        INSERT INTO public.order_status_history (order_id, status, comment, changed_by)
        VALUES (${entry.orderId}::uuid, ${entry.status}, ${entry.comment}, ${entry.changedBy})
      `;
      return;
    } catch {
      // Fall back to Supabase REST API if Postgres insert fails
    }
  }

  await supabaseAdmin.from("order_status_history").insert({
    order_id: entry.orderId,
    status: entry.status,
    comment: entry.comment,
    changed_by: entry.changedBy,
  });
}

async function updateShipmentById(
  shipmentId: string,
  fields: Database["public"]["Tables"]["shipments"]["Update"],
): Promise<void> {
  const payload: Database["public"]["Tables"]["shipments"]["Update"] = {
    ...fields,
    updated_at: fields.updated_at || new Date().toISOString(),
  };

  const sql = getDb();
  if (sql) {
    try {
      const cleanRecord: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(payload)) {
        if (v !== undefined) {
          cleanRecord[k] = v;
        }
      }
      await sql`
        UPDATE public.shipments
        SET ${sql(cleanRecord as never)}
        WHERE id = ${shipmentId}::uuid
      `;
      return;
    } catch {
      // Fall back to Supabase REST API
    }
  }

  await supabaseAdmin.from("shipments").update(payload).eq("id", shipmentId);
}

async function syncOrderLogisticsColumns(
  orderId: string,
  fields: {
    shiprocketOrderId?: string | null;
    shiprocketShipmentId?: string | null;
    awbCode?: string | null;
    courierName?: string | null;
    shippingCharge?: number | null;
    packageWeight?: number | null;
    pickupStatus?: string | null;
    labelUrl?: string | null;
    manifestUrl?: string | null;
    trackingUrl?: string | null;
    shipmentStatus?: string | null;
    orderStatus?: string | null;
    deliveredAt?: string | null;
    lastTrackingSyncedAt?: string | null;
    codRemittanceStatus?: string | null;
    markCodPaid?: boolean | undefined;
    trackingData?: Json | undefined;
  },
): Promise<void> {
  const updatePayload: Database["public"]["Tables"]["orders"]["Update"] = {
    updated_at: new Date().toISOString(),
  };

  if (fields.shiprocketOrderId !== undefined) {
    updatePayload.shiprocket_order_id = fields.shiprocketOrderId;
  }
  if (fields.shiprocketShipmentId !== undefined) {
    updatePayload.shiprocket_shipment_id = fields.shiprocketShipmentId;
  }
  if (fields.awbCode !== undefined) {
    updatePayload.awb_code = fields.awbCode;
    updatePayload.awb_number = fields.awbCode;
  }
  if (fields.courierName !== undefined) {
    updatePayload.courier_name = fields.courierName;
    updatePayload.courier_partner = fields.courierName;
  }
  if (fields.shippingCharge !== undefined) {
    updatePayload.shipping_charge = fields.shippingCharge;
  }
  if (fields.packageWeight !== undefined) {
    updatePayload.package_weight = fields.packageWeight;
  }
  if (fields.pickupStatus !== undefined) {
    updatePayload.pickup_status = fields.pickupStatus;
  }
  if (fields.labelUrl !== undefined) {
    updatePayload.label_url = fields.labelUrl;
  }
  if (fields.manifestUrl !== undefined) {
    updatePayload.manifest_url = fields.manifestUrl;
  }
  if (fields.trackingUrl !== undefined) {
    updatePayload.tracking_url = fields.trackingUrl;
  }
  if (fields.shipmentStatus !== undefined) {
    updatePayload.shipment_status = fields.shipmentStatus;
  }
  if (fields.orderStatus !== undefined) {
    updatePayload.status = fields.orderStatus;
  }
  if (fields.deliveredAt !== undefined) {
    updatePayload.delivered_at = fields.deliveredAt;
  }
  if (fields.lastTrackingSyncedAt !== undefined) {
    updatePayload.last_tracking_synced_at = fields.lastTrackingSyncedAt;
  }
  if (fields.codRemittanceStatus !== undefined) {
    updatePayload.cod_remittance_status = fields.codRemittanceStatus;
  }
  if (fields.markCodPaid) {
    updatePayload.payment_status = "paid";
  }
  if (fields.trackingData !== undefined) {
    updatePayload.tracking_data = fields.trackingData;
  }

  const sql = getDb();
  if (sql) {
    try {
      const scalarRecord: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(updatePayload)) {
        if (v !== undefined && k !== "tracking_data") {
          scalarRecord[k] = v;
        }
      }
      if (fields.trackingData !== undefined) {
        const serializedTrack = JSON.stringify(fields.trackingData);
        await sql`
          UPDATE public.orders
          SET ${sql(scalarRecord as never)},
              tracking_data = ${serializedTrack}::jsonb
          WHERE id = ${orderId}::uuid
        `;
      } else {
        await sql`
          UPDATE public.orders
          SET ${sql(scalarRecord as never)}
          WHERE id = ${orderId}::uuid
        `;
      }
      return;
    } catch {
      // Fall back to Supabase REST API
    }
  }

  await supabaseAdmin.from("orders").update(updatePayload).eq("id", orderId);
}

/**
 * Verifies payment prerequisite before dispatching prepaid Shiprocket orders,
 * creates the order in Shiprocket (`POST /orders/create/adhoc`), assigns an AWB
 * if requested, and persists the shipment idempotently in Supabase.
 */
export async function createShiprocketShipment(
  params: CreateShipmentParams,
): Promise<ShipmentResponse> {
  const settings = await loadDispatchSettings();
  const config = getShiprocketConfig();
  const hasExplicitTotalWeight =
    typeof params.weightGrams === "number" &&
    Number.isFinite(params.weightGrams) &&
    params.weightGrams > 0;

  const resolvedBreakdown = await resolveServerOrderParcelWeight({
    items: params.items.map((item) => ({
      productId: item.productId,
      slug: item.slug || item.productSlug,
      name: item.name,
      size: item.size,
      color: item.color,
      qty: item.qty,
      gsm: item.gsm,
      weightGrams: item.weightGrams,
    })),
    packagingWeightGrams: params.packagingWeightGrams ?? settings.packagingWeightGrams,
    baseDimensionsCm: {
      lengthCm: settings.defaultLengthCm,
      breadthCm: settings.defaultBreadthCm,
      heightCm: settings.defaultHeightCm,
    },
    dimensionsCm:
      params.lengthCm && params.breadthCm && params.heightCm
        ? {
            lengthCm: params.lengthCm,
            breadthCm: params.breadthCm,
            heightCm: params.heightCm,
          }
        : undefined,
    courierMinSlabKg: params.courierMinSlabKg,
    fallbackItemWeightGrams: settings.defaultWeightGrams,
  });

  const weightGrams = hasExplicitTotalWeight
    ? Math.max(10, Math.round(params.weightGrams!))
    : resolvedBreakdown.actualWeightGrams;
  const weightKg = gramsToKilograms(weightGrams);
  const packagingWeightGrams =
    params.packagingWeightGrams ?? resolvedBreakdown.packagingWeightGrams;
  const lengthCm = params.lengthCm || resolvedBreakdown.lengthCm || settings.defaultLengthCm;
  const breadthCm = params.breadthCm || resolvedBreakdown.breadthCm || settings.defaultBreadthCm;
  const heightCm = params.heightCm || resolvedBreakdown.heightCm || settings.defaultHeightCm;
  const volumetricWeightKg =
    params.volumetricWeightKg && params.volumetricWeightKg > 0
      ? Number(params.volumetricWeightKg.toFixed(3))
      : calculateVolumetricWeightKg({ lengthCm, breadthCm, heightCm });
  const slabInfo = applyCourierMinimumSlab({
    actualWeightKg: weightKg,
    volumetricWeightKg,
    courierMinSlabKg: params.courierMinSlabKg,
  });
  const chargeableWeightKg = slabInfo.chargeableWeightKg;

  // 1. Idempotency: return active shipment if one already exists for this order
  const existing = await findActiveShipmentByOrderId(params.orderId);
  if (
    existing &&
    (existing.shiprocket_order_id ||
      existing.shiprocket_shipment_id ||
      existing.awb_code ||
      existing.awb_number)
  ) {
    return {
      success: true,
      providerStatus: isShiprocketConfigured() ? "connected" : "pending_credentials",
      idempotentReplay: true,
      shipmentId: existing.id,
      shiprocketOrderId: existing.shiprocket_order_id || undefined,
      shiprocketShipmentId: existing.shiprocket_shipment_id || undefined,
      awbNumber: existing.awb_code || existing.awb_number || undefined,
      awbCode: existing.awb_code || existing.awb_number || undefined,
      courierPartner: existing.courier_name || existing.courier_partner || undefined,
      courierName: existing.courier_name || existing.courier_partner || undefined,
      courierCompanyId: existing.courier_company_id || undefined,
      labelUrl: existing.label_url || existing.shipping_label_url || undefined,
      manifestUrl: existing.manifest_url || undefined,
      trackingUrl: existing.tracking_url || undefined,
      pickupStatus: existing.pickup_status || undefined,
      shippingCharge:
        existing.shipping_charge !== null ? Number(existing.shipping_charge) : undefined,
      packageWeightKg:
        existing.package_weight !== null ? Number(existing.package_weight) : weightKg,
      shipmentStatus: existing.shipment_status || existing.status,
    };
  }

  // 2. Payment safety: prepaid orders must have verified 'paid' status in DB before dispatch
  let orderCheck: {
    payment_status: string | null;
    payment_method: string | null;
    total: number;
    customer_id: string | null;
    user_id: string | null;
  } | null;
  const sqlPayCheck = getDb();
  if (sqlPayCheck) {
    try {
      const rows = await sqlPayCheck<
        Array<{
          payment_status: string | null;
          payment_method: string | null;
          total: number;
          customer_id: string | null;
          user_id: string | null;
        }>
      >`
        SELECT payment_status, payment_method, total, customer_id, user_id
        FROM public.orders
        WHERE id = ${params.orderId}::uuid
        LIMIT 1
      `;
      orderCheck = rows[0] || null;
    } catch {
      orderCheck = null;
    }
  } else {
    const { data } = await supabaseAdmin
      .from("orders")
      .select("payment_status, payment_method, total, customer_id, user_id")
      .eq("id", params.orderId)
      .maybeSingle();
    orderCheck = data || null;
  }

  if (params.paymentMode === "prepaid" && orderCheck && orderCheck.payment_status !== "paid") {
    return {
      success: false,
      providerStatus: isShiprocketConfigured() ? "connected" : "pending_credentials",
      error: "Prepaid order payment has not been verified yet. Refusing to create shipment.",
    };
  }

  const mutationBlock = getShiprocketMutationBlockReason("shipment creation");
  if (mutationBlock) {
    return {
      success: false,
      providerStatus: mutationBlock.providerStatus,
      error: mutationBlock.error,
    };
  }

  try {
    const shippingAddress = params.shippingAddress || params.address;
    if (!shippingAddress || !shippingAddress.pincode) {
      return {
        success: false,
        providerStatus: "connected",
        error: "Delivery address and pincode are required to create a Shiprocket shipment.",
      };
    }

    let pickupLocation = await resolvePickupLocationNickname(settings);
    const { firstName, lastName } = splitCustomerName(params.customerName);
    const cleanPhone = normalizePhone10(params.customerPhone);
    const isCod = params.paymentMode === "cod";

    const computedItemsTotal = params.items.reduce(
      (sum, item) => sum + Math.max(0, Number(item.price) || 0) * Math.max(1, item.qty),
      0,
    );
    const resolvedSubTotal =
      typeof params.subTotal === "number" && params.subTotal > 0
        ? params.subTotal
        : Number(orderCheck?.total || computedItemsTotal || 1);

    const codCollectableAmount = isCod
      ? Math.max(1, Math.round(params.codAmount ?? resolvedSubTotal))
      : 0;
    const declaredSubTotal = isCod ? codCollectableAmount : Math.max(1, resolvedSubTotal);

    const adhocPayload: Record<string, unknown> = {
      order_id: params.orderNumber,
      order_date: formatShiprocketOrderDate(),
      pickup_location: pickupLocation,
      ...(config.channelId ? { channel_id: config.channelId } : {}),
      comment: `CAVENHURST Order ${params.orderNumber}`,
      billing_customer_name: firstName,
      billing_last_name: lastName,
      billing_address: shippingAddress.line1,
      billing_address_2: shippingAddress.line2 || "",
      billing_city: shippingAddress.city,
      billing_pincode: shippingAddress.pincode.trim(),
      billing_state: shippingAddress.state,
      billing_country: shippingAddress.country || "India",
      billing_email: params.customerEmail,
      billing_phone: cleanPhone,
      shipping_is_billing: true,
      order_items: params.items.map((item, idx) => {
        const cleanName =
          item.name
            .replace(/[^a-zA-Z0-9]/g, "")
            .slice(0, 6)
            .toUpperCase() || "CVH";
        const autoSku = `${cleanName}-${item.size || "STD"}-${idx + 1}`;
        return {
          name: item.name,
          sku: item.sku || autoSku,
          units: item.qty,
          selling_price: Math.max(0, Number(item.price) || 0),
          discount: 0,
          tax: 0,
          hsn: "6109",
        };
      }),
      payment_method: isCod ? "COD" : "Prepaid",
      shipping_charges: Math.max(0, Number(params.shippingCharge || 0)),
      giftwrap_charges: 0,
      transaction_charges: 0,
      total_discount: Math.max(0, Number(params.discount || 0)),
      sub_total: declaredSubTotal,
      length: lengthCm,
      breadth: breadthCm,
      height: heightCm,
      weight: weightKg,
    };

    let createRes = await shiprocketRequest<{
      order_id?: number | string;
      shipment_id?: number | string;
      status?: string;
      awb_code?: string | null;
      courier_name?: string | null;
      courier_company_id?: number | null;
      message?: string;
    }>("/orders/create/adhoc", {
      method: "POST",
      body: adhocPayload,
    });

    if (
      (!createRes.ok || !createRes.data) &&
      /pickup location/i.test(createRes.error || createRes.data?.message || "")
    ) {
      cachedPickupLocation = null;
      const refreshedPickup = await resolvePickupLocationNickname(settings, true);
      if (refreshedPickup && refreshedPickup !== pickupLocation) {
        pickupLocation = refreshedPickup;
        adhocPayload["pickup_location"] = refreshedPickup;
        createRes = await shiprocketRequest<{
          order_id?: number | string;
          shipment_id?: number | string;
          status?: string;
          awb_code?: string | null;
          courier_name?: string | null;
          courier_company_id?: number | null;
          message?: string;
        }>("/orders/create/adhoc", {
          method: "POST",
          body: adhocPayload,
        });
      }
    }

    if (!createRes.ok || !createRes.data) {
      return {
        success: false,
        providerStatus: "connected",
        error: createRes.error || "Shiprocket adhoc order creation failed.",
      };
    }

    const srOrderId = createRes.data.order_id ? String(createRes.data.order_id) : undefined;
    const srShipmentId = createRes.data.shipment_id
      ? String(createRes.data.shipment_id)
      : undefined;

    if (!srOrderId || !srShipmentId) {
      return {
        success: false,
        providerStatus: "connected",
        error:
          createRes.data.message ||
          "Shiprocket did not return valid order_id and shipment_id values.",
      };
    }

    let awbCode = createRes.data.awb_code ? String(createRes.data.awb_code).trim() : undefined;
    let courierName = createRes.data.courier_name
      ? String(createRes.data.courier_name).trim()
      : undefined;
    let courierCompanyId = createRes.data.courier_company_id
      ? Number(createRes.data.courier_company_id)
      : params.courierCompanyId;
    let shipmentStatus = "created";
    let awbWarning: string | undefined;

    if (params.assignAwbImmediately !== false && !awbCode && /^\d+$/.test(srShipmentId)) {
      const awbRes = await shiprocketRequest<{
        awb_assign_status?: number;
        response?: {
          data?: {
            awb_code?: string;
            courier_name?: string;
            courier_company_id?: number;
          };
        };
        message?: string;
      }>("/courier/assign/awb", {
        method: "POST",
        body: {
          shipment_id: Number(srShipmentId),
          ...(courierCompanyId ? { courier_id: courierCompanyId } : {}),
        },
      });

      const awbData = awbRes.data?.response?.data;
      if (awbRes.ok && awbData?.awb_code) {
        awbCode = String(awbData.awb_code).trim();
        courierName = awbData.courier_name ? String(awbData.courier_name).trim() : courierName;
        courierCompanyId = awbData.courier_company_id
          ? Number(awbData.courier_company_id)
          : courierCompanyId;
        shipmentStatus = "ready_to_ship";
      } else {
        awbWarning = awbRes.error || awbRes.data?.message || "Courier AWB assignment deferred.";
      }
    } else if (awbCode) {
      shipmentStatus = "ready_to_ship";
    }

    const trackingUrl = awbCode
      ? `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`
      : null;

    const shipmentRecord = {
      order_id: params.orderId,
      user_id: params.userId ?? orderCheck?.user_id ?? null,
      customer_id: params.customerId ?? orderCheck?.customer_id ?? null,
      provider: "shiprocket",
      shiprocket_order_id: srOrderId,
      shiprocket_shipment_id: srShipmentId,
      order_number: params.orderNumber,
      awb_number: awbCode || null,
      awb_code: awbCode || null,
      courier_partner: courierName || null,
      courier_name: courierName || null,
      courier_company_id: courierCompanyId || null,
      payment_mode: params.paymentMode,
      cod_amount: codCollectableAmount,
      pickup_pincode: settings.pickupPincode,
      delivery_pincode: shippingAddress.pincode.trim(),
      package_weight_grams: weightGrams,
      package_weight: weightKg,
      packaging_weight_grams: packagingWeightGrams,
      volumetric_weight: volumetricWeightKg,
      chargeable_weight: chargeableWeightKg,
      package_length_cm: lengthCm,
      package_breadth_cm: breadthCm,
      package_height_cm: heightCm,
      package_type: params.packageType || settings.packageType,
      shipping_charge: Math.max(0, Number(params.shippingCharge || 0)),
      status: shipmentStatus,
      shipment_status: shipmentStatus,
      tracking_url: trackingUrl,
      pickup_location: pickupLocation,
      pickup_status: "unscheduled",
      raw_response: createRes.data as unknown as Json,
    };

    let insertedShipment: { id: string } | null = null;
    let insertError: unknown = null;
    const sqlInsertShip = getDb();
    if (sqlInsertShip) {
      try {
        const rawRespJson = JSON.stringify(createRes.data || {});
        const insRows = await sqlInsertShip<Array<{ id: string }>>`
          INSERT INTO public.shipments (
            order_id, user_id, customer_id, order_number, provider,
            shiprocket_order_id, shiprocket_shipment_id, awb_code, awb_number,
            courier_name, courier_partner, courier_company_id, payment_mode, cod_amount,
            pickup_pincode, delivery_pincode, package_weight_grams, package_weight,
            packaging_weight_grams, volumetric_weight, chargeable_weight, package_length_cm,
            package_breadth_cm, package_height_cm, package_type, shipping_charge,
            status, shipment_status, tracking_url, pickup_location, pickup_status,
            raw_response
          ) VALUES (
            ${shipmentRecord.order_id}::uuid,
            ${shipmentRecord.user_id ?? null}::uuid,
            ${shipmentRecord.customer_id ?? null}::uuid,
            ${shipmentRecord.order_number},
            ${shipmentRecord.provider},
            ${shipmentRecord.shiprocket_order_id},
            ${shipmentRecord.shiprocket_shipment_id},
            ${shipmentRecord.awb_code},
            ${shipmentRecord.awb_number},
            ${shipmentRecord.courier_name},
            ${shipmentRecord.courier_partner},
            ${shipmentRecord.courier_company_id},
            ${shipmentRecord.payment_mode},
            ${shipmentRecord.cod_amount},
            ${shipmentRecord.pickup_pincode},
            ${shipmentRecord.delivery_pincode},
            ${shipmentRecord.package_weight_grams},
            ${shipmentRecord.package_weight},
            ${shipmentRecord.packaging_weight_grams},
            ${shipmentRecord.volumetric_weight},
            ${shipmentRecord.chargeable_weight},
            ${shipmentRecord.package_length_cm},
            ${shipmentRecord.package_breadth_cm},
            ${shipmentRecord.package_height_cm},
            ${shipmentRecord.package_type},
            ${shipmentRecord.shipping_charge},
            ${shipmentRecord.status},
            ${shipmentRecord.shipment_status},
            ${shipmentRecord.tracking_url},
            ${shipmentRecord.pickup_location},
            ${shipmentRecord.pickup_status},
            ${rawRespJson}::jsonb
          )
          RETURNING id
        `;
        insertedShipment = insRows[0] || null;
      } catch (pgErr) {
        insertError = pgErr;
      }
    } else {
      const res = await supabaseAdmin
        .from("shipments")
        .insert(shipmentRecord)
        .select("id")
        .single();
      insertedShipment = res.data;
      insertError = res.error;
    }

    if (insertError) {
      // Handle race-condition duplicate gracefully
      const raced = await findActiveShipmentByOrderId(params.orderId);
      if (raced) {
        return {
          success: true,
          providerStatus: "connected",
          idempotentReplay: true,
          shipmentId: raced.id,
          shiprocketOrderId: raced.shiprocket_order_id || undefined,
          shiprocketShipmentId: raced.shiprocket_shipment_id || undefined,
          awbNumber: raced.awb_code || raced.awb_number || undefined,
          awbCode: raced.awb_code || raced.awb_number || undefined,
          courierPartner: raced.courier_name || raced.courier_partner || undefined,
          courierName: raced.courier_name || raced.courier_partner || undefined,
          shipmentStatus: raced.shipment_status || raced.status,
        };
      }
      await logStructuredServerError({
        source: "shipping",
        action: "persist_shipment",
        targetId: params.orderId,
        error: insertError,
      });
    }

    await syncOrderLogisticsColumns(params.orderId, {
      shiprocketOrderId: srOrderId,
      shiprocketShipmentId: srShipmentId,
      awbCode: awbCode || null,
      courierName: courierName || null,
      shippingCharge: Math.max(0, Number(params.shippingCharge || 0)),
      packageWeight: weightKg,
      pickupStatus: "unscheduled",
      trackingUrl,
      shipmentStatus,
      ...(awbCode ? { orderStatus: "ready_to_ship" } : {}),
    });

    await insertOrderStatusHistory({
      orderId: params.orderId,
      status: awbCode ? "ready_to_ship" : "processing",
      comment: awbCode
        ? `Shiprocket shipment ${srShipmentId} created with AWB ${awbCode} (${courierName || "Courier Assigned"}).`
        : `Shiprocket order ${srOrderId} created (Shipment ${srShipmentId}).${awbWarning ? ` AWB note: ${awbWarning}` : ""}`,
      changedBy: "system_shiprocket",
    });

    await emitTrackingMilestoneNotification({
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      eventKey: awbCode ? "shipment_created" : "order_confirmed",
      courierName: courierName || null,
      awbCode: awbCode || null,
      trackingUrl,
    });

    return {
      success: true,
      providerStatus: "connected",
      shipmentId: insertedShipment?.id,
      shiprocketOrderId: srOrderId,
      shiprocketShipmentId: srShipmentId,
      awbNumber: awbCode,
      awbCode,
      courierPartner: courierName,
      courierName,
      courierCompanyId,
      trackingUrl: trackingUrl || undefined,
      pickupStatus: "unscheduled",
      shippingCharge: Math.max(0, Number(params.shippingCharge || 0)),
      packageWeightKg: weightKg,
      actualWeightKg: weightKg,
      volumetricWeightKg,
      chargeableWeightKg,
      shipmentStatus,
      awbWarning,
    };
  } catch (error) {
    await logStructuredServerError({
      source: "shipping",
      action: "create_shipment",
      targetId: params.orderId,
      error,
    });
    return {
      success: false,
      providerStatus: "connected",
      error:
        error instanceof Error ? error.message : "Failed to create shipment through Shiprocket.",
    };
  }
}

async function resolveShipmentForOrderOrId(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
}): Promise<{
  id: string;
  order_id: string;
  order_number: string | null;
  shiprocket_order_id: string | null;
  shiprocket_shipment_id: string | null;
  awb_code: string | null;
  awb_number: string | null;
  courier_name: string | null;
  courier_partner: string | null;
  status: string;
  shipment_status: string | null;
  label_url: string | null;
  manifest_url: string | null;
  pickup_status: string | null;
} | null> {
  type ResolvedShipmentRow = {
    id: string;
    order_id: string;
    order_number: string | null;
    shiprocket_order_id: string | null;
    shiprocket_shipment_id: string | null;
    awb_code: string | null;
    awb_number: string | null;
    courier_name: string | null;
    courier_partner: string | null;
    status: string;
    shipment_status: string | null;
    label_url: string | null;
    manifest_url: string | null;
    pickup_status: string | null;
  };
  const sql = getDb();
  if (sql) {
    try {
      if (params.shipmentId) {
        const rows = await sql<ResolvedShipmentRow[]>`
          SELECT id, order_id, order_number, shiprocket_order_id, shiprocket_shipment_id,
                 awb_code, awb_number, courier_name, courier_partner, status, shipment_status,
                 label_url, manifest_url, pickup_status
          FROM public.shipments
          WHERE id = ${params.shipmentId}::uuid
          LIMIT 1
        `;
        return rows[0] || null;
      }
      if (params.orderId) {
        const rows = await sql<ResolvedShipmentRow[]>`
          SELECT id, order_id, order_number, shiprocket_order_id, shiprocket_shipment_id,
                 awb_code, awb_number, courier_name, courier_partner, status, shipment_status,
                 label_url, manifest_url, pickup_status
          FROM public.shipments
          WHERE order_id = ${params.orderId}::uuid
          ORDER BY created_at DESC
          LIMIT 1
        `;
        return rows[0] || null;
      }
      return null;
    } catch {
      // Fall back to REST API
    }
  }

  const query = supabaseAdmin
    .from("shipments")
    .select(
      "id, order_id, order_number, shiprocket_order_id, shiprocket_shipment_id, awb_code, awb_number, courier_name, courier_partner, status, shipment_status, label_url, manifest_url, pickup_status",
    );

  if (params.shipmentId) {
    const { data } = await query.eq("id", params.shipmentId).maybeSingle();
    return data || null;
  }
  if (params.orderId) {
    const { data } = await query
      .eq("order_id", params.orderId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return data || null;
  }
  return null;
}

/**
 * Assigns (or reassigns when `forceReassign` is set before dispatch) a Shiprocket courier
 * and generates an AWB code for an existing shipment.
 */
export async function assignShiprocketAwb(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
  courierCompanyId?: number | undefined;
  forceReassign?: boolean | undefined;
}): Promise<ShipmentResponse> {
  const mutationBlock = getShiprocketMutationBlockReason("AWB assignment");
  if (mutationBlock) {
    return {
      success: false,
      providerStatus: mutationBlock.providerStatus,
      error: mutationBlock.error,
    };
  }

  const shipment = await resolveShipmentForOrderOrId(params);
  if (!shipment || !shipment.shiprocket_shipment_id) {
    return {
      success: false,
      providerStatus: "connected",
      error: "No Shiprocket shipment ID found for this order. Create the shipment first.",
    };
  }
  if (shipment.status === "cancelled") {
    return {
      success: false,
      providerStatus: "connected",
      error: "Cannot assign AWB to a cancelled shipment.",
    };
  }

  const existingAwb = shipment.awb_code || shipment.awb_number;
  if (existingAwb && !params.forceReassign) {
    return {
      success: true,
      providerStatus: "connected",
      idempotentReplay: true,
      shipmentId: shipment.id,
      shiprocketOrderId: shipment.shiprocket_order_id || undefined,
      shiprocketShipmentId: shipment.shiprocket_shipment_id,
      awbNumber: existingAwb,
      awbCode: existingAwb,
      courierName: shipment.courier_name || shipment.courier_partner || undefined,
      courierPartner: shipment.courier_name || shipment.courier_partner || undefined,
      shipmentStatus: shipment.shipment_status || shipment.status,
    };
  }

  if (
    params.forceReassign &&
    ["shipped", "in_transit", "out_for_delivery", "delivered", "rto_delivered"].includes(
      shipment.status,
    )
  ) {
    return {
      success: false,
      providerStatus: "connected",
      error: `Courier reassignment is not allowed once shipment is "${shipment.status}".`,
    };
  }

  const res = await shiprocketRequest<{
    awb_assign_status?: number;
    response?: {
      data?: {
        awb_code?: string;
        courier_name?: string;
        courier_company_id?: number;
      };
    };
    message?: string;
  }>("/courier/assign/awb", {
    method: "POST",
    body: {
      shipment_id: Number(shipment.shiprocket_shipment_id),
      ...(params.courierCompanyId ? { courier_id: params.courierCompanyId } : {}),
      ...(params.forceReassign && params.courierCompanyId ? { status: "reassign" } : {}),
    },
  });

  const awbData = res.data?.response?.data;
  if (!res.ok || !awbData?.awb_code) {
    return {
      success: false,
      providerStatus: "connected",
      error: res.error || res.data?.message || "Shiprocket AWB assignment failed.",
    };
  }

  const awbCode = String(awbData.awb_code).trim();
  const courierName = awbData.courier_name ? String(awbData.courier_name).trim() : null;
  const trackingUrl = `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`;

  await updateShipmentById(shipment.id, {
    awb_code: awbCode,
    awb_number: awbCode,
    courier_name: courierName,
    courier_partner: courierName,
    courier_company_id: awbData.courier_company_id || params.courierCompanyId || null,
    tracking_url: trackingUrl,
    status: "ready_to_ship",
    shipment_status: "ready_to_ship",
    updated_at: new Date().toISOString(),
  });

  await syncOrderLogisticsColumns(shipment.order_id, {
    awbCode,
    courierName,
    trackingUrl,
    shipmentStatus: "ready_to_ship",
    orderStatus: "ready_to_ship",
  });

  await insertOrderStatusHistory({
    orderId: shipment.order_id,
    status: "ready_to_ship",
    comment: params.forceReassign
      ? `Courier reassigned to ${courierName || "Selected Courier"} · New AWB ${awbCode}.`
      : `AWB ${awbCode} generated via ${courierName || "Shiprocket Courier"}.`,
    changedBy: "system_shiprocket",
  });

  if (shipment.order_number) {
    await emitTrackingMilestoneNotification({
      orderId: shipment.order_id,
      orderNumber: shipment.order_number,
      eventKey: "shipment_created",
      courierName,
      awbCode,
      trackingUrl,
    });
  }

  return {
    success: true,
    providerStatus: "connected",
    shipmentId: shipment.id,
    shiprocketOrderId: shipment.shiprocket_order_id || undefined,
    shiprocketShipmentId: shipment.shiprocket_shipment_id,
    awbNumber: awbCode,
    awbCode,
    courierPartner: courierName || undefined,
    courierName: courierName || undefined,
    courierCompanyId: awbData.courier_company_id || params.courierCompanyId || undefined,
    trackingUrl,
    shipmentStatus: "ready_to_ship",
  };
}

/**
 * Reassigns an unshipped Shiprocket shipment to a different courier partner where supported.
 */
export async function reassignShiprocketAwb(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
  courierCompanyId: number;
}): Promise<ShipmentResponse> {
  return assignShiprocketAwb({
    ...params,
    forceReassign: true,
  });
}

/**
 * Generates or fetches a printable shipping label PDF URL from Shiprocket.
 */
export async function generateShiprocketLabel(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
}): Promise<{ success: boolean; labelUrl?: string; error?: string }> {
  const mutationBlock = getShiprocketMutationBlockReason("label generation");
  if (mutationBlock) {
    return { success: false, error: mutationBlock.error };
  }

  const shipment = await resolveShipmentForOrderOrId(params);
  if (!shipment || !shipment.shiprocket_shipment_id) {
    return { success: false, error: "Shiprocket shipment ID not found for this order." };
  }

  if (!shipment.awb_code && !shipment.awb_number) {
    const awbRes = await assignShiprocketAwb({ shipmentId: shipment.id });
    if (!awbRes.success) {
      return { success: false, error: awbRes.error || "Assign AWB before generating a label." };
    }
  }

  const res = await shiprocketRequest<{
    label_created?: number;
    label_url?: string;
    message?: string;
  }>("/courier/generate/label", {
    method: "POST",
    body: {
      shipment_id: [Number(shipment.shiprocket_shipment_id)],
    },
  });

  if (!res.ok || !res.data?.label_url) {
    return {
      success: false,
      error: res.error || res.data?.message || "Shiprocket label generation failed.",
    };
  }

  const labelUrl = res.data.label_url;
  await updateShipmentById(shipment.id, {
    label_url: labelUrl,
    shipping_label_url: labelUrl,
    updated_at: new Date().toISOString(),
  });

  await syncOrderLogisticsColumns(shipment.order_id, { labelUrl });

  return { success: true, labelUrl };
}

/**
 * Requests courier pickup for a Shiprocket shipment (`POST /courier/generate/pickup`).
 */
export async function scheduleShiprocketPickup(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
  pickupDate?: string | undefined;
}): Promise<{
  success: boolean;
  pickupStatus?: string | undefined;
  pickupTokenNumber?: string | undefined;
  scheduledDate?: string | undefined;
  error?: string | undefined;
}> {
  const mutationBlock = getShiprocketMutationBlockReason("pickup scheduling");
  if (mutationBlock) {
    return { success: false, error: mutationBlock.error };
  }

  const shipment = await resolveShipmentForOrderOrId(params);
  if (!shipment || !shipment.shiprocket_shipment_id) {
    return { success: false, error: "Shiprocket shipment ID not found for this order." };
  }

  if (!shipment.awb_code && !shipment.awb_number) {
    const awbRes = await assignShiprocketAwb({ shipmentId: shipment.id });
    if (!awbRes.success) {
      return { success: false, error: awbRes.error || "Assign AWB before scheduling pickup." };
    }
  }

  const res = await shiprocketRequest<{
    pickup_status?: number;
    response?: {
      pickup_scheduled_date?: string;
      pickup_token_number?: string;
      status?: number;
      data?: string;
    };
    message?: string;
  }>("/courier/generate/pickup", {
    method: "POST",
    body: {
      shipment_id: [Number(shipment.shiprocket_shipment_id)],
      ...(params.pickupDate ? { pickup_date: [params.pickupDate] } : {}),
    },
  });

  if (!res.ok) {
    const errMsg = res.error || res.data?.message || "Shiprocket pickup scheduling failed.";
    await updateShipmentById(shipment.id, {
      pickup_status: "failed",
      ndr_status: "pickup_failed",
      ndr_reason: errMsg.slice(0, 400),
      updated_at: new Date().toISOString(),
    });

    await syncOrderLogisticsColumns(shipment.order_id, {
      pickupStatus: "failed",
    });

    await insertOrderStatusHistory({
      orderId: shipment.order_id,
      status: "ready_to_ship",
      comment: `Pickup scheduling failed: ${errMsg.slice(0, 200)}.`,
      changedBy: "system_shiprocket",
    });

    if (shipment.order_number) {
      await emitTrackingMilestoneNotification({
        orderId: shipment.order_id,
        orderNumber: shipment.order_number,
        eventKey: "pickup_failed",
        courierName: shipment.courier_name || shipment.courier_partner,
        awbCode: shipment.awb_code || shipment.awb_number,
      });
    }

    return {
      success: false,
      pickupStatus: "failed",
      error: errMsg,
    };
  }

  const token = res.data?.response?.pickup_token_number || undefined;
  const scheduledRaw = res.data?.response?.pickup_scheduled_date;
  const scheduledIso =
    scheduledRaw && !Number.isNaN(Date.parse(scheduledRaw))
      ? new Date(scheduledRaw).toISOString()
      : new Date().toISOString();

  await updateShipmentById(shipment.id, {
    pickup_status: "scheduled",
    pickup_token_number: token || null,
    pickup_scheduled_date: scheduledIso,
    status: "ready_to_ship",
    shipment_status: "ready_to_ship",
    updated_at: new Date().toISOString(),
  });

  await syncOrderLogisticsColumns(shipment.order_id, {
    pickupStatus: "scheduled",
    shipmentStatus: "ready_to_ship",
    orderStatus: "ready_to_ship",
  });

  await insertOrderStatusHistory({
    orderId: shipment.order_id,
    status: "ready_to_ship",
    comment: `Pickup scheduled${token ? ` (Token ${token})` : ""}.`,
    changedBy: "system_shiprocket",
  });

  if (shipment.order_number) {
    await emitTrackingMilestoneNotification({
      orderId: shipment.order_id,
      orderNumber: shipment.order_number,
      eventKey: "pickup_scheduled",
      courierName: shipment.courier_name || shipment.courier_partner,
      awbCode: shipment.awb_code || shipment.awb_number,
    });
  }

  return {
    success: true,
    pickupStatus: "scheduled",
    ...(token ? { pickupTokenNumber: token } : {}),
    scheduledDate: scheduledIso,
  };
}

/**
 * Generates and fetches a printable manifest PDF URL (`POST /manifests/generate` + `/manifests/print`).
 */
export async function generateShiprocketManifest(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
}): Promise<{ success: boolean; manifestUrl?: string; error?: string }> {
  const mutationBlock = getShiprocketMutationBlockReason("manifest generation");
  if (mutationBlock) {
    return { success: false, error: mutationBlock.error };
  }

  const shipment = await resolveShipmentForOrderOrId(params);
  if (!shipment || !shipment.shiprocket_shipment_id || !shipment.shiprocket_order_id) {
    return {
      success: false,
      error: "Shiprocket order and shipment IDs are required to generate a manifest.",
    };
  }

  // Generate manifest (ignore "already generated" gracefully and proceed to print)
  await shiprocketRequest("/manifests/generate", {
    method: "POST",
    body: {
      shipment_id: [Number(shipment.shiprocket_shipment_id)],
    },
  });

  const printRes = await shiprocketRequest<{
    manifest_url?: string;
    message?: string;
  }>("/manifests/print", {
    method: "POST",
    body: {
      order_ids: [Number(shipment.shiprocket_order_id)],
    },
  });

  if (!printRes.ok || !printRes.data?.manifest_url) {
    return {
      success: false,
      error: printRes.error || printRes.data?.message || "Shiprocket manifest print failed.",
    };
  }

  const manifestUrl = printRes.data.manifest_url;
  await updateShipmentById(shipment.id, {
    manifest_url: manifestUrl,
    updated_at: new Date().toISOString(),
  });

  await syncOrderLogisticsColumns(shipment.order_id, { manifestUrl });

  return { success: true, manifestUrl };
}

/**
 * Cancels an active Shiprocket shipment/order cleanly and updates Supabase status.
 */
export async function cancelShiprocketShipment(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
  awbNumber?: string | undefined;
  reason?: string | undefined;
}): Promise<{ success: boolean; message: string }> {
  const shipment = await resolveShipmentForOrderOrId({
    orderId: params.orderId,
    shipmentId: params.shipmentId,
  });

  if (!shipment) {
    return { success: true, message: "No shipment record found to cancel." };
  }

  if (shipment.status === "cancelled" || shipment.shipment_status === "cancelled") {
    return { success: true, message: "Shipment was already cancelled." };
  }

  const awb = params.awbNumber || shipment.awb_code || shipment.awb_number;

  if (isShiprocketConfigured() && !isShiprocketDryRun()) {
    try {
      if (awb) {
        await shiprocketRequest("/orders/cancel/shipment/awbs", {
          method: "POST",
          body: { awbs: [awb] },
        });
      }
      if (shipment.shiprocket_order_id && /^\d+$/.test(shipment.shiprocket_order_id)) {
        const cancelRes = await shiprocketRequest("/orders/cancel", {
          method: "POST",
          body: { ids: [Number(shipment.shiprocket_order_id)] },
        });
        if (!cancelRes.ok && cancelRes.status >= 400 && cancelRes.status !== 422) {
          return {
            success: false,
            message: cancelRes.error || "Shiprocket cancellation request failed.",
          };
        }
      }
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : "Shiprocket cancellation network error.",
      };
    }
  }

  const nowIso = new Date().toISOString();
  await updateShipmentById(shipment.id, {
    status: "cancelled",
    shipment_status: "cancelled",
    cancelled_at: nowIso,
    updated_at: nowIso,
  });

  await syncOrderLogisticsColumns(shipment.order_id, {
    shipmentStatus: "cancelled",
  });

  await insertOrderStatusHistory({
    orderId: shipment.order_id,
    status: "cancelled",
    comment: params.reason || `Shipment ${awb || shipment.shiprocket_order_id || ""} cancelled.`,
    changedBy: "system_shiprocket",
  });

  return { success: true, message: "Shipment cancelled." };
}

const RAW_ORDER_TRACKING_SELECT =
  "id, order_number, status, payment_method, payment_status, shipment_status, awb_number, awb_code, courier_partner, courier_name, tracking_url, shipping_charge, subtotal, discount, shipping_fee, total, items, shipping, last_tracking_synced_at, cod_remittance_status, created_at, updated_at";

const RAW_SHIPMENT_TRACKING_SELECT =
  "id, order_id, order_number, provider, shiprocket_order_id, shiprocket_shipment_id, awb_number, awb_code, courier_partner, courier_name, status, shipment_status, shipment_status_id, pickup_status, pickup_pincode, delivery_pincode, shiprocket_origin, shiprocket_destination, current_tracking_location, shipping_charge, estimated_delivery, pickup_date, delivered_date, actual_delivery_date, last_tracking_synced_at, ndr_status, ndr_reason, ndr_attempts, cod_remittance_status, cod_remitted_at, cod_remittance_reference, tracking_url, created_at, updated_at";

function toSafeTrackingOrder(
  row: {
    id: string;
    order_number: string | null;
    status: string;
    payment_method: string | null;
    payment_status: string | null;
    shipment_status: string | null;
    awb_number: string | null;
    awb_code: string | null;
    courier_partner: string | null;
    courier_name: string | null;
    tracking_url: string | null;
    shipping_charge: number | null;
    subtotal?: number | null;
    discount?: number | null;
    shipping_fee?: number | null;
    total?: number | null;
    items?: Json | null;
    shipping?: Json | null;
    last_tracking_synced_at?: string | Date | null;
    cod_remittance_status?: string | null;
    created_at: string | Date;
    updated_at: string | Date;
  } | null,
): TrackingOrderDTO | null {
  if (!row) return null;
  const dest = extractSafeDestination(row.shipping);
  return {
    id: row.id,
    order_number: row.order_number,
    status: row.status,
    payment_method: row.payment_method,
    payment_status: row.payment_status,
    shipment_status: row.shipment_status,
    awb_number: row.awb_number,
    awb_code: row.awb_code,
    courier_partner: row.courier_partner,
    courier_name: row.courier_name,
    tracking_url: sanitizeCarrierUrl(row.tracking_url),
    shipping_charge: row.shipping_charge !== null ? Number(row.shipping_charge) : null,
    subtotal: row.subtotal !== undefined && row.subtotal !== null ? Number(row.subtotal) : null,
    discount: row.discount !== undefined && row.discount !== null ? Number(row.discount) : null,
    shipping_fee:
      row.shipping_fee !== undefined && row.shipping_fee !== null ? Number(row.shipping_fee) : null,
    total: row.total !== undefined && row.total !== null ? Number(row.total) : null,
    items: sanitizeTrackingItems(row.items),
    destination_city: dest.city,
    destination_state: dest.state,
    destination_pincode: dest.pincode,
    last_tracking_synced_at: toIsoStringOrNull(row.last_tracking_synced_at),
    cod_remittance_status: row.cod_remittance_status ?? null,
    created_at: toIsoStringOrNull(row.created_at) || "",
    updated_at: toIsoStringOrNull(row.updated_at) || "",
  };
}

function normalizeTrackingShipmentRow(row: TrackingShipmentDTO | null): TrackingShipmentDTO | null {
  if (!row) return null;
  return {
    ...row,
    shipping_charge:
      row.shipping_charge !== null && row.shipping_charge !== undefined
        ? Number(row.shipping_charge)
        : null,
    tracking_url: sanitizeCarrierUrl(row.tracking_url),
    pickup_date: toIsoStringOrNull(row.pickup_date),
    delivered_date: toIsoStringOrNull(row.delivered_date),
    actual_delivery_date: toIsoStringOrNull(row.actual_delivery_date),
    last_tracking_synced_at: toIsoStringOrNull(row.last_tracking_synced_at),
    cod_remitted_at: toIsoStringOrNull(row.cod_remitted_at),
    created_at: toIsoStringOrNull(row.created_at) || "",
    updated_at: toIsoStringOrNull(row.updated_at) || "",
  };
}

function resolveNotificationKeyFromMilestone(
  classifiedKey: string,
  stage: OrderTrackingStage,
): ShippingNotificationEventKey | null {
  switch (classifiedKey) {
    case "pickup_scheduled":
      return "pickup_scheduled";
    case "pickup_failed":
      return "pickup_failed";
    case "pickup_completed":
    case "shipment_picked_up":
      return "picked_up";
    case "reached_destination_hub":
    case "reached_nearest_delivery_hub":
      return "reached_destination_hub";
    case "out_for_delivery":
      return "out_for_delivery";
    case "delivery_attempted":
    case "address_issue":
    case "customer_unavailable":
    case "delivery_rescheduled":
    case "ndr":
      return "delivery_attempted";
    case "delivery_delayed":
    case "shipment_held":
    case "misrouted":
      return "delivery_delayed";
    case "delivered":
      return "delivered";
    case "rto_delivered":
      return "rto_delivered";
    case "rto_in_transit":
      return "rto_in_transit";
    case "rto_initiated":
      return "rto_initiated";
    case "cancelled":
      return "cancelled";
    default:
      break;
  }

  switch (stage) {
    case "shipped":
      return "picked_up";
    case "in_transit":
      return "in_transit";
    case "out_for_delivery":
      return "out_for_delivery";
    case "delivered":
      return "delivered";
    case "rto":
      return "rto_initiated";
    case "cancelled":
      return "cancelled";
    default:
      return null;
  }
}

async function applyShiprocketTrackingData(params: {
  order: TrackingOrderDTO | null;
  shipment: TrackingShipmentDTO | null;
  td: {
    track_status?: number;
    shipment_status?: number | string;
    etd?: string;
    track_url?: string;
    shipment_track?: Array<Record<string, unknown>>;
    shipment_track_activities?: Array<Record<string, unknown>>;
  };
  targetAwb: string | null;
}): Promise<{
  mapped: ReturnType<typeof mapShiprocketStatus>;
  updated: boolean;
}> {
  const { order, shipment, td, targetAwb } = params;
  const primaryTrack = td.shipment_track?.[0];
  const rawStatus =
    (primaryTrack?.["current_status"] as string | undefined) ||
    td.shipment_status ||
    shipment?.shipment_status;
  const mapped = mapShiprocketStatus(rawStatus);
  const statusId = parseNumericStatusId(
    td.shipment_status ?? primaryTrack?.["current_status_id"] ?? primaryTrack?.["status_id"],
  );
  const nowIso = new Date().toISOString();

  const activities = Array.isArray(td.shipment_track_activities)
    ? td.shipment_track_activities
    : [];

  const parsedActivities = activities.map((act) => {
    const st = String(act["sr-status-label"] || act["status"] || "IN_TRANSIT").trim();
    const scanCode = cleanScalarField(act["sr-status"] ?? act["sr-status-id"]) || null;
    const loc = String(act["location"] || "").trim() || null;
    const det = String(act["activity"] || "").trim() || null;
    const dtRaw = act["date"] ? new Date(String(act["date"])) : new Date();
    const isoTime = Number.isNaN(dtRaw.getTime()) ? nowIso : dtRaw.toISOString();
    return { st, scanCode, loc, det, isoTime, raw: act };
  });

  // Sort chronological descending so index 0 is genuinely the latest scan event
  parsedActivities.sort((a, b) => new Date(b.isoTime).getTime() - new Date(a.isoTime).getTime());

  const latestScan = parsedActivities[0];
  const origin = cleanScalarField(primaryTrack?.["origin"]) || shipment?.shiprocket_origin || null;
  const destination =
    cleanScalarField(primaryTrack?.["destination"]) || shipment?.shiprocket_destination || null;
  const currentLocation =
    latestScan?.loc ||
    cleanScalarField(primaryTrack?.["current_location"]) ||
    shipment?.current_tracking_location ||
    null;
  const pickupDate =
    safeIsoTimestamp(primaryTrack?.["pickup_date"]) ||
    (mapped.stage === "shipped" && !shipment?.pickup_date ? latestScan?.isoTime || nowIso : null) ||
    shipment?.pickup_date ||
    null;
  const deliveredDate =
    safeIsoTimestamp(primaryTrack?.["delivered_date"]) ||
    (mapped.stage === "delivered" ? latestScan?.isoTime || nowIso : null) ||
    shipment?.delivered_date ||
    null;

  const latestClassified = classifyCourierScanMilestone(
    latestScan?.st || String(rawStatus || ""),
    latestScan?.det || null,
  );
  const isNdrOrException =
    latestClassified.isException && latestClassified.category === "exception";

  const effectiveAwb =
    targetAwb ||
    cleanScalarField(primaryTrack?.["awb_code"]) ||
    shipment?.awb_code ||
    shipment?.awb_number ||
    null;
  const trackingUrl =
    sanitizeCarrierUrl(typeof td.track_url === "string" ? td.track_url : null) ||
    sanitizeCarrierUrl(shipment?.tracking_url) ||
    (effectiveAwb ? `https://shiprocket.co/tracking/${encodeURIComponent(effectiveAwb)}` : null);

  const previousStatus = shipment?.shipment_status || shipment?.status || order?.shipment_status;
  const statusChanged = previousStatus !== mapped.shipmentStatus;

  if (shipment?.id) {
    const nextNdrAttempts =
      isNdrOrException && statusChanged
        ? (shipment.ndr_attempts || 0) + 1
        : shipment.ndr_attempts || 0;

    await updateShipmentById(shipment.id, {
      status: mapped.shipmentStatus,
      shipment_status: mapped.shipmentStatus,
      ...(statusId !== null ? { shipment_status_id: statusId } : {}),
      ...(origin ? { shiprocket_origin: origin } : {}),
      ...(destination ? { shiprocket_destination: destination } : {}),
      ...(currentLocation ? { current_tracking_location: currentLocation } : {}),
      ...(pickupDate ? { pickup_date: pickupDate } : {}),
      ...(deliveredDate
        ? { delivered_date: deliveredDate, actual_delivery_date: deliveredDate }
        : {}),
      ...(td.etd ? { estimated_delivery: td.etd } : {}),
      ...(trackingUrl ? { tracking_url: trackingUrl } : {}),
      ...(isNdrOrException
        ? {
            ndr_status: latestClassified.key,
            ndr_reason: (latestScan?.det || latestClassified.label).slice(0, 400),
            ndr_attempts: nextNdrAttempts,
          }
        : mapped.stage === "delivered"
          ? { ndr_status: null, ndr_reason: null }
          : {}),
      last_tracking_synced_at: nowIso,
      updated_at: nowIso,
    });

    shipment.status = mapped.shipmentStatus;
    shipment.shipment_status = mapped.shipmentStatus;
    if (statusId !== null) shipment.shipment_status_id = statusId;
    if (origin) shipment.shiprocket_origin = origin;
    if (destination) shipment.shiprocket_destination = destination;
    if (currentLocation) shipment.current_tracking_location = currentLocation;
    if (pickupDate) shipment.pickup_date = pickupDate;
    if (deliveredDate) {
      shipment.delivered_date = deliveredDate;
      shipment.actual_delivery_date = deliveredDate;
    }
    if (trackingUrl) shipment.tracking_url = trackingUrl;
    if (td.etd) shipment.estimated_delivery = td.etd;
    shipment.last_tracking_synced_at = nowIso;
    if (isNdrOrException) {
      shipment.ndr_status = latestClassified.key;
      shipment.ndr_reason = (latestScan?.det || latestClassified.label).slice(0, 400);
      shipment.ndr_attempts = nextNdrAttempts;
    }
  }

  if (order?.id) {
    const isTerminal = ["cancelled", "refunded", "returned"].includes(order.status);
    const isDelivered = mapped.stage === "delivered";
    await syncOrderLogisticsColumns(order.id, {
      shipmentStatus: mapped.shipmentStatus,
      ...(trackingUrl ? { trackingUrl } : {}),
      trackingData: td as unknown as Json,
      lastTrackingSyncedAt: nowIso,
      ...(!isTerminal ? { orderStatus: mapped.stage } : {}),
      ...(isDelivered ? { deliveredAt: deliveredDate || nowIso } : {}),
      markCodPaid: isDelivered && order.payment_method === "cod" && order.payment_status !== "paid",
    });

    if (!isTerminal) {
      order.status = mapped.stage;
    }
    order.shipment_status = mapped.shipmentStatus;
    order.tracking_url = trackingUrl;
    order.last_tracking_synced_at = nowIso;
    if (isDelivered && order.payment_method === "cod" && order.payment_status !== "paid") {
      order.payment_status = "paid";
    }

    if (statusChanged) {
      await insertOrderStatusHistory({
        orderId: order.id,
        status: !isTerminal ? mapped.stage : order.status,
        comment: `Shiprocket tracking sync: ${latestScan?.det || mapped.label}${currentLocation ? ` (${currentLocation})` : ""}.`,
        changedBy: "system_shiprocket",
      });
    }

    const notifKey = resolveNotificationKeyFromMilestone(latestClassified.key, mapped.stage);
    if (notifKey && order.order_number) {
      await emitTrackingMilestoneNotification({
        orderId: order.id,
        orderNumber: order.order_number,
        eventKey: notifKey,
        courierName: shipment?.courier_name || order.courier_name || order.courier_partner,
        awbCode: effectiveAwb,
        location: currentLocation,
        trackingUrl,
      });
    }
  }

  let newEventsInserted = 0;
  if (parsedActivities.length > 0 && effectiveAwb) {
    const entries = parsedActivities.map((r) => ({
      status: r.st,
      location: r.loc,
      details: r.det,
      courierScanCode: r.scanCode,
      eventTime: r.isoTime,
      rawEvent: r.raw as unknown as Json,
    }));
    newEventsInserted = await insertDeduplicatedTrackingEvents({
      shipmentId: shipment?.id ?? null,
      orderId: order?.id ?? null,
      awbNumber: effectiveAwb,
      entries,
    });
  }

  return { mapped, updated: statusChanged || newEventsInserted > 0 };
}

/**
 * Fetches complete tracking status & scan history for an Order Number or AWB Code,
 * syncing live updates from Shiprocket when credentials are active, respecting
 * terminal-status suppression and cooldown rate limiting.
 */
export async function trackShiprocketShipment(
  query: string,
  options: { forceSync?: boolean | undefined } = {},
): Promise<TrackOrderResponseDTO> {
  const cleanQuery = query
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
  const providerStatus: "connected" | "pending_credentials" = isShiprocketConfigured()
    ? "connected"
    : "pending_credentials";
  if (!cleanQuery) {
    throw new Error("Please enter a valid Order Number or AWB Tracking Number.");
  }

  let order: TrackingOrderDTO | null = null;
  let shipment: TrackingShipmentDTO | null = null;

  const sql = getDb();
  if (sql) {
    try {
      const orderRows = await sql<
        Array<Parameters<typeof toSafeTrackingOrder>[0] & Record<string, unknown>>
      >`
        SELECT
          id, order_number, status, payment_method, payment_status, shipment_status,
          awb_number, awb_code, courier_partner, courier_name, tracking_url, shipping_charge,
          subtotal, discount, shipping_fee, total, items, shipping,
          last_tracking_synced_at, cod_remittance_status, created_at, updated_at
        FROM public.orders
        WHERE upper(order_number) = upper(${cleanQuery})
           OR awb_number = ${cleanQuery}
           OR awb_code = ${cleanQuery}
        ORDER BY created_at DESC
        LIMIT 1
      `;
      if (orderRows[0]) {
        order = toSafeTrackingOrder(orderRows[0]);
      }

      if (order) {
        const shipRows = await sql<TrackingShipmentDTO[]>`
          SELECT
            id, order_id, order_number, provider, shiprocket_order_id, shiprocket_shipment_id,
            awb_number, awb_code, courier_partner, courier_name, status, shipment_status,
            shipment_status_id, pickup_status, pickup_pincode, delivery_pincode,
            shiprocket_origin, shiprocket_destination, current_tracking_location,
            shipping_charge, estimated_delivery, pickup_date, delivered_date,
            actual_delivery_date, last_tracking_synced_at, ndr_status, ndr_reason, ndr_attempts,
            cod_remittance_status, cod_remitted_at, cod_remittance_reference,
            tracking_url, created_at, updated_at
          FROM public.shipments
          WHERE order_id = ${order.id}::uuid
          ORDER BY created_at DESC
          LIMIT 1
        `;
        shipment = shipRows[0] || null;
      } else {
        const shipRows = await sql<TrackingShipmentDTO[]>`
          SELECT
            id, order_id, order_number, provider, shiprocket_order_id, shiprocket_shipment_id,
            awb_number, awb_code, courier_partner, courier_name, status, shipment_status,
            shipment_status_id, pickup_status, pickup_pincode, delivery_pincode,
            shiprocket_origin, shiprocket_destination, current_tracking_location,
            shipping_charge, estimated_delivery, pickup_date, delivered_date,
            actual_delivery_date, last_tracking_synced_at, ndr_status, ndr_reason, ndr_attempts,
            cod_remittance_status, cod_remitted_at, cod_remittance_reference,
            tracking_url, created_at, updated_at
          FROM public.shipments
          WHERE awb_number = ${cleanQuery}
             OR awb_code = ${cleanQuery}
             OR upper(order_number) = upper(${cleanQuery})
          ORDER BY created_at DESC
          LIMIT 1
        `;
        shipment = shipRows[0] || null;
        if (shipment?.order_id) {
          const linkedRows = await sql<
            Array<Parameters<typeof toSafeTrackingOrder>[0] & Record<string, unknown>>
          >`
            SELECT
              id, order_number, status, payment_method, payment_status, shipment_status,
              awb_number, awb_code, courier_partner, courier_name, tracking_url, shipping_charge,
              subtotal, discount, shipping_fee, total, items, shipping,
              last_tracking_synced_at, cod_remittance_status, created_at, updated_at
            FROM public.orders
            WHERE id = ${shipment.order_id}::uuid
            LIMIT 1
          `;
          if (linkedRows[0]) {
            order = toSafeTrackingOrder(linkedRows[0]);
          }
        }
      }
    } catch {
      order = null;
      shipment = null;
    }
  }

  if (!sql) {
    const { data: orderByNum } = await supabaseAdmin
      .from("orders")
      .select(RAW_ORDER_TRACKING_SELECT)
      .eq("order_number", cleanQuery)
      .maybeSingle();

    if (orderByNum) {
      order = toSafeTrackingOrder(orderByNum);
    } else {
      const { data: orderByAwb } = await supabaseAdmin
        .from("orders")
        .select(RAW_ORDER_TRACKING_SELECT)
        .eq("awb_number", cleanQuery)
        .maybeSingle();
      order = toSafeTrackingOrder(orderByAwb || null);

      if (!order) {
        const { data: orderByAwbCode } = await supabaseAdmin
          .from("orders")
          .select(RAW_ORDER_TRACKING_SELECT)
          .eq("awb_code", cleanQuery)
          .maybeSingle();
        order = toSafeTrackingOrder(orderByAwbCode || null);
      }
    }

    if (order) {
      const { data } = await supabaseAdmin
        .from("shipments")
        .select(RAW_SHIPMENT_TRACKING_SELECT)
        .eq("order_id", order.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      shipment = (data as TrackingShipmentDTO | null) || null;
    } else {
      const { data: byAwb } = await supabaseAdmin
        .from("shipments")
        .select(RAW_SHIPMENT_TRACKING_SELECT)
        .eq("awb_number", cleanQuery)
        .maybeSingle();

      if (byAwb) {
        shipment = byAwb as TrackingShipmentDTO;
      } else {
        const { data: byAwbCode } = await supabaseAdmin
          .from("shipments")
          .select(RAW_SHIPMENT_TRACKING_SELECT)
          .eq("awb_code", cleanQuery)
          .maybeSingle();
        shipment = (byAwbCode as TrackingShipmentDTO | null) || null;
      }

      if (shipment?.order_id) {
        const { data: linkedOrder } = await supabaseAdmin
          .from("orders")
          .select(RAW_ORDER_TRACKING_SELECT)
          .eq("id", shipment.order_id)
          .maybeSingle();
        order = toSafeTrackingOrder(linkedOrder || null);
      }
    }
  }

  if (!order && !shipment) {
    return {
      found: false,
      providerStatus,
      message: `No order or shipment found matching "${cleanQuery}".`,
      events: [],
      history: [],
    };
  }

  const targetAwb =
    shipment?.awb_code || shipment?.awb_number || order?.awb_code || order?.awb_number || null;
  const targetSrShipmentId = shipment?.shiprocket_shipment_id || null;

  const currentStage = mapShiprocketStatus(
    shipment?.shipment_status || shipment?.status || order?.shipment_status || order?.status,
  );
  const isTerminalTrackingState =
    currentStage.shipmentStatus === "delivered" ||
    currentStage.shipmentStatus === "cancelled" ||
    currentStage.shipmentStatus === "rto_delivered";

  const canQueryShiprocket =
    (!shipment?.provider ||
      shipment.provider === "shiprocket" ||
      Boolean(shipment?.shiprocket_shipment_id)) &&
    (!isTerminalTrackingState || Boolean(options.forceSync));

  let syncSource: "live" | "cached" | "database" = "database";
  const lastSyncStr = shipment?.last_tracking_synced_at || order?.last_tracking_synced_at || null;
  const syncKey = targetAwb || targetSrShipmentId || shipment?.id || order?.id || cleanQuery;
  const cooldownRedisKey = `shiprocket:track:cooldown:${syncKey}`;

  let withinCooldown = false;
  if (!options.forceSync) {
    if (lastSyncStr) {
      const elapsed = Date.now() - new Date(lastSyncStr).getTime();
      if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < TRACKING_SYNC_COOLDOWN_MS) {
        withinCooldown = true;
      }
    }
    if (!withinCooldown) {
      try {
        const redis = getRedis();
        if (redis) {
          const cachedTick = await redis.get(cooldownRedisKey);
          if (cachedTick) withinCooldown = true;
        }
      } catch {
        // Non-fatal
      }
    }
  }

  if (withinCooldown && canQueryShiprocket) {
    syncSource = "cached";
  }

  if (
    (targetAwb || targetSrShipmentId) &&
    providerStatus === "connected" &&
    canQueryShiprocket &&
    !withinCooldown
  ) {
    try {
      type ShiprocketTrackPayload = {
        tracking_data?: {
          track_status?: number;
          shipment_status?: number | string;
          etd?: string;
          track_url?: string;
          shipment_track?: Array<Record<string, unknown>>;
          shipment_track_activities?: Array<Record<string, unknown>>;
        };
      };

      let trackRes: {
        ok: boolean;
        status: number;
        data: ShiprocketTrackPayload | null;
        error?: string;
      } | null = null;

      if (targetAwb) {
        trackRes = await shiprocketRequest<ShiprocketTrackPayload>(
          `/courier/track/awb/${encodeURIComponent(targetAwb)}`,
        );
      }

      // Official Shiprocket backup endpoint: GET /courier/track/shipment/{shipment_id}
      if ((!trackRes?.ok || !trackRes.data?.tracking_data) && targetSrShipmentId) {
        trackRes = await shiprocketRequest<ShiprocketTrackPayload>(
          `/courier/track/shipment/${encodeURIComponent(targetSrShipmentId)}`,
        );
      }

      const td = trackRes?.data?.tracking_data;
      if (trackRes?.ok && td) {
        await applyShiprocketTrackingData({ order, shipment, td, targetAwb });
        syncSource = "live";
        try {
          const redis = getRedis();
          if (redis) {
            await redis.set(cooldownRedisKey, Date.now(), {
              ex: Math.floor(TRACKING_SYNC_COOLDOWN_MS / 1000),
            });
          }
        } catch {
          // Ignore Redis cache write error
        }
      }
    } catch {
      // Gracefully serve stored DB timeline if Shiprocket API is temporarily unreachable
    }
  }

  let events: TrackingEventDTO[] = [];
  if (shipment?.id || targetAwb || order?.id) {
    type RawTrackingEv = {
      id: string;
      shipment_id: string | null;
      order_id: string | null;
      awb_number: string;
      status: string;
      location: string | null;
      details: string | null;
      courier_scan_code: string | null;
      event_time: string | null;
      created_at: string | null;
    };
    let evData: RawTrackingEv[];

    if (sql) {
      try {
        evData = await sql<RawTrackingEv[]>`
          SELECT id, shipment_id, order_id, awb_number, status, location, details, courier_scan_code, event_time, created_at
          FROM public.shipment_tracking_events
          WHERE (${targetAwb ?? null}::text IS NOT NULL AND awb_number = ${targetAwb ?? null})
             OR (${shipment?.id ?? null}::uuid IS NOT NULL AND shipment_id = ${shipment?.id ?? null}::uuid)
             OR (${order?.id ?? null}::uuid IS NOT NULL AND order_id = ${order?.id ?? null}::uuid)
          ORDER BY event_time DESC NULLS LAST
        `;
      } catch {
        evData = [];
      }
    } else {
      const queryBuilder = supabaseAdmin
        .from("shipment_tracking_events")
        .select(
          "id, shipment_id, order_id, awb_number, status, location, details, courier_scan_code, event_time, created_at",
        )
        .order("event_time", { ascending: false });

      const { data: restEv } = targetAwb
        ? await queryBuilder.eq("awb_number", targetAwb)
        : shipment?.id
          ? await queryBuilder.eq("shipment_id", shipment.id)
          : await queryBuilder.eq("order_id", order!.id);
      evData = (restEv || []) as RawTrackingEv[];
    }

    events = evData.map((ev) => {
      const classified = classifyCourierScanMilestone(ev.status, ev.details);
      const eventTimeIso = toIsoStringOrNull(ev.event_time);
      const createdAtIso = toIsoStringOrNull(ev.created_at) || eventTimeIso || "";
      return {
        id: ev.id,
        shipment_id: ev.shipment_id,
        order_id: ev.order_id,
        awb_number: ev.awb_number,
        status: ev.status,
        current_status: ev.status,
        location: ev.location,
        status_location: ev.location,
        details: ev.details,
        activity: ev.details,
        courier_scan_code: ev.courier_scan_code ?? null,
        classified_key: classified.key,
        classified_label: classified.label,
        category: classified.category,
        is_exception: classified.isException,
        event_time: eventTimeIso,
        status_time: eventTimeIso,
        created_at: createdAtIso,
      };
    });
  }

  let history: OrderStatusHistoryDTO[] = [];
  if (order?.id) {
    if (sql) {
      try {
        const histRows = await sql<OrderStatusHistoryDTO[]>`
          SELECT id, order_id, status, comment, changed_by, created_at
          FROM public.order_status_history
          WHERE order_id = ${order.id}::uuid
          ORDER BY created_at ASC
        `;
        history = histRows.map((h) => ({
          ...h,
          created_at: toIsoStringOrNull(h.created_at),
        }));
      } catch {
        history = [];
      }
    } else {
      const { data: hist } = await supabaseAdmin
        .from("order_status_history")
        .select("id, order_id, status, comment, changed_by, created_at")
        .eq("order_id", order.id)
        .order("created_at", { ascending: true });
      history = hist || [];
    }
  }

  const isOrderCancelledOrReturned = ["cancelled", "refunded", "returned"].includes(
    (order?.status || "").toLowerCase(),
  );
  const normalizedStage = mapShiprocketStatus(
    isOrderCancelledOrReturned
      ? order?.status
      : shipment?.shipment_status || order?.shipment_status || order?.status,
  );
  const latestScanClassified = events[0]
    ? classifyCourierScanMilestone(events[0].status, events[0].details)
    : shipment?.ndr_status
      ? classifyCourierScanMilestone(shipment.ndr_status, shipment.ndr_reason)
      : null;

  const sanitizedShipment = normalizeTrackingShipmentRow(shipment);

  return {
    found: true,
    providerStatus,
    order,
    shipment: sanitizedShipment,
    trackingStage: normalizedStage.stage,
    trackingStageLabel: normalizedStage.label,
    trackingException:
      latestScanClassified && latestScanClassified.isException
        ? { key: latestScanClassified.key, label: latestScanClassified.label }
        : null,
    lastSyncedAt:
      sanitizedShipment?.last_tracking_synced_at || order?.last_tracking_synced_at || null,
    syncSource,
    events,
    history,
  };
}

/**
 * Backup batch synchronization for active in-transit shipments.
 * Invoked by scheduled Vercel Cron (/api/cron/sync-tracking) and Admin batch sync.
 * Skips terminal orders cleanly and respects Shiprocket API rate limits.
 */
export async function syncActiveShiprocketShipmentsBatch(
  options: { limit?: number | undefined; forceSync?: boolean | undefined } = {},
): Promise<{
  providerStatus: "connected" | "pending_credentials";
  syncedCount: number;
  updatedCount: number;
  failedCount: number;
  syncedAt: string;
  results: Array<{
    orderNumber: string;
    awb: string | null;
    status: string;
    updated: boolean;
    error?: string;
  }>;
}> {
  const nowIso = new Date().toISOString();
  if (!isShiprocketConfigured()) {
    return {
      providerStatus: "pending_credentials",
      syncedCount: 0,
      updatedCount: 0,
      failedCount: 0,
      syncedAt: nowIso,
      results: [],
    };
  }

  const limit = Math.max(1, Math.min(50, options.limit || 25));
  type BatchCandidate = {
    id: string;
    order_number: string;
    awb_code: string | null;
    awb_number: string | null;
    shiprocket_shipment_id: string | null;
    status: string;
  };
  let candidates: BatchCandidate[] | null = null;
  let queryFailed = false;

  const sql = getDb();
  if (sql) {
    try {
      candidates = await sql<BatchCandidate[]>`
        SELECT id, order_number, awb_code, awb_number, shiprocket_shipment_id, status
        FROM public.shipments
        WHERE provider = 'shiprocket'
          AND status NOT IN ('delivered', 'cancelled', 'rto_delivered', 'failed')
        ORDER BY last_tracking_synced_at ASC NULLS FIRST
        LIMIT ${limit}
      `;
    } catch {
      queryFailed = true;
    }
  } else {
    const { data, error } = await supabaseAdmin
      .from("shipments")
      .select("id, order_number, awb_code, awb_number, shiprocket_shipment_id, status")
      .eq("provider", "shiprocket")
      .not("status", "in", "(delivered,cancelled,rto_delivered,failed)")
      .order("last_tracking_synced_at", { ascending: true, nullsFirst: true })
      .limit(limit);
    candidates = (data as BatchCandidate[] | null) || null;
    queryFailed = Boolean(error);
  }

  if (queryFailed || !candidates || candidates.length === 0) {
    return {
      providerStatus: "connected",
      syncedCount: 0,
      updatedCount: 0,
      failedCount: queryFailed ? 1 : 0,
      syncedAt: nowIso,
      results: [],
    };
  }

  let syncedCount = 0;
  let updatedCount = 0;
  let failedCount = 0;
  const results: Array<{
    orderNumber: string;
    awb: string | null;
    status: string;
    updated: boolean;
    error?: string;
  }> = [];

  for (const row of candidates) {
    const queryKey = row.awb_code || row.awb_number || row.order_number;
    if (!queryKey) continue;

    const beforeStatus = row.status;
    try {
      const res = await trackShiprocketShipment(queryKey, {
        forceSync: Boolean(options.forceSync),
      });
      syncedCount++;
      const afterStatus = res.shipment?.shipment_status || res.shipment?.status || beforeStatus;
      const didUpdate = afterStatus !== beforeStatus || res.syncSource === "live";
      if (didUpdate) updatedCount++;
      results.push({
        orderNumber: row.order_number,
        awb: row.awb_code || row.awb_number,
        status: afterStatus,
        updated: didUpdate,
      });
    } catch (err) {
      failedCount++;
      results.push({
        orderNumber: row.order_number,
        awb: row.awb_code || row.awb_number,
        status: beforeStatus,
        updated: false,
        error: extractErrorMessage(err),
      });
    }

    if (candidates.length > 1) {
      await delayMs(150);
    }
  }

  return {
    providerStatus: "connected",
    syncedCount,
    updatedCount,
    failedCount,
    syncedAt: new Date().toISOString(),
    results,
  };
}

/**
 * Fetches pending/active Non-Delivery Reports (NDR) from Shiprocket (`GET /ndr/all`)
 * alongside any local shipments flagged with NDR exceptions.
 */
export async function fetchShiprocketNdrList(): Promise<{
  success: boolean;
  items: Array<{
    awb: string;
    orderNumber?: string | undefined;
    courierName?: string | undefined;
    status: string;
    reason?: string | undefined;
    attempts?: number | undefined;
    ndrDate?: string | undefined;
  }>;
  error?: string | undefined;
}> {
  type LocalNdrRow = {
    order_number: string;
    awb_code: string | null;
    awb_number: string | null;
    courier_name: string | null;
    ndr_status: string | null;
    ndr_reason: string | null;
    ndr_attempts: number | null;
    updated_at: string | Date;
  };
  let localNdrs: LocalNdrRow[];
  const sql = getDb();
  if (sql) {
    try {
      localNdrs = await sql<LocalNdrRow[]>`
        SELECT order_number, awb_code, awb_number, courier_name, ndr_status, ndr_reason, ndr_attempts, updated_at
        FROM public.shipments
        WHERE ndr_status IS NOT NULL
        ORDER BY updated_at DESC
        LIMIT 50
      `;
    } catch {
      localNdrs = [];
    }
  } else {
    const { data } = await supabaseAdmin
      .from("shipments")
      .select(
        "order_number, awb_code, awb_number, courier_name, ndr_status, ndr_reason, ndr_attempts, updated_at",
      )
      .not("ndr_status", "is", null)
      .order("updated_at", { ascending: false })
      .limit(50);
    localNdrs = (data as LocalNdrRow[] | null) || [];
  }

  const itemsMap = new Map<
    string,
    {
      awb: string;
      orderNumber?: string | undefined;
      courierName?: string | undefined;
      status: string;
      reason?: string | undefined;
      attempts?: number | undefined;
      ndrDate?: string | undefined;
    }
  >();

  for (const row of localNdrs) {
    const awb = row.awb_code || row.awb_number || "";
    if (!awb) continue;
    itemsMap.set(awb, {
      awb,
      orderNumber: row.order_number,
      courierName: row.courier_name || undefined,
      status: row.ndr_status || "ndr",
      reason: row.ndr_reason || undefined,
      attempts: row.ndr_attempts || 1,
      ndrDate: toIsoStringOrNull(row.updated_at) || undefined,
    });
  }

  if (isShiprocketConfigured()) {
    try {
      const res = await shiprocketRequest<{ data?: Array<Record<string, unknown>> }>("/ndr/all");
      if (res.ok && Array.isArray(res.data?.data)) {
        for (const item of res.data.data) {
          const awb = cleanScalarField(item["awb_code"] ?? item["awb"]);
          if (!awb) continue;
          const existing = itemsMap.get(awb);
          itemsMap.set(awb, {
            awb,
            orderNumber: existing?.orderNumber || cleanScalarField(item["order_id"]) || undefined,
            courierName:
              existing?.courierName || cleanScalarField(item["courier_name"]) || undefined,
            status: cleanScalarField(item["status"] ?? existing?.status) || "ndr",
            reason:
              cleanScalarField(item["reason"] ?? item["ndr_reason"] ?? existing?.reason) ||
              undefined,
            attempts:
              Number(item["attempts"] ?? item["attempt_count"] ?? existing?.attempts ?? 1) || 1,
            ndrDate:
              cleanScalarField(item["updated_at"] ?? item["created_at"]) || existing?.ndrDate,
          });
        }
      }
    } catch {
      // Fall back to local NDR cache gracefully
    }
  }

  return { success: true, items: Array.from(itemsMap.values()) };
}

/**
 * Submits a Shiprocket NDR resolution action (`re-attempt` or `return`) for an AWB
 * via `POST /ndr/{awb}/action` and syncs local shipment state.
 */
export async function submitShiprocketNdrAction(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
  awb?: string | undefined;
  action: "re-attempt" | "return";
  comments?: string | undefined;
  nextDeliveryDate?: string | undefined;
}): Promise<{ success: boolean; message: string }> {
  if (!isShiprocketConfigured()) {
    return { success: false, message: "Shiprocket credentials are not configured." };
  }

  const shipment =
    params.orderId || params.shipmentId ? await resolveShipmentForOrderOrId(params) : null;
  const targetAwb = params.awb?.trim() || shipment?.awb_code || shipment?.awb_number || "";
  if (!targetAwb) {
    return { success: false, message: "Valid AWB number is required for NDR resolution." };
  }

  const body: Record<string, unknown> = {
    action: params.action,
    ...(params.comments ? { comments: params.comments.slice(0, 250) } : {}),
    ...(params.nextDeliveryDate ? { preferred_date: params.nextDeliveryDate } : {}),
  };

  const res = await shiprocketRequest<{ message?: string }>(
    `/ndr/${encodeURIComponent(targetAwb)}/action`,
    { method: "POST", body },
  );

  if (!res.ok) {
    return {
      success: false,
      message: res.error || res.data?.message || "Shiprocket NDR action failed.",
    };
  }

  const nextStatus = params.action === "return" ? "rto_initiated" : "delivery_rescheduled";
  if (shipment?.id) {
    await updateShipmentById(shipment.id, {
      status: nextStatus,
      shipment_status: nextStatus,
      ndr_status: params.action === "return" ? "rto_initiated" : "reattempt_requested",
      ...(params.comments ? { ndr_reason: params.comments.slice(0, 250) } : {}),
      updated_at: new Date().toISOString(),
    });

    await syncOrderLogisticsColumns(shipment.order_id, {
      shipmentStatus: nextStatus,
      orderStatus: params.action === "return" ? "rto" : "in_transit",
    });

    await insertOrderStatusHistory({
      orderId: shipment.order_id,
      status: params.action === "return" ? "rto" : "in_transit",
      comment: `Admin NDR action (${params.action}) submitted for AWB ${targetAwb}${params.comments ? `: ${params.comments}` : ""}.`,
      changedBy: "admin_ndr",
    });
  }

  return {
    success: true,
    message:
      params.action === "return"
        ? `RTO requested for AWB ${targetAwb}.`
        : `Re-attempt scheduled for AWB ${targetAwb}.`,
  };
}

/**
 * Updates COD remittance tracking or manual RTO reconciliation state cleanly in Supabase.
 */
export async function updateCodRemittanceAndRtoState(params: {
  orderId: string;
  codRemittanceStatus?: "pending" | "remitted" | "disputed" | undefined;
  codRemittanceReference?: string | undefined;
  rtoStatus?: "rto_initiated" | "rto_in_transit" | "rto_delivered" | undefined;
}): Promise<{ success: boolean; message: string }> {
  const nowIso = new Date().toISOString();
  const shipment = await resolveShipmentForOrderOrId({ orderId: params.orderId });

  if (shipment?.id) {
    await updateShipmentById(shipment.id, {
      ...(params.codRemittanceStatus
        ? {
            cod_remittance_status: params.codRemittanceStatus,
            ...(params.codRemittanceStatus === "remitted" ? { cod_remitted_at: nowIso } : {}),
          }
        : {}),
      ...(params.codRemittanceReference !== undefined
        ? { cod_remittance_reference: params.codRemittanceReference || null }
        : {}),
      ...(params.rtoStatus ? { status: params.rtoStatus, shipment_status: params.rtoStatus } : {}),
      updated_at: nowIso,
    });
  }

  await syncOrderLogisticsColumns(params.orderId, {
    ...(params.codRemittanceStatus ? { codRemittanceStatus: params.codRemittanceStatus } : {}),
    ...(params.rtoStatus ? { shipmentStatus: params.rtoStatus, orderStatus: "rto" } : {}),
  });

  if (params.rtoStatus && shipment?.order_number) {
    await emitTrackingMilestoneNotification({
      orderId: params.orderId,
      orderNumber: shipment.order_number,
      eventKey: params.rtoStatus,
      courierName: shipment.courier_name || shipment.courier_partner,
      awbCode: shipment.awb_code || shipment.awb_number,
    });
  }

  await insertOrderStatusHistory({
    orderId: params.orderId,
    status: params.rtoStatus ? "rto" : "delivered",
    comment: [
      params.codRemittanceStatus ? `COD remittance marked "${params.codRemittanceStatus}"` : "",
      params.codRemittanceReference ? `Ref: ${params.codRemittanceReference}` : "",
      params.rtoStatus ? `RTO status updated to "${params.rtoStatus}"` : "",
    ]
      .filter(Boolean)
      .join(" · "),
    changedBy: "admin_reconcile",
  });

  return { success: true, message: "Logistics reconciliation updated." };
}

/**
 * Safely dispatches an already-paid CAVENHURST order to Shiprocket (idempotent).
 * Called cleanly from Razorpay payment confirmation and Razorpay server webhooks.
 */
export async function dispatchShiprocketForPaidOrder(
  orderId: string,
): Promise<ShipmentResponse | null> {
  type DispatchOrderRow = {
    id: string;
    order_number: string | null;
    customer_name: string | null;
    customer_email: string | null;
    customer_phone: string | null;
    payment_method: string | null;
    payment_status: string | null;
    subtotal: number | null;
    discount: number | null;
    shipping_fee: number | null;
    total: number;
    items: Json;
    shipping: Json;
  };
  let orderRow: DispatchOrderRow | null;
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql<DispatchOrderRow[]>`
        SELECT id, order_number, customer_name, customer_email, customer_phone,
               payment_method, payment_status, subtotal, discount, shipping_fee, total, items, shipping
        FROM public.orders
        WHERE id = ${orderId}::uuid
        LIMIT 1
      `;
      orderRow = rows[0] || null;
    } catch {
      orderRow = null;
    }
  } else {
    const { data } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, customer_name, customer_email, customer_phone, payment_method, payment_status, subtotal, discount, shipping_fee, total, items, shipping",
      )
      .eq("id", orderId)
      .maybeSingle();
    orderRow = (data as DispatchOrderRow | null) || null;
  }

  if (!orderRow) return null;
  if (orderRow.payment_status !== "paid" && orderRow.payment_method !== "cod") {
    return null;
  }

  const parsedShipping = parseJsonMaybe(orderRow.shipping);
  const shippingObj =
    parsedShipping && typeof parsedShipping === "object"
      ? (parsedShipping as Record<string, unknown>)
      : {};
  const pincode = String(shippingObj["pincode"] || shippingObj["zip"] || "").trim();
  if (!pincode) return null;

  const parsedItems = parseJsonMaybe(orderRow.items);
  const rawItems = Array.isArray(parsedItems) ? parsedItems : [];
  const mappedItems = rawItems.map((entry) => {
    const it = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    return {
      productId:
        typeof (it["productId"] ?? it["product_id"]) === "string"
          ? String(it["productId"] ?? it["product_id"])
          : undefined,
      slug:
        typeof (it["slug"] ?? it["productSlug"] ?? it["product_slug"]) === "string"
          ? String(it["slug"] ?? it["productSlug"] ?? it["product_slug"])
          : undefined,
      name: String(it["name"] || it["title"] || "CAVENHURST Tee"),
      size: typeof it["size"] === "string" ? it["size"] : undefined,
      color: typeof it["color"] === "string" ? it["color"] : undefined,
      qty: Math.max(1, Number(it["qty"] ?? it["quantity"] ?? 1) || 1),
      price: Math.max(0, Number(it["price"] ?? 0) || 0),
      gsm: typeof it["gsm"] === "number" ? it["gsm"] : undefined,
      weightGrams: typeof it["weightGrams"] === "number" ? it["weightGrams"] : undefined,
    };
  });

  if (mappedItems.length === 0) return null;

  const isCod = (orderRow.payment_method || "").toLowerCase() === "cod";

  return createShiprocketShipment({
    orderId: orderRow.id,
    orderNumber: orderRow.order_number || orderRow.id,
    customerName: orderRow.customer_name || String(shippingObj["fullName"] || "Customer"),
    customerEmail: orderRow.customer_email || String(shippingObj["email"] || ""),
    customerPhone: orderRow.customer_phone || String(shippingObj["phone"] || ""),
    shippingAddress: {
      line1: String(shippingObj["address"] || shippingObj["line1"] || ""),
      city: String(shippingObj["city"] || ""),
      state: String(shippingObj["state"] || ""),
      pincode,
    },
    items: mappedItems,
    paymentMode: isCod ? "cod" : "prepaid",
    subTotal: Number(orderRow.total || orderRow.subtotal || 0),
    ...(isCod ? { codAmount: Number(orderRow.total || 0) } : {}),
    shippingCharge: Number(orderRow.shipping_fee || 0),
    discount: Number(orderRow.discount || 0),
    ...(typeof shippingObj["weightGrams"] === "number" && shippingObj["weightGrams"] > 0
      ? { weightGrams: shippingObj["weightGrams"] }
      : {}),
    ...(typeof shippingObj["packagingWeightGrams"] === "number"
      ? { packagingWeightGrams: shippingObj["packagingWeightGrams"] }
      : {}),
    ...(typeof shippingObj["lengthCm"] === "number" ? { lengthCm: shippingObj["lengthCm"] } : {}),
    ...(typeof shippingObj["breadthCm"] === "number"
      ? { breadthCm: shippingObj["breadthCm"] }
      : {}),
    ...(typeof shippingObj["heightCm"] === "number" ? { heightCm: shippingObj["heightCm"] } : {}),
    ...(typeof shippingObj["courierCompanyId"] === "number"
      ? { courierCompanyId: shippingObj["courierCompanyId"] }
      : {}),
    ...(typeof shippingObj["courierMinSlabKg"] === "number"
      ? { courierMinSlabKg: shippingObj["courierMinSlabKg"] }
      : {}),
    assignAwbImmediately: true,
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ORDER_STAGE_PRIORITY: Record<OrderTrackingStage, number> = {
  confirmed: 1,
  processing: 2,
  ready_to_ship: 3,
  shipped: 4,
  in_transit: 5,
  out_for_delivery: 6,
  delivered: 7,
  rto: 8,
  cancelled: 9,
};

export class ShiprocketWebhookValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShiprocketWebhookValidationError";
  }
}

function cleanScalarField(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "string") {
    return cleanEnvValue(value);
  }
  return "";
}

interface MatchedShipmentTarget {
  id: string;
  order_id: string;
  awb_code: string | null;
  awb_number: string | null;
}

async function querySingleShipmentBy(
  column: string,
  value: string,
): Promise<MatchedShipmentTarget | null> {
  if (!value) return null;
  const allowedCols = new Set([
    "awb_code",
    "awb_number",
    "shiprocket_shipment_id",
    "shiprocket_order_id",
    "order_number",
    "order_id",
    "id",
  ]);
  if (!allowedCols.has(column)) return null;

  const sql = getDb();
  if (sql) {
    try {
      const isUuidCol = column === "id" || column === "order_id";
      const rows = isUuidCol
        ? await sql<MatchedShipmentTarget[]>`
            SELECT id, order_id, awb_code, awb_number
            FROM public.shipments
            WHERE ${sql(column)} = ${value}::uuid
            ORDER BY created_at DESC
            LIMIT 1
          `
        : await sql<MatchedShipmentTarget[]>`
            SELECT id, order_id, awb_code, awb_number
            FROM public.shipments
            WHERE ${sql(column)} = ${value}
            ORDER BY created_at DESC
            LIMIT 1
          `;
      return rows[0] || null;
    } catch {
      return null;
    }
  }

  const { data } = await supabaseAdmin
    .from("shipments")
    .select("id, order_id, awb_code, awb_number")
    .eq(column, value)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as MatchedShipmentTarget | null) || null;
}

async function findWebhookTargetRecords(params: {
  awb: string;
  srShipmentId: string;
  srOrderId: string;
  clientOrderNumber: string;
}): Promise<{ shipment: MatchedShipmentTarget | null; orderId: string | null }> {
  const shipmentLookups: Array<[string, string]> = [
    ["awb_code", params.awb],
    ["awb_number", params.awb],
    ["shiprocket_shipment_id", params.srShipmentId],
    ["id", UUID_RE.test(params.srShipmentId) ? params.srShipmentId : ""],
    ["shiprocket_order_id", params.srOrderId],
    ["shiprocket_order_id", params.clientOrderNumber],
    ["order_number", params.clientOrderNumber],
  ];

  for (const [col, val] of shipmentLookups) {
    const found = await querySingleShipmentBy(col, val);
    if (found) {
      return { shipment: found, orderId: found.order_id };
    }
  }

  const orderLookups: Array<[string, string]> = [
    ["awb_code", params.awb],
    ["awb_number", params.awb],
    ["shiprocket_shipment_id", params.srShipmentId],
    ["shiprocket_order_id", params.srOrderId],
    ["shiprocket_order_id", params.clientOrderNumber],
    ["order_number", params.clientOrderNumber],
    ["id", UUID_RE.test(params.clientOrderNumber) ? params.clientOrderNumber : ""],
  ];

  const sql = getDb();
  for (const [col, val] of orderLookups) {
    if (!val) continue;
    let foundOrderId: string | null;
    if (sql) {
      try {
        const rows =
          col === "id"
            ? await sql<Array<{ id: string }>>`
                SELECT id FROM public.orders WHERE id = ${val}::uuid LIMIT 1
              `
            : await sql<Array<{ id: string }>>`
                SELECT id FROM public.orders WHERE ${sql(col)} = ${val} ORDER BY created_at DESC LIMIT 1
              `;
        foundOrderId = rows[0]?.id || null;
      } catch {
        foundOrderId = null;
      }
    } else {
      const { data: orderRow } = await supabaseAdmin
        .from("orders")
        .select("id")
        .eq(col, val)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      foundOrderId = orderRow?.id || null;
    }

    if (foundOrderId) {
      const linkedShipment = await querySingleShipmentBy("order_id", foundOrderId);
      return { shipment: linkedShipment, orderId: foundOrderId };
    }
  }

  return { shipment: null, orderId: null };
}

async function insertDeduplicatedTrackingEvents(params: {
  shipmentId: string | null;
  orderId: string | null;
  awbNumber: string;
  entries: Array<{
    status: string;
    location: string | null;
    details: string | null;
    courierScanCode?: string | null;
    eventTime: string;
    rawEvent: Json;
  }>;
}): Promise<number> {
  if (!params.awbNumber || params.entries.length === 0) return 0;

  const sql = getDb();
  if (sql) {
    let insertedCount = 0;
    for (const r of params.entries) {
      try {
        const rawJson = JSON.stringify(r.rawEvent || {});
        const rows = await sql<Array<{ id: string }>>`
          INSERT INTO public.shipment_tracking_events (
            shipment_id, order_id, awb_number, status, location, details, courier_scan_code, event_time, raw_event
          ) VALUES (
            ${params.shipmentId}::uuid,
            ${params.orderId}::uuid,
            ${params.awbNumber},
            ${r.status},
            ${r.location},
            ${r.details},
            ${r.courierScanCode ?? null},
            ${r.eventTime}::timestamptz,
            ${rawJson}::jsonb
          )
          ON CONFLICT (awb_number, status, COALESCE(location, ''), event_time)
          WHERE awb_number IS NOT NULL AND event_time IS NOT NULL
          DO NOTHING
          RETURNING id
        `;
        if (rows.length > 0) insertedCount += 1;
      } catch {
        // Ignore individual bad/duplicate scan row without breaking tracking sync
      }
    }
    return insertedCount;
  }

  const { data: existingScans } = await supabaseAdmin
    .from("shipment_tracking_events")
    .select("status, location, event_time")
    .eq("awb_number", params.awbNumber);

  const seen = new Set(
    (existingScans || []).map(
      (s) =>
        `${s.status}|${s.location || ""}|${s.event_time ? new Date(s.event_time).toISOString() : ""}`,
    ),
  );

  const uniqueRows = params.entries
    .filter((r) => !seen.has(`${r.status}|${r.location || ""}|${r.eventTime}`))
    .map((r) => ({
      shipment_id: params.shipmentId,
      order_id: params.orderId,
      awb_number: params.awbNumber,
      status: r.status,
      location: r.location,
      details: r.details,
      courier_scan_code: r.courierScanCode ?? null,
      event_time: r.eventTime,
      raw_event: r.rawEvent,
    }));

  if (uniqueRows.length > 0) {
    const { error } = await supabaseAdmin.from("shipment_tracking_events").insert(uniqueRows);
    return error ? 0 : uniqueRows.length;
  }
  return 0;
}

/**
 * Verifies Shiprocket webhook authenticity via timing-safe comparison against `x-api-key`
 * matching `SHIPROCKET_WEBHOOK_SECRET`. Always fails closed if secret or header is missing.
 */
export function verifyShiprocketWebhookSignature(headerToken: string | null | undefined): boolean {
  const config = getShiprocketConfig();
  if (!config.webhookSecret || !headerToken) return false;

  const cleanToken = headerToken.trim();
  const cleanSecret = config.webhookSecret.trim();
  if (!cleanToken || !cleanSecret) return false;

  try {
    const expectedBuf = Buffer.from(cleanSecret, "utf8");
    const providedBuf = Buffer.from(cleanToken, "utf8");
    if (expectedBuf.length !== providedBuf.length) return false;
    return timingSafeEqual(expectedBuf, providedBuf);
  } catch {
    return false;
  }
}

async function updateShippingWebhookEventStatus(
  eventId: string,
  fields: { processed?: boolean; error?: string | null },
): Promise<void> {
  const sql = getDb();
  if (sql) {
    try {
      const cleanRecord: Record<string, unknown> = {};
      if (fields.processed !== undefined) cleanRecord["processed"] = fields.processed;
      if (fields.error !== undefined) cleanRecord["error"] = fields.error;
      await sql`
        UPDATE public.shipping_webhook_events
        SET ${sql(cleanRecord as never)}
        WHERE event_id = ${eventId}
      `;
      return;
    } catch {
      // Fall back to REST API
    }
  }

  await supabaseAdmin.from("shipping_webhook_events").update(fields).eq("event_id", eventId);
}

/**
 * Idempotently processes incoming Shiprocket webhook updates, stores webhook & tracking events,
 * matches shipments by AWB or shipment ID, synchronizes shipment & order statuses, and settles COD
 * orders upon delivery.
 */
export async function processShiprocketWebhook(
  payload: Record<string, unknown>,
  headerEventId?: string | null,
): Promise<{
  processed: boolean;
  duplicate?: boolean;
  matched?: boolean;
  mappedStatus?: OrderTrackingStage;
  shipmentStatus?: string;
  orderId?: string;
}> {
  const awb =
    cleanScalarField(payload["awb"]) ||
    cleanScalarField(payload["awb_code"]) ||
    cleanScalarField(payload["awb_number"]);
  const srShipmentId =
    cleanScalarField(payload["shipment_id"]) ||
    cleanScalarField(payload["sr_shipment_id"]) ||
    cleanScalarField(payload["shiprocket_shipment_id"]);
  const srOrderId =
    cleanScalarField(payload["sr_order_id"]) || cleanScalarField(payload["shiprocket_order_id"]);
  const clientOrderNumber =
    cleanScalarField(payload["order_id"]) || cleanScalarField(payload["order_number"]);

  const scans = Array.isArray(payload["scans"])
    ? (payload["scans"] as Array<Record<string, unknown>>)
    : [];
  const latestScanStatus =
    scans.length > 0 ? cleanScalarField(scans[0]?.["sr-status-label"] ?? scans[0]?.["status"]) : "";

  const rawStatus =
    cleanScalarField(payload["current_status"]) ||
    cleanScalarField(payload["shipment_status"]) ||
    cleanScalarField(payload["status"]) ||
    cleanScalarField(payload["event"]) ||
    latestScanStatus ||
    cleanScalarField(payload["current_status_id"]) ||
    cleanScalarField(payload["shipment_status_id"]);

  const courierName =
    cleanScalarField(payload["courier_name"]) || cleanScalarField(payload["courier_partner"]);
  const etd = cleanScalarField(payload["etd"]);
  const safeTrackingUrl = sanitizeCarrierUrl(cleanScalarField(payload["tracking_url"]));
  const timestampStr =
    cleanScalarField(payload["current_timestamp"]) ||
    cleanScalarField(payload["timestamp"]) ||
    cleanScalarField(payload["event_time"]);

  const hasIdentifier = Boolean(awb || srShipmentId || srOrderId || clientOrderNumber);
  if (!hasIdentifier || !rawStatus) {
    throw new ShiprocketWebhookValidationError(
      "Invalid Shiprocket webhook payload: AWB/shipment identifier and status are required.",
    );
  }

  const scansDigest =
    scans.length > 0
      ? createHash("sha256")
          .update(
            JSON.stringify(scans.slice(0, 5).map((s) => [s["status"], s["date"], s["location"]])),
          )
          .digest("hex")
          .slice(0, 12)
      : "";

  const deterministicHash = createHash("sha256")
    .update(
      `${awb}|${srShipmentId}|${srOrderId}|${clientOrderNumber}|${rawStatus}|${timestampStr}|${scansDigest}`,
    )
    .digest("hex")
    .slice(0, 24);
  const eventId =
    cleanScalarField(headerEventId || payload["event_id"]) || `sr_${deterministicHash}`;

  const sql = getDb();
  let existingEvent: { id: string; processed: boolean | null } | null;
  if (sql) {
    try {
      const rows = await sql<Array<{ id: string; processed: boolean | null }>>`
        SELECT id, processed
        FROM public.shipping_webhook_events
        WHERE event_id = ${eventId}
        LIMIT 1
      `;
      existingEvent = rows[0] || null;
    } catch {
      existingEvent = null;
    }
  } else {
    const { data } = await supabaseAdmin
      .from("shipping_webhook_events")
      .select("id, processed")
      .eq("event_id", eventId)
      .maybeSingle();
    existingEvent = data || null;
  }

  if (existingEvent?.processed) {
    return { processed: true, duplicate: true };
  }

  if (!existingEvent) {
    if (sql) {
      try {
        const rawPayloadJson = JSON.stringify(payload || {});
        const insertedRows = await sql<Array<{ id: string }>>`
          INSERT INTO public.shipping_webhook_events (
            event_id, provider, event_type, awb_number, shipment_id, received_at, payload, processed
          ) VALUES (
            ${eventId},
            'shiprocket',
            ${rawStatus},
            ${awb || null},
            ${srShipmentId || null},
            now(),
            ${rawPayloadJson}::jsonb,
            false
          )
          ON CONFLICT (event_id) DO NOTHING
          RETURNING id
        `;
        if (insertedRows.length === 0) {
          return { processed: true, duplicate: true };
        }
      } catch (pgErr) {
        const errMsg = pgErr instanceof Error ? pgErr.message : String(pgErr);
        if (/duplicate/i.test(errMsg)) {
          return { processed: true, duplicate: true };
        }
        throw new Error(`Failed to persist webhook event: ${errMsg}`, { cause: pgErr });
      }
    } else {
      const { error: webhookInsertErr } = await supabaseAdmin
        .from("shipping_webhook_events")
        .insert({
          event_id: eventId,
          provider: "shiprocket",
          event_type: rawStatus,
          awb_number: awb || null,
          shipment_id: srShipmentId || null,
          received_at: new Date().toISOString(),
          payload: payload as Json,
          processed: false,
        });

      if (webhookInsertErr) {
        const errMsg = webhookInsertErr.message || "";
        if (webhookInsertErr.code === "23505" || /duplicate/i.test(errMsg)) {
          return { processed: true, duplicate: true };
        }
        throw new Error(`Failed to persist webhook event: ${errMsg}`);
      }
    }
  }

  try {
    const { shipment: targetShipment, orderId: targetOrderId } = await findWebhookTargetRecords({
      awb,
      srShipmentId,
      srOrderId,
      clientOrderNumber,
    });

    const mapped = mapShiprocketStatus(rawStatus);
    const statusId = parseNumericStatusId(
      payload["current_status_id"] ?? payload["shipment_status_id"],
    );

    if (!targetOrderId) {
      await updateShippingWebhookEventStatus(eventId, {
        processed: true,
        error: "No matching CAVENHURST shipment or order found for webhook payload.",
      });

      console.info(
        `[Shiprocket Webhook] Unmatched event processed cleanly (status=${mapped.shipmentStatus})`,
      );
      return {
        processed: true,
        duplicate: false,
        matched: false,
        mappedStatus: mapped.stage,
        shipmentStatus: mapped.shipmentStatus,
      };
    }

    const nowIso = new Date().toISOString();
    const webhookEntries =
      scans.length > 0
        ? scans.map((sc) => {
            const dt = sc["date"] || sc["timestamp"] || timestampStr;
            const parsedDt = dt ? new Date(String(dt)) : new Date();
            const evIso = Number.isNaN(parsedDt.getTime()) ? nowIso : parsedDt.toISOString();
            return {
              status: cleanScalarField(sc["sr-status-label"] ?? sc["status"]) || mapped.label,
              location: cleanScalarField(sc["location"]) || null,
              details: cleanScalarField(sc["activity"] ?? sc["details"]) || null,
              courierScanCode: cleanScalarField(sc["sr-status"] ?? sc["sr-status-id"]) || null,
              eventTime: evIso,
              rawEvent: sc as unknown as Json,
            };
          })
        : [
            {
              status: rawStatus,
              location:
                cleanScalarField(payload["location"] ?? payload["current_status_location"]) || null,
              details:
                cleanScalarField(payload["activity"] ?? payload["description"]) ||
                `Shiprocket update: ${rawStatus}`,
              courierScanCode: cleanScalarField(payload["current_status_id"]) || null,
              eventTime: safeIsoTimestamp(timestampStr) || nowIso,
              rawEvent: payload as Json,
            },
          ];

    webhookEntries.sort(
      (a, b) => new Date(b.eventTime).getTime() - new Date(a.eventTime).getTime(),
    );

    const latestWebhookEntry = webhookEntries[0];
    const currentLocation =
      latestWebhookEntry?.location ||
      cleanScalarField(payload["current_location"] ?? payload["location"]) ||
      null;
    const origin = cleanScalarField(payload["origin"]) || null;
    const destination = cleanScalarField(payload["destination"]) || null;
    const pickupDate =
      safeIsoTimestamp(payload["pickup_date"]) ||
      (mapped.stage === "shipped" ? latestWebhookEntry?.eventTime || nowIso : null);
    const deliveredDate =
      safeIsoTimestamp(payload["delivered_date"]) ||
      (mapped.stage === "delivered" ? latestWebhookEntry?.eventTime || nowIso : null);
    const latestClassified = classifyCourierScanMilestone(
      latestWebhookEntry?.status || rawStatus,
      latestWebhookEntry?.details || null,
    );
    const isException = latestClassified.isException && latestClassified.category === "exception";

    if (targetShipment?.id) {
      await updateShipmentById(targetShipment.id, {
        status: mapped.shipmentStatus,
        shipment_status: mapped.shipmentStatus,
        ...(statusId !== null ? { shipment_status_id: statusId } : {}),
        ...(awb ? { awb_code: awb, awb_number: awb } : {}),
        ...(srShipmentId ? { shiprocket_shipment_id: srShipmentId } : {}),
        ...(srOrderId ? { shiprocket_order_id: srOrderId } : {}),
        ...(courierName ? { courier_name: courierName, courier_partner: courierName } : {}),
        ...(etd ? { estimated_delivery: etd } : {}),
        ...(safeTrackingUrl ? { tracking_url: safeTrackingUrl } : {}),
        ...(origin ? { shiprocket_origin: origin } : {}),
        ...(destination ? { shiprocket_destination: destination } : {}),
        ...(currentLocation ? { current_tracking_location: currentLocation } : {}),
        ...(pickupDate ? { pickup_date: pickupDate } : {}),
        ...(deliveredDate
          ? { delivered_date: deliveredDate, actual_delivery_date: deliveredDate }
          : {}),
        ...(isException
          ? {
              ndr_status: latestClassified.key,
              ndr_reason: (latestWebhookEntry?.details || latestClassified.label).slice(0, 400),
            }
          : mapped.stage === "delivered"
            ? { ndr_status: null, ndr_reason: null }
            : {}),
        last_tracking_synced_at: nowIso,
        ...(mapped.stage === "cancelled" ? { cancelled_at: nowIso } : {}),
        updated_at: nowIso,
      });
    }

    const effectiveAwb =
      awb ||
      targetShipment?.awb_code ||
      targetShipment?.awb_number ||
      srShipmentId ||
      clientOrderNumber ||
      srOrderId;

    await insertDeduplicatedTrackingEvents({
      shipmentId: targetShipment?.id ?? null,
      orderId: targetOrderId,
      awbNumber: effectiveAwb,
      entries: webhookEntries,
    });

    type WebhookOrderStateRow = {
      order_number: string | null;
      status: string;
      payment_method: string | null;
      payment_status: string | null;
      courier_name: string | null;
      courier_partner: string | null;
    };
    let orderRow: WebhookOrderStateRow | null = null;
    if (sql) {
      try {
        const rows = await sql<WebhookOrderStateRow[]>`
          SELECT order_number, status, payment_method, payment_status, courier_name, courier_partner
          FROM public.orders
          WHERE id = ${targetOrderId}::uuid
          LIMIT 1
        `;
        orderRow = rows[0] || null;
      } catch {
        orderRow = null;
      }
    } else {
      const { data } = await supabaseAdmin
        .from("orders")
        .select(
          "order_number, status, payment_method, payment_status, courier_name, courier_partner",
        )
        .eq("id", targetOrderId)
        .maybeSingle();
      orderRow = (data as WebhookOrderStateRow | null) || null;
    }

    if (orderRow) {
      const isTerminal = ["cancelled", "refunded", "returned"].includes(orderRow.status);
      const currentStage = mapShiprocketStatus(orderRow.status).stage;
      const wouldRegressDelivered =
        orderRow.status === "delivered" &&
        ORDER_STAGE_PRIORITY[mapped.stage] < ORDER_STAGE_PRIORITY.delivered;
      const nextOrderStatus = !isTerminal && !wouldRegressDelivered ? mapped.stage : null;
      const isDelivered = mapped.stage === "delivered" && !isTerminal;
      const markCodPaid =
        isDelivered && orderRow.payment_method === "cod" && orderRow.payment_status !== "paid";

      await syncOrderLogisticsColumns(targetOrderId, {
        shipmentStatus: mapped.shipmentStatus,
        ...(awb ? { awbCode: awb } : {}),
        ...(srShipmentId ? { shiprocketShipmentId: srShipmentId } : {}),
        ...(srOrderId ? { shiprocketOrderId: srOrderId } : {}),
        ...(courierName ? { courierName } : {}),
        ...(safeTrackingUrl ? { trackingUrl: safeTrackingUrl } : {}),
        trackingData: payload as Json,
        lastTrackingSyncedAt: nowIso,
        ...(nextOrderStatus ? { orderStatus: nextOrderStatus } : {}),
        ...(isDelivered ? { deliveredAt: deliveredDate || nowIso } : {}),
        markCodPaid,
      });

      await insertOrderStatusHistory({
        orderId: targetOrderId,
        status: nextOrderStatus || currentStage,
        comment: `Shiprocket webhook: ${rawStatus || mapped.label}${effectiveAwb ? ` (Ref ${effectiveAwb})` : ""}${currentLocation ? ` · ${currentLocation}` : ""}${markCodPaid ? " · COD settled as Paid" : ""}.`,
        changedBy: "webhook_shiprocket",
      });

      const notifKey = resolveNotificationKeyFromMilestone(latestClassified.key, mapped.stage);
      if (notifKey && orderRow.order_number) {
        await emitTrackingMilestoneNotification({
          orderId: targetOrderId,
          orderNumber: orderRow.order_number,
          eventKey: notifKey,
          courierName: courierName || orderRow.courier_name || orderRow.courier_partner,
          awbCode: effectiveAwb,
          location: currentLocation,
          trackingUrl: safeTrackingUrl,
        });
      }
    }

    await updateShippingWebhookEventStatus(eventId, { processed: true, error: null });

    console.info(
      `[Shiprocket Webhook] Processed event ${eventId} (status=${mapped.shipmentStatus})`,
    );

    return {
      processed: true,
      duplicate: false,
      matched: true,
      mappedStatus: mapped.stage,
      shipmentStatus: mapped.shipmentStatus,
      orderId: targetOrderId,
    };
  } catch (err) {
    const safeError = extractErrorMessage(err).slice(0, 500);
    try {
      await updateShippingWebhookEventStatus(eventId, { error: safeError });
    } catch {
      // Non-fatal if audit failure record cannot update
    }

    await logStructuredServerError({
      source: "shipping",
      action: "webhook_shipping_updates",
      targetType: "shipping_webhook_events",
      targetId: eventId,
      error: err,
    });
    throw err;
  }
}

/**
 * Public HTTP handler for `POST /api/webhooks/shipping-updates` (and legacy alias
 * `/api/webhooks/shipping`). Validates `x-api-key`, verifies JSON payload structure,
 * processes Shiprocket updates idempotently, and never exposes secrets or customer PII.
 */
export async function handleShiprocketWebhookHttpRequest(request: Request): Promise<Response> {
  const jsonHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        Allow: "POST, OPTIONS",
        "Cache-Control": "no-store",
      },
    });
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed. Use POST." }), {
      status: 405,
      headers: {
        ...jsonHeaders,
        Allow: "POST, OPTIONS",
      },
    });
  }

  const apiKeyHeader = request.headers.get("x-api-key");
  if (!verifyShiprocketWebhookSignature(apiKeyHeader)) {
    console.warn(
      "[Shiprocket Webhook] Rejected unauthorized request: invalid or missing x-api-key",
    );
    return new Response(
      JSON.stringify({ ok: false, error: "Unauthorized: Invalid or missing x-api-key header." }),
      { status: 401, headers: jsonHeaders },
    );
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Failed to read request body." }), {
      status: 400,
      headers: jsonHeaders,
    });
  }

  if (!rawBody.trim()) {
    return new Response(
      JSON.stringify({ ok: false, error: "Empty request body. Expected JSON payload." }),
      { status: 400, headers: jsonHeaders },
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Malformed JSON payload." }), {
      status: 400,
      headers: jsonHeaders,
    });
  }

  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return new Response(
      JSON.stringify({ ok: false, error: "Invalid payload format. Expected a JSON object." }),
      { status: 400, headers: jsonHeaders },
    );
  }

  const headerEventId = request.headers.get("x-event-id");

  try {
    const result = await processShiprocketWebhook(
      parsedBody as Record<string, unknown>,
      headerEventId,
    );

    return new Response(
      JSON.stringify({
        ok: true,
        status: "success",
        received: true,
        processed: result.processed,
        duplicate: Boolean(result.duplicate),
        ...(result.matched !== undefined ? { matched: result.matched } : {}),
        ...(result.shipmentStatus ? { shipmentStatus: result.shipmentStatus } : {}),
        ...(result.mappedStatus ? { orderStatus: result.mappedStatus } : {}),
      }),
      { status: 200, headers: jsonHeaders },
    );
  } catch (err) {
    if (err instanceof ShiprocketWebhookValidationError) {
      return new Response(JSON.stringify({ ok: false, error: err.message }), {
        status: 400,
        headers: jsonHeaders,
      });
    }

    await logStructuredServerError({
      source: "shipping",
      action: "http_webhook_shipping_updates",
      error: err,
    });

    return new Response(
      JSON.stringify({ ok: false, error: "Failed to process shipping webhook update." }),
      { status: 500, headers: jsonHeaders },
    );
  }
}

/**
 * Scheduled backup sync HTTP handler for `GET`/`POST /api/cron/sync-tracking`.
 * Authenticates via timing-safe comparison against `CRON_SECRET`, syncs open shipments
 * via Shiprocket Tracking APIs, and fails closed if CRON_SECRET is unconfigured.
 */
export async function handleCronSyncTrackingHttpRequest(request: Request): Promise<Response> {
  const jsonHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  if (request.method !== "GET" && request.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed." }), {
      status: 405,
      headers: { ...jsonHeaders, Allow: "GET, POST" },
    });
  }

  const configuredSecret = cleanEnvValue(process.env["CRON_SECRET"]);
  if (!configuredSecret) {
    console.error("[Cron Sync] Scheduled sync rejected: cron authorization secret unset.");
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized." }), {
      status: 401,
      headers: jsonHeaders,
    });
  }

  const authHeader = request.headers.get("authorization") || "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerToken = bearerToken || (request.headers.get("x-cron-secret") || "").trim();

  let authorized = false;
  if (headerToken) {
    try {
      const expectedBuf = Buffer.from(configuredSecret, "utf8");
      const providedBuf = Buffer.from(headerToken, "utf8");
      authorized =
        expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
    } catch {
      authorized = false;
    }
  }

  if (!authorized) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized cron trigger." }), {
      status: 401,
      headers: jsonHeaders,
    });
  }

  try {
    const summary = await syncActiveShiprocketShipmentsBatch({ limit: 35 });
    return new Response(JSON.stringify({ ok: true, ...summary }), {
      status: 200,
      headers: jsonHeaders,
    });
  } catch (error) {
    await logStructuredServerError({
      source: "shipping",
      action: "cron_sync_tracking",
      error,
    });
    return new Response(
      JSON.stringify({ ok: false, error: "Failed to synchronize active shipments." }),
      { status: 500, headers: jsonHeaders },
    );
  }
}
