import { Link } from "@tanstack/react-router";
import { Heart, Home, Layers, LayoutGrid, User, Instagram, Youtube, Facebook } from "lucide-react";
import { useState } from "react";
import { Logo } from "./Logo";
import { useAuth } from "@/lib/auth";
import { subscribeNewsletterServerFn } from "@/server/customers";

export function Footer() {
  const [email, setEmail] = useState("");
  const { user, sessionToken } = useAuth();
  return (
    <footer className="cv-auto border-t border-border bg-navy-deep pb-24 lg:pb-0">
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
                toast.error("Enter a valid email");
                return;
              }
              if (!user) {
                toast.error("Please sign in to subscribe");
                return;
              }
              try {
                await subscribeNewsletterServerFn({
                  data: { authToken: sessionToken ?? undefined, email: v },
                });
                toast.success("Thanks! You're on the list.");
                setEmail("");
              } catch {
                toast.error("Couldn't subscribe right now. Please try again.");
              }
            }}
          >
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Your email"
              className="w-full min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none focus:border-electric"
            />
            <button className="shrink-0 rounded-md bg-primary px-3 text-sm font-bold text-primary-foreground sm:px-4">
              Subscribe
            </button>
          </form>
          <div className="mt-6 flex gap-4 text-silver">
            <Instagram className="h-5 w-5" aria-hidden="true" />
            <Facebook className="h-5 w-5" aria-hidden="true" />
            <Youtube className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>
        <FooterCol
          title="Shop"
          links={[
            ["/shop", "Shop All"],
            ["/new-arrivals", "New Arrivals"],
            ["/sale", "Sale"],
            ["/mens", "Men's Collection"],
            ["/collections/t-shirts", "T-Shirts"],
            ["/collections/hoodies", "Hoodies"],
            ["/collections/oversized", "Oversized"],
            ["/collections/graphic", "Graphic"],
            ["/collections/fan-edition", "Fan Edition"],
          ]}
        />
        <FooterCol
          title="My Orders"
          links={[
            ["/account/orders", "My Orders"],
            ["/account", "My Account"],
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
  const items = [
    { to: "/", label: "Home", Icon: Home },
    { to: "/shop", label: "Shop", Icon: LayoutGrid },
    { to: "/collections/oversized", label: "Collections", Icon: Layers },
    { to: "/wishlist", label: "Wishlist", Icon: Heart },
    { to: "/account", label: "Account", Icon: User },
  ] as const;
  return (
    <nav className="glass-navigation navigation-motion fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border pb-[env(safe-area-inset-bottom)] lg:hidden font-sans">
      {items.map(({ to, label, Icon }) => (
        <Link
          key={to}
          to={to as "/"}
          activeOptions={{ exact: true }}
          className="flex min-w-0 flex-col items-center gap-1 px-0.5 py-2 text-[8px] font-bold uppercase tracking-tight text-muted-foreground data-[status=active]:text-foreground sm:text-[10px] sm:tracking-wider"
        >
          <Icon className="h-5 w-5 shrink-0" />
          <span className="max-w-full truncate">{label}</span>
        </Link>
      ))}
    </nav>
  );
}
