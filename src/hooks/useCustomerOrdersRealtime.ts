import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Subscribes to Supabase Realtime updates across orders, shipments, and
 * shipment_tracking_events scoped to the signed-in customer's userId and orderIds,
 * safely deduplicating callbacks so open order timelines stay live automatically.
 */
export function useCustomerOrdersRealtime(options: {
  userId?: string | null | undefined;
  orderIds: ReadonlyArray<string>;
  onUpdate: () => void;
}) {
  const { userId, orderIds, onUpdate } = options;
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  const orderIdSetRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    orderIdSetRef.current = new Set(orderIds);
  }, [orderIds]);

  useEffect(() => {
    if (!userId) return;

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

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId]);
}
