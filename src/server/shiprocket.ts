import { timingSafeEqual, createHash } from "node:crypto";
import { sanitizeCarrierUrl } from "@/lib/tracking";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";
import { getRedis } from "@/server/redis";
import { logStructuredServerError } from "./logger";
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
  declaredValue?: number | undefined;
  courierCompanyId?: number | undefined;
}

export interface ServiceabilityResult {
  valid: boolean;
  serviceable: boolean;
  providerStatus: "connected" | "pending_credentials";
  pickupPincode: string;
  deliveryPincode: string;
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
    name: string;
    sku?: string | undefined;
    size?: string | undefined;
    color?: string | undefined;
    qty: number;
    price: number;
  }>;
  paymentMode: "prepaid" | "cod";
  subTotal?: number | undefined;
  codAmount?: number | undefined;
  shippingCharge?: number | undefined;
  discount?: number | undefined;
  weightGrams?: number | undefined;
  lengthCm?: number | undefined;
  breadthCm?: number | undefined;
  heightCm?: number | undefined;
  packageType?: string | undefined;
  courierCompanyId?: number | undefined;
  assignAwbImmediately?: boolean | undefined;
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
  pickup_status: string | null;
  pickup_pincode: string;
  delivery_pincode: string;
  shipping_charge: number | null;
  estimated_delivery: string | null;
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
  shipmentStatus?: string | undefined;
  awbWarning?: string | undefined;
  error?: string | undefined;
}

export interface DispatchSettingsSnapshot {
  pickupPincode: string;
  pickupLocation: string;
  companyName: string;
  defaultWeightGrams: number;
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

/**
 * Validates standard 6-digit Indian pincode format (first digit 1-9).
 */
export function isValidIndianPincode(pincode: string): boolean {
  return /^[1-9]\d{5}$/.test(pincode.trim());
}

/**
 * Normalizes a tracking/shipment string across courier statuses into canonical storefront stages.
 */
export function mapShiprocketStatus(rawStatus: string | number | null | undefined): {
  stage: OrderTrackingStage;
  shipmentStatus: string;
  label: string;
} {
  const s = String(rawStatus || "")
    .trim()
    .toUpperCase();

  if (s.includes("RTO DELIVERED") || s.includes("RTO_DELIVERED") || s === "18") {
    return { stage: "rto", shipmentStatus: "rto_delivered", label: "RTO / Return to origin" };
  }
  if (
    s.includes("RTO") ||
    s.includes("RETURN TO ORIGIN") ||
    s === "17" ||
    s === "19" ||
    s === "20"
  ) {
    return { stage: "rto", shipmentStatus: "rto_initiated", label: "RTO / Return to origin" };
  }
  if (s.includes("CANCEL")) {
    return { stage: "cancelled", shipmentStatus: "cancelled", label: "Cancelled" };
  }
  if (s === "DELIVERED" || s === "DLVD" || s === "7") {
    return { stage: "delivered", shipmentStatus: "delivered", label: "Delivered" };
  }
  if (
    s.includes("OUT FOR DELIVERY") ||
    s.includes("OUT_FOR_DELIVERY") ||
    s === "OFD" ||
    s === "6"
  ) {
    return {
      stage: "out_for_delivery",
      shipmentStatus: "out_for_delivery",
      label: "Out for delivery",
    };
  }
  if (
    s.includes("IN TRANSIT") ||
    s.includes("IN_TRANSIT") ||
    s.includes("REACHED") ||
    s.includes("DISPATCHED") ||
    s === "18_TRANSIT" ||
    s === "20_TRANSIT"
  ) {
    return { stage: "in_transit", shipmentStatus: "in_transit", label: "In transit" };
  }
  if (s.includes("PICKED UP") || s.includes("PICKED_UP") || s.includes("SHIPPED")) {
    return { stage: "shipped", shipmentStatus: "shipped", label: "Shipped" };
  }
  if (
    s.includes("READY TO SHIP") ||
    s.includes("READY_TO_SHIP") ||
    s.includes("PICKUP SCHEDULED") ||
    s.includes("PICKUP GENERATED") ||
    s.includes("MANIFEST") ||
    s.includes("AWB ASSIGNED") ||
    s.includes("LABEL GENERATED") ||
    s === "3" ||
    s === "4"
  ) {
    return { stage: "ready_to_ship", shipmentStatus: "ready_to_ship", label: "Ready to ship" };
  }
  if (s === "NEW" || s === "INVOICED" || s.includes("PROCESS") || s === "CREATED" || s === "1") {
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
               default_package_weight_grams, default_length_cm, default_breadth_cm,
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
          "pickup_pincode, pickup_address_name, shiprocket_pickup_location, default_package_weight_grams, default_length_cm, default_breadth_cm, default_height_cm, package_type, cod_enabled",
        )
        .eq("id", "default")
        .maybeSingle();
      row = (data as Record<string, unknown> | null) || null;
    }

