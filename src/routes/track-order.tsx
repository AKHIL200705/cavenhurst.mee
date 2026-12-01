import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import { meta } from "@/components/site/InfoPage";

export const Route = createFileRoute("/track-order")({
  validateSearch: (search: Record<string, unknown>): { order?: string | undefined } => ({
    order: typeof search["order"] === "string" ? search["order"] : undefined,
  }),
  head: () =>
    meta("My Orders", "View your orders and live shipment tracking inside My Orders.", {
      path: "/track-order",
      noIndex: true,
    }),
  component: TrackOrderRedirect,
});

function TrackOrderRedirect() {
  const search = Route.useSearch();
  const navigate = useNavigate();

  useEffect(() => {
    void navigate({
      to: "/account/orders",
      ...(search.order ? { search: { order: search.order } } : {}),
      replace: true,
    });
  }, [navigate, search.order]);

  return (
    <div className="mx-auto max-w-4xl px-6 py-24 text-center">
      <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin motion-reduce:animate-none text-electric" />
      <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
        Redirecting to My Orders...
      </p>
    </div>
  );
}
