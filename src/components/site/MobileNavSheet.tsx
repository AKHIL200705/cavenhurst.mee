import { Link } from "@tanstack/react-router";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Logo } from "./Logo";
import { COLLECTIONS } from "@/lib/products";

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
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="glass-panel navigation-motion w-[min(20rem,88vw)]">
        <SheetTitle className="mb-8">
          <Logo />
        </SheetTitle>
        <nav className="flex flex-col gap-1">
          {nav.map((n) =>
            "slug" in n ? (
              <Link
                key={n.slug}
                to="/collections/$slug"
                params={{ slug: n.slug }}
                onClick={() => onOpenChange(false)}
                className="rounded-md px-3 py-3 font-heading text-2xl font-bold uppercase tracking-wide hover:bg-secondary transition-colors"
              >
                {n.label}
              </Link>
            ) : (
              <Link
                key={n.to}
                to="/shop"
                onClick={() => onOpenChange(false)}
                className="rounded-md px-3 py-3 font-heading text-2xl font-bold uppercase tracking-wide hover:bg-secondary transition-colors"
              >
                {n.label}
              </Link>
            ),
          )}
          <div className="my-4 h-px bg-border" />
          {[
            ["/account/orders", "My Orders"],
            ["/about", "About"],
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
