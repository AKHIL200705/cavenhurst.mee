export type CanonicalCustomerStage =
  | "confirmed"
  | "processing"
  | "ready_to_ship"
  | "shipped"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "cancelled"
  | "rto";

export interface TrackingMilestoneDef {
  key: Exclude<CanonicalCustomerStage, "cancelled" | "rto">;
  label: string;
}

export const CUSTOMER_TRACKING_MILESTONES: ReadonlyArray<TrackingMilestoneDef> = [
  { key: "confirmed", label: "Order confirmed" },
  { key: "processing", label: "Processing" },
  { key: "ready_to_ship", label: "Ready to ship" },
  { key: "shipped", label: "Shipped" },
  { key: "in_transit", label: "In transit" },
  { key: "out_for_delivery", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
];

export function normalizeCustomerTrackingStage(
  orderStatus?: string | null,
  shipmentStatus?: string | null,
): {
  stage: CanonicalCustomerStage;
  label: string;
  stepIndex: number;
  isCancelled: boolean;
  isRto: boolean;
} {
  const combined = `${shipmentStatus || ""} ${orderStatus || ""}`.trim().toLowerCase();

  if (
    combined.includes("rto") ||
    combined.includes("return to origin") ||
    orderStatus?.toLowerCase() === "returned"
  ) {
    return {
      stage: "rto",
      label: "RTO / Return to origin",
      stepIndex: -1,
      isCancelled: false,
      isRto: true,
    };
  }

  if (combined.includes("cancel") || combined.includes("refund")) {
    return {
      stage: "cancelled",
      label: "Cancelled",
      stepIndex: -1,
      isCancelled: true,
      isRto: false,
    };
  }

  const raw = (shipmentStatus || orderStatus || "confirmed").trim().toLowerCase();

  if (raw.includes("deliver") && !raw.includes("out")) {
    return {
      stage: "delivered",
      label: "Delivered",
      stepIndex: 6,
      isCancelled: false,
      isRto: false,
    };
  }
  if (raw.includes("out_for_delivery") || raw.includes("out for delivery") || raw === "ofd") {
    return {
      stage: "out_for_delivery",
      label: "Out for delivery",
      stepIndex: 5,
      isCancelled: false,
      isRto: false,
    };
  }
  if (raw.includes("in_transit") || raw.includes("in transit") || raw.includes("dispatched")) {
    return {
      stage: "in_transit",
      label: "In transit",
      stepIndex: 4,
      isCancelled: false,
      isRto: false,
    };
  }
  if (raw.includes("shipped") || raw.includes("picked_up") || raw.includes("picked up")) {
    return { stage: "shipped", label: "Shipped", stepIndex: 3, isCancelled: false, isRto: false };
  }
  if (
    raw.includes("ready_to_ship") ||
    raw.includes("ready to ship") ||
    raw.includes("shipment_created") ||
    raw.includes("pickup") ||
    raw.includes("manifest") ||
    raw.includes("awb") ||
    raw === "packed"
  ) {
    return {
      stage: "ready_to_ship",
      label: "Ready to ship",
      stepIndex: 2,
      isCancelled: false,
      isRto: false,
    };
  }
  if (raw.includes("process") || raw === "created") {
    return {
      stage: "processing",
      label: "Processing",
      stepIndex: 1,
      isCancelled: false,
      isRto: false,
    };
  }

  return {
    stage: "confirmed",
    label: "Order confirmed",
    stepIndex: 0,
    isCancelled: false,
    isRto: false,
  };
}

/**
 * Strips legacy decommissioned carrier domains from URLs before rendering or returning
 * tracking/label/manifest links on the website.
 */
export function sanitizeCarrierUrl(url?: string | null): string | null {
  const trimmed = (url || "").trim();
  if (!trimmed) return null;
  if (/shipmax/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}
