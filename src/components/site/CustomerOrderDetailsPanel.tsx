import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Download,
  LifeBuoy,
  MapPin,
  Package,
  ShieldCheck,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { CustomerShipmentTimeline } from "@/components/site/CustomerShipmentTimeline";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  formatOrderDateTime,
  formatPaymentPresentation,
  resolveOrderDisplayState,
  type CustomerOrderDetailDTO,
  type CustomerOrderSummaryDTO,
  type OrderStatusTone,
} from "@/lib/customer-orders";
import { downloadOrderInvoice } from "@/lib/invoice";
import { formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export interface CustomerOrderDetailsPanelProps {
  order: CustomerOrderSummaryDTO;
  detail: CustomerOrderDetailDTO | null;
  loadingDetail: boolean;
  refreshing: boolean;
  onRefreshTracking?: (() => void) | undefined;
  onBack?: (() => void) | undefined;
  onCancelOrder?: ((orderId: string, reason?: string) => Promise<void>) | undefined;
}

export function statusBadgeClasses(tone: OrderStatusTone): string {
  switch (tone) {
    case "delivered":
      return "border-emerald-400/35 bg-emerald-500/10 text-emerald-300";
    case "in_transit":
      return "border-electric/50 bg-electric/15 text-foreground";
    case "exception":
      return "border-amber-400/35 bg-amber-500/10 text-amber-200";
    case "cancelled":
      return "border-red-400/35 bg-red-500/10 text-red-200";
    case "processing":
    default:
      return "border-border bg-secondary/45 text-silver";
  }
}

const PRE_DISPATCH_STATUSES = new Set(["pending", "pending_payment", "confirmed", "processing"]);

const DISPATCHED_SHIPMENT_STATUSES = new Set([
  "shipped",
  "picked_up",
  "in_transit",
  "reached_destination_hub",
  "out_for_delivery",
  "delivered",
  "rto",
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
  "cancelled",
]);

export function isCustomerOrderCancellable(order: CustomerOrderSummaryDTO): boolean {
  const s = (order.status || "").trim().toLowerCase();
  const sh = (order.shipment_status || "").trim().toLowerCase();
  return PRE_DISPATCH_STATUSES.has(s) && (!sh || !DISPATCHED_SHIPMENT_STATUSES.has(sh));
}

export function CustomerOrderDetailsPanel({
  order,
  detail,
  loadingDetail,
  refreshing,
  onRefreshTracking,
  onBack,
  onCancelOrder,
}: CustomerOrderDetailsPanelProps) {
  const activeOrder = detail?.order ?? order;
  const display = resolveOrderDisplayState(activeOrder);
  const payment = formatPaymentPresentation(
    activeOrder.payment_method,
    activeOrder.payment_status,
    activeOrder.razorpay_payment_id,
  );
  const orderRef = activeOrder.order_number || activeOrder.id.slice(0, 8).toUpperCase();
  const placedText = formatOrderDateTime(activeOrder.created_at) || activeOrder.created_at;
  const addr = activeOrder.delivery_address;

  const canCancel = Boolean(onCancelOrder && isCustomerOrderCancellable(activeOrder));
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const handleJumpToTimeline = () => {
    const el = document.getElementById("order-shipment-timeline");
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleConfirmCancel = async () => {
    if (!onCancelOrder || cancelling) return;
    setCancelling(true);
    try {
      await onCancelOrder(activeOrder.id, cancelReason.trim() || undefined);
      setCancelDialogOpen(false);
      setCancelReason("");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <article
      key={activeOrder.id}
      data-testid="order-details-panel"
      className="orders-detail-enter rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-card space-y-6"
    >
      {/* Top Bar: Mobile Back Navigation & Desktop Close */}
      {onBack && (
        <div className="flex items-center justify-between border-b border-border/70 pb-3.5">
          <button
            type="button"
            onClick={onBack}
            className="store-motion inline-flex items-center gap-2 font-ui text-xs font-semibold uppercase tracking-wider text-silver hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to My Orders
          </button>
          <button
            type="button"
            onClick={onBack}
            className="hidden lg:inline-flex items-center gap-1 rounded-md p-1 text-muted-foreground transition hover:bg-background/60 hover:text-foreground"
            aria-label="Close order details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Order Summary Header */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-ui text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              Order ID
            </span>
            <h2 className="font-mono text-base sm:text-lg font-bold tracking-tight text-foreground">
              #{orderRef}
            </h2>
          </div>
          <p className="text-xs text-muted-foreground">Placed on {placedText}</p>
        </div>

        <span
          data-testid="order-detail-status-badge"
          className={cn(
            "inline-flex items-center rounded-full border px-3 py-1 font-ui text-[11px] font-semibold uppercase tracking-wider",
            statusBadgeClasses(display.tone),
          )}
        >
          {display.badgeLabel}
        </span>
      </header>

      {/* Customer Functional Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => downloadOrderInvoice(activeOrder)}
          className="store-motion inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/50 px-3 py-1.5 font-ui text-xs font-semibold text-silver hover:border-foreground/60 hover:text-foreground cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-electric" aria-hidden="true" />
          <span>Download Invoice</span>
        </button>

        <button
          type="button"
          onClick={handleJumpToTimeline}
          className="store-motion inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/50 px-3 py-1.5 font-ui text-xs font-semibold text-silver hover:border-foreground/60 hover:text-foreground cursor-pointer"
        >
          <Truck className="h-3.5 w-3.5 text-electric" aria-hidden="true" />
          <span>View Shipment Progress</span>
        </button>

        <Link
          to="/contact"
          search={{ order: orderRef } as Record<string, string>}
          className="store-motion inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/50 px-3 py-1.5 font-ui text-xs font-semibold text-silver hover:border-foreground/60 hover:text-foreground"
        >
          <LifeBuoy className="h-3.5 w-3.5 text-electric" aria-hidden="true" />
          <span>Contact Support</span>
        </Link>

        {canCancel && (
          <button
            type="button"
            onClick={() => setCancelDialogOpen(true)}
            className="store-motion ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-400/35 bg-red-500/10 px-3 py-1.5 font-ui text-xs font-semibold text-red-200 hover:bg-red-500/20 cursor-pointer"
          >
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancel Order</span>
          </button>
        )}
      </div>

      {/* Payment Verification Summary */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border/75 bg-background/45 p-3.5 text-xs space-y-1">
          <span className="font-ui text-[10px] uppercase tracking-wider text-muted-foreground">
            Payment Method
          </span>
          <p className="flex items-center gap-1.5 font-semibold text-foreground">
            <CreditCard className="h-3.5 w-3.5 text-electric" />
            {payment.methodLabel}
          </p>
          {payment.referenceText && (
            <p className="font-mono text-[11px] text-muted-foreground break-all">
              {payment.referenceText}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-border/75 bg-background/45 p-3.5 text-xs space-y-1">
          <span className="font-ui text-[10px] uppercase tracking-wider text-muted-foreground">
            Payment Status
          </span>
          <p
            className={cn(
              "flex items-center gap-1.5 font-semibold",
              payment.isPaidVerified
                ? "text-emerald-300"
                : payment.isFailed
                  ? "text-red-300"
                  : "text-silver",
            )}
          >
            {payment.isPaidVerified ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-silver/70" />
            )}
            {payment.statusLabel}
          </p>
          {activeOrder.return_number && (
            <p className="font-mono text-[11px] text-amber-200">
              Return Ref #{activeOrder.return_number}
              {activeOrder.return_status ? ` · ${activeOrder.return_status}` : ""}
            </p>
          )}
        </div>
      </div>

      {/* Items Ordered */}
      <section aria-label="Items in this order" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-heading text-xs font-bold uppercase tracking-wider text-silver">
            Items Ordered ({activeOrder.items.length})
          </h3>
        </div>

        <ul className="divide-y divide-border/60 rounded-xl border border-border/75 bg-background/40">
          {activeOrder.items.map((item, idx) => (
            <li
              key={`${activeOrder.id}-${item.productSlug || item.name}-${idx}`}
              className="flex items-start gap-3.5 p-3.5"
            >
              {item.image ? (
                <img
                  src={item.image}
                  alt={item.name}
                  className="h-20 w-16 shrink-0 rounded-lg border border-border/60 object-contain bg-paper"
                />
              ) : (
                <div className="flex h-20 w-16 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card text-muted-foreground">
                  <Package className="h-5 w-5" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1">
                {item.productSlug ? (
                  <Link
                    to="/product/$slug"
                    params={{ slug: item.productSlug }}
                    className="block truncate font-heading text-sm font-bold uppercase tracking-wide text-foreground hover:text-electric transition-colors"
                  >
                    {item.name}
                  </Link>
                ) : (
                  <p className="truncate font-heading text-sm font-bold uppercase tracking-wide text-foreground">
                    {item.name}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {item.size && (
                    <span>
                      Size: <strong className="font-semibold text-silver">{item.size}</strong>
                    </span>
                  )}
                  {item.color && (
                    <span>
                      Colour: <strong className="font-semibold text-silver">{item.color}</strong>
                    </span>
                  )}
                  <span>
                    Qty: <strong className="font-semibold text-silver">{item.qty}</strong>
                  </span>
                </div>

                <p className="font-mono text-[11px] text-muted-foreground">
                  {formatINR(item.price)} each
                </p>
              </div>

              <div className="shrink-0 text-right font-mono text-sm font-bold tabular-nums text-foreground">
                {formatINR(item.lineTotal)}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Price Breakdown & Verified Delivery Address */}
      <div className="grid gap-4 sm:grid-cols-2">
        <section
          aria-label="Order price summary"
          className="rounded-xl border border-border/75 bg-background/40 p-4 text-xs space-y-2"
        >
          <h3 className="font-heading text-xs font-bold uppercase tracking-wider text-silver">
            Price Summary
          </h3>
          <div className="space-y-1.5 pt-1 text-silver">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="font-mono tabular-nums">{formatINR(activeOrder.subtotal)}</span>
            </div>
            {activeOrder.discount > 0 && (
              <div className="flex items-center justify-between text-emerald-300">
                <span>Discount</span>
                <span className="font-mono tabular-nums">− {formatINR(activeOrder.discount)}</span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Shipping</span>
              <span className="font-mono tabular-nums">
                {activeOrder.shipping_fee > 0 ? formatINR(activeOrder.shipping_fee) : "Free"}
              </span>
            </div>
            {activeOrder.taxes > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Taxes</span>
                <span className="font-mono tabular-nums">{formatINR(activeOrder.taxes)}</span>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-border/70 pt-2.5 text-sm font-bold text-foreground">
            <span>Total Paid / Payable</span>
            <span className="font-mono tabular-nums">{formatINR(activeOrder.total)}</span>
          </div>
        </section>

        <section
          aria-label="Delivery address"
          className="rounded-xl border border-border/75 bg-background/40 p-4 text-xs space-y-2"
        >
          <h3 className="flex items-center gap-1.5 font-heading text-xs font-bold uppercase tracking-wider text-silver">
            <MapPin className="h-3.5 w-3.5 text-electric" />
            Delivery Address
          </h3>
          {addr ? (
            <address className="not-italic space-y-1 text-silver leading-relaxed">
              {addr.fullName && <p className="font-semibold text-foreground">{addr.fullName}</p>}
              {addr.addressLine1 && <p>{addr.addressLine1}</p>}
              {addr.addressLine2 && <p>{addr.addressLine2}</p>}
              {addr.landmark && <p className="text-muted-foreground">Landmark: {addr.landmark}</p>}
              <p>
                {[addr.city, addr.state].filter(Boolean).join(", ")}
                {addr.postalCode ? ` – ${addr.postalCode}` : ""}
              </p>
              {addr.country && <p className="text-muted-foreground">{addr.country}</p>}
              {addr.phone && (
                <p className="pt-1 font-mono text-[11px] text-silver/90">Phone: {addr.phone}</p>
              )}
            </address>
          ) : (
            <p className="text-muted-foreground">
              Delivery address details are unavailable for this archived order.
            </p>
          )}
        </section>
      </div>

      {/* Complete Shipment Timeline rendered directly below summary */}
      <CustomerShipmentTimeline
        order={activeOrder}
        detail={detail}
        loadingDetail={loadingDetail}
        refreshing={refreshing}
        onRefreshTracking={onRefreshTracking}
      />

      {/* Pre-Dispatch Order Cancellation Confirmation */}
      <AlertDialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <AlertDialogContent className="glass-panel border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading text-xl uppercase tracking-wide">
              Cancel Order #{orderRef}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground leading-relaxed">
              Your reserved items will be released immediately. Prepaid amounts are refunded back to
              your original payment method within 5–7 business days.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="py-1">
            <label
              htmlFor={`cancel-reason-${activeOrder.id}`}
              className="block text-[11px] font-semibold text-silver"
            >
              Reason (optional)
            </label>
            <input
              id={`cancel-reason-${activeOrder.id}`}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Ordered incorrect size"
              className="mt-1.5 w-full rounded-md border border-input bg-background/70 px-3 py-2 text-xs text-foreground outline-none focus:border-electric"
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling}>Keep Order</AlertDialogCancel>
            <AlertDialogAction
              disabled={cancelling}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmCancel();
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {cancelling ? "Cancelling..." : "Confirm Cancellation"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
