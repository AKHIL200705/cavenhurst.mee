import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Heart,
  Layers,
  Link2,
  Minus,
  Plus,
  RefreshCw,
  Ruler,
  Share2,
  Star,
  Truck,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { LoadingButton } from "@/components/ui/loading-button";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ProductCard } from "@/components/site/ProductCard";
import { ProductImageGallery } from "@/components/site/ProductImageGallery";
import { ProductSizeSelector } from "@/components/site/ProductSizeSelector";
import {
  formatMensTShirtCategoryLabel,
  getProductGalleryImages,
  getProductPriceIntegrity,
  getProductSizeStock,
  getProductSizes,
  imageFor,
  isProductPurchasable,
  resolveProductAsset,
  setLiveProducts,
  type Size,
  type Product,
} from "@/lib/products";
import { discountPercent, formatINR } from "@/lib/pricing";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import { absoluteUrl, breadcrumbJsonLd, buildSeoHead, productJsonLd } from "@/lib/seo";
import {
  getProductBySlugServerFn,
  getProductReviewEligibilityServerFn,
  getProductReviewsServerFn,
  submitProductReviewServerFn,
  getStoreCatalogServerFn,
  type ProductReviewEligibility,
} from "@/server/catalog";
import { checkPincodeServiceabilityFn } from "@/server/orders";
import { useAuth } from "@/lib/auth";

export interface ProductReviewItem {
  id: string;
  customer_name: string;
  rating: number;
  title?: string | null;
  review_text: string;
  created_at?: string | null;
  is_verified_purchase?: boolean;
  helpful_votes?: number | null;
}

export const Route = createFileRoute("/product/$slug")({
  loader: async ({
    params,
  }): Promise<{ product: Product; reviews: ProductReviewItem[]; related: Product[] }> => {
    const [catalog, reviews] = await Promise.all([
      getStoreCatalogServerFn().catch(() => [] as Product[]),
      getProductReviewsServerFn({ data: { productSlug: params.slug } }).catch(
        () => [] as ProductReviewItem[],
      ),
    ]);

    if (catalog.length > 0) {
      setLiveProducts(catalog);
    }

    let p: Product | null = catalog.find((item) => item.slug === params.slug) ?? null;
    if (!p) {
      try {
        p = await getProductBySlugServerFn({ data: { slug: params.slug } });
      } catch {
        p = null;
      }
    }
    if (!p) throw notFound();

    const related = catalog
      .filter((x) => x.slug !== p.slug && x.category === p.category)
      .slice(0, 4);
    return { product: p, reviews: reviews as ProductReviewItem[], related };
  },
  head: ({ loaderData }) =>
    loaderData?.product
      ? buildSeoHead({
          title: loaderData.product.name,
          description: `${loaderData.product.description} ${loaderData.product.fabric} — ${loaderData.product.fit} fit Men's T-shirt by CAVENHUSRT.`,
          path: `/product/${loaderData.product.slug}`,
          type: "product",
          image: resolveProductAsset(loaderData.product.images[0]) || loaderData.product.images[0],
          imageAlt: `${loaderData.product.name} — CAVENHUSRT`,
          extraMeta: [
            ...(getProductPriceIntegrity(loaderData.product).valid
              ? [
                  { property: "product:price:amount", content: String(loaderData.product.price) },
                  { property: "product:price:currency", content: "INR" },
                ]
              : []),
            {
              property: "og:availability",
              content: isProductPurchasable(loaderData.product) ? "instock" : "oos",
            },
          ],
          jsonLd: [
            productJsonLd({
              product: loaderData.product,
              reviews: loaderData.reviews,
            }),
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              {
                name: formatMensTShirtCategoryLabel(loaderData.product.category),
                path: `/collections/${loaderData.product.category}`,
              },
              { name: loaderData.product.name, path: `/product/${loaderData.product.slug}` },
            ]),
          ],
        })
      : buildSeoHead({
          title: "Product Not Found",
          description: "The requested CAVENHUSRT men's T-shirt could not be found.",
          path: "/shop",
          noIndex: true,
        }),
  pendingComponent: () => <RouteLoadingSkeleton variant="product" />,
  component: ProductPage,
});

