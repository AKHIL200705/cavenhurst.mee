import { Link } from "@tanstack/react-router";
import {
  ChevronRight,
  Headphones,
  Heart,
  LogOut,
  MapPin,
  Package,
  TicketPercent,
  User,
} from "lucide-react";

export type AccountSectionKey =
  "overview" | "orders" | "wishlist" | "profile" | "addresses" | "coupons";

export interface CustomerDashboardOverviewProps {
  customerName: string;
  customerEmail?: string | null | undefined;
  customerPhone?: string | null | undefined;
  avatarUrl?: string | null | undefined;
  sizePreference?: string | null | undefined;
  ordersCount?: number | undefined;
  wishlistCount: number;
  addressesCount: number;
  couponsCount?: number | undefined;
  onNavigateSection: (section: AccountSectionKey) => void;
  onSignOut: () => void;
}

export function CustomerDashboardOverview({
  customerName,
  customerEmail,
  customerPhone,
  avatarUrl,
  sizePreference,
  ordersCount = 0,
  wishlistCount,
  addressesCount,
  couponsCount = 0,
  onNavigateSection,
  onSignOut,
}: CustomerDashboardOverviewProps) {
  const cleanName = customerName.trim() || "Member";
  const initials = cleanName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");

  const identitySubtitle = [customerEmail || null, customerPhone ? `+91 ${customerPhone}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-4">
      {/* My Profile Header Card */}
      <section
        aria-label="My Profile"
        className="stagger-reveal rounded-2xl border border-border bg-gradient-to-b from-navy-mid/65 via-card to-card/95 p-5 sm:p-6 shadow-card"
      >
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-heading text-xl sm:text-2xl font-bold uppercase tracking-wider text-foreground">
            My Profile
          </h1>

          <Link
            to="/contact"
            className="store-motion inline-flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-3.5 py-1.5 font-ui text-xs font-semibold text-silver hover:border-electric hover:text-foreground"
          >
            <Headphones className="h-3.5 w-3.5 text-electric" aria-hidden="true" />
            <span>Help</span>
          </Link>
        </div>

        <div className="mt-5 flex items-center gap-4">
          <div className="flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-electric/50 bg-navy-deep shadow-md">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={cleanName}
                className="h-full w-full object-cover"
                loading="eager"
              />
            ) : (
              <span className="font-heading text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                {initials || "C"}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate font-heading text-xl sm:text-2xl font-bold uppercase tracking-tight text-foreground">
              {cleanName}
            </p>
            {identitySubtitle && (
              <p className="mt-0.5 truncate text-xs sm:text-sm font-medium text-silver">
                {identitySubtitle}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Primary Account Navigation List */}
      <section
        aria-label="Account orders and saved items"
        className="stagger-reveal rounded-2xl border border-border bg-card shadow-card divide-y divide-border/70 overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigateSection("orders")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/40 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <Package className="h-5 w-5 shrink-0 text-electric" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">My Orders</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {ordersCount > 0
                  ? `${ordersCount} ${ordersCount === 1 ? "order" : "orders"} · View status & shipment updates`
                  : "View order history & shipment status"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection("wishlist")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/40 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <Heart className="h-5 w-5 shrink-0 text-electric" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">Wishlist</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {wishlistCount > 0
                  ? `${wishlistCount} saved ${wishlistCount === 1 ? "piece" : "pieces"}`
                  : "Saved silhouettes & favourites"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>
      </section>

      {/* Profile & Address Settings Card */}
      <section
        aria-label="Account profile and addresses"
        className="stagger-reveal rounded-2xl border border-border bg-card shadow-card divide-y divide-border/70 overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigateSection("profile")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/40 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <User className="h-5 w-5 shrink-0 text-silver" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">Personal Details</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {sizePreference
                  ? `Name, contact details · Preferred size: ${sizePreference}`
                  : "Name, email, mobile number & size preference"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection("addresses")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/40 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <MapPin className="h-5 w-5 shrink-0 text-silver" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">Saved Addresses</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {addressesCount > 0
                  ? `${addressesCount} saved delivery ${addressesCount === 1 ? "address" : "addresses"}`
                  : "Add or manage delivery addresses"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>
      </section>

      {/* Rewards & Coupons Card */}
      <section
        aria-label="Rewards and coupons"
        className="stagger-reveal rounded-2xl border border-border bg-card shadow-card overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigateSection("coupons")}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left hover:bg-background/40 cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <TicketPercent className="h-5 w-5 shrink-0 text-electric" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-ui text-sm font-bold text-foreground">Rewards &amp; Coupons</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {couponsCount > 0
                  ? `${couponsCount} active promo ${couponsCount === 1 ? "code" : "codes"} available`
                  : "View eligible promo codes"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>
      </section>

      {/* Sign Out Card */}
      <section
        aria-label="Account session"
        className="stagger-reveal rounded-2xl border border-border bg-card shadow-card overflow-hidden"
      >
        <button
          type="button"
          onClick={onSignOut}
          className="store-motion flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left text-silver hover:bg-background/40 hover:text-foreground cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="font-ui text-sm font-bold text-foreground">Sign Out</span>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
        </button>
      </section>
    </div>
  );
}
