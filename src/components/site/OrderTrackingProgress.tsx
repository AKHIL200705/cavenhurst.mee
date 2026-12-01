import { CheckCircle2, AlertTriangle, XCircle, MapPin } from "lucide-react";
import { CUSTOMER_TRACKING_MILESTONES, normalizeCustomerTrackingStage } from "@/lib/tracking";
import { cn } from "@/lib/utils";

export interface OrderTrackingProgressProps {
  orderStatus?: string | null | undefined;
  shipmentStatus?: string | null | undefined;
  exceptionLabel?: string | null | undefined;
  currentLocation?: string | null | undefined;
  compact?: boolean | undefined;
}

export function OrderTrackingProgress({
  orderStatus,
  shipmentStatus,
  exceptionLabel,
  currentLocation,
  compact = false,
}: OrderTrackingProgressProps) {
  const normalized = normalizeCustomerTrackingStage(orderStatus, shipmentStatus);

  if (normalized.isCancelled) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-200">
        <div className="flex items-center gap-2">
          <XCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>Order Cancelled</span>
        </div>
        {currentLocation && (
          <span className="font-mono text-[11px] text-red-200/80">{currentLocation}</span>
        )}
      </div>
    );
  }

  if (normalized.isRto) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-200">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>Status: {normalized.label}</span>
        </div>
        {currentLocation && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-100/80">
            <MapPin className="h-3 w-3" /> {currentLocation}
          </span>
        )}
      </div>
    );
  }

  const totalSteps = CUSTOMER_TRACKING_MILESTONES.length;
  const clampedStep = Math.max(0, Math.min(normalized.stepIndex, totalSteps - 1));
  const progressPercent = totalSteps > 1 ? Math.round((clampedStep / (totalSteps - 1)) * 100) : 0;

  return (
    <div className="space-y-3.5">
      {exceptionLabel && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            Delivery Update: {exceptionLabel}
          </span>
          {currentLocation && (
            <span className="font-mono text-[11px] text-amber-100/80">{currentLocation}</span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <span className="uppercase tracking-wider text-muted-foreground">Fulfillment Progress</span>
        <div className="flex items-center gap-3">
          {!exceptionLabel && currentLocation && (
            <span className="hidden sm:inline-flex items-center gap-1 text-silver">
              <MapPin className="h-3 w-3 text-electric" />
              {currentLocation}
            </span>
          )}
          <span className="font-bold text-electric">{normalized.label}</span>
        </div>
      </div>

      {/* Desktop Connected Progress Track */}
      <div className={cn("hidden sm:block", compact && "sm:hidden md:block")}>
        <div className="relative px-2 pt-2">
          <div
            aria-hidden="true"
            className="absolute left-4 right-4 top-[17px] h-0.5 rounded-full bg-border"
          >
            <div
              className="tracking-line-fill h-full rounded-full bg-electric"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <ol className="relative grid grid-cols-7 gap-1">
            {CUSTOMER_TRACKING_MILESTONES.map((step, idx) => {
              const completed =
                idx < clampedStep ||
                (normalized.stepIndex >= totalSteps - 1 && idx === clampedStep);
              const active = idx === clampedStep;
              return (
                <li key={step.key} className="flex flex-col items-center text-center">
                  <div
                    className={cn(
                      "relative z-10 flex h-5 w-5 items-center justify-center rounded-full border text-[10px] transition-colors",
                      active && !completed
                        ? "tracking-beacon border-electric bg-navy-mid text-electric"
                        : completed
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                          : "border-border bg-card text-muted-foreground/50",
                    )}
                  >
                    {completed ? (
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          active ? "bg-electric" : "bg-muted-foreground/40",
                        )}
                      />
                    )}
                  </div>
                  <span
                    className={cn(
                      "mt-2 text-[10px] leading-tight transition-colors",
                      active
                        ? "font-semibold text-foreground"
                        : completed
                          ? "text-emerald-300/90"
                          : "text-muted-foreground",
                    )}
                  >
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      {/* Mobile Vertical Connected Timeline */}
      <ol
        className={cn("space-y-2 border-l border-border/80 pl-4 sm:hidden", compact && "md:hidden")}
      >
        {CUSTOMER_TRACKING_MILESTONES.map((step, idx) => {
          const completed = idx <= clampedStep;
          const active = idx === clampedStep;
          return (
            <li
              key={step.key}
              className={cn(
                "relative flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors",
                active
                  ? "border-electric/60 bg-electric/12 font-semibold text-foreground"
                  : completed
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-border/50 bg-background/40 text-muted-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute -left-[20.5px] h-2.5 w-2.5 rounded-full border",
                  active
                    ? "tracking-beacon border-electric bg-electric"
                    : completed
                      ? "border-emerald-400 bg-emerald-400"
                      : "border-border bg-background",
                )}
              />
              <span>{step.label}</span>
              {completed && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
