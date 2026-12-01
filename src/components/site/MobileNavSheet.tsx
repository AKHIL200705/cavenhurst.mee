import { Link } from "@tanstack/react-router";
import { Heart, Package, ShoppingBag, User } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Logo } from "./Logo";
import { COLLECTIONS } from "@/lib/products";
import { useAuth } from "@/lib/auth";
import { useOptionalStore } from "@/lib/store";

const nav = [
  { to: "/shop", label: "Shop All" },
  ...Object.entries(COLLECTIONS).map(([slug, c]) => ({ slug, label: c.title })),
];

export default function MobileNavSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user } = useAuth();
  const store = useOptionalStore();
  const count = store?.count ?? 0;
  const wishlist = store?.wishlist ?? [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        className="glass-panel navigation-motion flex w-[min(21rem,88vw)] flex-col overflow-y-auto"
      >
        <SheetTitle className="mb-6">
          <Logo />
        </SheetTitle>

        <nav className="flex flex-1 flex-col gap-1">
          {nav.map((n) =>
            "slug" in n ? (
              <Link
                key={n.slug}
                to="/collections/$slug"
                params={{ slug: n.slug }}
                onClick={() => onOpenChange(false)}
                className="rounded-md px-3 py-2.5 font-heading text-xl font-bold uppercase tracking-wide hover:bg-secondary transition-colors"
              >
                {n.label}
              </Link>
            ) : (
              <Link
                key={n.to}
                to="/shop"
                onClick={() => onOpenChange(false)}
                className="rounded-md px-3 py-2.5 font-heading text-xl font-bold uppercase tracking-wide hover:bg-secondary transition-colors"
              >
                {n.label}
              </Link>
            ),
          )}

          <div className="mt-2 grid grid-cols-2 gap-2 px-1">
            <Link
              to="/new-arrivals"
              onClick={() => onOpenChange(false)}
              className="rounded-md border border-border/70 bg-background/40 px-3 py-2 text-center text-[11px] font-bold uppercase tracking-wider text-silver hover:text-foreground"
            >
              New Arrivals
            </Link>
            <Link
              to="/sale"
              onClick={() => onOpenChange(false)}
              className="rounded-md border border-border/70 bg-background/40 px-3 py-2 text-center text-[11px] font-bold uppercase tracking-wider text-silver hover:text-foreground"
            >
              Archive Sale
            </Link>
          </div>

          <div className="my-4 h-px bg-border" />

          <div className="grid grid-cols-2 gap-2 px-1 pb-2">
            <Link
              to="/account"
              onClick={() => onOpenChange(false)}
              className="flex items-center gap-2 rounded-md border border-border/60 bg-background/50 px-3 py-2 text-xs font-semibold text-silver hover:text-foreground"
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{user ? "My Account" : "Sign In"}</span>
            </Link>
            <Link
              to="/account/orders"
              onClick={() => onOpenChange(false)}
              className="flex items-center gap-2 rounded-md border border-border/60 bg-background/50 px-3 py-2 text-xs font-semibold text-silver hover:text-foreground"
            >
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              <span>My Orders</span>
            </Link>
            <Link
              to="/wishlist"
              onClick={() => onOpenChange(false)}
              className="flex items-center gap-2 rounded-md border border-border/60 bg-background/50 px-3 py-2 text-xs font-semibold text-silver hover:text-foreground"
            >
              <Heart className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Wishlist ({wishlist.length})</span>
            </Link>
            <Link
              to="/cart"
              onClick={() => onOpenChange(false)}
              className="flex items-center gap-2 rounded-md border border-border/60 bg-background/50 px-3 py-2 text-xs font-semibold text-silver hover:text-foreground"
            >
              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bag ({count})</span>
            </Link>
          </div>

          <div className="my-3 h-px bg-border" />

          {[
            ["/about", "About"],
            ["/shipping-returns", "Shipping & Returns"],
            ["/contact", "Contact"],
            ["/faqs", "FAQs"],
          ].map(([to, l]) => (
            <Link
              key={to}
              to={to as "/about"}
              onClick={() => onOpenChange(false)}
              className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
            >
              {l}
            </Link>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
