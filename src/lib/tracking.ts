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

export type DetailedMilestoneKey =
  | "order_placed"
  | "payment_confirmed"
  | "order_processing"
  | "packed"
  | "ready_for_dispatch"
  | "pickup_scheduled"
  | "pickup_completed"
  | "shipment_picked_up"
  | "reached_origin_hub"
  | "departed_origin_hub"
  | "in_transit"
  | "arrived_at_transit_hub"
  | "processed_at_hub"
  | "reached_destination_hub"
  | "reached_nearest_delivery_hub"
  | "out_for_delivery"
  | "delivery_attempted"
  | "delivery_delayed"
  | "delivered"
  | "pickup_failed"
  | "address_issue"
  | "customer_unavailable"
  | "delivery_rescheduled"
  | "ndr"
  | "shipment_held"
  | "misrouted"
  | "damaged"
  | "lost"
  | "rto_initiated"
  | "rto_in_transit"
  | "rto_delivered"
  | "cancelled";

export type TrackingEventCategory = "milestone" | "exception" | "rto" | "cancelled";

export interface ClassifiedScanMilestone {
  key: DetailedMilestoneKey;
  label: string;
  category: TrackingEventCategory;
  isException: boolean;
}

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

export const SHIPROCKET_COURIER_STATUS_IDS: Readonly<
  Record<number, { status: string; label: string }>
> = {
  1: { status: "ready_to_ship", label: "AWB Assigned" },
  2: { status: "ready_to_ship", label: "Label Generated" },
  3: { status: "ready_to_ship", label: "Pickup Scheduled" },
  4: { status: "pickup_queued", label: "Pickup Queued" },
  5: { status: "ready_to_ship", label: "Manifest Generated" },
  6: { status: "shipped", label: "Shipped" },
  7: { status: "delivered", label: "Delivered" },
  8: { status: "cancelled", label: "Cancelled" },
  9: { status: "rto_initiated", label: "RTO Initiated" },
  10: { status: "rto_delivered", label: "RTO Delivered" },
  11: { status: "processing", label: "Pending" },
  12: { status: "lost", label: "Lost" },
  13: { status: "pickup_error", label: "Pickup Error" },
  14: { status: "rto_acknowledged", label: "RTO Acknowledged" },
  15: { status: "pickup_rescheduled", label: "Pickup Rescheduled" },
  16: { status: "cancellation_requested", label: "Cancellation Requested" },
  17: { status: "out_for_delivery", label: "Out for Delivery" },
  18: { status: "in_transit", label: "In Transit" },
  19: { status: "out_for_pickup", label: "Out for Pickup" },
  20: { status: "pickup_exception", label: "Pickup Exception" },
  21: { status: "undelivered", label: "Undelivered" },
  22: { status: "delayed", label: "Delayed" },
  23: { status: "partial_delivered", label: "Partial Delivered" },
  24: { status: "destroyed", label: "Destroyed / Damaged" },
  25: { status: "damaged", label: "Damaged" },
  26: { status: "fulfilled", label: "Fulfilled" },
  27: { status: "pickup_booked", label: "Pickup Booked" },
  38: { status: "reached_destination_hub", label: "Reached at Destination Hub" },
  39: { status: "misrouted", label: "Misrouted" },
  40: { status: "rto_ndr", label: "RTO NDR" },
  41: { status: "rto_ofd", label: "RTO Out for Delivery" },
  42: { status: "picked_up", label: "Picked Up" },
  43: { status: "self_fulfilled", label: "Self Fulfilled" },
  44: { status: "disposed_off", label: "Disposed Off" },
  45: { status: "cancelled_before_dispatched", label: "Cancelled Before Dispatch" },
  46: { status: "rto_in_transit", label: "RTO In Transit" },
  47: { status: "qc_failed", label: "QC Failed" },
  48: { status: "handed_over_to_courier", label: "Handed Over to Courier" },
};

