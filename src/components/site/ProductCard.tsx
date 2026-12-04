import { Link } from "@tanstack/react-router";
import { Check, Eye, Heart, ShoppingBag, Star } from "lucide-react";
import { Suspense, lazy, memo, useState, type ComponentType } from "react";
import { useStore } from "@/lib/store";
import {
  getProductPriceIntegrity,
  getProductSizeStock,
  getProductSizes,
  imageFor,
  resolveProductAsset,
  resolveProductSrcSet,
  type Product,
  type Size,
} from "@/lib/products";
import { discountPercent, formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { ProductQuickViewDialogProps } from "./ProductQuickViewDialog";

let CachedQuickView: ComponentType<ProductQuickViewDialogProps> | null = null;
let quickViewPreloadPromise: Promise<void> | null = null;

function preloadQuickView(): Promise<void> {
  if (CachedQuickView) return Promise.resolve();
  if (!quickViewPreloadPromise) {
    quickViewPreloadPromise = import("./ProductQuickViewDialog").then((m) => {
      CachedQuickView = m.default;
    });
  }
  return quickViewPreloadPromise;
}

const ProductQuickViewDialog = lazy(() => import("./ProductQuickViewDialog"));

function notifyToast(type: "default" | "success" | "error", msg: string) {
  void import("sonner").then(({ toast }) => {
    if (type === "success") toast.success(msg);
    else if (type === "error") toast.error(msg);
    else toast(msg);
  });
}

export const ProductCard = memo(function ProductCard({
  p,
  layout = "grid",
  priority = false,
  highPriority = false,
}: {
  p: Product;
  layout?: "grid" | "list";
  priority?: boolean;
  highPriority?: boolean;
}) {
  const { wishlist, toggleWish, add } = useStore();
  const [color, setColor] = useState(p.colors[0]?.name ?? "");
  const [heartPopping, setHeartPopping] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const [mountQuickView, setMountQuickView] = useState(false);
  const productSizes = getProductSizes(p);
  const [quickSize, setQuickSize] = useState<Size | null>(
    () =>
      productSizes.find((s) => getProductSizeStock(p, s, color) > 0 && s === "M") ??
      productSizes.find((s) => getProductSizeStock(p, s, color) > 0) ??
      null,
  );

  const wished = wishlist.includes(p.slug);
  const priceIntegrity = getProductPriceIntegrity(p);
  const off = priceIntegrity.valid ? discountPercent(p.price, p.mrp) : 0;
  const colorAvailable = productSizes.some((s) => getProductSizeStock(p, s, color) > 0);
  const available = colorAvailable && priceIntegrity.valid;

  const primarySrc = imageFor(p, color);
  const secondaryCandidate = p.images.length > 1 ? resolveProductAsset(p.images[1]) : undefined;
  const hoverSrc =
    secondaryCandidate && secondaryCandidate !== primarySrc ? secondaryCandidate : null;

  const handleWishlistClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setHeartPopping(true);
    const added = toggleWish(p.slug);
    notifyToast("default", added ? "Saved to wishlist" : "Removed from wishlist");
    setTimeout(() => setHeartPopping(false), 380);
  };

  const handleAddToBag = (chosenSize: Size | null, chosenColor: string) => {
    if (!priceIntegrity.valid) {
      notifyToast("error", "This piece is temporarily unavailable pending pricing verification");
      return false;
    }
    const avail = chosenSize ? getProductSizeStock(p, chosenSize, chosenColor) : 0;
    if (!chosenSize || avail <= 0) {
      notifyToast("error", "Out of stock");
      return false;
    }

    if (
      add({
        slug: p.slug,
        name: p.name,
        price: p.price,
        mrp: p.mrp,
        image: imageFor(p, chosenColor),
        size: chosenSize,
        color: chosenColor,
        qty: 1,
        maxStock: avail,
      })
    ) {
      setJustAdded(true);
      notifyToast("success", `${p.name} (${chosenSize}) added to bag`);
      setTimeout(() => setJustAdded(false), 750);
      return true;
    }

    notifyToast("error", "No more stock in that size");
    return false;
  };

  const quickAdd = () => {
    const fallbackSize =
      productSizes.find((s) => getProductSizeStock(p, s, color) > 0 && s === "M") ??
      productSizes.find((s) => getProductSizeStock(p, s, color) > 0) ??
      null;
    handleAddToBag(fallbackSize, color);
  };

  const quickStock = quickSize ? getProductSizeStock(p, quickSize, color) : 0;

  return (
    <>
      <div
        className={cn(
          "product-card-surface group relative overflow-hidden rounded-xl border border-border/35 bg-paper text-paper-foreground shadow-card",
          layout === "list" && "flex",
        )}
      >
        {/* Product Visual */}
        <Link
          to="/product/$slug"
          params={{ slug: p.slug }}
          className={cn(
            "relative block overflow-hidden bg-paper",
            layout === "list" ? "w-40 shrink-0 sm:w-56" : "aspect-[4/5]",
          )}
        >
          <img
            src={primarySrc}
            srcSet={resolveProductSrcSet(primarySrc)}
            sizes={
              layout === "list"
                ? "(min-width: 640px) 224px, 160px"
                : "(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, 50vw"
            }
            key={primarySrc}
            alt={color ? `${p.name} in ${color}` : p.name}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={highPriority ? "high" : undefined}
            decoding="async"
            width={800}
            height={1008}
            className="product-image h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
          />

          {hoverSrc && (
            <img
              src={hoverSrc}
              srcSet={resolveProductSrcSet(hoverSrc)}
              sizes={
                layout === "list"
                  ? "(min-width: 640px) 224px, 160px"
                  : "(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, 50vw"
              }
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              width={800}
              height={1008}
              className="pointer-events-none absolute inset-0 hidden h-full w-full object-cover opacity-0 transition-opacity duration-500 ease-out group-hover:opacity-100 motion-reduce:hidden sm:block"
            />
          )}

          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
        </Link>

        {/* Top-Right Quick Controls: Wishlist + Quick View */}
        <div className="absolute right-2.5 top-2.5 z-20 flex flex-col gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={wished ? "Remove from wishlist" : "Add to wishlist"}
            aria-pressed={wished}
            title={wished ? "Remove from wishlist" : "Add to wishlist"}
            onClick={handleWishlistClick}
            className={cn(
              "h-8 w-8 rounded-full border border-border bg-paper/95 text-paper-foreground shadow-sm hover:bg-paper transition-transform active:scale-90 sm:h-9 sm:w-9",
              heartPopping && "animate-heart-pop",
            )}
          >
            <Heart
              className={cn(
                "h-4 w-4 transition-colors sm:h-4.5 sm:w-4.5",
                wished && "fill-paper-foreground text-paper-foreground",
              )}
            />
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Quick view ${p.name}`}
            title={`Quick view ${p.name}`}
            onClick={(e) => {
              e.stopPropagation();
              setMountQuickView(true);
              setQuickViewOpen(true);
            }}
            onMouseEnter={() => {
              void preloadQuickView();
            }}
            onFocus={() => {
              void preloadQuickView();
            }}
            className="h-8 w-8 rounded-full border border-border bg-paper/95 text-paper-foreground opacity-90 shadow-sm hover:bg-paper sm:h-9 sm:w-9 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
          >
            <Eye className="h-4 w-4" />
          </Button>
        </div>

        {/* Out of Stock Badge (strict red-only indicator) */}
        {!colorAvailable && (
          <span className="absolute left-2.5 top-2.5 z-20 rounded border border-red-500/85 bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-sm">
            Out of Stock
          </span>
        )}
        {colorAvailable && !priceIntegrity.valid && (
          <span className="absolute left-2.5 top-2.5 z-20 rounded border border-border bg-background/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-foreground shadow-sm">
            Price Review
          </span>
        )}

        {/* Product Meta */}
        <div className="relative z-10 flex flex-1 flex-col gap-1.5 p-3.5 sm:p-4 font-sans">
          <Link
            to="/product/$slug"
            params={{ slug: p.slug }}
            className="text-xs sm:text-sm font-bold uppercase tracking-tight text-paper-foreground hover:text-electric transition-colors line-clamp-1"
          >
            {p.name}
          </Link>

          {p.ratingSummary && p.ratingSummary.reviewCount > 0 && (
            <div className="flex items-center gap-1 text-[11px] font-semibold text-paper-foreground/80">
              <Star className="h-3 w-3 fill-amber-400 text-amber-500" aria-hidden="true" />
              <span>{p.ratingSummary.averageRating.toFixed(1)}</span>
              <span className="text-paper-foreground/60">({p.ratingSummary.reviewCount})</span>
            </div>
          )}

          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            {priceIntegrity.valid ? (
              <>
                <span className="text-base sm:text-lg font-black tracking-tight text-paper-foreground">
                  {formatINR(p.price)}
                </span>
                {off > 0 && (
                  <>
                    <span className="text-xs font-medium text-paper-foreground/75 line-through">
                      {formatINR(p.mrp)}
                    </span>
                    <span className="rounded border border-paper-foreground/15 bg-paper-foreground/10 px-1.5 py-0.5 font-heading text-[10px] font-bold uppercase tracking-wider text-paper-foreground">
                      {off}% OFF
                    </span>
                  </>
                )}
              </>
            ) : (
              <span className="text-xs font-bold uppercase tracking-wider text-paper-foreground/75">
                Unavailable — Price Review
              </span>
            )}
          </div>

          <div className="mt-1 flex items-center justify-between">
            {/* Color Swatches */}
            <div className="flex flex-wrap gap-1.5">
              {p.colors.map((c) => (
                <button
                  type="button"
                  key={c.name}
                  aria-label={c.name}
                  aria-pressed={color === c.name}
                  title={c.name}
                  onClick={() => {
                    setColor(c.name);
                    if (quickSize && getProductSizeStock(p, quickSize, c.name) <= 0) {
                      const nextAvail =
                        productSizes.find((s) => getProductSizeStock(p, s, c.name) > 0) ?? null;
                      setQuickSize(nextAvail);
                    }
                  }}
                  className={cn(
                    "h-5 w-5 rounded-full border border-paper-foreground/20 p-0 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric focus-visible:ring-offset-1",
                    color === c.name && "ring-2 ring-electric ring-offset-1 scale-105",
                  )}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            {/* Quick Add with Instant Visual Confirmation */}
            <Button
              type="button"
              size="icon"
              aria-label={
                !colorAvailable
                  ? "Out of stock"
                  : !priceIntegrity.valid
                    ? "Temporarily unavailable"
                    : "Quick add to bag"
              }
              title={
                !colorAvailable
                  ? "Out of stock"
                  : !priceIntegrity.valid
                    ? "Temporarily unavailable"
                    : "Quick add to bag"
              }
              disabled={!available}
              onClick={quickAdd}
              className={cn(
                "rounded-lg transition-[background-color,color,transform,opacity] active:scale-95",
                !colorAvailable
                  ? "border border-red-500/85 bg-red-500/15 text-red-600 opacity-90"
                  : !priceIntegrity.valid
                    ? "border border-border bg-secondary text-muted-foreground opacity-60"
                    : justAdded
                      ? "bg-electric text-white"
                      : "bg-paper-foreground text-paper hover:bg-paper-foreground/90",
              )}
            >
              {justAdded ? <Check className="h-4 w-4" /> : <ShoppingBag className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      </div>

      {/* Quick View Modal (lazy-loaded after paint, cached for synchronous open) */}
      {mountQuickView &&
        (CachedQuickView ? (
          <CachedQuickView
            p={p}
            open={quickViewOpen}
            onOpenChange={setQuickViewOpen}
            primarySrc={primarySrc}
            color={color}
            onColorChange={(nextColor) => {
              setColor(nextColor);
              if (quickSize && getProductSizeStock(p, quickSize, nextColor) <= 0) {
                const nextAvail =
                  productSizes.find((s) => getProductSizeStock(p, s, nextColor) > 0) ?? null;
                setQuickSize(nextAvail);
              }
            }}
            quickSize={quickSize}
            onQuickSizeChange={setQuickSize}
            off={off}
            available={available}
            quickStock={quickStock}
            onAddToBag={handleAddToBag}
          />
        ) : (
          <Suspense fallback={null}>
            <ProductQuickViewDialog
              p={p}
              open={quickViewOpen}
              onOpenChange={setQuickViewOpen}
              primarySrc={primarySrc}
              color={color}
              onColorChange={(nextColor) => {
                setColor(nextColor);
                if (quickSize && getProductSizeStock(p, quickSize, nextColor) <= 0) {
                  const nextAvail =
                    productSizes.find((s) => getProductSizeStock(p, s, nextColor) > 0) ?? null;
                  setQuickSize(nextAvail);
                }
              }}
              quickSize={quickSize}
              onQuickSizeChange={setQuickSize}
              off={off}
              available={available}
              quickStock={quickStock}
              onAddToBag={handleAddToBag}
            />
          </Suspense>
        ))}
    </>
  );
});
