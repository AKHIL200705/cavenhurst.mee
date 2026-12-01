import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  Truck,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { OrderTrackingProgress } from "@/components/site/OrderTrackingProgress";
import {
  formatOrderDate,
  formatOrderDateTime,
  mergeDeduplicatedTrackingEvents,
  resolveOrderDisplayState,
  safeTrackingCarrierUrl,
  type CustomerOrderDetailDTO,
  type CustomerOrderSummaryDTO,
} from "@/lib/customer-orders";
import { cn } from "@/lib/utils";
import type {
  OrderStatusHistoryDTO,
  TrackingEventDTO,
  TrackingShipmentDTO,
} from "@/server/shiprocket";

export interface CustomerShipmentTimelineProps {
  order: CustomerOrderSummaryDTO;
  detail: CustomerOrderDetailDTO | null;
  loadingDetail: boolean;
  refreshing: boolean;
  onRefreshTracking?: (() => void) | undefined;
}

function resolveDisplayCourierName(
  order: CustomerOrderSummaryDTO,
  shipment?: TrackingShipmentDTO | null,
): string | null {
  return (
    shipment?.courier_name ||
    shipment?.courier_partner ||
    order.courier_name ||
    order.courier_partner ||
    null
  );
}

function resolveDisplayAwb(
  order: CustomerOrderSummaryDTO,
  shipment?: TrackingShipmentDTO | null,
): string | null {
  return shipment?.awb_code || shipment?.awb_number || order.awb_code || order.awb_number || null;
}

function buildCourierScanCaption(ev: TrackingEventDTO): string | null {
  const raw = (ev.details || ev.activity || "").trim();
  const label = (ev.classified_label || ev.status || "").trim();
  if (!raw) return null;
  if (raw.toLowerCase() === label.toLowerCase()) return null;
  return raw;
}

function formatHistoryStatusLabel(status: string): string {
  const s = status.trim().toLowerCase();
  switch (s) {
    case "confirmed":
      return "Order confirmed";
    case "processing":
      return "Processing";
    case "packed":
      return "Packed";
    case "ready_to_ship":
      return "Ready for dispatch";
    case "pickup_scheduled":
      return "Pickup scheduled";
    case "shipped":
    case "picked_up":
      return "Picked up by courier";
    case "in_transit":
      return "In transit";
    case "out_for_delivery":
      return "Out for delivery";
    case "delivered":
      return "Delivered";
    case "cancelled":
    case "refunded":
      return "Cancelled";
    case "returned":
    case "rto":
    case "rto_initiated":
      return "RTO / Return initiated";
    case "rto_in_transit":
      return "RTO in transit";
    case "rto_delivered":
      return "RTO delivered";
    default:
      return status.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
  }
}