const EXCEPTION_AND_MILESTONE_RULES: ReadonlyArray<{
  test: (text: string) => boolean;
  result: ClassifiedScanMilestone;
}> = [
  // RTO & cancellation first so "rto delivered" never collapses into "delivered"
  {
    test: (t) => t.includes("rto") && t.includes("deliver"),
    result: { key: "rto_delivered", label: "RTO delivered", category: "rto", isException: true },
  },
  {
    test: (t) =>
      (t.includes("rto") &&
        (t.includes("transit") || t.includes("dispatched") || t.includes("ofd"))) ||
      t.includes("return in transit"),
    result: { key: "rto_in_transit", label: "RTO in transit", category: "rto", isException: true },
  },
  {
    test: (t) => t.includes("rto") || t.includes("return to origin") || t === "returned",
    result: { key: "rto_initiated", label: "RTO initiated", category: "rto", isException: true },
  },
  {
    test: (t) => t.includes("cancel"),
    result: { key: "cancelled", label: "Cancelled", category: "cancelled", isException: true },
  },
  // Exception statuses
  {
    test: (t) =>
      t.includes("pickup failed") ||
      t.includes("pickup_error") ||
      t.includes("pickup error") ||
      t.includes("pickup exception") ||
      t.includes("pickup_exception"),
    result: {
      key: "pickup_failed",
      label: "Pickup failed",
      category: "exception",
      isException: true,
    },
  },
  {
    test: (t) =>
      t.includes("address") ||
      t.includes("incomplete address") ||
      t.includes("wrong address") ||
      t.includes("pincode"),
    result: {
      key: "address_issue",
      label: "Address issue",
      category: "exception",
      isException: true,
    },
  },
  {
    test: (t) =>
      t.includes("unavailable") ||
      t.includes("consignee not available") ||
      t.includes("door closed") ||
      t.includes("not reachable") ||
      t.includes("customer not"),
    result: {
      key: "customer_unavailable",
      label: "Customer unavailable",
      category: "exception",
      isException: true,
    },
  },
  {
    test: (t) => t.includes("reschedul"),
    result: {
      key: "delivery_rescheduled",
      label: "Delivery rescheduled",
      category: "exception",
      isException: true,
    },
  },
  {
    test: (t) => t.includes("ndr") || t.includes("non-delivery") || t.includes("non delivery"),
    result: {
      key: "ndr",
      label: "NDR (Non-Delivery Report)",
      category: "exception",
      isException: true,
    },
  },
  {
    test: (t) => t.includes("held") || t.includes("on hold") || t.includes("hold"),
    result: {
      key: "shipment_held",
      label: "Shipment held",
      category: "exception",
      isException: true,
    },
  },
  {
    test: (t) => t.includes("misroute") || t.includes("mis-route"),
    result: { key: "misrouted", label: "Misrouted", category: "exception", isException: true },
  },
  {
    test: (t) => t.includes("damag") || t.includes("destroy"),
    result: { key: "damaged", label: "Damaged", category: "exception", isException: true },
  },
  {
    test: (t) => t.includes("lost") || t.includes("untraceable") || t.includes("missing"),
    result: { key: "lost", label: "Lost or untraceable", category: "exception", isException: true },
  },
  {
    test: (t) =>
      t.includes("attempt") ||
      t.includes("undeliver") ||
      t.includes("not delivered") ||
      t.includes("failed delivery"),
    result: {
      key: "delivery_attempted",
      label: "Delivery attempted",
      category: "exception",
      isException: true,
    },
  },
  {
    test: (t) => t.includes("delay") || t.includes("late"),
    result: {
      key: "delivery_delayed",
      label: "Delivery delayed",
      category: "exception",
      isException: true,
    },
  },
  // Positive delivery & transit milestones (specific before general)
  {
    test: (t) => t.includes("out for delivery") || t.includes("out_for_delivery") || t === "ofd",
    result: {
      key: "out_for_delivery",
      label: "Out for delivery",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) =>
      t.includes("nearest delivery") ||
      t.includes("delivery centre") ||
      t.includes("delivery center") ||
      t.includes("last mile") ||
      t.includes("local hub"),
    result: {
      key: "reached_nearest_delivery_hub",
      label: "Reached nearest delivery hub",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) =>
      t.includes("destination hub") ||
      t.includes("reached at destination") ||
      t.includes("destination facility") ||
      t.includes("destination city"),
    result: {
      key: "reached_destination_hub",
      label: "Reached destination hub",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) =>
      (/\bdelivered\b/.test(t) && !t.includes("out")) ||
      t === "dlvd" ||
      t.includes("partial_delivered"),
    result: {
      key: "delivered",
      label: "Delivered successfully",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) => t.includes("departed") && t.includes("origin"),
    result: {
      key: "departed_origin_hub",
      label: "Departed origin hub",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) =>
      t.includes("origin") && (t.includes("reach") || t.includes("arriv") || t.includes("hub")),
    result: {
      key: "reached_origin_hub",
      label: "Reached origin hub",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) => t.includes("process") && t.includes("hub"),
    result: {
      key: "processed_at_hub",
      label: "Shipment processed at hub",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) => (t.includes("arriv") || t.includes("reach")) && t.includes("hub"),
    result: {
      key: "arrived_at_transit_hub",
      label: "Arrived at transit hub",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) =>
      t.includes("in transit") ||
      t.includes("in_transit") ||
      t.includes("in-transit") ||
      t.includes("dispatched") ||
      t.includes("bagged") ||
      t.includes("linehaul"),
    result: { key: "in_transit", label: "In transit", category: "milestone", isException: false },
  },
  {
    test: (t) =>
      t.includes("picked up") ||
      t.includes("picked_up") ||
      t.includes("shipment picked") ||
      t.includes("handed over") ||
      t === "shipped",
    result: {
      key: "shipment_picked_up",
      label: "Shipment picked up",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) => t.includes("pickup completed") || t.includes("pickup done"),
    result: {
      key: "pickup_completed",
      label: "Pickup completed",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) =>
      t.includes("pickup scheduled") ||
      t.includes("pickup queued") ||
      t.includes("pickup booked") ||
      t.includes("out for pickup") ||
      t.includes("pickup"),
    result: {
      key: "pickup_scheduled",
      label: "Pickup scheduled",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) =>
      t.includes("ready to ship") ||
      t.includes("ready_to_ship") ||
      t.includes("ready for dispatch") ||
      t.includes("awb") ||
      t.includes("manifest") ||
      t.includes("label") ||
      t.includes("shipment_created"),
    result: {
      key: "ready_for_dispatch",
      label: "Ready for dispatch",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) => t.includes("packed"),
    result: { key: "packed", label: "Packed", category: "milestone", isException: false },
  },
  {
    test: (t) => t.includes("payment"),
    result: {
      key: "payment_confirmed",
      label: "Payment confirmed",
      category: "milestone",
      isException: false,
    },
  },
  {
    test: (t) => t.includes("process") || t === "created" || t === "pending",
    result: {
      key: "order_processing",
      label: "Order processing",
      category: "milestone",
      isException: false,
    },
  },
];

