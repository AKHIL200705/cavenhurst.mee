import { createFileRoute, Link } from "@tanstack/react-router";
import { Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { meta } from "@/components/site/InfoPage";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingButton } from "@/components/ui/loading-button";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import {
  getProduct,
  getProductPriceIntegrity,
  getProductSizes,
  imageFor,
  isAllowedSizeForProduct,
  resolveProductAsset,
  setLiveProducts,
  type Size,
} from "@/lib/products";
import {
  calculateOrderPricingPaise,
  formatINR,
  FREE_SHIPPING_THRESHOLD,
  SHIPPING_FEE,
} from "@/lib/pricing";
import { Summary } from "@/components/site/Summary";
import { useStore } from "@/lib/store";
import { getStoreCatalogServerFn } from "@/server/catalog";
import { validateCouponServerFn } from "@/server/orders";

export const Route = createFileRoute("/cart")({
  loader: async () => {
    try {
      const catalog = await getStoreCatalogServerFn();
      if (catalog && catalog.length > 0) {
        setLiveProducts(catalog);
      }
      return { catalog: catalog || [] };
    } catch {
      return { catalog: [] };
    }
  },
  head: () =>
    meta("Shopping Bag", "Review your CAVENHUSRT shopping bag.", {
      path: "/cart",
      noIndex: true,
    }),
  component: Cart,
});

