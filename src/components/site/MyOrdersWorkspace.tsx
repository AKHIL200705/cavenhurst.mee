import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  CustomerOrderDetailsPanel,
  statusBadgeClasses,
} from "@/components/site/CustomerOrderDetailsPanel";
import {
  MY_ORDERS_FILTERS,
  filterCustomerOrders,
  formatOrderDate,
  formatOrderStatusLabel,
  formatPaymentPresentation,
  formatShipmentStatusLabel,
  resolveOrderDisplayState,
  type CustomerOrderDetailDTO,
  type CustomerOrderSummaryDTO,
  type MyOrdersFilterKey,
} from "@/lib/customer-orders";
import { normalizeCustomerTrackingStage } from "@/lib/tracking";
import { formatINR } from "@/lib/pricing";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import { cn } from "@/lib/utils";
import { cancelCustomerOrderServerFn, getCustomerOrderDetailsServerFn } from "@/server/customers";

const ORDERS_PAGE_SIZE = 10;

export interface MyOrdersWorkspaceProps {
  orders: CustomerOrderSummaryDTO[] | null;
  sessionToken: string | null;
  error?: string | null | undefined;
  onRetry?: (() => void) | undefined;
  initialOrderId?: string | undefined;
  /** Incrementing timestamp/signal from live listener */
  realtimeTick?: number | undefined;
  /** Optional custom fetcher override for component unit testing */
  fetchOrderDetail?:
    | ((params: {
        orderId: string;
        syncTracking?: boolean;
        forceSync?: boolean;
      }) => Promise<CustomerOrderDetailDTO>)
    | undefined;
  /** Optional custom canceller override for component unit testing */
  cancelOrder?:
    ((params: { orderId: string; reason?: string }) => Promise<{ success: boolean }>) | undefined;
  /** Start desktop split-view auto-selected with first order when orders load */
  autoSelectFirstOnDesktop?: boolean | undefined;
  onOrderSynced?: ((detail: CustomerOrderDetailDTO) => void) | undefined;
  onOrderCancelled?: ((orderId: string) => void) | undefined;
}

function getIsDesktopViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(min-width: 1024px)").matches;
}

