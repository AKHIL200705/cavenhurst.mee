import { Suspense, lazy, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Heart, Lock, Menu, RefreshCw, Search, ShoppingBag, Truck, User } from "lucide-react";
import { Logo } from "./Logo";
import { useStore } from "@/lib/store";

const MobileNavSheet = lazy(() => import("./MobileNavSheet"));

export function AnnouncementBar() {
  return (
    <div className="border-b border-border bg-navy-deep text-[11px] sm:text-xs font-bold uppercase tracking-[0.16em] text-silver font-sans">
      <div className="mx-auto flex max-w-7xl items-center justify-center gap-4 px-4 py-2.5 sm:gap-6">
        <span className="flex items-center gap-2">
          <Truck className="h-3.5 w-3.5 text-electric" /> Free shipping above ₹1,999
        </span>
        <span className="hidden sm:flex items-center gap-2">
          <RefreshCw className="h-3.5 w-3.5 text-electric" /> Easy returns (7 days)
        </span>
        <span className="hidden md:flex items-center gap-2">
          <Lock className="h-3.5 w-3.5 text-electric" /> 100% Secure payments
        </span>
      </div>
    </div>
  );
}

export function Header() {
  const { count, wishlist } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mountMenu, setMountMenu] = useState(false);

  const openMobileMenu = () => {
    setMountMenu(true);
    setMenuOpen(true);
  };

  return (
    <header className="glass-navigation navigation-motion sticky top-0 z-40 border-b border-border">
      <div className="mx-auto grid h-16 max-w-7xl grid-cols-[auto_1fr_auto] items-center gap-2 px-3 sm:grid-cols-[1fr_auto_1fr] sm:px-4">
        <div className="flex items-center gap-6">
          <button
            type="button"
            aria-label="Open menu"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={openMobileMenu}
            onMouseEnter={() => {
              void import("./MobileNavSheet");
            }}
            className="p-1 cursor-pointer"
          >
            <Menu className="h-6 w-6" />
          </button>
          {mountMenu && (
            <Suspense fallback={null}>
              <MobileNavSheet open={menuOpen} onOpenChange={setMenuOpen} />
            </Suspense>
          )}
          <nav className="hidden lg:flex gap-8 text-xs font-bold uppercase tracking-[0.18em] text-silver font-sans">
            <Link to="/shop" className="nav-link-underline hover:text-foreground transition-colors">
              Shop All
            </Link>
            <Link
              to="/collections/$slug"
              params={{ slug: "t-shirts" }}
              className="nav-link-underline hover:text-foreground transition-colors"
            >
              Tees
            </Link>
            <Link
              to="/collections/$slug"
              params={{ slug: "hoodies" }}
              className="nav-link-underline hover:text-foreground transition-colors"
            >
              Hoodies
            </Link>
            <Link
              to="/collections/$slug"
              params={{ slug: "oversized" }}
              className="nav-link-underline hover:text-foreground transition-colors"
            >
              Oversized
            </Link>
          </nav>
        </div>
        <Link to="/" aria-label="CAVENHUSRT home" className="justify-self-center max-w-full">
          <Logo />
        </Link>
        <div className="flex items-center justify-end gap-2.5 pr-1 sm:gap-5 sm:pr-0">
          <Link to="/search" aria-label="Search">
            <Search className="h-5 w-5" />
          </Link>
          <Link to="/account" aria-label="Account" className="hidden sm:block">
            <User className="h-5 w-5" />
          </Link>
          <Link
            to="/wishlist"
            aria-label={wishlist.length > 0 ? `Wishlist ${wishlist.length}` : "Wishlist"}
            className="relative hidden sm:block"
          >
            <Heart className="h-5 w-5" />
            {wishlist.length > 0 && (
              <span className="pointer-events-none absolute -right-2 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-electric px-1 text-[10px] font-bold">
                {wishlist.length}
              </span>
            )}
          </Link>
          <Link to="/cart" aria-label={`Shopping bag ${count}`} className="relative block">
            <ShoppingBag className="h-5 w-5" />
            <span
              key={count}
              className="cart-bump pointer-events-none absolute -right-2 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground"
            >
              {count}
            </span>
          </Link>
        </div>
      </div>
    </header>
  );
}
