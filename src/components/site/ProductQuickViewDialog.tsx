import { Link } from "@tanstack/react-router";
import { SIZES, type Product, type Size } from "@/lib/products";
import { formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export interface ProductQuickViewDialogProps {
  p: Product;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  primarySrc: string;
  color: string;
  onColorChange: (color: string) => void;
  quickSize: Size | null;
  onQuickSizeChange: (size: Size) => void;
  off: number;
  available: boolean;
  quickStock: number;
  onAddToBag: (chosenSize: Size | null, chosenColor: string) => boolean;
}

export default function ProductQuickViewDialog({
  p,
  open,
  onOpenChange,
  primarySrc,
  color,
  onColorChange,
  quickSize,
  onQuickSizeChange,
  off,
  available,
  quickStock,
  onAddToBag,
}: ProductQuickViewDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-xl bg-background p-4 sm:p-6">
        <DialogTitle className="font-heading text-xl font-bold uppercase tracking-tight text-foreground">
          {p.name}
        </DialogTitle>
        <div className="mt-2 grid gap-5 sm:grid-cols-2">
          <div className="aspect-[4/5] overflow-hidden rounded-xl bg-paper">
            <img
              src={primarySrc}
              alt={`${p.name} in ${color}`}
              width={800}
              height={1008}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex flex-col font-sans">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-xl font-black text-foreground">{formatINR(p.price)}</span>
              {off > 0 && (
                <span className="text-xs text-muted-foreground line-through">
                  {formatINR(p.mrp)}
                </span>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground line-clamp-3 leading-relaxed">
              {p.description}
            </p>

            {/* Color Picker */}
            <div className="mt-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Color: <strong className="text-foreground">{color}</strong>
              </span>
              <div className="mt-2 flex flex-wrap gap-2">
                {p.colors.map((c) => (
                  <button
                    type="button"
                    key={c.name}
                    aria-label={c.name}
                    onClick={() => onColorChange(c.name)}
                    className={cn(
                      "h-7 w-7 rounded-full border border-border",
                      color === c.name &&
                        "ring-2 ring-electric ring-offset-2 ring-offset-background",
                    )}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>

            {/* Size Picker */}
            <div className="mt-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Size
              </span>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {SIZES.map((s) => {
                  const out = (p.stock[s] ?? 0) <= 0;
                  return (
                    <button
                      type="button"
                      key={s}
                      disabled={out}
                      onClick={() => onQuickSizeChange(s)}
                      className={cn(
                        "rounded-md border border-border py-1.5 text-xs font-semibold transition",
                        quickSize === s && "bg-primary text-primary-foreground",
                        out && "cursor-not-allowed border-red-500/40 text-red-400/80 line-through",
                      )}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-auto space-y-2 pt-5">
              {!available || quickStock <= 0 ? (
                <Button
                  type="button"
                  disabled
                  className="w-full border border-red-500/80 bg-red-500/15 font-bold uppercase tracking-[0.14em] text-red-400 opacity-100"
                >
                  Out of Stock
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={() => {
                    if (onAddToBag(quickSize, color)) {
                      onOpenChange(false);
                    }
                  }}
                  className="w-full font-bold uppercase tracking-[0.14em]"
                >
                  Add to Bag — {quickSize}
                </Button>
              )}
              <Link
                to="/product/$slug"
                params={{ slug: p.slug }}
                onClick={() => onOpenChange(false)}
                className="block text-center text-xs font-semibold text-silver underline-offset-4 hover:underline"
              >
                View Full Product Details
              </Link>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
