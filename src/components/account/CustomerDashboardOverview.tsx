import { useMemo } from "react";
import { ArrowRight, Calendar, CheckCircle2, Clock, Package, Wallet, XCircle } from "lucide-react";
import { resolveOrderDisplayState, type CustomerOrderSummaryDTO } from "@/lib/customer-orders";
import { OrderCard3D } from "./OrderCard3D";
import { formatINR } from "@/lib/pricing";
import type { AccountSectionKey } from "./AccountSidebar";

export interface CustomerDashboardOverviewProps {
  customerName: string;
  orders: CustomerOrderSummaryDTO[] | null;
  savedBagCount: number;
  wishlistCount: number;
  addressesCount: number;
  onSelectOrder: (order: CustomerOrderSummaryDTO) => void;
  onNavigateSection: (section: AccountSectionKey) => void;
}

function resolveTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatCurrentDateLabel(): string {
  try {
    return new Date().toLocaleDateString("en-IN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

export function CustomerDashboardOverview({
  customerName,
  orders,
  savedBagCount,
  wishlistCount,
  addressesCount,
  onSelectOrder,
  onNavigateSection,
}: CustomerDashboardOverviewProps) {
  const stats = useMemo(() => {
    const list = orders || [];
    let activeOrders = 0;
    let deliveredOrders = 0;
    let cancelledOrders = 0;
    let totalSpent = 0;

    for (const order of list) {
      const state = resolveOrderDisplayState(order);
      if (state.isDelivered) {
        deliveredOrders += 1;
      } else if (state.isCancelled) {
        cancelledOrders += 1;
      } else {
        activeOrders += 1;
      }
      const payStatus = (order.payment_status || "").trim().toLowerCase();
      if (!state.isCancelled && payStatus !== "failed" && payStatus !== "refunded") {
        totalSpent += Math.max(0, order.total || 0);
      }
    }

    return {
      totalOrders: list.length,
      activeOrders,
      deliveredOrders,
      cancelledOrders,
      totalSpent,
    };
  }, [orders]);

  const recentOrders = useMemo(() => (orders ? orders.slice(0, 3) : []), [orders]);
  const firstName = customerName.trim().split(/\s+/)[0] || "Member";

  const statCards = [
    {
      label: "Total Orders",
      value: String(stats.totalOrders),
      sub: "Placed on your account",
      Icon: Package,
      onClick: () => onNavigateSection("orders"),
    },
    {
      label: "Active Orders",
      value: String(stats.activeOrders),
      sub: "In processing or transit",
      Icon: Clock,
      onClick: () => onNavigateSection("orders"),
    },
    {
      label: "Delivered",
      value: String(stats.deliveredOrders),
      sub: "Completed deliveries",
      Icon: CheckCircle2,
      onClick: () => onNavigateSection("orders"),
    },
    {
      label: "Cancelled",
      value: String(stats.cancelledOrders),
      sub: "Cancelled orders",
      Icon: XCircle,
      onClick: () => onNavigateSection("orders"),
    },
    {
      label: "Total Spent",
      value: formatINR(stats.totalSpent),
      sub: "Net active & fulfilled value",
      Icon: Wallet,
      onClick: () => onNavigateSection("orders"),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <section className="stagger-reveal rounded-2xl border border-border bg-gradient-to-br from-navy-mid/65 via-card to-background p-6 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-silver">
              <Calendar className="h-3.5 w-3.5 text-electric" aria-hidden="true" />
              <span>{formatCurrentDateLabel()}</span>
            </p>
            <h2 className="font-heading text-2xl sm:text-3xl font-bold uppercase tracking-tight text-foreground">
              {resolveTimeGreeting()}, {firstName}
            </h2>
            <p className="max-w-xl text-xs sm:text-sm text-muted-foreground">
              Manage your wardrobe profile, delivery addresses, and real-time order milestones from
              one private dashboard.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="rounded-full border border-border bg-background/60 px-3 py-1 font-mono text-[11px] text-silver">
              Bag: {savedBagCount}
            </span>
            <span className="rounded-full border border-border bg-background/60 px-3 py-1 font-mono text-[11px] text-silver">
              Wishlist: {wishlistCount}
            </span>
            <span className="rounded-full border border-border bg-background/60 px-3 py-1 font-mono text-[11px] text-silver">
              Addresses: {addressesCount}
            </span>
          </div>
        </div>
      </section>

      {/* Real-Data Statistics */}
      <section aria-label="Account order statistics">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {statCards.map((card, idx) => (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              style={{ "--stagger-index": idx } as React.CSSProperties}
              className="stagger-reveal dashboard-stat-card rounded-2xl border border-border/80 bg-card/85 p-4 text-left hover:border-electric/50 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-ui text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {card.label}
                </span>
                <card.Icon className="h-4 w-4 text-electric" aria-hidden="true" />
              </div>
              <p className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-foreground">
                {card.value}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">{card.sub}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Interactive 3D Recent Orders Showcase */}
      <section aria-label="Recent orders showcase" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-heading text-base font-bold uppercase tracking-wider text-foreground">
              Recent Orders
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Flip any card for a concise summary or click to open full receipt &amp; shipment
              scans.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection("orders")}
            className="store-motion inline-flex items-center gap-1.5 font-ui text-xs font-semibold text-silver hover:text-foreground cursor-pointer"
          >
            <span>View All Orders ({stats.totalOrders})</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {orders === null ? (
          <div className="grid gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[250px] rounded-2xl luxury-skeleton" />
            ))}
          </div>
        ) : recentOrders.length === 0 ? (
          <div className="rounded-2xl border border-border/75 bg-card/70 p-8 text-center space-y-3">
            <p className="font-heading text-base font-bold uppercase tracking-wider text-foreground">
              No Orders Placed Yet
            </p>
            <p className="mx-auto max-w-md text-xs text-muted-foreground">
              Once you complete your first purchase, your interactive order card and real-time
              delivery timeline will appear here.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {recentOrders.map((order, idx) => (
              <OrderCard3D
                key={order.id}
                order={order}
                index={idx}
                onInspectOrder={onSelectOrder}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
