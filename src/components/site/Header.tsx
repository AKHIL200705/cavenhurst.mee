import { Suspense, lazy, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ChevronDown,
  Heart,
  Lock,
  Menu,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
  User,
} from "lucide-react";
import { Logo } from "./Logo";
import { useStore } from "@/lib/store";
import { COLLECTIONS } from "@/lib/products";

const MobileNavSheet = lazy(() => import("./MobileNavSheet"));
const CartDrawer = lazy(() => import("./CartDrawer"));
const SearchOverlay = lazy(() => import("./SearchOverlay"));

export function AnnouncementBar() {
  return (
    <div className="border-b border-border bg-navy-deep text-[11px] sm:text-xs font-bold uppercase tracking-[0.16em] text-silver font-sans">
      <div className="mx-auto flex max-w-7xl items-center justify-center gap-4 px-4 py-2.5 sm:gap-6">
        <span className="flex items-center gap-2">
          <Truck className="h-3.5 w-3.5 text-electric" aria-hidden="true" /> Free shipping on orders
          ₹1,699+
        </span>
        <span className="hidden sm:flex items-center gap-2">
          <RefreshCw className="h-3.5 w-3.5 text-electric" aria-hidden="true" /> Easy returns (7
          days)
        </span>
        <span className="hidden md:flex items-center gap-2">
          <Lock className="h-3.5 w-3.5 text-electric" aria-hidden="true" /> 100% Secure payments
        </span>
      </div>
    </div>
  );
}

export function Header() {
  const { count, wishlist } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mountMenu, setMountMenu] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [mountCart, setMountCart] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mountSearch, setMountSearch] = useState(false);
  const [megaOpen, setMegaOpen] = useState(false);
  const megaHoverOpenedAtRef = useRef(0);

  const openMobileMenu = () => {
    setMountMenu(true);
    setMenuOpen(true);
  };

  const openCartDrawer = () => {
    setMountCart(true);
    setCartOpen(true);
  };

  const openSearchOverlay = () => {
    setMountSearch(true);
    setSearchOpen(true);
  };

  return (
    <header
      className="glass-navigation navigation-motion sticky top-0 z-40 border-b border-border"
      onMouseLeave={() => {
        megaHoverOpenedAtRef.current = 0;
        setMegaOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && megaOpen) {
          setMegaOpen(false);
        }
      }}
      onBlur={(e) => {
        if (megaOpen && !e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setMegaOpen(false);
        }
      }}
    >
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
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex shrink-0 items-center gap-5 xl:gap-7 text-xs font-bold uppercase tracking-[0.14em] xl:tracking-[0.18em] text-silver font-sans"
          >
            <Link
              to="/shop"
              className="nav-link-underline whitespace-nowrap shrink-0 hover:text-foreground transition-colors"
            >
              Shop All
            </Link>
            <Link
              to="/collections/$slug"
              params={{ slug: "t-shirts" }}
              className="nav-link-underline whitespace-nowrap shrink-0 hover:text-foreground transition-colors"
            >
              All Tees
            </Link>
            <Link
              to="/collections/$slug"
              params={{ slug: "oversized" }}
              className="nav-link-underline whitespace-nowrap shrink-0 hover:text-foreground transition-colors"
            >
              Oversized
            </Link>
            <Link
              to="/collections/$slug"
              params={{ slug: "heavyweight" }}
              className="nav-link-underline whitespace-nowrap shrink-0 hover:text-foreground transition-colors"
            >
              240 GSM
            </Link>
            <button
              type="button"
              onMouseEnter={() => {
                if (!megaOpen) {
                  megaHoverOpenedAtRef.current = Date.now();
                  setMegaOpen(true);
                }
              }}
              onClick={() => {
                if (Date.now() - megaHoverOpenedAtRef.current < 400) {
                  megaHoverOpenedAtRef.current = 0;
                  setMegaOpen(true);
                  return;
                }
                setMegaOpen((v) => !v);
              }}
              aria-expanded={megaOpen}
              aria-haspopup="true"
              className="nav-link-underline inline-flex whitespace-nowrap shrink-0 items-center gap-1 uppercase hover:text-foreground transition-colors cursor-pointer"
            >
              <span>Edits</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${megaOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>
          </nav>
        </div>

        <Link to="/" aria-label="CAVENHUSRT home" className="justify-self-center max-w-full">
          <Logo />
        </Link>

        <div className="flex items-center justify-end gap-2.5 pr-1 sm:gap-5 sm:pr-0">
          <button
            type="button"
            aria-label="Search"
            onClick={openSearchOverlay}
            onMouseEnter={() => {
              void import("./SearchOverlay");
            }}
            className="cursor-pointer p-1 hover:text-foreground"
          >
            <Search className="h-5 w-5" />
          </button>
          {mountSearch && (
            <Suspense fallback={null}>
              <SearchOverlay open={searchOpen} onOpenChange={setSearchOpen} />
            </Suspense>
          )}

          <Link to="/account" aria-label="Account" className="hidden lg:block p-1">
            <User className="h-5 w-5" />
          </Link>

          <Link
            to="/wishlist"
            aria-label={wishlist.length > 0 ? `Wishlist ${wishlist.length}` : "Wishlist"}
            className="relative hidden lg:block p-1"
          >
            <Heart className="h-5 w-5" />
            {wishlist.length > 0 && (
              <span className="pointer-events-none absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-electric px-1 text-[10px] font-bold text-white">
                {wishlist.length}
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={openCartDrawer}
            onMouseEnter={() => {
              void import("./CartDrawer");
            }}
            aria-label={`Shopping bag ${count}`}
            className="relative block cursor-pointer p-1"
          >
            <ShoppingBag className="h-5 w-5" />
            <span
              key={count}
              className="cart-bump pointer-events-none absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground"
            >
              {count}
            </span>
          </button>
          {mountCart && (
            <Suspense fallback={null}>
              <CartDrawer open={cartOpen} onOpenChange={setCartOpen} />
            </Suspense>
          )}
        </div>
      </div>

      {/* Desktop Luxury Mega-Menu */}
      {megaOpen && (
        <div className="mega-menu-panel glass-panel hidden lg:block border-t border-border/80">
          <div className="mx-auto grid max-w-7xl grid-cols-12 gap-6 px-4 py-6">
            <div className="col-span-3 space-y-2 border-r border-border/60 pr-6">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
                Curated Seasons
              </p>
              <div className="flex flex-col gap-1.5 pt-1">
                {[
                  { to: "/new-arrivals", label: "New Arrivals" },
                  { to: "/sale", label: "Archive Offer" },
                  { to: "/mens", label: "Men's T-Shirts" },
                  { to: "/shop", label: "All Men's Tees" },
                ].map((item) => (
                  <Link
                    key={item.to}
                    to={item.to as "/shop"}
                    onClick={() => setMegaOpen(false)}
                    className="rounded-md px-2.5 py-1.5 font-heading text-base font-bold uppercase tracking-wide text-silver hover:bg-secondary/60 hover:text-foreground transition-colors"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="col-span-9 grid grid-cols-3 gap-3">
              {Object.entries(COLLECTIONS).map(([slug, c]) => (
                <Link
                  key={slug}
                  to="/collections/$slug"
                  params={{ slug }}
                  onClick={() => setMegaOpen(false)}
                  className="store-motion group rounded-xl border border-border/60 bg-background/50 p-3.5 hover:border-foreground/50 hover:bg-secondary/50"
                >
                  <p className="font-heading text-sm font-bold uppercase tracking-wide text-foreground group-hover:text-silver">
                    {c.title}
                  </p>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                    {c.tagline}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