export function CustomerShipmentTimeline({
  order,
  detail,
  loadingDetail,
  refreshing,
  onRefreshTracking,
}: CustomerShipmentTimelineProps) {
  const [copiedAwb, setCopiedAwb] = useState(false);

  const shipment = detail?.shipment ?? null;
  const activeOrder = detail?.order ?? order;
  const displayState = resolveOrderDisplayState(activeOrder);
  const events: TrackingEventDTO[] = mergeDeduplicatedTrackingEvents([], detail?.events ?? []);
  const history: OrderStatusHistoryDTO[] = detail?.history ?? [];

  const courierName = resolveDisplayCourierName(activeOrder, shipment);
  const awb = resolveDisplayAwb(activeOrder, shipment);
  const shiprocketOrderId = shipment?.shiprocket_order_id || activeOrder.shiprocket_order_id;
  const shiprocketShipmentId =
    shipment?.shiprocket_shipment_id || activeOrder.shiprocket_shipment_id;
  const sanitizedCarrierLink = safeTrackingCarrierUrl(
    shipment?.tracking_url || activeOrder.tracking_url,
  );
  const estimatedDelivery = formatOrderDate(
    shipment?.estimated_delivery || activeOrder.estimated_delivery,
  );
  const deliveredDate = formatOrderDate(
    shipment?.actual_delivery_date ||
      shipment?.delivered_date ||
      activeOrder.actual_delivery_date ||
      activeOrder.delivered_date ||
      activeOrder.delivered_at,
  );
  const lastSyncedText = formatOrderDateTime(
    detail?.lastSyncedAt ||
      shipment?.last_tracking_synced_at ||
      activeOrder.last_tracking_synced_at,
  );
  const origin = shipment?.shiprocket_origin || activeOrder.shiprocket_origin;
  const destination = shipment?.shiprocket_destination || activeOrder.shiprocket_destination;
  const currentLocation =
    shipment?.current_tracking_location || activeOrder.current_tracking_location;
  const exceptionLabel =
    detail?.trackingException?.label ||
    (shipment?.ndr_status ? `Courier Notice: ${shipment.ndr_reason || shipment.ndr_status}` : null);

  const isTerminalOrder =
    displayState.isDelivered ||
    displayState.isCancelled ||
    (activeOrder.shipment_status || "").toLowerCase().includes("rto_delivered");

  const handleCopyAwb = async () => {
    if (!awb) return;
    try {
      await navigator.clipboard.writeText(awb);
      setCopiedAwb(true);
      toast.success("AWB number copied");
      window.setTimeout(() => setCopiedAwb(false), 1800);
    } catch {
      toast.error("Unable to copy AWB number");
    }
  };

  return (
    <section
      id="order-shipment-timeline"
      aria-label="Shipment Timeline"
      className="space-y-5 border-t border-border/80 pt-6"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-heading text-sm font-bold uppercase tracking-wider text-foreground">
              Shipment Timeline
            </h3>
            {(loadingDetail || refreshing) && (
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-silver"
                aria-live="polite"
              >
                <Loader2 className="h-3 w-3 animate-spin text-electric" />
                Updating live status
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{displayState.detailSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isTerminalOrder &&
            Boolean(awb || activeOrder.shiprocket_shipment_id) &&
            onRefreshTracking && (
              <button
                type="button"
                onClick={onRefreshTracking}
                disabled={refreshing || loadingDetail}
                className="store-motion inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-background/60 px-2.5 py-1.5 font-ui text-[11px] font-medium text-silver hover:border-electric/70 hover:text-foreground disabled:opacity-50"
                aria-label="Refresh tracking status"
              >
                <RefreshCw
                  className={cn("h-3 w-3", (refreshing || loadingDetail) && "animate-spin")}
                />
                Refresh
              </button>
            )}
          {sanitizedCarrierLink && !displayState.isCancelled && (
            <a
              href={sanitizedCarrierLink}
              target="_blank"
              rel="noopener noreferrer"
              className="store-motion inline-flex items-center gap-1 rounded-md border border-border/70 px-2.5 py-1.5 font-ui text-[11px] font-medium text-muted-foreground hover:border-silver/60 hover:text-foreground"
            >
              Carrier portal
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      {/* Real Courier / ETD & Shiprocket Reference Strip */}
      {(courierName ||
        awb ||
        shiprocketOrderId ||
        shiprocketShipmentId ||
        estimatedDelivery ||
        deliveredDate ||
        origin ||
        destination) && (
        <div className="space-y-3 rounded-xl border border-border/70 bg-background/45 p-3.5 text-xs">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <span className="block font-ui text-[10px] uppercase tracking-wider text-muted-foreground">
                Courier Partner
              </span>
              <span className="mt-1 inline-flex items-center gap-1.5 font-semibold text-foreground">
                <Truck className="h-3.5 w-3.5 text-electric" />
                {courierName || "Assigned Courier Partner"}
              </span>
            </div>

            <div>
              <span className="block font-ui text-[10px] uppercase tracking-wider text-muted-foreground">
                AWB Reference
              </span>
              {awb ? (
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="font-mono font-semibold text-foreground">{awb}</span>
                  <button
                    type="button"
                    onClick={handleCopyAwb}
                    className="rounded p-0.5 text-muted-foreground transition hover:text-foreground"
                    aria-label="Copy AWB number"
                  >
                    {copiedAwb ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                </div>
              ) : (
                <span className="mt-1 block text-muted-foreground">
                  Awaiting courier assignment
                </span>
              )}
            </div>

            <div>
              <span className="block font-ui text-[10px] uppercase tracking-wider text-muted-foreground">
                {displayState.isDelivered && deliveredDate
                  ? "Delivered On"
                  : estimatedDelivery && !displayState.isCancelled && !displayState.isReturnedOrRto
                    ? "Estimated Delivery"
                    : origin && destination
                      ? "Transit Route"
                      : "Last Synced"}
              </span>
              {displayState.isDelivered && deliveredDate ? (
                <span className="mt-1 inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {deliveredDate}
                </span>
              ) : estimatedDelivery &&
                !displayState.isCancelled &&
                !displayState.isReturnedOrRto ? (
                <span className="mt-1 inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Calendar className="h-3.5 w-3.5 text-electric" />
                  {estimatedDelivery}
                </span>
              ) : origin && destination ? (
                <span className="mt-1 block font-medium text-foreground">
                  {origin} → {destination}
                </span>
              ) : (
                <span className="mt-1 block font-mono text-[11px] text-muted-foreground">
                  {lastSyncedText || "Recorded"}
                </span>
              )}
            </div>
          </div>

          {(shiprocketOrderId || shiprocketShipmentId) && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border/50 pt-2.5 text-[11px]">
              {shiprocketOrderId && (
                <span className="text-muted-foreground">
                  Dispatch Reference:{" "}
                  <strong className="font-mono text-silver">#{shiprocketOrderId}</strong>
                </span>
              )}
              {shiprocketShipmentId && (
                <span className="text-muted-foreground">
                  Shipment ID:{" "}
                  <strong className="font-mono text-silver">#{shiprocketShipmentId}</strong>
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Milestone Progress Strip */}
      <OrderTrackingProgress
        orderStatus={activeOrder.status}
        shipmentStatus={shipment?.shipment_status || activeOrder.shipment_status}
        exceptionLabel={exceptionLabel}
        currentLocation={currentLocation}
      />

      {/* Latest Courier Update Highlight */}
      {(() => {
        const latestEvent = events[0];
        if (!latestEvent) return null;
        const latestCaption = buildCourierScanCaption(latestEvent);
        const latestTime = formatOrderDateTime(latestEvent.event_time || latestEvent.created_at);
        return (
          <div
            data-testid="latest-tracking-event"
            className={cn(
              "rounded-xl border p-4",
              latestEvent.is_exception
                ? "border-amber-500/40 bg-amber-500/8"
                : latestEvent.category === "cancelled"
                  ? "border-red-500/35 bg-red-500/8"
                  : "border-electric/45 bg-electric/10",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {latestEvent.is_exception ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                ) : latestEvent.category === "cancelled" ? (
                  <XCircle className="h-4 w-4 shrink-0 text-red-400" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-electric" />
                )}
                <span className="font-ui text-[10px] font-bold uppercase tracking-widest text-silver">
                  Latest Courier Scan
                </span>
              </div>
              {latestTime && (
                <span className="font-mono text-[11px] text-silver/90">{latestTime}</span>
              )}
            </div>

            <p className="mt-2 text-sm font-semibold text-foreground">
              {latestEvent.classified_label || latestEvent.status}
            </p>
            {latestCaption && (
              <p className="mt-1 text-xs leading-relaxed text-silver/90">{latestCaption}</p>
            )}
            {latestEvent.location && (
              <p className="mt-2 inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                <MapPin className="h-3 w-3 text-electric" />
                {latestEvent.location}
              </p>
            )}
          </div>
        );
      })()}

      {/* Chronological Courier Tracking History (real scans only) */}
      {events.length > 0 ? (
        <div className="space-y-3" data-testid="courier-scan-timeline">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-ui font-semibold uppercase tracking-wider text-muted-foreground">
              Scan History ({events.length})
            </span>
            {lastSyncedText && (
              <span className="font-mono text-muted-foreground">Updated {lastSyncedText}</span>
            )}
          </div>

          <ol className="relative space-y-4 border-l border-border/80 pl-5">
            {events.map((ev, index) => {
              const isLatest = index === 0;
              const isEx = Boolean(ev.is_exception);
              const scanDetails = buildCourierScanCaption(ev);
              const scanTime = formatOrderDateTime(ev.event_time || ev.created_at);
              return (
                <li
                  key={ev.id || `${ev.awb_number}-${ev.status}-${index}`}
                  style={{ "--stagger-index": index } as React.CSSProperties}
                  className="stagger-reveal relative"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border",
                      isEx
                        ? "border-amber-300 bg-amber-400"
                        : isLatest
                          ? "tracking-beacon border-foreground bg-electric"
                          : "border-silver/50 bg-background",
                    )}
                  />
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p
                      className={cn(
                        "text-xs font-semibold",
                        isLatest ? "text-foreground" : "text-silver",
                      )}
                    >
                      {ev.classified_label || ev.status}
                    </p>
                    {scanTime && (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {scanTime}
                      </span>
                    )}
                  </div>
                  {scanDetails && (
                    <p className="mt-0.5 text-xs text-muted-foreground">{scanDetails}</p>
                  )}
                  {ev.location && (
                    <p className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] text-silver/75">
                      <MapPin className="h-3 w-3 text-muted-foreground" />
                      {ev.location}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <div
          className="space-y-3 rounded-xl border border-border/70 bg-background/40 p-4"
          data-testid="prehandover-timeline-state"
        >
          <div className="flex items-start gap-2.5 text-xs text-silver">
            {displayState.isCancelled ? (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            ) : loadingDetail ? (
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-electric" />
            ) : (
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-electric" />
            )}
            <div className="space-y-1">
              <p className="font-semibold text-foreground">
                {displayState.isCancelled
                  ? "Shipment cancelled before courier scan"
                  : loadingDetail
                    ? "Checking live courier scans..."
                    : "Awaiting courier handover"}
              </p>
              <p className="text-muted-foreground leading-relaxed">
                {displayState.isCancelled
                  ? "No courier transit scans were recorded after cancellation."
                  : "Real-time courier hub scans will appear here as soon as the parcel is scanned by the carrier."}
              </p>
            </div>
          </div>

          {/* Recorded internal order lifecycle events (only real DB rows) */}
          {history.length > 0 && (
            <ol className="mt-3 space-y-2.5 border-l border-border/70 pl-4 pt-1">
              {history.map((item) => (
                <li key={item.id} className="relative text-xs">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[20.5px] top-1.5 h-2 w-2 rounded-full bg-silver/60"
                  />
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {formatHistoryStatusLabel(item.status)}
                    </span>
                    {item.created_at && (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {formatOrderDateTime(item.created_at)}
                      </span>
                    )}
                  </div>
                  {item.comment && <p className="mt-0.5 text-muted-foreground">{item.comment}</p>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {lastSyncedText && events.length === 0 && (
        <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <Package className="h-3 w-3" />
          Last checked with courier service: {lastSyncedText}
        </div>
      )}
    </section>
  );
}
