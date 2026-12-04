import { useEffect, useRef } from "react";

/**
 * Subscribes to Supabase Realtime updates across orders, shipments, and
 * shipment_tracking_events scoped to the signed-in customer's userId and orderIds,
 * handles safe revisit/visibility refetching (throttled), and cleans up on unmount/logout.
 */
export function useCustomerOrdersRealtime(options: {
  userId?: string | null | undefined;
  orderIds: ReadonlyArray<string>;
  onUpdate: () => void;
  onSessionExpired?: (() => void) | undefined;
}) {
  const { userId, orderIds, onUpdate, onSessionExpired } = options;
  const onUpdateRef = useRef(onUpdate);
  const onSessionExpiredRef = useRef(onSessionExpired);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
    onSessionExpiredRef.current = onSessionExpired;
  }, [onUpdate, onSessionExpired]);

  const orderIdSetRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    orderIdSetRef.current = new Set(orderIds);
  }, [orderIds]);

  const lastRevisitSyncRef = useRef<number>(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    let cleanupRealtime: (() => void) | null = null;

    const triggerIfRelevant = (payload: {
      new?: Record<string, unknown> | null;
      old?: Record<string, unknown> | null;
    }) => {
      const row = (payload?.new || payload?.old || {}) as Record<string, unknown>;
      const rowOrderId = typeof row["order_id"] === "string" ? row["order_id"] : null;
      if (rowOrderId && orderIdSetRef.current.size > 0 && !orderIdSetRef.current.has(rowOrderId)) {
        return;
      }
      onUpdateRef.current();
    };

    const handleRevisitRefetch = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastRevisitSyncRef.current < 5000) return;
      lastRevisitSyncRef.current = now;
      onUpdateRef.current();
    };

    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleRevisitRefetch);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleRevisitRefetch);
    }

    void import("@/integrations/supabase/client")
      .then(({ supabase }) => {
        if (cancelled) return;
        const channel = supabase
          .channel(`customer-orders-live-${userId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "orders",
              filter: `user_id=eq.${userId}`,
            },
            () => {
              onUpdateRef.current();
            },
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "shipments",
            },
            triggerIfRelevant,
          )
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "shipment_tracking_events",
            },
            triggerIfRelevant,
          )
          .subscribe();

        const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
          if (event === "SIGNED_OUT") {
            onSessionExpiredRef.current?.();
          }
        });

        cleanupRealtime = () => {
          void supabase.removeChannel(channel);
          authSub.subscription.unsubscribe();
        };
      })
      .catch(() => {
        // Non-fatal if realtime client cannot initialize
      });

    return () => {
      cancelled = true;
      cleanupRealtime?.();
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleRevisitRefetch);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleRevisitRefetch);
      }
    };
  }, [userId]);
}
