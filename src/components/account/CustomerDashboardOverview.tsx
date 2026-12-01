import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Edit2,
  Headphones,
  Heart,
  MapPin,
  Package,
  Plus,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  TicketPercent,
  User,
  Wallet,
  XCircle,
} from "lucide-react";
import { resolveOrderDisplayState, type CustomerOrderSummaryDTO } from "@/lib/customer-orders";
import { OrderCard3D } from "./OrderCard3D";
import { formatINR } from "@/lib/pricing";
import type { AccountSectionKey } from "./AccountSidebar";

export interface CustomerDashboardOverviewProps {
  customerName: string;
  customerEmail?: string | null | undefined;
  customerPhone?: string | null | undefined;
  avatarUrl?: string | null | undefined;
  sizePreference?: string | null | undefined;
  orders: CustomerOrderSummaryDTO[] | null;
  savedBagCount: number;
  wishlistCount: number;
  addressesCount: number;
  couponsCount?: number | undefined;
  isAdmin?: boolean | undefined;
  onSelectOrder: (order: CustomerOrderSummaryDTO) => void;
  onNavigateSection: (section: AccountSectionKey) => void;
  onEditProfile?: (() => void) | undefined;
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
  customerEmail,
  customerPhone,
  avatarUrl,
  sizePreference,
  orders,
  savedBagCount,
  wishlistCount,
  addressesCount,
  couponsCount = 0,
  isAdmin = false,
  onSelectOrder,
  onNavigateSection,
  onEditProfile,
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
  const cleanName = customerName.trim() || "Member";
  const firstName = cleanName.split(/\s+/)[0] || "Member";
  const initials = cleanName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
  const firstLetter = initials[0] || "C";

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