    if (!row) return fallback;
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
 */
async function resolvePickupLocationNickname(settings: DispatchSettingsSnapshot): Promise<string> {
  const config = getShiprocketConfig();
  if (config.pickupLocation) return config.pickupLocation;

  const emailKey = config.email || "";
  if (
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
        const byEnvName = settings.pickupLocation
          ? addresses.find(
              (a) =>
                String(a["pickup_location"] || "")
                  .trim()
                  .toLowerCase() === settings.pickupLocation.toLowerCase(),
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

  return settings.pickupLocation || "Primary";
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
    const rawWeightKg =
      params.weightKg && params.weightKg > 0
        ? params.weightKg
        : (params.weightGrams || settings.defaultWeightGrams) / 1000;
    const weightKg = Number(Math.max(0.1, rawWeightKg).toFixed(3));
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
        weight: weightKg,
        cod: isCod,
        declared_value: params.declaredValue ? Math.round(params.declaredValue) : undefined,
        length: params.lengthCm || settings.defaultLengthCm,
        breadth: params.breadthCm || settings.defaultBreadthCm,
        height: params.heightCm || settings.defaultHeightCm,
      },
    });

    if (!res.ok) {
      return {
        valid: true,
        serviceable: false,
        providerStatus: "connected",
        pickupPincode,
        deliveryPincode: cleanDelivery,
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
    return {
      valid: true,
      serviceable: false,
      providerStatus: "connected",
      pickupPincode,
      deliveryPincode: cleanDelivery,
      couriers: [],
      message:
        error instanceof Error
          ? `Shiprocket serviceability error: ${error.message}`
          : "Failed to verify serviceability with Shiprocket.",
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
  if (fields.markCodPaid) {
    updatePayload.payment_status = "paid";
  }
  if (fields.trackingData !== undefined) {
    updatePayload.tracking_data = fields.trackingData;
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
  const weightGrams = Math.max(
    100,
    params.weightGrams || settings.defaultWeightGrams || SHIPROCKET_DEFAULTS.DEFAULT_WEIGHT_GRAMS,
  );
  const weightKg = Number((weightGrams / 1000).toFixed(3));
  const lengthCm = params.lengthCm || settings.defaultLengthCm;
  const breadthCm = params.breadthCm || settings.defaultBreadthCm;
  const heightCm = params.heightCm || settings.defaultHeightCm;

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
  const { data: orderCheck } = await supabaseAdmin
    .from("orders")
    .select("payment_status, payment_method, total, customer_id, user_id")
    .eq("id", params.orderId)
    .maybeSingle();

  if (params.paymentMode === "prepaid" && orderCheck && orderCheck.payment_status !== "paid") {
    return {
      success: false,
      providerStatus: isShiprocketConfigured() ? "connected" : "pending_credentials",
      error: "Prepaid order payment has not been verified yet. Refusing to create shipment.",
    };
  }

  if (!isShiprocketConfigured()) {
    return {
      success: false,
      providerStatus: "pending_credentials",
      error:
        "Shiprocket API credentials are not configured. Set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD to create live shipments.",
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

    const pickupLocation = await resolvePickupLocationNickname(settings);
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

    const createRes = await shiprocketRequest<{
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

    const { data: insertedShipment, error: insertError } = await supabaseAdmin
      .from("shipments")
      .insert(shipmentRecord)
      .select("id")
      .single();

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

    await supabaseAdmin.from("order_status_history").insert({
      order_id: params.orderId,
      status: awbCode ? "ready_to_ship" : "processing",
      comment: awbCode
        ? `Shiprocket shipment ${srShipmentId} created with AWB ${awbCode} (${courierName || "Courier Assigned"}).`
        : `Shiprocket order ${srOrderId} created (Shipment ${srShipmentId}).${awbWarning ? ` AWB note: ${awbWarning}` : ""}`,
      changed_by: "system_shiprocket",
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
  const query = supabaseAdmin
    .from("shipments")
    .select(
      "id, order_id, shiprocket_order_id, shiprocket_shipment_id, awb_code, awb_number, courier_name, courier_partner, status, shipment_status, label_url, manifest_url, pickup_status",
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
 * Assigns a Shiprocket courier and generates an AWB code for an existing shipment.
 */
export async function assignShiprocketAwb(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
  courierCompanyId?: number | undefined;
}): Promise<ShipmentResponse> {
  if (!isShiprocketConfigured()) {
    return {
      success: false,
      providerStatus: "pending_credentials",
      error: "Shiprocket credentials are not configured.",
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
  if (existingAwb) {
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

  await supabaseAdmin
    .from("shipments")
    .update({
      awb_code: awbCode,
      awb_number: awbCode,
      courier_name: courierName,
      courier_partner: courierName,
      courier_company_id: awbData.courier_company_id || params.courierCompanyId || null,
      tracking_url: trackingUrl,
      status: "ready_to_ship",
      shipment_status: "ready_to_ship",
      updated_at: new Date().toISOString(),
    })
    .eq("id", shipment.id);

  await syncOrderLogisticsColumns(shipment.order_id, {
    awbCode,
    courierName,
    trackingUrl,
    shipmentStatus: "ready_to_ship",
    orderStatus: "ready_to_ship",
  });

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
    trackingUrl,
    shipmentStatus: "ready_to_ship",
  };
}

/**
 * Generates or fetches a printable shipping label PDF URL from Shiprocket.
 */
export async function generateShiprocketLabel(params: {
  orderId?: string | undefined;
  shipmentId?: string | undefined;
}): Promise<{ success: boolean; labelUrl?: string; error?: string }> {
  if (!isShiprocketConfigured()) {
    return { success: false, error: "Shiprocket credentials are not configured." };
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
  await supabaseAdmin
    .from("shipments")
    .update({
      label_url: labelUrl,
      shipping_label_url: labelUrl,
      updated_at: new Date().toISOString(),
    })
    .eq("id", shipment.id);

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
  if (!isShiprocketConfigured()) {
    return { success: false, error: "Shiprocket credentials are not configured." };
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
    return {
      success: false,
      error: res.error || res.data?.message || "Shiprocket pickup scheduling failed.",
    };
  }

  const token = res.data?.response?.pickup_token_number || undefined;
  const scheduledRaw = res.data?.response?.pickup_scheduled_date;
  const scheduledIso =
    scheduledRaw && !Number.isNaN(Date.parse(scheduledRaw))
      ? new Date(scheduledRaw).toISOString()
      : new Date().toISOString();

  await supabaseAdmin
    .from("shipments")
    .update({
      pickup_status: "scheduled",
      pickup_token_number: token || null,
      pickup_scheduled_date: scheduledIso,
      status: "ready_to_ship",
      shipment_status: "ready_to_ship",
      updated_at: new Date().toISOString(),
    })
    .eq("id", shipment.id);

  await syncOrderLogisticsColumns(shipment.order_id, {
    pickupStatus: "scheduled",
    shipmentStatus: "ready_to_ship",
    orderStatus: "ready_to_ship",
  });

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
  if (!isShiprocketConfigured()) {
    return { success: false, error: "Shiprocket credentials are not configured." };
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
  await supabaseAdmin
    .from("shipments")
    .update({
      manifest_url: manifestUrl,
      updated_at: new Date().toISOString(),
    })
    .eq("id", shipment.id);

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

  if (isShiprocketConfigured()) {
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
  await supabaseAdmin
    .from("shipments")
    .update({
      status: "cancelled",
      shipment_status: "cancelled",
      cancelled_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", shipment.id);

  await syncOrderLogisticsColumns(shipment.order_id, {
    shipmentStatus: "cancelled",
  });

  await supabaseAdmin.from("order_status_history").insert({
    order_id: shipment.order_id,
    status: "cancelled",
    comment: params.reason || `Shipment ${awb || shipment.shiprocket_order_id || ""} cancelled.`,
    changed_by: "system_shiprocket",
  });

  return { success: true, message: "Shipment cancelled." };
}

/**
 * Fetches complete tracking status & scan history for an Order Number or AWB Code,
 * syncing live updates from Shiprocket when credentials are active.
 */
export async function trackShiprocketShipment(query: string): Promise<TrackOrderResponseDTO> {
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

  const orderFields =
    "id, order_number, status, payment_method, payment_status, shipment_status, awb_number, awb_code, courier_partner, courier_name, tracking_url, shipping_charge, created_at, updated_at";

  const { data: orderByNum } = await supabaseAdmin
    .from("orders")
    .select(orderFields)
    .eq("order_number", cleanQuery)
    .maybeSingle();

  if (orderByNum) {
    order = orderByNum;
  } else {
    const { data: orderByAwb } = await supabaseAdmin
      .from("orders")
      .select(orderFields)
      .eq("awb_number", cleanQuery)
      .maybeSingle();
    order = orderByAwb || null;

    if (!order) {
      const { data: orderByAwbCode } = await supabaseAdmin
        .from("orders")
        .select(orderFields)
        .eq("awb_code", cleanQuery)
        .maybeSingle();
      order = orderByAwbCode || null;
    }
  }

  let shipment: TrackingShipmentDTO | null = null;

  const shipmentFields =
    "id, order_id, order_number, provider, shiprocket_order_id, shiprocket_shipment_id, awb_number, awb_code, courier_partner, courier_name, status, shipment_status, pickup_status, pickup_pincode, delivery_pincode, shipping_charge, estimated_delivery, tracking_url, created_at, updated_at";

  if (order) {
    const { data } = await supabaseAdmin
      .from("shipments")
      .select(shipmentFields)
      .eq("order_id", order.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    shipment = data || null;
  } else {
    const { data: byAwb } = await supabaseAdmin
      .from("shipments")
      .select(shipmentFields)
      .eq("awb_number", cleanQuery)
      .maybeSingle();

    if (byAwb) {
      shipment = byAwb;
    } else {
      const { data: byAwbCode } = await supabaseAdmin
        .from("shipments")
        .select(shipmentFields)
        .eq("awb_code", cleanQuery)
        .maybeSingle();
      shipment = byAwbCode || null;
    }

    if (shipment?.order_id) {
      const { data: linkedOrder } = await supabaseAdmin
        .from("orders")
        .select(orderFields)
        .eq("id", shipment.order_id)
        .maybeSingle();
      order = linkedOrder || null;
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

  // Fetch live Shiprocket AWB tracking when configured (skip archived non-Shiprocket rows)
  const canQueryShiprocket =
    !shipment?.provider ||
    shipment.provider === "shiprocket" ||
    Boolean(shipment?.shiprocket_shipment_id);
  if (targetAwb && providerStatus === "connected" && canQueryShiprocket) {
    try {
      const trackRes = await shiprocketRequest<{
        tracking_data?: {
          track_status?: number;
          shipment_status?: number | string;
          etd?: string;
          track_url?: string;
          shipment_track?: Array<Record<string, unknown>>;
          shipment_track_activities?: Array<Record<string, unknown>>;
        };
      }>(`/courier/track/awb/${encodeURIComponent(targetAwb)}`);

      const td = trackRes.data?.tracking_data;
      if (trackRes.ok && td) {
        const primaryTrack = td.shipment_track?.[0];
        const rawStatus =
          (primaryTrack?.["current_status"] as string | undefined) ||
          td.shipment_status ||
          shipment?.shipment_status;
        const mapped = mapShiprocketStatus(rawStatus);
        const trackingUrl =
          sanitizeCarrierUrl(typeof td.track_url === "string" ? td.track_url : null) ||
          sanitizeCarrierUrl(shipment?.tracking_url) ||
          `https://shiprocket.co/tracking/${encodeURIComponent(targetAwb)}`;

        if (shipment?.id) {
          await supabaseAdmin
            .from("shipments")
            .update({
              status: mapped.shipmentStatus,
              shipment_status: mapped.shipmentStatus,
              tracking_url: trackingUrl,
              ...(td.etd ? { estimated_delivery: td.etd } : {}),
              updated_at: new Date().toISOString(),
            })
            .eq("id", shipment.id);
          shipment.status = mapped.shipmentStatus;
          shipment.shipment_status = mapped.shipmentStatus;
          shipment.tracking_url = trackingUrl;
          if (td.etd) shipment.estimated_delivery = td.etd;
        }

        if (order?.id) {
          const isTerminal = ["cancelled", "refunded", "returned"].includes(order.status);
          const isDelivered = mapped.stage === "delivered";
          await syncOrderLogisticsColumns(order.id, {
            shipmentStatus: mapped.shipmentStatus,
            trackingUrl,
            trackingData: td as unknown as Json,
            ...(!isTerminal ? { orderStatus: mapped.stage } : {}),
            ...(isDelivered ? { deliveredAt: new Date().toISOString() } : {}),
            markCodPaid:
              isDelivered && order.payment_method === "cod" && order.payment_status !== "paid",
          });
          if (!isTerminal) {
            order.status = mapped.stage;
          }
          order.shipment_status = mapped.shipmentStatus;
          order.tracking_url = trackingUrl;
        }

        const activities = Array.isArray(td.shipment_track_activities)
          ? td.shipment_track_activities
          : [];
        if (activities.length > 0) {
          const { data: existingEvents } = await supabaseAdmin
            .from("shipment_tracking_events")
            .select("status, location, details, event_time")
            .eq("awb_number", targetAwb);

          const seen = new Set(
            (existingEvents || []).map(
              (ev) =>
                `${ev.status}|${ev.location || ""}|${ev.event_time ? new Date(ev.event_time).toISOString() : ""}`,
            ),
          );

          const newRows = activities
            .map((act) => {
              const st = String(act["sr-status-label"] || act["status"] || "IN_TRANSIT").trim();
              const loc = String(act["location"] || "").trim() || null;
              const det = String(act["activity"] || "").trim() || null;
              const dtRaw = act["date"] ? new Date(String(act["date"])) : new Date();
              const isoTime = Number.isNaN(dtRaw.getTime())
                ? new Date().toISOString()
                : dtRaw.toISOString();
              return { st, loc, det, isoTime, raw: act };
            })
            .filter((r) => !seen.has(`${r.st}|${r.loc || ""}|${r.isoTime}`))
            .map((r) => ({
              shipment_id: shipment?.id ?? null,
              order_id: order?.id ?? null,
              awb_number: targetAwb,
              status: r.st,
              location: r.loc,
              details: r.det,
              event_time: r.isoTime,
              raw_event: r.raw as unknown as Json,
            }));

          if (newRows.length > 0) {
            await supabaseAdmin.from("shipment_tracking_events").insert(newRows);
          }
        }
      }
    } catch {
      // Gracefully serve stored DB timeline if Shiprocket API is temporarily unreachable
    }
  }

  let events: TrackingEventDTO[] = [];
  if (shipment?.id || targetAwb) {
    const queryBuilder = supabaseAdmin
      .from("shipment_tracking_events")
      .select(
        "id, shipment_id, order_id, awb_number, status, location, details, event_time, created_at",
      )
      .order("event_time", { ascending: false });

    const { data: evData } = targetAwb
      ? await queryBuilder.eq("awb_number", targetAwb)
      : await queryBuilder.eq("shipment_id", shipment!.id);

    events = (evData || []).map((ev) => ({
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
      event_time: ev.event_time,
      status_time: ev.event_time,
      created_at: ev.created_at || ev.event_time || "",
    }));
  }

  let history: OrderStatusHistoryDTO[] = [];
  if (order?.id) {
    const { data: hist } = await supabaseAdmin
      .from("order_status_history")
      .select("id, order_id, status, comment, changed_by, created_at")
      .eq("order_id", order.id)
      .order("created_at", { ascending: true });
    history = hist || [];
  }

  const normalizedStage = mapShiprocketStatus(
    shipment?.shipment_status || order?.shipment_status || order?.status,
  );

  const sanitizedOrder = order
    ? { ...order, tracking_url: sanitizeCarrierUrl(order.tracking_url) }
    : order;
  const sanitizedShipment = shipment
    ? { ...shipment, tracking_url: sanitizeCarrierUrl(shipment.tracking_url) }
    : shipment;

  return {
    found: true,
    providerStatus,
    order: sanitizedOrder,
    shipment: sanitizedShipment,
    trackingStage: normalizedStage.stage,
    trackingStageLabel: normalizedStage.label,
    events,
    history,
  };
}

/**
 * Verifies Shiprocket webhook authenticity via timing-safe comparison against `x-api-key`
 * (or equivalent webhook token header) matching `SHIPROCKET_WEBHOOK_SECRET`.
 * Always fails closed if secret or header token is missing.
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

/**
 * Idempotently processes incoming Shiprocket webhook updates, stores webhook & tracking events,
 * synchronizes canonical order & shipment statuses, and marks COD orders as paid upon delivery.
 */
export async function processShiprocketWebhook(
  payload: Record<string, unknown>,
  headerEventId?: string | null,
): Promise<{
  processed: boolean;
  duplicate?: boolean;
  mappedStatus?: string;
  orderId?: string;
}> {
  const awb = cleanEnvValue(
    (payload["awb"] as string) ||
      (payload["awb_code"] as string) ||
      (payload["awb_number"] as string),
  );
  const rawStatus = String(
    payload["current_status"] ||
      payload["shipment_status"] ||
      payload["status"] ||
      payload["event"] ||
      "",
  ).trim();
  const srOrderId = payload["sr_order_id"] ? String(payload["sr_order_id"]).trim() : "";
  const clientOrderNumber = payload["order_id"] ? String(payload["order_id"]).trim() : "";
  const srShipmentId = payload["shipment_id"] ? String(payload["shipment_id"]).trim() : "";
  const courierName = cleanEnvValue(
    (payload["courier_name"] as string) || (payload["courier_partner"] as string),
  );
  const etd = cleanEnvValue((payload["etd"] as string) || "");
  const trackingUrl = cleanEnvValue((payload["tracking_url"] as string) || "");
  const timestampStr = String(
    payload["current_timestamp"] || payload["timestamp"] || payload["event_time"] || "",
  ).trim();

  if (!rawStatus && !awb && !srOrderId && !clientOrderNumber && !srShipmentId) {
    throw new Error(
      "Invalid Shiprocket webhook payload: missing identifying status and tracking fields.",
    );
  }

  const deterministicHash = createHash("sha256")
    .update(`${awb}|${srOrderId}|${srShipmentId}|${clientOrderNumber}|${rawStatus}|${timestampStr}`)
    .digest("hex")
    .slice(0, 24);
  const eventId =
    (headerEventId || String(payload["event_id"] || "")).trim() || `sr_${deterministicHash}`;

  // Duplicate webhook idempotency check
  const { data: existingEvent } = await supabaseAdmin
    .from("shipping_webhook_events")
    .select("id, processed")
    .eq("event_id", eventId)
    .maybeSingle();

  if (existingEvent?.processed) {
    return { processed: true, duplicate: true };
  }

  if (!existingEvent) {
    const { error: webhookInsertErr } = await supabaseAdmin.from("shipping_webhook_events").insert({
      event_id: eventId,
      provider: "shiprocket",
      event_type: rawStatus || "STATUS_UPDATE",
      awb_number: awb || null,
      payload: payload as Json,
      processed: false,
    });

    if (webhookInsertErr) {
      return { processed: true, duplicate: true };
    }
  }

  // Locate target shipment safely without unsafe filter string interpolation
  let targetShipment: {
    id: string;
    order_id: string;
    awb_code: string | null;
    awb_number: string | null;
  } | null = null;

  if (awb) {
    const { data } = await supabaseAdmin
      .from("shipments")
      .select("id, order_id, awb_code, awb_number")
      .eq("awb_code", awb)
      .maybeSingle();
    targetShipment = data || null;

    if (!targetShipment) {
      const { data: byNum } = await supabaseAdmin
        .from("shipments")
        .select("id, order_id, awb_code, awb_number")
        .eq("awb_number", awb)
        .maybeSingle();
      targetShipment = byNum || null;
    }
  }

  if (!targetShipment && srShipmentId) {
    const { data } = await supabaseAdmin
      .from("shipments")
      .select("id, order_id, awb_code, awb_number")
      .eq("shiprocket_shipment_id", srShipmentId)
      .maybeSingle();
    targetShipment = data || null;
  }

  if (!targetShipment && srOrderId) {
    const { data } = await supabaseAdmin
      .from("shipments")
      .select("id, order_id, awb_code, awb_number")
      .eq("shiprocket_order_id", srOrderId)
      .maybeSingle();
    targetShipment = data || null;
  }

  let targetOrderId = targetShipment?.order_id;
  if (!targetOrderId && clientOrderNumber) {
    const { data: byOrderNum } = await supabaseAdmin
      .from("orders")
      .select("id")
      .eq("order_number", clientOrderNumber)
      .maybeSingle();
    targetOrderId = byOrderNum?.id;
  }

  if (!targetOrderId) {
    await supabaseAdmin
      .from("shipping_webhook_events")
      .update({
        processed: true,
        error: "No matching CAVENHURST order/shipment found for webhook payload.",
      })
      .eq("event_id", eventId);
    return { processed: true };
  }

  const mapped = mapShiprocketStatus(rawStatus);
  const nowIso = new Date().toISOString();

  if (targetShipment?.id) {
    await supabaseAdmin
      .from("shipments")
      .update({
        status: mapped.shipmentStatus,
        shipment_status: mapped.shipmentStatus,
        ...(awb ? { awb_code: awb, awb_number: awb } : {}),
        ...(courierName ? { courier_name: courierName, courier_partner: courierName } : {}),
        ...(etd ? { estimated_delivery: etd } : {}),
        ...(trackingUrl ? { tracking_url: trackingUrl } : {}),
        ...(mapped.stage === "cancelled" ? { cancelled_at: nowIso } : {}),
        updated_at: nowIso,
      })
      .eq("id", targetShipment.id);
  }

  // Record scan checkpoints into shipment_tracking_events
  const scans = Array.isArray(payload["scans"])
    ? (payload["scans"] as Array<Record<string, unknown>>)
    : [];
  const effectiveAwb =
    awb || targetShipment?.awb_code || targetShipment?.awb_number || clientOrderNumber || srOrderId;

  if (scans.length > 0) {
    const { data: existingScans } = await supabaseAdmin
      .from("shipment_tracking_events")
      .select("status, location, event_time")
      .eq("awb_number", effectiveAwb);

    const seen = new Set(
      (existingScans || []).map(
        (s) =>
          `${s.status}|${s.location || ""}|${s.event_time ? new Date(s.event_time).toISOString() : ""}`,
      ),
    );

    const rowsToInsert = scans
      .map((sc) => {
        const st = String(sc["status"] || mapped.label).trim();
        const loc = cleanEnvValue((sc["location"] as string) || "") || null;
        const det =
          cleanEnvValue((sc["activity"] as string) || (sc["details"] as string) || "") || null;
        const dt = sc["date"] || sc["timestamp"] || timestampStr;
        const parsed = dt ? new Date(String(dt)) : new Date();
        const evIso = Number.isNaN(parsed.getTime()) ? nowIso : parsed.toISOString();
        return { st, loc, det, evIso, sc };
      })
      .filter((r) => !seen.has(`${r.st}|${r.loc || ""}|${r.evIso}`))
      .map((r) => ({
        shipment_id: targetShipment?.id ?? null,
        order_id: targetOrderId,
        awb_number: effectiveAwb,
        status: r.st,
        location: r.loc,
        details: r.det,
        event_time: r.evIso,
        raw_event: r.sc as unknown as Json,
      }));

    if (rowsToInsert.length > 0) {
      await supabaseAdmin.from("shipment_tracking_events").insert(rowsToInsert);
    }
  } else if (rawStatus) {
    const location =
      cleanEnvValue(
        (payload["location"] as string) || (payload["current_status_location"] as string),
      ) || null;
    await supabaseAdmin.from("shipment_tracking_events").insert({
      shipment_id: targetShipment?.id ?? null,
      order_id: targetOrderId,
      awb_number: effectiveAwb,
      status: rawStatus,
      location,
      details:
        cleanEnvValue((payload["activity"] as string) || "") || `Shiprocket update: ${rawStatus}`,
      event_time:
        timestampStr && !Number.isNaN(Date.parse(timestampStr))
          ? new Date(timestampStr).toISOString()
          : nowIso,
      raw_event: payload as Json,
    });
  }

  // Synchronize order status & settle COD when delivered
  const { data: orderRow } = await supabaseAdmin
    .from("orders")
    .select("status, payment_method, payment_status")
    .eq("id", targetOrderId)
    .maybeSingle();

  if (orderRow) {
    const isTerminal = ["cancelled", "refunded", "returned"].includes(orderRow.status);
    const isDelivered = mapped.stage === "delivered";
    const markCodPaid =
      isDelivered && orderRow.payment_method === "cod" && orderRow.payment_status !== "paid";

    await syncOrderLogisticsColumns(targetOrderId, {
      shipmentStatus: mapped.shipmentStatus,
      ...(awb ? { awbCode: awb } : {}),
      ...(courierName ? { courierName } : {}),
      ...(trackingUrl ? { trackingUrl } : {}),
      trackingData: payload as Json,
      ...(!isTerminal ? { orderStatus: mapped.stage } : {}),
      ...(isDelivered ? { deliveredAt: nowIso } : {}),
      markCodPaid,
    });

    await supabaseAdmin.from("order_status_history").insert({
      order_id: targetOrderId,
      status: !isTerminal ? mapped.stage : orderRow.status,
      comment: `Shiprocket webhook: ${rawStatus || mapped.label}${effectiveAwb ? ` (AWB ${effectiveAwb})` : ""}${markCodPaid ? " · COD settled as Paid" : ""}.`,
      changed_by: "webhook_shiprocket",
    });
  }

  await supabaseAdmin
    .from("shipping_webhook_events")
    .update({ processed: true })
    .eq("event_id", eventId);

  return {
    processed: true,
    mappedStatus: mapped.stage,
    orderId: targetOrderId,
  };
}
