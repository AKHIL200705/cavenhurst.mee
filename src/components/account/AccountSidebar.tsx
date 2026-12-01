import {
  ChevronLeft,
  ChevronRight,
  Heart,
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  Shield,
  Tag,
  User,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { cn } from "@/lib/utils";

export type AccountSectionKey =
  "overview" | "orders" | "profile" | "addresses" | "wishlist" | "coupons" | "settings";

export interface AccountSidebarProps {
  activeSection: AccountSectionKey;
  onSelectSection: (section: AccountSectionKey) => void;
  ordersCount: number;
  wishlistCount: number;
  couponsCount?: number;
  isAdmin?: boolean;
  onSignOut: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  key: AccountSectionKey;
  label: string;
  Icon: typeof LayoutDashboard;
}> = [
  { key: "overview", label: "My Profile", Icon: LayoutDashboard },
  { key: "orders", label: "My Orders", Icon: Package },
  { key: "wishlist", label: "Wishlist", Icon: Heart },
  { key: "profile", label: "Personal Details", Icon: User },
  { key: "addresses", label: "Saved Addresses", Icon: MapPin },
  { key: "coupons", label: "Rewards & Coupons", Icon: Tag },
];

export function AccountSidebar({
  activeSection,
  onSelectSection,
  ordersCount,
  wishlistCount,
  couponsCount = 0,
  isAdmin = false,
  onSignOut,
}: AccountSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <>
      {/* Desktop Expandable Sidebar */}
      <aside
        aria-label="Account sections"
        className={cn(
          "sidebar-motion hidden lg:flex shrink-0 flex-col justify-between rounded-2xl border border-border bg-card/80 p-3 shadow-card lg:sticky lg:top-24 lg:self-start",
          collapsed ? "w-[74px]" : "w-[260px]",
        )}
      >
        <div className="space-y-1.5">
          <div className="mb-3 flex items-center justify-between border-b border-border/60 px-2 pb-2.5">
            {!collapsed && (
              <span className="font-ui text-[10px] font-bold uppercase tracking-[0.22em] text-muted-foreground">
                Atelier Account
              </span>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Expand account sidebar" : "Collapse account sidebar"}
              className="store-motion ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-border/70 bg-background/50 text-silver hover:border-foreground/50 hover:text-foreground cursor-pointer"
            >
              {collapsed ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronLeft className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {NAV_ITEMS.map(({ key, label, Icon }) => {
            const active =
              activeSection === key || (key === "profile" && activeSection === "settings");
            const badge =
              key === "orders"
                ? ordersCount
                : key === "wishlist"
                  ? wishlistCount
                  : key === "coupons"
                    ? couponsCount
                    : undefined;

            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelectSection(key)}
                title={collapsed ? label : undefined}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "store-motion relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition cursor-pointer",
                  active
                    ? "bg-electric/15 text-foreground border border-electric/50"
                    : "border border-transparent text-silver hover:bg-background/50 hover:text-foreground",
                  collapsed && "justify-center px-0",
                )}
              >
                <Icon
                  className={cn("h-4 w-4 shrink-0", active ? "text-electric" : "text-silver")}
                  aria-hidden="true"
                />
                {!collapsed && <span className="flex-1 truncate">{label}</span>}
                {!collapsed && typeof badge === "number" && badge > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 font-mono text-[10px]",
                      active
                        ? "bg-electric/30 text-foreground"
                        : "bg-background/70 text-muted-foreground",
                    )}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-6 space-y-2 border-t border-border/60 pt-3">
          {isAdmin && (
            <Link
              to="/admin"
              title={collapsed ? "Admin Console" : undefined}
              className={cn(
                "store-motion flex items-center gap-3 rounded-xl border border-electric/40 bg-electric/10 px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-electric hover:bg-electric/20",
                collapsed && "justify-center px-0",
              )}
            >
              <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span>Admin Console</span>}
            </Link>
          )}
          <button
            type="button"
            onClick={onSignOut}
            title={collapsed ? "Sign Out" : undefined}
            className={cn(
              "store-motion flex w-full items-center gap-3 rounded-xl border border-border/70 bg-background/40 px-3 py-2.5 text-xs font-semibold text-silver hover:border-foreground/50 hover:text-foreground cursor-pointer",
              collapsed && "justify-center px-0",
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Touch Navigation Strip */}
      <nav
        aria-label="Account sections mobile"
        className="flex items-center gap-2 overflow-x-auto pb-1 lg:hidden"
      >
        {NAV_ITEMS.map(({ key, label, Icon }) => {
          const active = activeSection === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectSection(key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "store-motion inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 font-ui text-xs font-semibold transition",
                active
                  ? "border-electric bg-electric/15 text-foreground"
                  : "border-border/80 bg-card/70 text-silver hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
