import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Check, Heart, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { meta } from "@/components/site/InfoPage";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import {
  getProductPriceIntegrity,
  getProductSizeStock,
  getProductSizes,
  imageFor,
  inStock,
  resolveProductSrcSet,
  setLiveProducts,
  type Product,
  type Size,
} from "@/lib/products";
import { discountPercent, formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { getStoreCatalogServerFn } from "@/server/catalog";
import { useStore } from "@/lib/store";

export const Route = createFileRoute("/wishlist")({
  loader: async (): Promise<{ products: Product[]; error: boolean }> => {
    try {
      const catalog = await getStoreCatalogServerFn();
      if (catalog && catalog.length > 0) {
        setLiveProducts(catalog);
      }
      return { products: catalog || [], error: false };
    } catch {
      return { products: [], error: true };
    }
  },
  head: () =>
    meta("Wishlist", "Your saved CAVENHUSRT men's T-shirts.", {
      path: "/wishlist",
      noIndex: true,
    }),
  pendingComponent: () => <RouteLoadingSkeleton variant="wishlist" />,
  component: Wishlist,
});

export function WishlistProductCard({ p }: { p: Product }) {
  const { toggleWish, add } = useStore();
  const [selectedColor, setSelectedColor] = useState(p.colors[0]?.name || "Default");
  const sizes = getProductSizes(p);
  const [selectedSize, setSelectedSize] = useState<Size | null>(
    () =>
      sizes.find((s) => getProductSizeStock(p, s, selectedColor) > 0 && s === "M") ??
      sizes.find((s) => getProductSizeStock(p, s, selectedColor) > 0) ??
      null,
  );
  const [justAdded, setJustAdded] = useState(false);

  const imgSrc = imageFor(p, selectedColor);
  const priceIntegrity = getProductPriceIntegrity(p);
  const off = priceIntegrity.valid ? discountPercent(p.price, p.mrp) : 0;
  const productAvailable = inStock(p);
  const activeStock = selectedSize ? getProductSizeStock(p, selectedSize, selectedColor) : 0;
  const canAddToCart =
    productAvailable && priceIntegrity.valid && Boolean(selectedSize) && activeStock > 0;

  const handleColorSelect = (nextColor: string) => {
    setSelectedColor(nextColor);
    if (selectedSize && getProductSizeStock(p, selectedSize, nextColor) <= 0) {
      const fallback = sizes.find((s) => getProductSizeStock(p, s, nextColor) > 0) ?? null;
      setSelectedSize(fallback);
    } else if (!selectedSize) {
      const fallback = sizes.find((s) => getProductSizeStock(p, s, nextColor) > 0) ?? null;
      setSelectedSize(fallback);
    }
  };

  const handleAddToCart = () => {
    if (!priceIntegrity.valid) {
      toast.error("This piece is temporarily unavailable pending pricing verification");
      return;
    }
    if (!selectedSize || activeStock <= 0) {
      toast.error("Please select an available size");
      return;
    }
    const ok = add({
      slug: p.slug,
      name: p.name,
      price: p.price,
      mrp: p.mrp,
      image: imgSrc,
      size: selectedSize,
      color: selectedColor,
      qty: 1,
      maxStock: activeStock,
    });
    if (ok) {
      setJustAdded(true);
      toast.success(`${p.name} (${selectedColor}, ${selectedSize}) added to cart`);
      setTimeout(() => setJustAdded(false), 1200);
    } else {
      toast.error(`Maximum stock (${activeStock}) already in bag`);
    }
  };

  return (
    <article
      data-testid={`wishlist-card-${p.slug}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-border/35 bg-paper text-paper-foreground shadow-card"
    >
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-paper">
        <Link to="/product/$slug" params={{ slug: p.slug }} className="block h-full w-full">
          <img
            src={imgSrc}
            srcSet={resolveProductSrcSet(imgSrc)}
            sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
            alt={selectedColor ? `${p.name} in ${selectedColor}` : p.name}
            loading="lazy"
            decoding="async"
            width={800}
            height={1008}
            className="product-image h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
          />
        </Link>

        {!productAvailable && (
          <span className="absolute left-2.5 top-2.5 z-10 rounded border border-red-500/85 bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-sm">
            Out of Stock
          </span>
        )}
        {productAvailable && !priceIntegrity.valid && (
          <span className="absolute left-2.5 top-2.5 z-10 rounded border border-border bg-background/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-foreground shadow-sm">
            Price Review
          </span>
        )}

        <button
          type="button"
          onClick={() => {
            toggleWish(p.slug);
            toast("Removed from wishlist");
          }}
          aria-label={`Remove ${p.name} from wishlist`}
          title={`Remove ${p.name} from wishlist`}
          className="store-motion absolute right-2.5 top-2.5 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-border bg-paper/95 text-paper-foreground shadow-sm hover:bg-paper cursor-pointer active:scale-90"
        >
          <Heart
            className="h-4 w-4 fill-paper-foreground text-paper-foreground"
            aria-hidden="true"
          />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4 font-sans">
        <div>
          <Link
            to="/product/$slug"
            params={{ slug: p.slug }}
            className="text-sm font-bold uppercase tracking-tight text-paper-foreground hover:text-electric transition-colors line-clamp-1"
          >
            {p.name}
          </Link>

          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {priceIntegrity.valid ? (
              <>
                <span className="text-base sm:text-lg font-black tracking-tight text-paper-foreground">
                  {formatINR(p.price)}
                </span>
                {off > 0 && (
                  <>
                    <span className="text-xs font-medium text-paper-foreground/70 line-through">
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
                Pricing Under Review — Unavailable
              </span>
            )}
          </div>
        </div>

        {/* Available Colours */}
        {p.colors.length > 0 && (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-paper-foreground/75">
              Colour: <span className="font-bold text-paper-foreground">{selectedColor}</span>
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {p.colors.map((c) => (
                <button
                  type="button"
                  key={c.name}
                  aria-label={`${p.name} colour ${c.name}`}
                  aria-pressed={selectedColor === c.name}
                  title={c.name}
                  onClick={() => handleColorSelect(c.name)}
                  className={cn(
                    "h-5 w-5 rounded-full border border-paper-foreground/25 p-0 transition-transform hover:scale-110 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric focus-visible:ring-offset-1",
                    selectedColor === c.name && "ring-2 ring-electric ring-offset-1 scale-105",
                  )}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </div>
        )}

        {/* Available Sizes */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-paper-foreground/75">
            Size:{" "}
            <span className="font-bold text-paper-foreground">{selectedSize ?? "Select"}</span>
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {sizes.map((s) => {
              const out = getProductSizeStock(p, s, selectedColor) <= 0;
              const active = selectedSize === s && !out;
              return (
                <button
                  type="button"
                  key={s}
                  disabled={out}
                  aria-pressed={active}
                  aria-label={out ? `${p.name} size ${s} out of stock` : `${p.name} size ${s}`}
                  onClick={() => setSelectedSize(s)}
                  className={cn(
                    "store-motion min-w-[2.25rem] rounded-lg border px-2 py-1 text-xs font-bold transition-colors",
                    active
                      ? "border-paper-foreground bg-paper-foreground text-paper cursor-pointer"
                      : out
                        ? "cursor-not-allowed border-paper-foreground/20 text-paper-foreground/35 line-through"
                        : "cursor-pointer border-paper-foreground/25 bg-transparent text-paper-foreground hover:border-paper-foreground",
                  )}
                >
                  {s}
                </button>
              );
            })}
          </div>
        </div>

        {/* Cart & Remove Actions */}
        <div className="mt-auto flex items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!canAddToCart}
            onClick={handleAddToCart}
            className="store-motion inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-paper-foreground px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-paper transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            {justAdded ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Added</span>
              </>
            ) : !priceIntegrity.valid ? (
              <span>Unavailable</span>
            ) : !productAvailable || activeStock <= 0 ? (
              <span>Out of Stock</span>
            ) : (
              <>
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add to Cart</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              toggleWish(p.slug);
              toast("Removed from wishlist");
            }}
            aria-label={`Remove ${p.name}`}
            title={`Remove ${p.name}`}
            className="store-motion inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg border border-paper-foreground/25 text-paper-foreground/75 hover:border-paper-foreground hover:text-paper-foreground cursor-pointer"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}

function Wishlist() {
  const router = useRouter();
  const { products, error } = Route.useLoaderData();
  const { wishlist } = useStore();
  const items = wishlist
    .map((slug) => products.find((p) => p.slug === slug))
    .filter((p): p is Product => Boolean(p));

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:py-12 font-sans">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-heading text-4xl sm:text-6xl font-bold uppercase tracking-tight text-foreground leading-none">
          Wishlist
        </h1>
        {items.length > 0 && (
          <span className="font-ui text-xs font-bold uppercase tracking-[0.18em] text-silver">
            {items.length} {items.length === 1 ? "piece" : "pieces"}
          </span>
        )}
      </div>

      {error ? (
        <ErrorState
          title="Unable to load wishlist"
          description="We could not retrieve saved catalog items right now. Please try again."
          onRetry={() => void router.invalidate()}
          className="mt-8"
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="Your wishlist is empty"
          description="Save signature silhouettes and essentials to revisit anytime."
          className="mt-8"
          action={
            <Link
              to="/shop"
              className="inline-block rounded-md bg-primary px-6 py-3 text-xs font-bold uppercase tracking-[0.16em] text-primary-foreground transition-opacity hover:opacity-90"
            >
              Start Exploring
            </Link>
          }
        />
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((p) => (
            <WishlistProductCard key={p.slug} p={p} />
          ))}
        </div>
      )}
    </div>
  );
}
