import { useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  formatMeasurementSummary,
  getProductMeasurement,
  getProductSizeStock,
  getProductSizes,
  type Product,
  type Size,
} from "@/lib/products";
import { cn } from "@/lib/utils";

export interface ProductSizeSelectorProps {
  product: Pick<
    Product,
    | "slug"
    | "name"
    | "category"
    | "fit"
    | "sizes"
    | "stock"
    | "colorStock"
    | "measurements"
    | "standardSizingMap"
  >;
  selectedSize: Size | null;
  selectedColor?: string | undefined;
  onSelectSize: (size: Size) => void;
  compact?: boolean | undefined;
}

const MEASUREMENT_COLUMNS = [
  { key: "chest", label: "Chest" },
  { key: "length", label: "Length" },
  { key: "shoulder", label: "Shoulder" },
  { key: "sleeve", label: "Sleeve" },
] as const;

export function ProductSizeSelector({
  product,
  selectedSize,
  selectedColor,
  onSelectSize,
  compact = false,
}: ProductSizeSelectorProps) {
  const [chartOpen, setChartOpen] = useState(false);
  const [compareStandard, setCompareStandard] = useState(false);

  const sizes = getProductSizes(product);
  const comparisonMap = product.standardSizingMap;
  const hasStandardComparison = Boolean(
    comparisonMap && sizes.some((sz) => Boolean(comparisonMap[sz])),
  );

  const selectedMeasurement = selectedSize ? getProductMeasurement(product, selectedSize) : null;
  const measurementSummary = formatMeasurementSummary(selectedMeasurement);

  const rowsWithMeasurements = sizes.map((sz) => ({
    size: sz,
    out: getProductSizeStock(product, sz, selectedColor) <= 0,
    standardLabel: comparisonMap?.[sz] || null,
    measurement: getProductMeasurement(product, sz),
  }));

  const visibleColumns = MEASUREMENT_COLUMNS.filter(({ key }) =>
    rowsWithMeasurements.some((r) => Boolean(r.measurement?.[key])),
  );
  const hasAnyMeasurements = visibleColumns.length > 0;

  const selectedStandardEquiv =
    selectedSize && compareStandard && comparisonMap?.[selectedSize]
      ? comparisonMap[selectedSize]
      : null;

  return (
    <div className={cn(compact ? "mt-4" : "mt-6")} data-testid="product-size-selector">
      {/* Header Row: Selected Size + Live Garment Measurement on Left, Size Chart Trigger on Right */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-1.5 font-ui text-sm sm:text-base font-bold tracking-tight text-foreground">
            <span>Size{selectedSize ? ":" : ""}</span>
            {selectedSize ? (
              <span className="font-extrabold text-foreground">
                {selectedSize}
                {selectedStandardEquiv ? ` (${selectedStandardEquiv})` : ""}
              </span>
            ) : (
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Select
              </span>
            )}
          </div>

          {!compact && (hasAnyMeasurements || measurementSummary) && (
            <p
              className="mt-1 text-xs font-medium tracking-wide text-silver"
              data-testid="garment-measurement-line"
            >
              {measurementSummary
                ? `GARMENT: ${measurementSummary}`
                : "Select a size to view exact garment measurements"}
            </p>
          )}
        </div>

        <Dialog open={chartOpen} onOpenChange={setChartOpen}>
          <DialogTrigger asChild>
            <button
              type="button"
              className="store-motion inline-flex shrink-0 items-center gap-0.5 rounded-md py-0.5 font-ui text-xs sm:text-sm font-bold tracking-wide text-electric hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
            >
              <span>Size Chart</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </DialogTrigger>

          <DialogContent className="w-[calc(100vw-2rem)] max-w-lg border-border bg-background p-5 sm:p-6">
            <DialogHeader className="pr-8 text-left">
              <DialogTitle className="font-heading text-xl sm:text-2xl font-bold uppercase tracking-tight text-foreground">
                Size Chart
              </DialogTitle>
              <DialogDescription className="text-xs text-silver">
                {product.name} · {product.fit} Fit · Garment measurements
              </DialogDescription>
            </DialogHeader>

            {hasAnyMeasurements ? (
              <div className="mt-2 overflow-x-auto rounded-xl border border-border/80 bg-card/60">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-border bg-navy-deep/60 text-[11px] font-bold uppercase tracking-wider text-silver">
                      <th className="px-3.5 py-2.5">Size</th>
                      {hasStandardComparison && <th className="px-3.5 py-2.5">Standard</th>}
                      {visibleColumns.map((col) => (
                        <th key={col.key} className="px-3.5 py-2.5">
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rowsWithMeasurements.map((row) => {
                      const activeRow = selectedSize === row.size;
                      return (
                        <tr
                          key={row.size}
                          className={cn(
                            "border-t border-border/60 transition-colors",
                            activeRow && "bg-electric/15 font-bold text-foreground",
                            row.out && "text-muted-foreground/60",
                          )}
                        >
                          <td className="px-3.5 py-2.5 font-bold">
                            {row.size}
                            {row.out && (
                              <span className="ml-1.5 text-[10px] font-normal uppercase text-muted-foreground">
                                (Out of stock)
                              </span>
                            )}
                          </td>
                          {hasStandardComparison && (
                            <td className="px-3.5 py-2.5">{row.standardLabel ?? "—"}</td>
                          )}
                          {visibleColumns.map((col) => (
                            <td
                              key={col.key}
                              className="px-3.5 py-2.5 font-mono text-xs sm:text-sm"
                            >
                              {row.measurement?.[col.key] ?? "—"}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-border bg-card/50 p-4 text-xs leading-relaxed text-silver">
                Detailed garment measurements are currently unavailable for this item&apos;s sizing
                configuration. Available sizes:{" "}
                <span className="font-bold text-foreground">{sizes.join(", ")}</span>.
              </div>
            )}

            <div className="mt-4 flex items-center justify-end">
              <DialogClose asChild>
                <button
                  type="button"
                  className="store-motion rounded-lg border border-border bg-card px-4 py-2 font-ui text-xs font-bold uppercase tracking-wider text-foreground hover:bg-secondary cursor-pointer"
                >
                  Close
                </button>
              </DialogClose>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Rounded Squircle Size Buttons */}
      <div
        role="group"
        aria-label="Available sizes"
        className={cn(
          "flex flex-wrap items-center",
          compact ? "mt-2.5 gap-2" : "mt-3.5 gap-2.5 sm:gap-3",
        )}
      >
        {sizes.map((s) => {
          const out = getProductSizeStock(product, s, selectedColor) <= 0;
          const isSelected = selectedSize === s && !out;
          const stdLabel = compareStandard && comparisonMap?.[s] ? comparisonMap[s] : null;

          return (
            <button
              type="button"
              key={s}
              disabled={out}
              aria-pressed={isSelected}
              aria-label={out ? `Size ${s} Out of stock` : stdLabel ? `${s} (${stdLabel})` : s}
              title={out ? `Size ${s} is out of stock` : `Select size ${s}`}
              onClick={() => onSelectSize(s)}
              className={cn(
                "store-motion relative flex shrink-0 flex-col items-center justify-center border font-ui transition-all select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric",
                compact
                  ? "h-[44px] w-[48px] rounded-[14px] px-1.5 text-xs font-bold"
                  : "h-[56px] w-[62px] sm:h-[60px] sm:w-[66px] rounded-[18px] sm:rounded-[20px] px-2 text-sm sm:text-[15px] font-bold",
                isSelected
                  ? "border-2 border-electric bg-paper text-paper-foreground ring-[3px] ring-electric/45 shadow-sm scale-[1.02] cursor-pointer"
                  : out
                    ? "cursor-not-allowed border-border/50 bg-background/30 text-muted-foreground/45 opacity-60 line-through"
                    : "cursor-pointer border-border bg-card/85 text-foreground hover:border-silver hover:bg-secondary/70 active:scale-[0.98]",
              )}
            >
              <span className="leading-none">{s}</span>
              {stdLabel && (
                <span
                  className={cn(
                    "mt-1 text-[10px] font-semibold leading-none",
                    isSelected ? "text-paper-foreground/75" : "text-muted-foreground",
                  )}
                >
                  {stdLabel}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Optional Brand-Neutral Comparison Checkbox (Only shown when product supplies genuine conversions) */}
      {hasStandardComparison && !compact && (
        <label className="mt-3.5 inline-flex cursor-pointer items-center gap-2.5 select-none text-xs sm:text-sm font-medium text-silver hover:text-foreground transition-colors">
          <span className="relative flex h-5 w-5 items-center justify-center">
            <input
              type="checkbox"
              checked={compareStandard}
              onChange={(e) => setCompareStandard(e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={cn(
                "store-motion flex h-5 w-5 items-center justify-center rounded-md border transition-colors",
                compareStandard
                  ? "border-electric bg-electric text-white"
                  : "border-border bg-card/70 text-transparent",
              )}
            >
              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
            </span>
          </span>
          <span>Compare with standard sizing</span>
        </label>
      )}
    </div>
  );
}
