import { useState } from "react";
import { ArrowRight, CreditCard, Package, RotateCw, Truck } from "lucide-react";
import {
  formatOrderDate,
  formatOrderStatusLabel,
  formatPaymentPresentation,
  formatShipmentStatusLabel,
  resolveOrderDisplayState,
  type CustomerOrderSummaryDTO,
} from "@/lib/customer-orders";
import { statusBadgeClasses } from "@/components/site/CustomerOrderDetailsPanel";
import { formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export interface OrderCard3DProps {
  order: CustomerOrderSummaryDTO;
  onInspectOrder: (order: CustomerOrderSummaryDTO) => void;
  index?: number;
}

/**
 * Interactive 3D perspective order card for desktop hover/flip and mobile tap inspection.
 * Front shows primary product imagery & order snapshot; back reveals itemized summary,
 * payment verification, and courier milestone preview without requiring extra track CTAs.
 */
export function OrderCard3D({ order, onInspectOrder, index = 0 }: OrderCard3DProps) {
  const [flipped, setFlipped] = useState(false);

  const display = resolveOrderDisplayState(order);
  const payment = formatPaymentPresentation(
    order.payment_method,
    order.payment_status,
    order.razorpay_payment_id,
  );
  const firstItem = order.items[0];
  const extraCount = Math.max(0, order.items.length - 1);
  const orderRef = order.order_number || order.id.slice(0, 8).toUpperCase();
  const orderDate = formatOrderDate(order.created_at) || order.created_at;
  const shipmentStatusText = formatShipmentStatusLabel(order);
  const orderStatusText = formatOrderStatusLabel(order.status);
  const isInFlight = !display.isDelivered && !display.isCancelled;

  return (
    <div
      style={{ "--stagger-index": index } as React.CSSProperties}
      className="stagger-reveal order-card-3d-scene min-w-0"
      data-testid={`order-card-3d-${orderRef}`}
    >
      <div
        data-flipped={flipped ? "true" : "false"}
        className="order-card-3d-inner min-h-[250px] rounded-2xl"
      >
        {/* Front Face */}
        <div
          className={cn(
            "order-card-3d-face order-card-lift flex h-full min-h-[250px] flex-col justify-between rounded-2xl border border-border/80 bg-card p-4",
            flipped && "pointer-events-none",
          )}
        >
          <div
            role="button"
            tabIndex={flipped ? -1 : 0}
            onClick={() => onInspectOrder(order)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onInspectOrder(order);
              }
            }}
            className="flex flex-1 cursor-pointer flex-col justify-between text-left outline-none focus-visible:ring-1 focus-visible:ring-electric rounded-xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2.5">
              <div className="min-w-0">
                <span className="block truncate font-mono text-xs font-bold text-foreground">
                  #{orderRef}
                </span>
                <span className="mt-0.5 block whitespace-nowrap text-[11px] text-muted-foreground">
                  {orderDate}
                </span>
              </div>
              <span
                className={cn(
                  "inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-ui text-[10px] font-semibold uppercase tracking-wider",
                  statusBadgeClasses(display.tone),
                )}
              >
                {isInFlight && (
                  <span
                    aria-hidden="true"
                    className="tracking-beacon h-1.5 w-1.5 rounded-full bg-current"
                  />
                )}
                {display.badgeLabel}
              </span>
            </div>

            <div className="my-3.5 flex items-center gap-3.5">
              <div className="h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-border/60 bg-paper">
                {firstItem?.image ? (
                  <img
                    src={firstItem.image}
                    alt={firstItem.name}
                    className="product-image h-full w-full object-contain transition-transform duration-500 hover:scale-105"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-paper-foreground/60">
                    <Package className="h-5 w-5" />
                  </div>
                )}
              </div>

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
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                {extraCount > 0 && (
                  <p className="font-ui text-[11px] font-medium text-silver">
                    + {extraCount} additional {extraCount === 1 ? "item" : "items"}
                  </p>
                )}
                <p className="pt-0.5 font-mono text-sm font-bold text-foreground tabular-nums">
                  {formatINR(order.total)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
            <button
              type="button"
              onClick={() => onInspectOrder(order)}
              className="store-motion inline-flex items-center gap-1.5 font-ui text-[11px] font-bold uppercase tracking-wider text-foreground hover:text-electric cursor-pointer"
            >
              <span>Order &amp; Timeline</span>
              <ArrowRight className="h-3 w-3" />
            </button>

            <button
              type="button"
              onClick={() => setFlipped(true)}
              aria-label={`Flip card for order ${orderRef}`}
              className="store-motion inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-silver hover:border-foreground/50 hover:text-foreground cursor-pointer"
            >
              <RotateCw className="h-3 w-3" aria-hidden="true" />
              <span>Summary</span>
            </button>
          </div>
        </div>

        {/* Back Face */}
        <div
          className={cn(
            "order-card-3d-face order-card-3d-back absolute inset-0 flex h-full min-h-[250px] flex-col justify-between rounded-2xl border border-electric/45 bg-navy-deep p-4 shadow-card",
            !flipped && "pointer-events-none",
          )}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-border/60 pb-2">
              <span className="font-mono text-xs font-bold text-foreground">
                Summary · #{orderRef}
              </span>
              <button
                type="button"
                onClick={() => setFlipped(false)}
                aria-label={`Show front for order ${orderRef}`}
                className="store-motion inline-flex items-center gap-1 rounded-md border border-border/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-silver hover:text-foreground cursor-pointer"
              >
                <RotateCw className="h-3 w-3" aria-hidden="true" />
                <span>Front</span>
              </button>
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between text-silver">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <CreditCard className="h-3.5 w-3.5 text-electric" />
                  Payment
                </span>
                <span className="font-medium text-foreground">{payment.methodLabel}</span>
              </div>
              <div className="flex items-center justify-between text-silver">
                <span className="text-muted-foreground">Status</span>
                <span className="font-medium">{payment.statusLabel}</span>
              </div>
              <div className="flex items-center justify-between text-silver">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Truck className="h-3.5 w-3.5 text-electric" />
                  Dispatch
                </span>
                <span className="font-medium text-foreground">{shipmentStatusText}</span>
              </div>
              <div className="flex items-center justify-between text-silver">
                <span className="text-muted-foreground">Order State</span>
                <span>{orderStatusText}</span>
              </div>
              {(order.awb_code || order.awb_number) && (
                <div className="flex items-center justify-between text-silver">
                  <span className="text-muted-foreground">AWB</span>
                  <span className="font-mono text-[11px]">
                    {order.awb_code || order.awb_number}
                  </span>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onInspectOrder(order)}
            className="store-motion mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 cursor-pointer"
          >
            <span>Open Order Details &amp; Live Tracking</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
