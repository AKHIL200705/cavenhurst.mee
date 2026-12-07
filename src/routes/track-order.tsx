import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2, Lock, PackageSearch } from "lucide-react";
import { useEffect } from "react";
import { InfoPage, meta } from "@/components/site/InfoPage";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/track-order")({
  validateSearch: (search: Record<string, unknown>): { order?: string | undefined } => ({
    order: typeof search["order"] === "string" ? search["order"] : undefined,
  }),
  head: () =>
    meta(
      "Track Order",
      "Order tracking requires signing in to your CAVENHUSRT account. View live shipment milestones in My Orders.",
      {
        path: "/track-order",
        noIndex: true,
      },
    ),
  component: TrackOrderPage,
});

function TrackOrderPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { user, ready } = useAuth();

  useEffect(() => {
    if (!ready || !user) return;
    void navigate({
      to: "/account/orders",
      ...(search.order ? { search: { order: search.order } } : {}),
      replace: true,
    });
  }, [navigate, ready, search.order, user]);

  if (!ready || user) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-24 text-center">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin motion-reduce:animate-none text-electric" />
        <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
          {user ? "Opening My Orders..." : "Checking your session..."}
        </p>
      </div>
    );
  }

  const returnTo = search.order
    ? `/account/orders?order=${encodeURIComponent(search.order)}`
    : "/account/orders";

  return (
    <InfoPage eyebrow="ORDERS" title="Track your order">
      <div
        data-testid="track-order-guest-panel"
        className="grid gap-4 rounded-xl border border-border bg-card/70 p-6"
      >
        <div className="flex items-start gap-3">
          <Lock className="mt-1 h-5 w-5 shrink-0 text-electric" aria-hidden="true" />
          <div>
            <h2 className="font-heading text-lg font-bold uppercase tracking-wide text-foreground">
              Sign In Required (No Guest Order Lookup)
            </h2>
            <p className="mt-1.5 text-sm text-silver leading-relaxed">
              For your privacy, guest lookup by Order ID is not supported. Order tracking links and
              live courier updates are available inside your signed-in CAVENHUSRT account under{" "}
              <strong className="text-foreground">My Orders</strong>.
            </p>
          </div>
        </div>

        {search.order && (
          <p className="rounded-lg border border-border/80 bg-background/50 px-3.5 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-electric">
            Order Reference: #{search.order} — Sign in below to open this order directly.
          </p>
        )}

        <ul className="space-y-1.5 text-xs text-muted-foreground">
          <li>• Sign in using the email address or account used when placing your order.</li>
          <li>• View real-time Shiprocket shipment status, AWB tracking, and invoice access.</li>
          <li>
            • Request eligible 7-day returns or size exchanges directly from the order details view.
          </li>
        </ul>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link
            to="/login"
            search={{ returnTo }}
            data-testid="track-order-signin-link"
            className="inline-flex items-center gap-2 rounded-md bg-primary px-6 py-3 text-xs font-bold uppercase tracking-[0.14em] text-primary-foreground hover:opacity-90 transition-opacity"
          >
            <PackageSearch className="h-4 w-4" aria-hidden="true" />
            Sign In to View My Orders
          </Link>
          <Link
            to="/contact"
            search={search.order ? { order: search.order } : {}}
            className="inline-flex items-center rounded-md border border-border px-4 py-3 text-xs font-semibold text-foreground hover:border-silver/60 transition-colors"
          >
            Need Help Signing In?
          </Link>
        </div>
      </div>
    </InfoPage>
  );
}