function Cart() {
  const { catalog } = Route.useLoaderData();
  if (catalog && catalog.length > 0) {
    setLiveProducts(catalog);
  }
  const { cart, setQty, updateVariant, remove, subtotal, coupon, couponRule, setCoupon } =
    useStore();
  const [code, setCode] = useState("");
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  if (cart.length === 0)
    return (
      <div className="mx-auto max-w-4xl px-4 py-16">
        <h1 className="sr-only">Shopping Bag</h1>
        <EmptyState
          icon={ShoppingBag}
          title="Your bag is empty"
          description="Explore CAVENHUSRT men's T-shirts and add pieces to your shopping bag."
          action={
            <Link
              to="/shop"
              className="inline-block rounded-md bg-primary px-8 py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-primary-foreground shadow-lg hover:opacity-90 transition-opacity"
            >
              Continue shopping
            </Link>
          }
        />
      </div>
    );

  const cartPricing = calculateOrderPricingPaise({
    subtotalRupees: subtotal,
    couponCode: coupon,
    couponRule,
  });
  const complimentaryShippingNotice =
    cartPricing.shipping === 0
      ? `Your order qualifies for free shipping across India (${formatINR(FREE_SHIPPING_THRESHOLD)}+).`
      : `Standard India shipping is ${formatINR(SHIPPING_FEE)} below ${formatINR(FREE_SHIPPING_THRESHOLD)}. Add ${formatINR(
          Math.max(1, FREE_SHIPPING_THRESHOLD - (cartPricing.subtotal - cartPricing.discount)),
        )} more to unlock free shipping.`;
  const hasBlockingCartItem = cart.some((c) => {
    const p = getProduct(c.slug);
    const itemName = p?.name || c.name;
    if (!itemName) return false;
    const itemPrice = p?.price ?? c.price ?? 0;
    const colorStockMap = p?.colorStock?.[c.color];
    const stockMap: Record<string, number | undefined> =
      colorStockMap || c.sizeStock || p?.stock || {};
    const maxStock =
      colorStockMap && c.size in colorStockMap
        ? (colorStockMap[c.size] ?? 0)
        : c.size in stockMap
          ? (stockMap[c.size] ?? 0)
          : (c.maxStock ?? 10);
    const priceCheck = getProductPriceIntegrity({
      price: itemPrice,
      mrp: p?.mrp,
    });
    return maxStock <= 0 || !isAllowedSizeForProduct(c.size, p) || !priceCheck.valid;
  });
  return (
    <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 lg:grid-cols-[1fr_380px] font-sans">
      <div>
        <h1 className="font-heading text-4xl sm:text-6xl font-bold uppercase tracking-tight leading-none text-foreground">
          Shopping Bag
        </h1>
        <p className="mt-3 text-xs sm:text-sm text-silver font-medium">
          {complimentaryShippingNotice}
        </p>
        <ul className="mt-8 divide-y divide-border">
          {cart.map((c, i) => {
            const p = getProduct(c.slug);
            const itemName = p?.name || c.name;
            if (!itemName) return null;
            const itemPrice = p?.price ?? c.price ?? 0;
            const itemImage = resolveProductAsset(c.image) || (p ? imageFor(p, c.color) : "");
            const colorStockMap = p?.colorStock?.[c.color];
            const stockMap: Record<string, number | undefined> =
              colorStockMap || c.sizeStock || p?.stock || {};
            const maxStock =
              colorStockMap && c.size in colorStockMap
                ? (colorStockMap[c.size] ?? 0)
                : c.size in stockMap
                  ? (stockMap[c.size] ?? 0)
                  : (c.maxStock ?? 10);
            const priceCheck = getProductPriceIntegrity({
              price: itemPrice,
              mrp: p?.mrp,
            });
            const isOutOfStock = maxStock <= 0;
            const isLegacyDiscontinuedSize = !isAllowedSizeForProduct(c.size, p);
            const productSizes = getProductSizes(p);
            const availableSizes = productSizes.filter((s) => (stockMap[s] ?? 0) > 0);
            const availableColors =
              c.availableColors && c.availableColors.length > 0
                ? c.availableColors
                : p?.colors.map((col) => col.name) || [c.color];

            return (
              <li
                key={`${c.slug}-${c.size}-${c.color}`}
                className="flex gap-4 py-5 animate-in fade-in"
              >
                {itemImage ? (
                  <img
                    src={itemImage}
                    alt={itemName}
                    width={96}
                    height={128}
                    loading="lazy"
                    decoding="async"
                    className="h-32 w-24 rounded-lg bg-paper object-cover"
                  />
                ) : (
                  <div className="h-32 w-24 rounded-lg bg-muted flex items-center justify-center text-xs text-muted-foreground">
                    CAVENHUSRT
                  </div>
                )}
                <div className="flex flex-1 flex-col">
                  <Link to="/product/$slug" params={{ slug: c.slug }} className="font-bold">
                    {itemName}
                  </Link>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {availableColors.length > 1 ? (
                      <select
                        aria-label={`Color for ${itemName}`}
                        value={c.color}
                        onChange={(e) => {
                          if (!updateVariant(i, c.size, e.target.value)) {
                            const nextSize = productSizes.find((s) => {
                              const byColor =
                                p?.colorStock?.[e.target.value]?.[s] ?? p?.stock?.[s] ?? 0;
                              return byColor > 0;
                            });
                            if (!nextSize || !updateVariant(i, nextSize, e.target.value)) {
                              toast.error("Selected colour is currently unavailable");
                            }
                          }
                        }}
                        className="rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
                      >
                        {availableColors.map((colName) => (
                          <option key={colName} value={colName}>
                            {colName}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span>{c.color}</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <select
                      aria-label={`Size for ${itemName}`}
                      value={c.size}
                      onChange={(e) => {
                        const nextSize = e.target.value as Size;
                        if (!updateVariant(i, nextSize, c.color)) {
                          toast.error(`Size ${nextSize} is out of stock`);
                        }
                      }}
                      className="rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
                    >
                      {isLegacyDiscontinuedSize && (
                        <option value={c.size} disabled>
                          Size {c.size} (Unavailable)
                        </option>
                      )}
                      {availableSizes.map((s) => (
                        <option key={s} value={s}>
                          Size {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                    <p className="font-bold">
                      {priceCheck.valid ? formatINR(itemPrice * c.qty) : "Price Under Review"}
                    </p>
                    {priceCheck.valid && c.qty > 1 && (
                      <span className="text-xs text-muted-foreground">
                        ({formatINR(itemPrice)} each)
                      </span>
                    )}
                  </div>
                  {(isOutOfStock || isLegacyDiscontinuedSize || !priceCheck.valid) && (
                    <p className="mt-1 text-xs font-semibold text-red-400">
                      {!priceCheck.valid
                        ? "This item is temporarily unavailable due to a pricing verification check. Please remove it to continue."
                        : isOutOfStock
                          ? "This size/colour is currently out of stock. Choose another size or remove it."
                          : "Selected size is no longer available."}
                    </p>
                  )}
                  <div className="mt-auto flex items-center justify-between">
                    <div className="flex items-center rounded-md border border-border">
                      <button
                        type="button"
                        aria-label="Decrease"
                        disabled={c.qty <= 1 || isOutOfStock}
                        onClick={() => setQty(i, c.qty - 1)}
                        className="p-2 disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="w-8 text-center text-sm">{c.qty}</span>
                      <button
                        type="button"
                        aria-label="Increase"
                        disabled={isOutOfStock || c.qty >= maxStock}
                        onClick={() => {
                          if (c.qty >= maxStock) toast.error("No more stock in this size");
                          setQty(i, c.qty + 1);
                        }}
                        className="p-2 disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove"
                      onClick={() => remove(i)}
                      className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <aside className="h-fit rounded-xl border border-border bg-card p-6 lg:sticky lg:top-24">
        <h2 className="mb-4 font-heading text-base font-bold uppercase tracking-wider text-foreground">
          ORDER SUMMARY
        </h2>
        <form
          className="mb-5 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const k = code.trim().toUpperCase();
            if (!k) {
              toast.error("Enter a coupon code");
              return;
            }
            setApplyingCoupon(true);
            try {
              const res = await validateCouponServerFn({
                data: { code: k, subtotalRupees: subtotal },
              });
              if (res.valid && res.rule) {
                setCoupon(res.rule.code, res.rule);
                setCode("");
                toast.success(res.message);
              } else {
                toast.error(res.message || "Invalid coupon code");
              }
            } catch (err) {
              toast.error(toCustomerErrorMessage(err, "order", "Could not verify coupon"));
            } finally {
              setApplyingCoupon(false);
            }
          }}
        >
          <label htmlFor="cart-coupon-input" className="sr-only">
            Coupon code
          </label>
          <input
            id="cart-coupon-input"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Coupon code (e.g. CAVEN10)"
            disabled={applyingCoupon}
            className="flex-1 rounded-md border border-input bg-transparent px-3 py-2 text-xs uppercase font-bold tracking-wider focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric disabled:opacity-60"
          />
          <LoadingButton
            type="submit"
            variant="secondary"
            loading={applyingCoupon}
            loadingText="Applying"
            className="px-4 text-xs font-bold uppercase tracking-wider"
          >
            Apply
          </LoadingButton>
        </form>
        {coupon && (
          <button
            type="button"
            onClick={() => setCoupon(null, null)}
            className="mb-3 text-xs underline text-muted-foreground hover:text-foreground"
          >
            Remove {coupon}
          </button>
        )}
        <Summary couponCodeOverride={coupon} couponRuleOverride={couponRule} />
        {hasBlockingCartItem ? (
          <button
            type="button"
            disabled
            className="mt-6 block w-full cursor-not-allowed rounded-md bg-muted py-3.5 text-center font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-muted-foreground opacity-80"
          >
            Resolve Unavailable Items First
          </button>
        ) : (
          <Link
            to="/checkout"
            search={{ mode: "cart" }}
            className="mt-6 block rounded-md bg-primary py-3.5 text-center font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-primary-foreground shadow-lg hover:opacity-90 transition-opacity"
          >
            Proceed to Checkout
          </Link>
        )}
      </aside>
    </div>
  );
}
