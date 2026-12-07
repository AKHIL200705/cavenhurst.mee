import { Link } from "@tanstack/react-router";
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useStore } from "@/lib/store";
import { formatINR, FREE_SHIPPING_THRESHOLD, SHIPPING_FEE } from "@/lib/pricing";
import { getProduct, imageFor, resolveProductAsset } from "@/lib/products";

export default function CartDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { cart, count, subtotal, setQty, remove } = useStore();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="glass-panel flex w-[min(26rem,94vw)] flex-col border-l border-border p-0"
      >
        <SheetHeader className="border-b border-border px-5 py-4 text-left">
          <SheetTitle className="flex items-center justify-between pr-8 font-heading text-xl font-bold uppercase tracking-wide text-foreground">
            <span className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-silver" aria-hidden="true" />
              Shopping Bag
            </span>
            <span className="font-mono text-xs font-semibold text-silver">
              {count} {count === 1 ? "piece" : "pieces"}
            </span>
          </SheetTitle>
          <SheetDescription className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Free shipping above {formatINR(FREE_SHIPPING_THRESHOLD)} · {formatINR(SHIPPING_FEE)}{" "}
            below
          </SheetDescription>
        </SheetHeader>

        {cart.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-border bg-background/60 text-silver">
              <ShoppingBag className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="font-heading text-xl font-bold uppercase tracking-tight">
              Your Bag Is Empty
            </h3>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-muted-foreground">
              Explore tailored essentials and structured heavyweight silhouettes crafted in limited
              batches.
            </p>
            <Link
              to="/shop"
              onClick={() => onOpenChange(false)}
              className="store-motion mt-6 inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90"
            >
              Explore Collection
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {cart.map((item, idx) => {
                const product = getProduct(item.slug);
                const imgSrc =
                  resolveProductAsset(item.image) || (product ? imageFor(product, item.color) : "");

                return (
                  <div
                    key={`${item.slug}-${item.color}-${item.size}`}
                    style={{ "--stagger-index": idx } as React.CSSProperties}
                    className="stagger-reveal flex gap-3.5 rounded-xl border border-border/70 bg-card/70 p-3"
                  >
                    <Link
                      to="/product/$slug"
                      params={{ slug: item.slug }}
                      onClick={() => onOpenChange(false)}
                      className="h-20 w-16 shrink-0 overflow-hidden rounded-lg bg-paper"
                    >
                      {imgSrc && (
                        <img
                          src={imgSrc}
                          alt={item.name}
                          className="h-full w-full object-contain"
                          loading="lazy"
                        />
                      )}
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col justify-between">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            to="/product/$slug"
                            params={{ slug: item.slug }}
                            onClick={() => onOpenChange(false)}
                            className="block truncate font-heading text-sm font-bold uppercase tracking-wide text-foreground hover:text-silver"
                          >
                            {item.name}
                          </Link>
                          <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                            {item.color} · Size {item.size}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => remove(idx)}
                          aria-label={`Remove ${item.name}`}
                          className="store-motion rounded p-1 text-muted-foreground hover:text-foreground"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="mt-2 flex items-center justify-between">
                        <div className="inline-flex items-center rounded-md border border-border bg-background/70">
                          <button
                            type="button"
                            onClick={() => setQty(idx, item.qty - 1)}
                            aria-label={`Decrease quantity for ${item.name}`}
                            className="store-motion px-2 py-1 text-silver hover:text-foreground"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="min-w-[1.75rem] text-center font-mono text-xs font-semibold">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => setQty(idx, item.qty + 1)}
                            aria-label={`Increase quantity for ${item.name}`}
                            className="store-motion px-2 py-1 text-silver hover:text-foreground"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        <span className="font-mono text-xs font-bold text-foreground">
                          {formatINR((item.price ?? product?.price ?? 0) * item.qty)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-border bg-navy-deep/90 px-5 py-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Delivery</span>
                {subtotal >= FREE_SHIPPING_THRESHOLD ? (
                  <span className="font-semibold text-emerald-400">Free</span>
                ) : (
                  <span className="font-semibold text-foreground">{formatINR(SHIPPING_FEE)}</span>
                )}
              </div>
              {subtotal > 0 && subtotal < FREE_SHIPPING_THRESHOLD && (
                <p className="text-[11px] text-silver">
                  Add {formatINR(FREE_SHIPPING_THRESHOLD - subtotal)} more for free shipping.
                </p>
              )}
              <div className="flex items-center justify-between text-sm font-bold text-foreground">
                <span className="uppercase tracking-wider">Subtotal</span>
                <span className="font-mono text-base">{formatINR(subtotal)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Link
                  to="/cart"
                  onClick={() => onOpenChange(false)}
                  className="store-motion inline-flex items-center justify-center rounded-md border border-border bg-background/60 px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-foreground hover:bg-secondary"
                >
                  View Full Bag
                </Link>
                <Link
                  to="/checkout"
                  search={{ mode: "cart" }}
                  onClick={() => onOpenChange(false)}
                  className="store-motion inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90"
                >
                  Checkout
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
