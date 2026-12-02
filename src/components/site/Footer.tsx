import { Link, useRouterState } from "@tanstack/react-router";
import { Heart, Home, Layers, LayoutGrid, User } from "lucide-react";
import { useState } from "react";
import { Logo } from "./Logo";
import { useAuth } from "@/lib/auth";
import { subscribeNewsletterServerFn } from "@/server/customers";
import { LoadingButton } from "@/components/ui/loading-button";
import { toCustomerErrorMessage } from "@/lib/safe-error";

export function shouldShowStorefrontFooter(pathname: string): boolean {
  const normalized =
    pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return normalized === "/account";
}

export function Footer() {
  const [email, setEmail] = useState("");
  const [subscribing, setSubscribing] = useState(false);
  const { user, sessionToken } = useAuth();

  return (
    <footer className="border-t border-border bg-navy-deep pb-24 lg:pb-0">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-10 px-4 py-14 md:grid-cols-3 lg:grid-cols-6">
        <div className="col-span-2 min-w-0 md:col-span-3 lg:col-span-2">
          <Logo />
          <p className="mt-4 max-w-sm text-sm text-muted-foreground">
            Premium apparel for everyday movement. Modern, versatile and long-lasting wardrobe
            essentials, designed in India.
          </p>
          <form
            className="mt-6 flex w-full max-w-sm gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const { toast } = await import("sonner");
              const v = email.trim().toLowerCase();
              if (!/^\S+@\S+\.\S+$/.test(v) || v.length > 255) {
                toast.error("Please enter a valid email address.");
                return;
              }
              if (!user) {
                toast.error("Please sign in to join our private release list.");
                return;
              }
              setSubscribing(true);
              try {
                await subscribeNewsletterServerFn({
                  data: { authToken: sessionToken ?? undefined, email: v },
                });
                toast.success("Subscribed. Welcome to private CAVENHUSRT releases.");
                setEmail("");
              } catch (err) {
                toast.error(
                  toCustomerErrorMessage(err, "Couldn't subscribe right now. Please try again."),
                );
              } finally {
                setSubscribing(false);
              }
            }}
          >
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Your email"
              aria-label="Newsletter email address"
              className="w-full min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
            />
            <LoadingButton
              type="submit"
              loading={subscribing}
              loadingText="Saving..."
              className="store-motion shrink-0 rounded-md bg-primary px-3 text-xs font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 sm:px-4"
            >
              Subscribe
            </LoadingButton>
          </form>
        </div>

        <FooterCol
          title="Shop"
          links={[
            ["/shop", "Shop All"],
            ["/new-arrivals", "New Arrivals"],
            ["/sale", "Sale"],
            ["/mens", "Men's Collection"],
          ]}
        />

        <FooterCol
          title="Collections"
          links={[
            ["/collections/t-shirts", "T-Shirts"],
            ["/collections/hoodies", "Hoodies"],
            ["/collections/oversized", "Oversized"],
            ["/collections/graphic", "Graphic"],
            ["/collections/fan-edition", "Fan Edition"],
          ]}
        />

        <FooterCol
          title="Support"
          links={[
            ["/shipping-returns", "Shipping & Returns"],
            ["/faqs", "FAQs"],
            ["/contact", "Contact Us"],
          ]}
        />

        <FooterCol
          title="Company"
          links={[
            ["/about", "About CAVENHUSRT"],
            ["/privacy", "Privacy Policy"],
            ["/terms", "Terms & Conditions"],
          ]}
        />
      </div>

      <div className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-5 text-xs text-muted-foreground sm:flex-row">
          <span>© {new Date().getFullYear()} CAVENHUSRT. All rights reserved.</span>
          <span className="flex flex-wrap justify-center gap-2">
            {["UPI", "VISA", "Mastercard", "RuPay", "COD"].map((p) => (
              <span key={p} className="rounded border border-border px-2 py-1 font-semibold">
                {p}
              </span>
            ))}
          </span>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: string[][] }) {
  return (
    <div className="min-w-0">
      <h2 className="mb-4 font-heading text-sm font-bold uppercase tracking-[0.16em] text-silver">
        {title}
      </h2>
      <ul className="space-y-2 text-xs font-medium text-muted-foreground">
        {links.map(([to, l]) => (
          <li key={to}>
            <Link to={to as "/shop"} className="hover:text-foreground transition-colors">
              {l}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const items = [
    { to: "/", label: "Home", Icon: Home, isActive: pathname === "/" },
    {
      to: "/shop",
      label: "Shop",
      Icon: LayoutGrid,
      isActive:
        pathname === "/shop" ||
        pathname.startsWith("/product/") ||
        pathname === "/new-arrivals" ||
        pathname === "/sale" ||
        pathname === "/mens",
    },
    {
      to: "/collections/oversized",
      label: "Collections",
      Icon: Layers,
      isActive: pathname.startsWith("/collections/"),
    },
    { to: "/wishlist", label: "Wishlist", Icon: Heart, isActive: pathname === "/wishlist" },
    {
      to: "/account",
      label: "Account",
      Icon: User,
      isActive: pathname === "/account" || pathname.startsWith("/account/"),
    },
  ] as const;

  return (
    <nav
      aria-label="Mobile navigation"
      className="glass-navigation navigation-motion fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border pb-[env(safe-area-inset-bottom)] lg:hidden font-sans"
    >
      {items.map(({ to, label, Icon, isActive }) => (
        <Link
          key={to}
          to={to as "/"}
          data-status={isActive ? "active" : undefined}
          className={`flex min-w-0 flex-col items-center gap-1 px-0.5 py-2 text-[8px] font-bold uppercase tracking-tight transition-colors sm:text-[10px] sm:tracking-wider ${
            isActive ? "text-foreground" : "text-muted-foreground hover:text-silver"
          }`}
        >
          <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="max-w-full truncate">{label}</span>
        </Link>
      ))}
    </nav>
  );
}