  const identitySubtitle = [customerEmail || null, customerPhone ? `+91 ${customerPhone}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Premium Profile Header Card */}
      <section
        aria-label="Customer profile header"
        className="stagger-reveal rounded-2xl border border-border bg-gradient-to-b from-navy-mid/75 via-card to-card/90 p-5 sm:p-6 shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-ui text-xs font-bold uppercase tracking-[0.2em] text-silver">
              My Profile
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
              <Calendar className="h-3 w-3 text-electric" aria-hidden="true" />
              {formatCurrentDateLabel()}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (onEditProfile) {
                  onEditProfile();
                } else {
                  onNavigateSection("profile");
                }
              }}
              className="store-motion inline-flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-3.5 py-1.5 font-ui text-xs font-semibold text-foreground hover:border-electric cursor-pointer"
            >
              <Edit2 className="h-3.5 w-3.5 text-electric" aria-hidden="true" />
              <span>Edit Profile</span>
            </button>

            <Link
              to="/contact"
              className="store-motion inline-flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-3.5 py-1.5 font-ui text-xs font-semibold text-silver hover:border-electric hover:text-foreground"
            >
              <Headphones className="h-3.5 w-3.5 text-electric" aria-hidden="true" />
              <span>Help</span>
            </Link>
          </div>
        </div>

        {/* Centered Profile Crest & Authenticated Customer Identity */}
        <div className="mt-5 flex flex-col items-center text-center">
          <div className="flex h-16 w-16 sm:h-18 sm:w-18 items-center justify-center overflow-hidden rounded-full border-2 border-electric/55 bg-navy-deep shadow-lg">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={cleanName}
                className="h-full w-full object-cover"
                loading="eager"
              />
            ) : (
              <span className="font-heading text-2xl font-bold tracking-tight text-foreground">
                {initials || "C"}
              </span>
            )}
          </div>

          <h2 className="mt-3 font-heading text-2xl sm:text-3xl font-bold uppercase tracking-tight text-foreground">
            {cleanName}
          </h2>

          {identitySubtitle && (
            <p className="mt-1 text-xs sm:text-sm font-medium text-silver">{identitySubtitle}</p>
          )}

          <p className="mt-1 text-[11px] font-medium text-muted-foreground">
            {resolveTimeGreeting()}, {firstName}
          </p>

          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            {sizePreference && (
              <span className="rounded-full border border-electric/45 bg-electric/10 px-3 py-1 font-ui text-[11px] font-semibold text-foreground">
                Size Fit: {sizePreference}
              </span>
            )}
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

      {/* Account Preferences Card (Reference Structure) */}
      <section
        aria-label="Account preferences"
        className="stagger-reveal rounded-2xl border border-border bg-card shadow-card overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-electric/45 bg-navy-deep font-heading text-sm font-bold text-foreground">
              {firstLetter}
            </div>
            <div className="min-w-0">
              <p className="truncate font-heading text-sm font-bold uppercase tracking-wide text-foreground">
                {firstName}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {addressesCount > 0
                  ? `${addressesCount} saved delivery ${addressesCount === 1 ? "address" : "addresses"}`
                  : "No delivery address saved yet"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateSection("addresses")}
            className="store-motion inline-flex shrink-0 items-center gap-1 rounded-xl border border-border bg-background/60 px-3 py-2 font-ui text-xs font-semibold text-foreground hover:border-electric cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 text-electric" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection("profile")}
          className="store-motion flex w-full items-center justify-between gap-3 border-t border-border/70 px-4 sm:px-5 py-4 text-left hover:bg-background/35 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <SlidersHorizontal className="h-5 w-5 shrink-0 text-electric" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">
                {firstName}&apos;s Preferences
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Personal Details, Saved Addresses, Size Preferences
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>
      </section>

      {/* Card 1 — Shopping Activity */}
      <section
        aria-label="Shopping activity"
        className="stagger-reveal rounded-2xl border border-border bg-card shadow-card divide-y divide-border/70 overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigateSection("orders")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/35 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <Package className="h-5 w-5 shrink-0 text-electric" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">My Orders</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {stats.totalOrders > 0
                  ? `${stats.totalOrders} ${stats.totalOrders === 1 ? "order" : "orders"} · ${stats.activeOrders} active shipment${stats.activeOrders === 1 ? "" : "s"}`
                  : "Track shipments, invoices, and order status"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection("wishlist")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/35 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <Heart className="h-5 w-5 shrink-0 text-electric" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">Wishlist</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {wishlistCount > 0
                  ? `${wishlistCount} saved ${wishlistCount === 1 ? "piece" : "pieces"} ready to move to bag`
                  : "Your saved silhouettes appear here"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>
      </section>

      {/* Card 2 — Payments & Services (Strictly genuine supported capabilities) */}
      <section
        aria-label="Payments and services"
        className="stagger-reveal rounded-2xl border border-border bg-card shadow-card divide-y divide-border/70 overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigateSection("addresses")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/35 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <MapPin className="h-5 w-5 shrink-0 text-silver" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">Saved Addresses</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Manage default &amp; express delivery destinations
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection("profile")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/35 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <User className="h-5 w-5 shrink-0 text-silver" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">Personal Details</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Name, email, mobile number &amp; preferred fit
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection("orders")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/35 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <ShieldCheck className="h-5 w-5 shrink-0 text-silver" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">
                Payment Security &amp; Invoices
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                UPI, Cards, NetBanking &amp; Cash on Delivery · View order receipts
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>

        <Link
          to="/contact"
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/35"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <Headphones className="h-5 w-5 shrink-0 text-silver" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">Help &amp; Support</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Studio support, sizing help &amp; 7-day returns
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </Link>

        {isAdmin && (
          <Link
            to="/admin"
            className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-electric/10"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <Shield className="h-5 w-5 shrink-0 text-electric" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-ui text-sm font-bold text-electric">Admin Console</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Catalog inventory, shipments &amp; store operations
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-electric" aria-hidden="true" />
          </Link>
        )}
      </section>

      {/* Card 3 — Rewards & Offers (Genuine active backend coupons only) */}
      <section
        aria-label="Rewards and offers"
        className="stagger-reveal rounded-2xl border border-border bg-card shadow-card p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2.5">
          <TicketPercent className="h-5 w-5 text-electric" aria-hidden="true" />
          <h3 className="font-ui text-sm font-bold text-foreground">Rewards &amp; Offers</h3>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection("coupons")}
          className="store-motion inline-flex items-center justify-between gap-4 rounded-xl border border-border bg-background/60 px-4 py-2.5 text-left hover:border-electric cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 font-ui text-xs sm:text-sm font-semibold text-foreground">
            <Tag className="h-4 w-4 text-electric" aria-hidden="true" />
            <span>Coupons</span>
            {couponsCount > 0 && (
              <span className="rounded-full bg-electric/15 px-2 py-0.5 font-mono text-[11px] font-bold text-electric">
                {couponsCount}
              </span>
            )}
          </span>
          <ChevronRight className="h-4 w-4 text-silver" aria-hidden="true" />
        </button>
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
              Flip any card for a concise summary or click to inspect order details &amp; shipment
              timeline.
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
