import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, User } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { meta } from "@/components/site/InfoPage";
import { MyOrdersWorkspace } from "@/components/site/MyOrdersWorkspace";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import { useCustomerOrdersRealtime } from "@/hooks/useCustomerOrdersRealtime";
import { useAuth } from "@/lib/auth";
import type { CustomerOrderSummaryDTO } from "@/lib/customer-orders";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import { getCustomerOrdersServerFn } from "@/server/customers";

export const Route = createFileRoute("/account_/orders")({
  validateSearch: (search: Record<string, unknown>): { order?: string | undefined } => ({
    order: typeof search["order"] === "string" ? search["order"] : undefined,
  }),
  head: () =>
    meta("My Orders", "View your CAVENHUSRT orders, receipts, and real-time delivery milestones.", {
      path: "/account/orders",
      noIndex: true,
    }),
  component: AccountOrdersPage,
});

function AccountOrdersPage() {
  const { user, sessionToken, ready, signOut } = useAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [orders, setOrders] = useState<CustomerOrderSummaryDTO[] | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [realtimeTick, setRealtimeTick] = useState(0);

  const returnTarget = search.order
    ? `/account/orders?order=${encodeURIComponent(search.order)}`
    : "/account/orders";

  useEffect(() => {
    if (ready && !user) {
      let active = true;
      void Promise.resolve().then(() => {
        if (!active) return;
        setOrders(null);
        setOrdersError(null);
        void navigate({ to: "/login", search: { returnTo: returnTarget }, replace: true });
      });
      return () => {
        active = false;
      };
    }
    return undefined;
  }, [ready, user, navigate, returnTarget]);

  const loadOrders = useCallback(async () => {
    if (!user) {
      setOrders(null);
      setOrdersError(null);
      return;
    }
    try {
      setOrdersError(null);
      const list = await getCustomerOrdersServerFn({
        data: { authToken: sessionToken || undefined },
      });
      setOrders((list || []) as CustomerOrderSummaryDTO[]);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "";
      if (/authentication required|session/i.test(rawMsg)) {
        setOrders(null);
        setOrdersError(null);
        await signOut();
        void navigate({ to: "/login", search: { returnTo: returnTarget }, replace: true });
        return;
      }
      setOrdersError(toCustomerErrorMessage(err, "order"));
    }
  }, [user, sessionToken, signOut, navigate, returnTarget]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadOrders();
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [loadOrders]);

  const orderIds = useMemo(() => (orders ? orders.map((o) => o.id) : []), [orders]);

  useCustomerOrdersRealtime({
    userId: user?.id,
    orderIds,
    onUpdate: () => {
      void loadOrders();
      setRealtimeTick((t) => t + 1);
    },
    onSessionExpired: () => {
      setOrders(null);
      setOrdersError(null);
      void navigate({ to: "/login", search: { returnTo: returnTarget }, replace: true });
    },
  });

  if (!ready || !user) {
    return <RouteLoadingSkeleton variant="account" />;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-2">
          <Link
            to="/account"
            className="store-motion inline-flex items-center gap-1.5 font-ui text-xs font-medium text-silver hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Account
          </Link>
          <p className="font-ui text-xs font-semibold uppercase tracking-[0.28em] text-silver">
            Account / Orders
          </p>
          <h1 className="font-heading text-3xl sm:text-4xl font-bold uppercase tracking-tight">
            MY ORDERS
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Select any order to immediately view your itemized receipt, delivery address, and live
            delivery journey.
          </p>
        </div>

        <Link
          to="/account"
          className="store-motion inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 font-ui text-xs font-medium text-silver hover:border-silver/60 hover:text-foreground"
        >
          <User className="h-3.5 w-3.5" />
          Profile &amp; Addresses
        </Link>
      </div>

      <MyOrdersWorkspace
        orders={orders}
        sessionToken={sessionToken}
        error={ordersError}
        onRetry={() => void loadOrders()}
        initialOrderId={search.order}
        realtimeTick={realtimeTick}
        onOrderSynced={(detail) => {
          setOrders((prev) =>
            prev
              ? prev.map((existing) => (existing.id === detail.order.id ? detail.order : existing))
              : prev,
          );
        }}
        onOrderCancelled={(orderId) => {
          setOrders((prev) =>
            prev ? prev.map((o) => (o.id === orderId ? { ...o, status: "cancelled" } : o)) : prev,
          );
          void loadOrders();
        }}
      />
    </div>
  );
}
