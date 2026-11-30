import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  HelpCircle,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
} from "lucide-react";
import { InfoPage, meta } from "@/components/site/InfoPage";
import { OrderTrackingProgress } from "@/components/site/OrderTrackingProgress";
import { resolveProductAsset } from "@/lib/products";
import { sanitizeCarrierUrl } from "@/lib/tracking";
import { trackOrderServerFn } from "@/server/orders";
import type { TrackOrderResponseDTO } from "@/server/shiprocket";

export const Route = createFileRoute("/track-order")({
  validateSearch: (search: Record<string, unknown>): { order?: string | undefined } => ({
    order: typeof search["order"] === "string" ? search["order"] : undefined,
  }),
  head: () =>
    meta("Track Order", "Track your CAVENHUSRT shipment across India via Shiprocket.", {
      path: "/track-order",
    }),
  component: Track,
});

function formatInr(amount?: number | null): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "—";
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

function formatDateTime(value?: string | null): string | null {
  if (!value) return null;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatDateOnly(value?: string | null): string | null {
  if (!value) return null;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function Track() {
  const search = Route.useSearch();
  const [prevSearchOrder, setPrevSearchOrder] = useState(search.order);
  const [id, setId] = useState(() => search.order || "");
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [copiedAwb, setCopiedAwb] = useState(false);
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [result, setResult] = useState<TrackOrderResponseDTO | null>(null);

  if (search.order !== prevSearchOrder) {
    setPrevSearchOrder(search.order);
    if (search.order && search.order.trim()) {
      setId(search.order.trim());
    }
  }

  const performTrack = useCallback(async (rawQuery: string, silentIfMissing = false) => {
    const query = rawQuery.trim();
    if (!query) {
      toast.error("Please enter an Order Number or AWB Number");
      return;
    }

    setBusy(true);
    setSearched(true);

    try {
      const res = await trackOrderServerFn({ data: { query } });
      setResult(res);
      setShowAllEvents(false);
      if (!res.found && !silentIfMissing) {
        toast.info("No shipment found for this reference. Please check and try again.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error querying shipment status.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const initialOrder = search.order?.trim();
    if (!initialOrder) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void performTrack(initialOrder, true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [search.order, performTrack]);

  const onTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    await performTrack(id);
  };

  const handleCopyAwb = async (awbText: string) => {
    try {
      await navigator.clipboard.writeText(awbText);
      setCopiedAwb(true);
      toast.success("AWB number copied");
      setTimeout(() => setCopiedAwb(false), 2000);
    } catch {
      toast.error("Unable to copy AWB number");
    }
  };

  const activeOrder = result?.order;
  const activeShipment = result?.shipment;
  const awbNumber =
    activeShipment?.awb_code ||
    activeShipment?.awb_number ||
    activeOrder?.awb_code ||
    activeOrder?.awb_number ||
    null;
  const courierPartner =
    activeShipment?.courier_name ||
    activeShipment?.courier_partner ||
    activeOrder?.courier_name ||
    activeOrder?.courier_partner ||
    null;
  const trackingHref = sanitizeCarrierUrl(
    activeShipment?.tracking_url || activeOrder?.tracking_url,
  );
  const destinationLabel = [
    activeOrder?.destination_city,
    activeOrder?.destination_state,
    activeShipment?.delivery_pincode || activeOrder?.destination_pincode,
  ]
    .filter(Boolean)
    .join(", ");
  const originLabel =
    activeShipment?.shiprocket_origin ||
    (activeShipment?.pickup_pincode ? `Pincode ${activeShipment.pickup_pincode}` : "Dispatch Hub");

  const timelineItems =
    result?.events && result.events.length > 0
      ? result.events.map((ev) => ({
          id: ev.id,
          title: ev.classified_label || ev.current_status || ev.status || "Scan Update",
          rawStatus: ev.current_status || ev.status,
          note: ev.activity || ev.details || null,
          location: ev.status_location || ev.location || null,
          timestamp: ev.status_time || ev.event_time || ev.created_at || null,
          isException: Boolean(ev.is_exception),
        }))
      : [...(result?.history || [])]
          .sort(
            (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
          )
          .map((h) => ({
            id: h.id,
            title: h.status.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()),
            rawStatus: h.status,
            note: h.comment || null,
            location: null,
            timestamp: h.created_at || null,
            isException: h.status === "cancelled" || h.status === "rto",
          }));

  const visibleTimeline = showAllEvents ? timelineItems : timelineItems.slice(0, 5);
  const lastSyncFormatted = formatDateTime(
    result?.lastSyncedAt || activeShipment?.last_tracking_synced_at,
  );

  return (
    <InfoPage eyebrow="SUPPORT & LOGISTICS" title="Track your shipment">
      <p className="text-muted-foreground">
        Enter your CAVENHUSRT Order Number (e.g.{" "}
        <span className="font-mono text-foreground font-semibold">CVH-20261115-A101</span>) or
        Shiprocket AWB Number to view real-time courier scan history and delivery updates.
      </p>

      <form className="mt-6 flex flex-col gap-3 sm:flex-row" onSubmit={onTrack}>
        <div className="relative flex-1">
          <input
            value={id}
            onChange={(e) => setId(e.target.value)}
            placeholder="Enter Order Number or AWB Number"
            aria-label="Order Number or AWB Number"
            className="w-full rounded-md border border-input bg-transparent px-4 py-3.5 pr-10 text-foreground outline-none transition focus:border-electric"
          />
          <Search className="absolute right-3.5 top-3.5 h-5 w-5 text-muted-foreground" />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="flex items-center justify-center gap-2 rounded-md bg-primary px-7 py-3.5 font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Tracking...
            </>
          ) : (
            "Track Shipment"
          )}
        </button>
      </form>

      {/* Results View */}
      {searched && result && (
        <div className="mt-8 space-y-6">
          {!result.found ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center">
              <Package className="mx-auto h-12 w-12 text-muted-foreground" />
              <p className="mt-4 font-bold text-foreground">Shipment Not Found</p>
              <p className="mt-1 text-sm text-muted-foreground">
                We couldn’t find an order or shipment matching &ldquo;{id}&rdquo;. If you placed
                your order recently, please check your order confirmation in My Account or contact
                support.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Link
                  to="/account"
                  className="rounded-md border border-border px-4 py-2 text-xs font-semibold hover:bg-accent"
                >
                  View My Orders
                </Link>
                <Link
                  to="/contact"
                  className="rounded-md border border-border px-4 py-2 text-xs font-semibold hover:bg-accent"
                >
                  Contact Support
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Stage Progress & Header Card */}
              <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4 mb-5">
                  <div>
                    <span className="text-[11px] uppercase tracking-brand text-silver">
                      ORDER REFERENCE
                    </span>
                    <p className="font-mono text-lg sm:text-xl font-bold text-foreground">
                      #{activeShipment?.order_number || activeOrder?.order_number || id}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        void performTrack(awbNumber || activeOrder?.order_number || id)
                      }
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                      Refresh
                    </button>
                    <span className="rounded-full bg-secondary px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-secondary-foreground">
                      {result.trackingStageLabel ||
                        (
                          activeShipment?.shipment_status ||
                          activeShipment?.status ||
                          "confirmed"
                        ).replace(/_/g, " ")}
                    </span>
                  </div>
                </div>

                <OrderTrackingProgress
                  orderStatus={activeOrder?.status || activeShipment?.status}
                  shipmentStatus={
                    activeShipment?.shipment_status ||
                    activeOrder?.shipment_status ||
                    activeShipment?.status
                  }
                  exceptionLabel={result.trackingException?.label || null}
                  currentLocation={activeShipment?.current_tracking_location || null}
                />

                {lastSyncFormatted && (
                  <p className="mt-3 text-[11px] font-mono text-muted-foreground text-right">
                    Last updated: {lastSyncFormatted}
                  </p>
                )}
              </div>

              {/* Shipping Info + Order Summary Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Shipping & Courier Details */}
                <div className="lg:col-span-6 rounded-xl border border-border bg-card p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <h2 className="text-xs font-bold uppercase tracking-brand text-silver flex items-center gap-2">
                      <Truck className="h-4 w-4 text-electric" />
                      Shipping Information
                    </h2>
                    {courierPartner && (
                      <span className="text-xs font-semibold text-foreground">
                        {courierPartner}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <span className="text-muted-foreground block">AWB Tracking Number</span>
                      {awbNumber ? (
                        <div className="mt-1 flex items-center gap-2">
                          <span className="font-mono text-sm font-bold text-foreground">
                            {awbNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyAwb(awbNumber)}
                            aria-label="Copy AWB number"
                            className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                          >
                            {copiedAwb ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <span className="mt-1 inline-block text-muted-foreground font-medium">
                          Pending courier assignment
                        </span>
                      )}
                    </div>

                    <div>
                      <span className="text-muted-foreground block">
                        {activeShipment?.delivered_date ? "Delivered On" : "Estimated Delivery"}
                      </span>
                      <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        <Calendar className="h-3.5 w-3.5 text-silver" />
                        {activeShipment?.delivered_date
                          ? formatDateTime(activeShipment.delivered_date)
                          : activeShipment?.estimated_delivery
                            ? formatDateOnly(activeShipment.estimated_delivery)
                            : "Awaiting courier schedule"}
                      </span>
                    </div>

                    <div>
                      <span className="text-muted-foreground block">Origin</span>
                      <span className="mt-1 inline-flex items-center gap-1.5 font-medium text-foreground">
                        <MapPin className="h-3.5 w-3.5 text-silver shrink-0" />
                        {originLabel}
                      </span>
                    </div>

                    <div>
                      <span className="text-muted-foreground block">Destination</span>
                      <span className="mt-1 inline-flex items-center gap-1.5 font-medium text-foreground">
                        <MapPin className="h-3.5 w-3.5 text-electric shrink-0" />
                        {destinationLabel || activeShipment?.shiprocket_destination || "India"}
                      </span>
                    </div>
                  </div>

                  {activeShipment?.current_tracking_location && (
                    <div className="rounded-lg border border-border/70 bg-background/60 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Latest Known Hub / Location</span>
                      <span className="font-semibold text-foreground text-right">
                        {activeShipment.current_tracking_location}
                      </span>
                    </div>
                  )}

                  {activeShipment?.ndr_reason && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">Courier Delivery Remark</p>
                        <p className="text-amber-100/80 mt-0.5">{activeShipment.ndr_reason}</p>
                      </div>
                    </div>
                  )}

                  {trackingHref && (
                    <div className="pt-1">
                      <a
                        href={trackingHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-electric hover:underline"
                      >
                        Open Courier Tracking Page
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                {/* Safe Order Summary */}
                <div className="lg:col-span-6 rounded-xl border border-border bg-card p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <h2 className="text-xs font-bold uppercase tracking-brand text-silver flex items-center gap-2">
                      <ShoppingBag className="h-4 w-4 text-electric" />
                      Order Summary
                    </h2>
                    {activeOrder?.created_at && (
                      <span className="text-xs font-mono text-muted-foreground">
                        Placed {formatDateOnly(activeOrder.created_at)}
                      </span>
                    )}
                  </div>

                  {activeOrder?.items && activeOrder.items.length > 0 ? (
                    <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                      {activeOrder.items.map((item, idx) => {
                        const thumbUrl = resolveProductAsset(item.image);
                        return (
                          <div
                            key={`${item.title || item.name}-${idx}`}
                            className="flex items-center gap-3 rounded-lg border border-border/50 bg-background/40 p-2.5"
                          >
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={item.title || item.name || "CAVENHUSRT Piece"}
                                className="h-12 w-10 rounded object-cover border border-border shrink-0"
                              />
                            ) : (
                              <div className="flex h-12 w-10 items-center justify-center rounded border border-border bg-card shrink-0">
                                <Package className="h-4 w-4 text-muted-foreground" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs sm:text-sm font-semibold text-foreground">
                                {item.title || item.name}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {[
                                  item.size ? `Size ${item.size}` : null,
                                  item.color || null,
                                  `Qty ${item.qty}`,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                            {item.price !== null && item.price !== undefined && (
                              <span className="font-mono text-xs font-semibold text-foreground">
                                {formatInr(item.price * item.qty)}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Order details linked to #
                      {activeShipment?.order_number || activeOrder?.order_number}.
                    </p>
                  )}

                  <div className="border-t border-border pt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <CreditCard className="h-3.5 w-3.5" /> Payment Method
                      </span>
                      <span className="font-medium text-foreground uppercase">
                        {activeOrder?.payment_method === "cod"
                          ? "Cash on Delivery"
                          : activeOrder?.payment_method || "Online Prepaid"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Payment Status</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          activeOrder?.payment_status === "paid"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-secondary text-secondary-foreground"
                        }`}
                      >
                        {activeOrder?.payment_status === "paid"
                          ? "Paid"
                          : activeOrder?.payment_method === "cod"
                            ? "Pay on Delivery"
                            : activeOrder?.payment_status || "Confirmed"}
                      </span>
                    </div>
                    {typeof activeOrder?.total === "number" && (
                      <div className="flex items-center justify-between pt-1 text-sm font-bold text-foreground border-t border-border/50">
                        <span>Total Amount</span>
                        <span className="font-mono">{formatInr(activeOrder.total)}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Detailed Vertical Courier Scan Timeline */}
              <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                  <h2 className="text-xs font-bold uppercase tracking-brand text-silver">
                    DETAILED SHIPMENT TIMELINE
                  </h2>
                  {timelineItems.length > 0 && (
                    <span className="text-[11px] font-mono text-muted-foreground">
                      Latest updates first · {timelineItems.length}{" "}
                      {timelineItems.length === 1 ? "event" : "events"}
                    </span>
                  )}
                </div>

                {timelineItems.length === 0 ? (
                  <div className="rounded-lg border border-border/60 bg-background/40 p-4 text-xs text-muted-foreground">
                    Order confirmed and registered in logistics queue. Live courier hub scans will
                    appear automatically here once your package is picked up by the carrier.
                  </div>
                ) : (
                  <>
                    <ol className="relative ml-2.5 space-y-6 border-l border-border pl-6">
                      {visibleTimeline.map((item, idx) => {
                        const isLatest = idx === 0;
                        const ts = formatDateTime(item.timestamp);
                        return (
                          <li key={`${item.id}-${idx}`} className="relative">
                            <span
                              className={`absolute -left-[33px] flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${
                                item.isException
                                  ? "bg-amber-500 text-black"
                                  : isLatest
                                    ? "bg-electric text-primary-foreground ring-4 ring-electric/20 motion-safe:animate-pulse"
                                    : "bg-primary/80 text-primary-foreground"
                              }`}
                            >
                              {item.isException ? (
                                <AlertTriangle className="h-3 w-3" />
                              ) : isLatest ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <Clock className="h-2.5 w-2.5" />
                              )}
                            </span>

                            <div className="flex flex-wrap items-center gap-2">
                              <p
                                className={`text-sm font-bold ${
                                  isLatest ? "text-foreground" : "text-foreground/90"
                                }`}
                              >
                                {item.title}
                              </p>
                              {isLatest && (
                                <span className="rounded bg-electric/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-electric">
                                  Latest
                                </span>
                              )}
                            </div>

                            {item.note && (
                              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                                {item.note}
                              </p>
                            )}

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-silver">
                              {item.location && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3 w-3 text-silver" />
                                  {item.location}
                                </span>
                              )}
                              {ts && <span>{ts}</span>}
                            </div>
                          </li>
                        );
                      })}
                    </ol>

                    {timelineItems.length > 5 && (
                      <div className="mt-6 pt-3 border-t border-border/60">
                        <button
                          type="button"
                          onClick={() => setShowAllEvents((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-electric hover:underline"
                        >
                          {showAllEvents ? (
                            <>
                              Show recent events <ChevronUp className="h-3.5 w-3.5" />
                            </>
                          ) : (
                            <>
                              View all {timelineItems.length} tracking events{" "}
                              <ChevronDown className="h-3.5 w-3.5" />
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Support & Account Quick Links */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/60 px-5 py-4">
                <span className="text-xs text-muted-foreground">
                  Need help with delivery instructions or address changes?
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    to="/account"
                    className="rounded-md border border-border px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-accent"
                  >
                    View Order Details
                  </Link>
                  <Link
                    to="/contact"
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    Contact Support
                  </Link>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </InfoPage>
  );
}