function ProductPage() {
  const { product: p, reviews: reviewsList, related } = Route.useLoaderData();
  return <ProductPageContent key={p.slug} p={p} reviewsList={reviewsList} related={related} />;
}

function ProductPageContent({
  p,
  reviewsList,
  related,
}: {
  p: Product;
  reviewsList: ProductReviewItem[];
  related: Product[];
}) {
  const { user, sessionToken } = useAuth();
  const { add, startDirectBuy, toggleWish, wishlist } = useStore();
  const navigate = useNavigate();
  const [color, setColor] = useState(p.colors[0]?.name || "Default");
  const [size, setSize] = useState<Size | null>(null);
  const [qty, setQty] = useState(1);
  const [pin, setPin] = useState("");
  const [pinMsg, setPinMsg] = useState("");
  const [checkingPin, setCheckingPin] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [reviewNameInput, setReviewNameInput] = useState<string | null>(null);
  const reviewName =
    reviewNameInput ?? (user?.user_metadata?.full_name || user?.user_metadata?.name || "").trim();
  const setReviewName = (val: string) => setReviewNameInput(val);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewText, setReviewText] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewEligibility, setReviewEligibility] = useState<ProductReviewEligibility | null>(null);
  const [loadingEligibility, setLoadingEligibility] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const [addedToBag, setAddedToBag] = useState(false);
  const [buyingNow, setBuyingNow] = useState(false);
  const [wishPopping, setWishPopping] = useState(false);
  const addedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      try {
        setLoadingEligibility(true);
        const res = await getProductReviewEligibilityServerFn({
          data: { authToken: sessionToken ?? undefined, productSlug: p.slug },
        });
        if (active && res) setReviewEligibility(res);
      } catch {
        if (active) setReviewEligibility(null);
      } finally {
        if (active) setLoadingEligibility(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, sessionToken, p.slug]);

  const priceIntegrity = getProductPriceIntegrity(p);
  const off = priceIntegrity.valid ? discountPercent(p.price, p.mrp) : 0;
  const productSizes = getProductSizes(p);
  const stock = size ? getProductSizeStock(p, size, color) : 0;
  const allOut = productSizes.every((s) => getProductSizeStock(p, s, color) <= 0);
  const isSelectedOut = allOut || (Boolean(size) && stock <= 0);
  const galleryImages = getProductGalleryImages(p, color);
  const main = galleryImages[0] || imageFor(p, color);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast.error("Please sign in to submit a review.");
      return;
    }
    const cleanName = reviewName.trim();
    if (cleanName.length < 2) {
      toast.error("Please enter your name before submitting.");
      return;
    }
    if (!reviewText.trim()) {
      toast.error("Please provide review text.");
      return;
    }
    setSubmittingReview(true);
    try {
      await submitProductReviewServerFn({
        data: {
          authToken: sessionToken ?? undefined,
          productSlug: p.slug,
          customerName: cleanName,
          rating: reviewRating,
          title: reviewTitle.trim() || undefined,
          reviewText: reviewText.trim(),
        },
      });
      toast.success("Thank you! Your verified review has been submitted for moderation.");
      setReviewText("");
      setReviewTitle("");
      setShowReviewForm(false);
      setReviewEligibility({
        canReview: false,
        reason: "already_reviewed",
        existingReviewStatus: "pending",
      });
    } catch (err: unknown) {
      toast.error(toCustomerErrorMessage(err, "generic", "Failed to submit review"));
    } finally {
      setSubmittingReview(false);
    }
  };

  const addToBag = () => {
    if (!priceIntegrity.valid) {
      toast.error("This piece is temporarily unavailable pending pricing verification.");
      return;
    }
    if (!size) {
      toast.error("Please select a size");
      return;
    }
    if (stock <= 0) {
      toast.error("This size is out of stock");
      return;
    }
    if (
      !add({
        slug: p.slug,
        name: p.name,
        price: p.price,
        mrp: p.mrp,
        image: main,
        size,
        color,
        qty,
        maxStock: stock,
      })
    ) {
      toast.error(`Only ${stock} left in ${size}`);
      return;
    }
    toast.success(`Added to bag — ${p.name}, ${color}, ${size}`);
    setAddedToBag(true);
    if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    addedTimerRef.current = setTimeout(() => setAddedToBag(false), 1800);
  };

  const buyNow = () => {
    if (buyingNow) return;
    if (!priceIntegrity.valid) {
      toast.error("This piece is temporarily unavailable pending pricing verification.");
      return;
    }
    if (!size) {
      toast.error("Please select a size");
      return;
    }
    if (stock <= 0) {
      toast.error("This size is out of stock");
      return;
    }
    setBuyingNow(true);
    if (
      !startDirectBuy({
        slug: p.slug,
        name: p.name,
        price: p.price,
        mrp: p.mrp,
        image: main,
        size,
        color,
        qty,
        maxStock: stock,
      })
    ) {
      setBuyingNow(false);
      toast.error(`Only ${stock} left in ${size}`);
      return;
    }
    void navigate({ to: "/checkout", search: { mode: "direct" } }).finally(() => {
      setBuyingNow(false);
    });
  };

  const checkPin = async () => {
    if (!/^[1-9]\d{5}$/.test(pin)) {
      setPinMsg("Enter a valid 6-digit PIN code.");
      return;
    }
    setCheckingPin(true);
    try {
      const res = await checkPincodeServiceabilityFn({
        data: {
          pincode: pin,
          paymentMode: "prepaid",
          items: [{ slug: p.slug, name: p.name, size: size || "M", color, qty: 1 }],
        },
      });
      if (!res.serviceable) {
        if (res.providerStatus === "pending_credentials") {
          setPinMsg(
            `PIN ${pin} format valid — live courier serviceability check is pending merchant credentials.`,
          );
          return;
        }
        setPinMsg(
          res.message
            ? toCustomerErrorMessage(
                res.message,
                "shipping",
                `Delivery currently unavailable for PIN ${pin}.`,
              )
            : `Delivery currently unavailable for PIN ${pin}.`,
        );
        return;
      }
      const etaDays = res.estimatedDays || 5;
      const d = new Date();
      d.setDate(d.getDate() + etaDays);
      const courier = res.courierPartner ? ` via ${res.courierPartner}` : "";
      const codInfo = res.codAvailable ? "COD & Online available." : "Prepaid available.";
      setPinMsg(
        `Delivery to ${pin}${courier} in ~${etaDays} business days (est. ${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}). ${codInfo}`,
      );
    } catch (err) {
      setPinMsg(toCustomerErrorMessage(err, "shipping", "Could not check delivery availability."));
    } finally {
      setCheckingPin(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <nav className="mb-6 flex min-w-0 items-center gap-2 overflow-hidden text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <ChevronRight className="h-4 w-4" />
        <Link to="/shop" className="hover:text-foreground">
          Shop
        </Link>
        <ChevronRight className="h-4 w-4" />
        <span className="truncate font-bold text-foreground">{p.name}</span>
      </nav>
      <div className="grid gap-10 lg:grid-cols-2">
        <ProductImageGallery
          key={`${p.slug}-${color}`}
          images={galleryImages}
          productName={p.name}
          color={color}
          outOfStock={allOut}
        />

        <div className="min-w-0 font-sans">
          <div className="flex items-center justify-between gap-3">
            <p className="font-heading text-xs uppercase tracking-brand text-electric">
              CAVENHUSRT
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Copy product link"
                onClick={() => {
                  const shareUrl = absoluteUrl(`/product/${p.slug}`);
                  if (typeof navigator !== "undefined" && navigator.clipboard) {
                    void navigator.clipboard.writeText(shareUrl).then(() => {
                      setLinkCopied(true);
                      toast.success("Product link copied");
                      setTimeout(() => setLinkCopied(false), 1800);
                    });
                  }
                }}
                className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold text-silver hover:border-foreground hover:text-foreground transition-colors"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                {linkCopied ? "Copied" : "Copy"}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${p.name} — CAVENHUSRT ${absoluteUrl(`/product/${p.slug}`)}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Share ${p.name} on WhatsApp`}
                onClick={(e) => {
                  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
                    e.preventDefault();
                    void navigator
                      .share({
                        title: `${p.name} | CAVENHUSRT`,
                        text: p.description,
                        url: absoluteUrl(`/product/${p.slug}`),
                      })
                      .catch(() => {});
                  }
                }}
                className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold text-silver hover:border-foreground hover:text-foreground transition-colors"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                Share
              </a>
            </div>
          </div>
          <h1 className="mt-2 font-heading text-3xl sm:text-5xl lg:text-6xl font-bold uppercase tracking-tight leading-none text-foreground">
            {p.name}
          </h1>
          {reviewsList.length > 0 && (
            <div className="mt-2.5 flex items-center gap-2 text-xs text-silver">
              <span className="inline-flex items-center gap-1 font-bold text-foreground">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                {(
                  reviewsList.reduce((acc, r) => acc + (Number(r.rating) || 0), 0) /
                  reviewsList.length
                ).toFixed(1)}
              </span>
              <span>
                ({reviewsList.length}{" "}
                {reviewsList.length === 1 ? "verified review" : "verified reviews"})
              </span>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-baseline gap-3">
            {priceIntegrity.valid ? (
              <>
                <span className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
                  {formatINR(p.price)}
                </span>
                {off > 0 && (
                  <>
                    <span className="text-base font-medium text-muted-foreground line-through">
                      {formatINR(p.mrp)}
                    </span>
                    <span className="rounded border border-border bg-secondary px-2.5 py-0.5 font-heading text-xs font-bold uppercase tracking-wider text-foreground">
                      {off}% OFF
                    </span>
                  </>
                )}
              </>
            ) : (
              <div
                role="status"
                className="rounded-lg border border-border bg-secondary/70 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-foreground"
              >
                Pricing Under Review — Temporarily Unavailable for Purchase
              </div>
            )}
          </div>
          {priceIntegrity.valid && (
            <p className="mt-1 text-xs text-muted-foreground">Inclusive of all taxes</p>
          )}
          <p className="mt-5 text-sm sm:text-base text-silver leading-relaxed">{p.description}</p>

          <dl
            data-testid="pdp-quick-specs"
            className="mt-5 grid grid-cols-1 gap-2.5 rounded-xl border border-border/80 bg-card/50 p-3.5 text-xs sm:grid-cols-2"
          >
            <div className="flex items-start gap-2.5">
              <Layers className="mt-0.5 h-4 w-4 shrink-0 text-electric" aria-hidden="true" />
              <div>
                <dt className="font-bold uppercase tracking-wider text-muted-foreground">
                  Fabric &amp; Weight
                </dt>
                <dd className="mt-0.5 font-medium text-foreground">{p.fabric}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Ruler className="mt-0.5 h-4 w-4 shrink-0 text-electric" aria-hidden="true" />
              <div>
                <dt className="font-bold uppercase tracking-wider text-muted-foreground">
                  Fit &amp; Sizing
                </dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {p.fit} Fit · {formatMensTShirtCategoryLabel(p.category)} (
                  {getProductSizes(p).join(", ")})
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5 sm:col-span-2">
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-electric" aria-hidden="true" />
              <div>
                <dt className="font-bold uppercase tracking-wider text-muted-foreground">
                  Delivery &amp; Returns
                </dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  Free India shipping on orders ₹1,699+ (₹99 below ₹1,699) in 3–7 business days ·
                  7-day returns &amp; exchanges on unworn items (
                  <Link
                    to="/shipping-returns"
                    className="text-silver underline hover:text-foreground"
                  >
                    Shipping &amp; Returns
                  </Link>
                  )
                </dd>
              </div>
            </div>
          </dl>

          <div className="mt-6">
            <p className="text-xs uppercase font-bold tracking-wider text-muted-foreground">
              Color: <span className="text-foreground font-extrabold">{color}</span>
            </p>
            <div className="mt-2 flex gap-2">
              {p.colors.map((c) => (
                <button
                  type="button"
                  key={c.name}
                  aria-label={c.name}
                  aria-pressed={color === c.name}
                  onClick={() => {
                    setColor(c.name);
                    if (size) {
                      const nextColorStock = getProductSizeStock(p, size, c.name);
                      if (nextColorStock <= 0) {
                        setSize(null);
                        setQty(1);
                      } else if (qty > nextColorStock) {
                        setQty(nextColorStock);
                      }
                    }
                  }}
                  className={cn(
                    "h-9 w-9 rounded-full border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    color === c.name && "ring-2 ring-electric ring-offset-2 ring-offset-background",
                  )}
                  style={{ background: c.hex }}
                />
              ))}
            </div>
          </div>

          <ProductSizeSelector
            product={p}
            selectedSize={size}
            selectedColor={color}
            onSelectSize={(nextSize) => {
              setSize(nextSize);
              setQty(1);
            }}
          />
          {allOut && (
            <p className="mt-2 inline-flex items-center rounded border border-red-500/75 bg-red-500/15 px-2.5 py-0.5 text-xs font-semibold text-red-400">
              Out of Stock
            </p>
          )}
          {size && stock > 0 && stock <= 5 && (
            <p className="mt-2 text-xs text-silver">
              Only {stock} left in {size}
            </p>
          )}
          {size && stock > 5 && (
            <p className="mt-2 text-xs text-muted-foreground">In stock — Ready to ship</p>
          )}

          <div className="mt-6 flex items-center gap-3">
            <div className="flex items-center rounded-md border border-border">
              <button
                type="button"
                aria-label="Decrease"
                disabled={qty <= 1 || isSelectedOut || !priceIntegrity.valid}
                onClick={() => setQty(Math.max(1, qty - 1))}
                className="p-3 disabled:opacity-40"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="w-8 text-center font-bold">{qty}</span>
              <button
                type="button"
                aria-label="Increase"
                disabled={
                  isSelectedOut || !priceIntegrity.valid || (size ? qty >= stock : qty >= 10)
                }
                onClick={() =>
                  setQty(size ? (stock > 0 ? Math.min(stock, qty + 1) : 1) : Math.min(10, qty + 1))
                }
                className="p-3 disabled:opacity-40"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setWishPopping(true);
                toast(toggleWish(p.slug) ? "Saved to wishlist" : "Removed from wishlist");
                setTimeout(() => setWishPopping(false), 380);
              }}
              className="rounded-md border border-border p-3 transition-transform duration-150 hover:border-foreground/50 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
              aria-label="Wishlist"
              aria-pressed={wishlist.includes(p.slug)}
            >
              <Heart
                className={cn(
                  "h-5 w-5 transition-colors",
                  wishPopping && "heart-pop",
                  wishlist.includes(p.slug)
                    ? "fill-foreground text-foreground"
                    : "text-muted-foreground",
                )}
              />
            </button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {!priceIntegrity.valid ? (
              <button
                type="button"
                disabled
                className="col-span-2 cursor-not-allowed rounded-md border border-border bg-secondary py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-muted-foreground"
              >
                Temporarily Unavailable — Pricing Under Review
              </button>
            ) : isSelectedOut ? (
              <button
                type="button"
                disabled
                className="col-span-2 cursor-not-allowed rounded-md border border-red-500/80 bg-red-500/15 py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-red-400"
              >
                Out of Stock
              </button>
            ) : (
              <>
                <LoadingButton
                  type="button"
                  variant="outline"
                  aria-label="Add to Cart"
                  onClick={addToBag}
                  className={cn(
                    "h-auto rounded-md border border-foreground bg-transparent py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-foreground transition-all hover:bg-foreground/10 active:scale-[0.99]",
                    addedToBag && "bg-foreground/10",
                  )}
                >
                  {addedToBag ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Added!
                    </span>
                  ) : (
                    "Add to Cart"
                  )}
                </LoadingButton>
                <LoadingButton
                  type="button"
                  loading={buyingNow}
                  loadingText="Proceeding..."
                  onClick={buyNow}
                  className="h-auto rounded-md bg-primary py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-primary-foreground transition-all hover:bg-primary/90 active:scale-[0.99]"
                >
                  Buy Now
                </LoadingButton>
              </>
            )}
          </div>

          <form
            className="mt-6 rounded-xl border border-border p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void checkPin();
            }}
          >
            <label
              htmlFor="pdp-pin-input"
              className="flex items-center gap-2 text-sm font-semibold"
            >
              <Truck className="h-4 w-4" aria-hidden="true" /> Check delivery
            </label>
            <p className="mt-1 text-xs text-muted-foreground">
              Enter a 6-digit Indian PIN code to check serviceable courier estimates before placing
              your order.
            </p>
            <div className="mt-3 flex gap-2">
              <input
                id="pdp-pin-input"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                maxLength={6}
                placeholder="Enter PIN code"
                className="min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
              />
              <button
                type="submit"
                disabled={checkingPin}
                className="shrink-0 rounded-md bg-secondary px-4 text-sm font-bold disabled:opacity-50"
              >
                {checkingPin ? "Checking..." : "Check"}
              </button>
            </div>
            {pinMsg && (
              <p role="status" aria-live="polite" className="mt-2 text-xs text-silver">
                {pinMsg}
              </p>
            )}
          </form>

          <Accordion type="single" collapsible className="mt-6">
            <AccordionItem value="spec">
              <AccordionTrigger>Specifications</AccordionTrigger>
              <AccordionContent className="text-muted-foreground">
                Fit: {p.fit}
                <br />
                Category: {formatMensTShirtCategoryLabel(p.category)}
                <br />
                Made in India
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="fabric">
              <AccordionTrigger>Fabric details</AccordionTrigger>
              <AccordionContent className="text-muted-foreground">{p.fabric}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="wash">
              <AccordionTrigger>Washing instructions</AccordionTrigger>
              <AccordionContent className="text-muted-foreground">
                Machine wash cold, inside out. Do not bleach. Tumble dry low. Do not iron on print.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="returns">
              <AccordionTrigger>Return policy</AccordionTrigger>
              <AccordionContent className="text-muted-foreground">
                Easy 7-day returns and exchanges on unworn items with tags.{" "}
                <Link to="/shipping-returns" className="underline">
                  Learn more
                </Link>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="reviews">
              <AccordionTrigger className="flex items-center justify-between">
                <span>Customer reviews ({reviewsList.length})</span>
              </AccordionTrigger>
              <AccordionContent className="space-y-4 pt-2 text-muted-foreground">
                {reviewsList.length === 0 ? (
                  <p className="text-xs">
                    No verified reviews yet. Genuine feedback appears after verified purchases are
                    moderated.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {reviewsList.map((r: ProductReviewItem) => (
                      <div
                        key={r.id}
                        className="rounded-lg border border-border/50 bg-card/40 p-3 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">{r.customer_name}</span>
                            {r.is_verified_purchase && (
                              <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                Verified Buyer
                              </span>
                            )}
                          </div>
                          <div
                            className="flex items-center text-gold"
                            aria-label={`${r.rating || 5} out of 5 stars`}
                          >
                            {Array.from({ length: r.rating || 5 }).map((_, i) => (
                              <Star key={i} className="h-3 w-3 fill-current" aria-hidden="true" />
                            ))}
                          </div>
                        </div>
                        {r.title && (
                          <p className="text-xs font-medium text-foreground">{r.title}</p>
                        )}
                        <p className="text-xs text-muted-foreground">{r.review_text}</p>
                      </div>
                    ))}
                  </div>
                )}

                {!showReviewForm ? (
                  !user ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      <Link
                        to="/login"
                        search={{ returnTo: `/product/${p.slug}` }}
                        className="font-semibold text-electric underline hover:opacity-80"
                      >
                        Sign in
                      </Link>{" "}
                      with your order account to submit a verified buyer review.
                    </p>
                  ) : loadingEligibility ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Checking your verified order history...
                    </p>
                  ) : reviewEligibility?.canReview ? (
                    <button
                      type="button"
                      onClick={() => setShowReviewForm(true)}
                      className="mt-2 text-xs font-semibold text-gold underline hover:opacity-80"
                    >
                      + Write a Verified Review
                      {reviewEligibility.eligibleOrderNumber
                        ? ` (Order #${reviewEligibility.eligibleOrderNumber})`
                        : ""}
                    </button>
                  ) : reviewEligibility?.reason === "already_reviewed" ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Thank you — your review for this order has{" "}
                      {reviewEligibility.existingReviewStatus === "pending"
                        ? "been received and is awaiting moderation."
                        : "already been submitted."}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Only customers who have completed payment or received this T-shirt can leave a
                      verified review.
                    </p>
                  )
                ) : (
                  <form
                    onSubmit={handleReviewSubmit}
                    className="mt-3 space-y-3 rounded-lg border border-border bg-card/60 p-3"
                  >
                    <div className="text-xs font-bold text-foreground">Write Your Review</div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs" id="pdp-rating-label">
                        Rating:
                      </span>
                      <div
                        className="flex items-center gap-1"
                        role="group"
                        aria-labelledby="pdp-rating-label"
                      >
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            type="button"
                            key={star}
                            aria-label={`Rate ${star} out of 5 stars`}
                            aria-pressed={reviewRating === star}
                            onClick={() => setReviewRating(star)}
                            className="rounded p-0.5 text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
                          >
                            <Star
                              className={cn(
                                "h-4 w-4",
                                star <= reviewRating ? "fill-current" : "text-muted-foreground",
                              )}
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label htmlFor="pdp-review-name" className="sr-only">
                        Your name
                      </label>
                      <input
                        id="pdp-review-name"
                        type="text"
                        placeholder="Your name"
                        value={reviewName}
                        onChange={(e) => setReviewName(e.target.value)}
                        className="w-full rounded border border-input bg-background/50 px-2.5 py-1.5 text-xs focus-visible:outline-none focus-visible:border-gold focus-visible:ring-1 focus-visible:ring-gold"
                      />
                    </div>
                    <div>
                      <label htmlFor="pdp-review-title" className="sr-only">
                        Review title
                      </label>
                      <input
                        id="pdp-review-title"
                        type="text"
                        placeholder="Review title (e.g. Exceptional fabric & drape)"
                        value={reviewTitle}
                        onChange={(e) => setReviewTitle(e.target.value)}
                        className="w-full rounded border border-input bg-background/50 px-2.5 py-1.5 text-xs focus-visible:outline-none focus-visible:border-gold focus-visible:ring-1 focus-visible:ring-gold"
                      />
                    </div>
                    <div>
                      <label htmlFor="pdp-review-text" className="sr-only">
                        Your review
                      </label>
                      <textarea
                        id="pdp-review-text"
                        rows={3}
                        required
                        placeholder="Share your thoughts on the fit, quality and craftsmanship..."
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        className="w-full rounded border border-input bg-background/50 px-2.5 py-1.5 text-xs focus-visible:outline-none focus-visible:border-gold focus-visible:ring-1 focus-visible:ring-gold"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowReviewForm(false)}
                        className="rounded px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="rounded bg-primary px-3 py-1 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                      >
                        {submittingReview ? "Submitting..." : "Submit Review"}
                      </button>
                    </div>
                  </form>
                )}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      </div>

      {related.length > 0 && (
        <>
          <h2 className="mt-16 text-xl font-bold tracking-brand">YOU MAY ALSO LIKE</h2>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
            {related.map((x) => (
              <ProductCard key={x.slug} p={x} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
