import { CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { CUSTOMER_TRACKING_MILESTONES, normalizeCustomerTrackingStage } from "@/lib/tracking";
import { cn } from "@/lib/utils";

export interface OrderTrackingProgressProps {
  orderStatus?: string | null | undefined;
  shipmentStatus?: string | null | undefined;
  compact?: boolean | undefined;
}

export function OrderTrackingProgress({
  orderStatus,
  shipmentStatus,
  compact = false,
}: OrderTrackingProgressProps) {
  const normalized = normalizeCustomerTrackingStage(orderStatus, shipmentStatus);

  if (normalized.isCancelled) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300">
        <XCircle className="h-4 w-4 shrink-0" />
        <span>Status: Cancelled</span>
      </div>
    );
  }

  if (normalized.isRto) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>Status: RTO / Return to origin</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-mono">
        <span className="uppercase tracking-wider text-muted-foreground">Fulfillment Progress</span>
        <span className="font-bold text-electric">{normalized.label}</span>
      </div>
      <div
        className={cn(
          "grid gap-1.5",
          compact ? "grid-cols-2 sm:grid-cols-4 lg:grid-cols-7" : "grid-cols-2 sm:grid-cols-7",
        )}
      >
        {CUSTOMER_TRACKING_MILESTONES.map((step, idx) => {
          const completed = idx <= normalized.stepIndex;
          const active = idx === normalized.stepIndex;
          return (
            <div
              key={step.key}
              className={cn(
                "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] transition",
                active
                  ? "border-electric/60 bg-electric/15 font-semibold text-foreground"
                  : completed
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-border/60 bg-background/40 text-muted-foreground",
              )}
            >
              <CheckCircle2
                className={cn(
                  "h-3 w-3 shrink-0",
                  completed ? "text-emerald-400" : "text-muted-foreground/40",
                )}
              />
              <span className="truncate">{step.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