export function classifyCourierScanMilestone(
  rawStatus?: string | null,
  rawDescription?: string | null,
): ClassifiedScanMilestone {
  const combined = `${rawStatus || ""} ${rawDescription || ""}`.trim().toLowerCase();
  if (!combined) {
    return {
      key: "order_placed",
      label: "Order placed",
      category: "milestone",
      isException: false,
    };
  }

  for (const rule of EXCEPTION_AND_MILESTONE_RULES) {
    if (rule.test(combined)) {
      return rule.result;
    }
  }

  return {
    key: "order_placed",
    label: "Order placed",
    category: "milestone",
    isException: false,
  };
}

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

  // Check exceptions before substring "deliver" so undelivered / attempted / delayed / rescheduled don't falsely report Delivered
  if (
    raw.includes("undeliver") ||
    raw.includes("not delivered") ||
    raw.includes("attempt") ||
    raw.includes("delay") ||
    raw.includes("reschedul") ||
    raw.includes("ndr") ||
    raw.includes("held") ||
    raw.includes("misroute") ||
    raw.includes("damag") ||
    raw.includes("lost")
  ) {
    return {
      stage: "in_transit",
      label: classifyCourierScanMilestone(raw).label,
      stepIndex: 4,
      isCancelled: false,
      isRto: false,
    };
  }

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
  if (
    raw.includes("in_transit") ||
    raw.includes("in transit") ||
    raw.includes("dispatched") ||
    raw.includes("hub")
  ) {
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