export function MyOrdersWorkspace({
  orders,
  sessionToken,
  error,
  onRetry,
  initialOrderId,
  realtimeTick = 0,
  fetchOrderDetail,
  cancelOrder,
  autoSelectFirstOnDesktop = true,
  onOrderSynced,
  onOrderCancelled,
}: MyOrdersWorkspaceProps) {
  const [filter, setFilter] = useState<MyOrdersFilterKey>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState<number>(1);
  const [isDesktop, setIsDesktop] = useState<boolean>(getIsDesktopViewport);
  const [prevInitialOrderId, setPrevInitialOrderId] = useState(initialOrderId);
  const [explicitSelectedId, setExplicitSelectedId] = useState<string | null>(null);
  const [dismissedSelection, setDismissedSelection] = useState(false);

  if (initialOrderId !== prevInitialOrderId) {
    setPrevInitialOrderId(initialOrderId);
    setExplicitSelectedId(initialOrderId?.trim() || null);
    setDismissedSelection(false);
    setPage(1);
  }

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    return undefined;
  }, []);

  const [detailCache, setDetailCache] = useState<Record<string, CustomerOrderDetailDTO>>({});
  const [loadingOrderId, setLoadingOrderId] = useState<string | null>(null);
  const [refreshingOrderId, setRefreshingOrderId] = useState<string | null>(null);
  const lastFetchedAtRef = useRef<Record<string, number>>({});
  const inFlightOrderRef = useRef<string | null>(null);

  const filteredOrders = useMemo(() => {
    if (!orders) return [];
    const byStatus = filterCustomerOrders(orders, filter);
    const cleanQ = searchQuery.trim().toLowerCase();
    const byQuery = cleanQ
      ? byStatus.filter((o) => {
          const ref = (o.order_number || o.id).toLowerCase();
          const itemNames = o.items.map((i) => i.name.toLowerCase()).join(" ");
          const awb = (o.awb_code || o.awb_number || "").toLowerCase();
          return ref.includes(cleanQ) || itemNames.includes(cleanQ) || awb.includes(cleanQ);
        })
      : byStatus;

    return [...byQuery].sort((a, b) => {
      const ta = new Date(a.created_at).getTime() || 0;
      const tb = new Date(b.created_at).getTime() || 0;
      return sortOrder === "newest" ? tb - ta : ta - tb;
    });
  }, [orders, filter, searchQuery, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = useMemo(() => {
    const start = (safePage - 1) * ORDERS_PAGE_SIZE;
    return filteredOrders.slice(start, start + ORDERS_PAGE_SIZE);
  }, [filteredOrders, safePage]);

  const filterCounts = useMemo(() => {
    const counts: Record<MyOrdersFilterKey, number> = {
      all: orders?.length ?? 0,
      processing: 0,
      shipped: 0,
      out_for_delivery: 0,
      delivered: 0,
      cancelled: 0,
      returned: 0,
    };
    if (!orders) return counts;
    for (const o of orders) {
      const cat = resolveOrderDisplayState(o).filterCategory;
      counts[cat] += 1;
      if (
        normalizeCustomerTrackingStage(o.status, o.shipment_status).stage === "out_for_delivery"
      ) {
        counts.out_for_delivery += 1;
      }
    }
    return counts;
  }, [orders]);

  const effectiveSelectedId = useMemo(() => {
    if (!orders || orders.length === 0) return null;
    if (explicitSelectedId) return explicitSelectedId;
    if (dismissedSelection) return null;

    if (initialOrderId?.trim()) {
      const target = initialOrderId.trim().toLowerCase();
      const matched = orders.find(
        (o) => o.id.toLowerCase() === target || (o.order_number || "").toLowerCase() === target,
      );
      if (matched) return matched.id;
    }

    if (autoSelectFirstOnDesktop && isDesktop) {
      return (pagedOrders[0] || filteredOrders[0] || orders[0])?.id || null;
    }
    return null;
  }, [
    orders,
    explicitSelectedId,
    dismissedSelection,
    initialOrderId,
    autoSelectFirstOnDesktop,
    isDesktop,
    pagedOrders,
    filteredOrders,
  ]);

  const selectedOrder = useMemo(() => {
    if (!orders || !effectiveSelectedId) return null;
    return (
      orders.find(
        (o) =>
          o.id === effectiveSelectedId ||
          (o.order_number || "").toLowerCase() === effectiveSelectedId.toLowerCase(),
      ) || null
    );
  }, [orders, effectiveSelectedId]);

  const loadOrderDetail = useCallback(
    async (
      orderId: string,
      opts: { forceSync?: boolean; background?: boolean; manual?: boolean } = {},
    ) => {
      if (!orderId) return;
      if (inFlightOrderRef.current === orderId && !opts.forceSync) return;

      const lastFetched = lastFetchedAtRef.current[orderId] || 0;
      const recentlyLoaded = Date.now() - lastFetched < 45 * 1000;
      if (recentlyLoaded && !opts.forceSync && !opts.background && detailCache[orderId]) {
        return;
      }

      inFlightOrderRef.current = orderId;
      if (opts.forceSync || detailCache[orderId]) {
        setRefreshingOrderId(orderId);
      } else {
        setLoadingOrderId(orderId);
      }

      try {
        const res = fetchOrderDetail
          ? await fetchOrderDetail({
              orderId,
              syncTracking: true,
              forceSync: Boolean(opts.forceSync),
            })
          : await getCustomerOrderDetailsServerFn({
              data: {
                authToken: sessionToken || undefined,
                orderId,
                syncTracking: true,
                forceSync: Boolean(opts.forceSync),
              },
            });

        lastFetchedAtRef.current[orderId] = Date.now();
        setDetailCache((prev) => ({
          ...prev,
          [orderId]: res,
        }));
        onOrderSynced?.(res);
      } catch (err) {
        if (opts.manual) {
          toast.error(toCustomerErrorMessage(err, "order"));
        }
      } finally {
        if (inFlightOrderRef.current === orderId) {
          inFlightOrderRef.current = null;
        }
        setLoadingOrderId((cur) => (cur === orderId ? null : cur));
        setRefreshingOrderId((cur) => (cur === orderId ? null : cur));
      }
    },
    [detailCache, fetchOrderDetail, onOrderSynced, sessionToken],
  );

  // Instant background enrichment whenever selected order changes
  useEffect(() => {
    if (!selectedOrder?.id) return;
    let active = true;
    const targetId = selectedOrder.id;
    void Promise.resolve().then(() => {
      if (active) return loadOrderDetail(targetId, { forceSync: false });
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [selectedOrder?.id, loadOrderDetail]);

  // Live refresh when realtime listener signals an update
  useEffect(() => {
    if (!realtimeTick || !selectedOrder?.id) return;
    let active = true;
    const targetId = selectedOrder.id;
    void Promise.resolve().then(() => {
      if (active) return loadOrderDetail(targetId, { forceSync: false, background: true });
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [realtimeTick, selectedOrder?.id, loadOrderDetail]);

  // Safe background sync every 60s when viewing an active non-terminal order
  useEffect(() => {
    if (!selectedOrder) return;
    const state = resolveOrderDisplayState(selectedOrder);
    if (state.isDelivered || state.isCancelled) return;
    if (typeof window === "undefined") return;

    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadOrderDetail(selectedOrder.id, { forceSync: false, background: true });
      }
    }, 60 * 1000);

    return () => window.clearInterval(timer);
  }, [selectedOrder, loadOrderDetail]);

  const handleSelectOrder = (order: CustomerOrderSummaryDTO) => {
    setExplicitSelectedId(order.id);
    setDismissedSelection(false);
  };

  const handleCancelOrder = useCallback(
    async (orderId: string, reason?: string) => {
      try {
        if (cancelOrder) {
          await cancelOrder({ orderId, ...(reason ? { reason } : {}) });
        } else {
          await cancelCustomerOrderServerFn({
            data: {
              authToken: sessionToken || undefined,
              orderId,
              reason,
            },
          });
        }
        toast.success("Order cancelled cleanly.");
        onOrderCancelled?.(orderId);
        await loadOrderDetail(orderId, { forceSync: true, background: true });
      } catch (err) {
        toast.error(toCustomerErrorMessage(err, "order"));
        throw err;
      }
    },
    [cancelOrder, loadOrderDetail, onOrderCancelled, sessionToken],
  );

  if (error) {
    return (
      <div
        role="alert"
        data-testid="my-orders-error"
        className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-6 sm:p-8 text-center space-y-4"
      >
        <AlertTriangle className="mx-auto h-6 w-6 text-amber-300" />
        <div className="space-y-1">
          <h3 className="font-heading text-base font-bold uppercase tracking-wider text-foreground">
            Unable to load orders
          </h3>
          <p className="mx-auto max-w-md text-xs text-amber-100/90">
            {toCustomerErrorMessage(error, "order")}
          </p>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="store-motion inline-flex items-center gap-2 rounded-md border border-amber-400/40 bg-background/70 px-4 py-2 font-ui text-xs font-semibold text-foreground hover:border-silver"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Try Again
          </button>
        )}
      </div>
    );
  }

  if (orders === null) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-full max-w-md rounded-lg luxury-skeleton" />
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <div className="h-32 rounded-xl luxury-skeleton" />
            <div className="h-32 rounded-xl luxury-skeleton" />
          </div>
          <div className="hidden lg:block lg:col-span-7">
            <div className="h-96 rounded-2xl luxury-skeleton" />
          </div>
        </div>
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div
        data-testid="my-orders-empty"
        className="rounded-2xl border border-border/80 bg-card p-10 text-center space-y-4"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-background/60 text-silver">
          <ShoppingBag className="h-5 w-5" />
        </div>
        <div className="space-y-1.5">
          <h3 className="font-heading text-base font-bold uppercase tracking-wider text-foreground">
            No orders yet
          </h3>
          <p className="mx-auto max-w-md text-xs text-muted-foreground">
            You haven&apos;t placed any orders yet. Discover your next favourite and follow live
            delivery milestones directly here.
          </p>
        </div>
        <div className="pt-2">
          <Link
            to="/shop"
            className="store-motion inline-flex items-center justify-center rounded-md bg-primary px-6 py-2.5 font-ui text-xs font-bold uppercase tracking-[0.16em] text-primary-foreground hover:opacity-90"
          >
            Explore Collection
          </Link>
        </div>
      </div>
    );
  }

  const pageStart = (safePage - 1) * ORDERS_PAGE_SIZE + 1;
  const pageEnd = Math.min(safePage * ORDERS_PAGE_SIZE, filteredOrders.length);

  return (
    <div className="space-y-4">
      {/* Search + Sort Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by order # or garment..."
            aria-label="Search orders by order number or garment"
            className="w-full rounded-lg border border-border bg-card/70 py-2 pl-9 pr-8 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-electric"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setPage(1);
              }}
              aria-label="Clear order search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="orders-sort-select" className="text-muted-foreground font-medium">
            Sort:
          </label>
          <select
            id="orders-sort-select"
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value === "oldest" ? "oldest" : "newest");
              setPage(1);
            }}
            className="rounded-lg border border-border bg-card/80 px-2.5 py-1.5 font-ui text-xs text-silver outline-none focus:border-electric"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </select>
        </div>
      </div>

      {/* Status Filter Pills */}
      <div
        role="tablist"
        aria-label="Filter orders by status"
        className="flex items-center gap-2 overflow-x-auto pb-1"
      >
        {MY_ORDERS_FILTERS.map((tab) => {
          const count = filterCounts[tab.key];
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setFilter(tab.key);
                setPage(1);
                if (isDesktop) {
                  const nextList = filterCustomerOrders(orders, tab.key);
                  const firstMatch = nextList[0];
                  if (
                    firstMatch &&
                    (!effectiveSelectedId || !nextList.some((o) => o.id === effectiveSelectedId))
                  ) {
                    setExplicitSelectedId(firstMatch.id);
                    setDismissedSelection(false);
                  }
                }
              }}
              className={cn(
                "store-motion inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-ui text-xs font-semibold transition",
                active
                  ? "border-electric bg-electric/15 text-foreground"
                  : "border-border/80 bg-card/60 text-silver hover:border-silver/50 hover:text-foreground",
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 font-mono text-[10px]",
                  active
                    ? "bg-electric/30 text-foreground"
                    : "bg-background/60 text-muted-foreground",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Responsive Split View on Desktop; List -> Full-Screen Details on Mobile */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Order Cards Column */}
        <div className={cn("space-y-3 lg:col-span-5", selectedOrder ? "hidden lg:block" : "block")}>
          {filteredOrders.length === 0 ? (
            <div className="rounded-xl border border-border/70 bg-card/70 p-6 text-center space-y-3 text-xs text-muted-foreground">
              <p>No orders match the current filter.</p>
              <button
                type="button"
                onClick={() => {
                  setFilter("all");
                  setSearchQuery("");
                  setPage(1);
                }}
                className="store-motion rounded-md border border-border px-3 py-1.5 text-[11px] font-semibold text-silver hover:text-foreground"
              >
                Show All Orders
              </button>
            </div>
          ) : (
            <>
              <ul className="space-y-3" data-testid="orders-card-list">
                {pagedOrders.map((order, idx) => {
                  const detail = detailCache[order.id] ?? null;
                  const activeOrder = detail?.order ?? order;
                  const display = resolveOrderDisplayState(activeOrder);
                  const payment = formatPaymentPresentation(
                    activeOrder.payment_method,
                    activeOrder.payment_status,
                    activeOrder.razorpay_payment_id,
                  );
                  const orderStatusText = formatOrderStatusLabel(activeOrder.status);
                  const shipmentStatusText = formatShipmentStatusLabel(activeOrder);
                  const firstItem = activeOrder.items[0];
                  const extraItemsCount = Math.max(0, activeOrder.items.length - 1);
                  const orderRef =
                    activeOrder.order_number || activeOrder.id.slice(0, 8).toUpperCase();
                  const orderDate =
                    formatOrderDate(activeOrder.created_at) || activeOrder.created_at;
                  const etaDate = formatOrderDate(
                    detail?.shipment?.estimated_delivery || activeOrder.estimated_delivery,
                  );
                  const isSelected = selectedOrder?.id === activeOrder.id;
                  const isActiveOrder = !display.isDelivered && !display.isCancelled;

                  return (
                    <li
                      key={activeOrder.id}
                      style={{ "--stagger-index": idx } as React.CSSProperties}
                      className="stagger-reveal"
                    >
                      <button
                        type="button"
                        data-testid={`order-card-${orderRef}`}
                        aria-pressed={isSelected}
                        onClick={() => handleSelectOrder(order)}
                        className={cn(
                          "store-motion order-card-lift group w-full rounded-2xl border p-4 text-left transition",
                          isSelected
                            ? "border-electric bg-card shadow-card"
                            : "border-border/80 bg-card/70 hover:border-silver/45 hover:bg-card",
                        )}
                      >
                        {/* Top row: Order ID & Date + Order/Fulfillment Status */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-foreground">
                              #{orderRef}
                            </span>
                            <span className="text-[11px] text-muted-foreground">· {orderDate}</span>
                          </div>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-ui text-[10px] font-semibold uppercase tracking-wider",
                              statusBadgeClasses(display.tone),
                            )}
                          >
                            {isActiveOrder && (
                              <span
                                aria-hidden="true"
                                className="tracking-beacon h-1.5 w-1.5 rounded-full bg-current"
                              />
                            )}
                            {display.badgeLabel}
                          </span>
                        </div>

                        {/* Middle: Product Image, Name, Variant, Qty, Product Price */}
                        <div className="mt-3 flex items-start gap-3">
                          {firstItem?.image ? (
                            <img
                              src={firstItem.image}
                              alt={firstItem.name}
                              className="h-16 w-14 shrink-0 rounded-lg border border-border/60 object-contain bg-paper"
                            />
                          ) : (
                            <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-background text-muted-foreground">
                              <Package className="h-4 w-4" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="truncate font-heading text-sm font-bold uppercase tracking-wide text-foreground">
                              {firstItem?.name || "CAVENHUSRT Order"}
                            </p>
                            {firstItem && (
                              <p className="text-xs text-muted-foreground">
                                {[
                                  firstItem.size ? `Size ${firstItem.size}` : null,
                                  firstItem.color || null,
                                  `Qty ${firstItem.qty}`,
                                  formatINR(firstItem.price),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            )}
                            {extraItemsCount > 0 && (
                              <p className="font-ui text-[11px] font-medium text-silver">
                                + {extraItemsCount} more{" "}
                                {extraItemsCount === 1 ? "piece" : "pieces"}
                              </p>
                            )}
                          </div>

                          <ChevronRight
                            className={cn(
                              "mt-1 h-4 w-4 shrink-0 transition-transform",
                              isSelected
                                ? "text-electric translate-x-0.5"
                                : "text-muted-foreground group-hover:text-silver",
                            )}
                          />
                        </div>

                        {/* Bottom row: Total + Payment Method & Status + Order/Shipment Status + ETA */}
                        <div className="mt-3 space-y-1.5 border-t border-border/50 pt-2.5 text-[11px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-mono font-bold text-foreground tabular-nums">
                                Total {formatINR(activeOrder.total)}
                              </span>
                              <span className="text-muted-foreground">·</span>
                              <span className="text-silver">
                                {payment.isCod ? "Cash on Delivery" : payment.methodLabel}
                              </span>
                              <span
                                className={cn(
                                  "font-medium",
                                  payment.isPaidVerified
                                    ? "text-emerald-300"
                                    : payment.isFailed
                                      ? "text-red-300"
                                      : "text-muted-foreground",
                                )}
                              >
                                (
                                {payment.isCod
                                  ? payment.isPaidVerified
                                    ? "Collected"
                                    : "COD"
                                  : payment.isPaidVerified
                                    ? "Paid"
                                    : payment.isRefunded
                                      ? "Refunded"
                                      : payment.isFailed
                                        ? "Failed"
                                        : "Pending"}
                                )
                              </span>
                            </div>

                            {etaDate &&
                              !display.isDelivered &&
                              !display.isCancelled &&
                              !display.isReturnedOrRto && (
                                <span className="inline-flex items-center gap-1 font-medium text-silver">
                                  <Calendar className="h-3 w-3 text-electric" />
                                  Est. {etaDate}
                                </span>
                              )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                            <span>
                              Order: <strong className="text-silver">{orderStatusText}</strong>
                            </span>
                            <span>
                              Shipment:{" "}
                              <strong className="text-silver">{shipmentStatusText}</strong>
                            </span>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {totalPages > 1 && (
                <div
                  data-testid="orders-pagination"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-card/50 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Showing {pageStart}–{pageEnd} of {filteredOrders.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 rounded border border-border px-2.5 py-1 text-[11px] text-silver hover:border-silver/60 hover:text-foreground disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3 w-3" />
                      Prev
                    </button>
                    <span className="font-mono text-[11px] text-silver">
                      {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 rounded border border-border px-2.5 py-1 text-[11px] text-silver hover:border-silver/60 hover:text-foreground disabled:opacity-40"
                    >
                      Next
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Instant Detail & Live Shipment Timeline Column */}
        <div
          className={cn(
            "lg:col-span-7 lg:sticky lg:top-24 lg:self-start",
            selectedOrder ? "block" : "hidden lg:block",
          )}
        >
          {selectedOrder ? (
            <CustomerOrderDetailsPanel
              order={selectedOrder}
              detail={detailCache[selectedOrder.id] ?? null}
              loadingDetail={loadingOrderId === selectedOrder.id}
              refreshing={refreshingOrderId === selectedOrder.id}
              onRefreshTracking={() =>
                void loadOrderDetail(selectedOrder.id, {
                  forceSync: true,
                  background: true,
                  manual: true,
                })
              }
              onCancelOrder={handleCancelOrder}
              onBack={() => {
                setExplicitSelectedId(null);
                setDismissedSelection(true);
              }}
            />
          ) : (
            <div className="hidden lg:flex min-h-[360px] flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-card/40 p-10 text-center space-y-2">
              <Package className="h-7 w-7 text-muted-foreground" />
              <p className="font-heading text-sm font-bold uppercase tracking-wider text-foreground">
                Select an order
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Click any order card on the left to inspect item pricing, delivery address, and the
                complete live shipment timeline.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
