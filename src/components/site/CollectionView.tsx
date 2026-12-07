import { Link } from "@tanstack/react-router";
import { ChevronRight, Grid2x2, Home, List, PackageSearch, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SIZES, getProductSizeStock, inStock, type Product } from "@/lib/products";
import { formatINR } from "@/lib/pricing";
import { ProductCard } from "./ProductCard";
import { cn } from "@/lib/utils";
import fabric from "@/assets/fabric-navy.webp";
import fabricSm from "@/assets/fabric-navy-sm.webp";

const SORTS = {
  newest: "Newest",
  low: "Price: Low to High",
  high: "Price: High to Low",
  best: "Best Selling",
  popular: "Popularity",
} as const;
type SortKey = keyof typeof SORTS;

export function CollectionView({
  title,
  tagline,
  products,
  current,
  loadError = false,
  onRetry,
}: {
  title: string;
  tagline: string;
  products: Product[];
  current?: string;
  loadError?: boolean;
  onRetry?: () => void;
}) {
  const maxCatalogPrice = useMemo(() => {
    const highest = products.reduce(
      (max, p) => Math.max(max, Number.isFinite(p.price) ? p.price : 0),
      0,
    );
    return Math.max(5000, Math.ceil(highest / 500) * 500);
  }, [products]);

  const [sort, setSort] = useState<SortKey>("newest");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [sizes, setSizes] = useState<string[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [cats, setCats] = useState<string[]>([]);
  const [onlyStock, setOnlyStock] = useState(false);
  const [price, setPrice] = useState<[number, number]>(() => [0, maxCatalogPrice]);
  const effectiveMaxPrice =
    price[1] === 5000 && maxCatalogPrice > 5000 ? maxCatalogPrice : price[1];

  const allColors = useMemo(
    () => [...new Map(products.flatMap((p) => p.colors).map((c) => [c.name, c])).values()],
    [products],
  );

  const list = useMemo(() => {
    let l = products.filter((p) => {
      const candidateColors =
        colors.length > 0
          ? p.colors.filter((c) => colors.includes(c.name)).map((c) => c.name)
          : p.colors.length > 0
            ? p.colors.map((c) => c.name)
            : [undefined];
      const matchesSize =
        !sizes.length ||
        candidateColors.some((col) => sizes.some((s) => getProductSizeStock(p, s, col) > 0));
      const matchesColor = !colors.length || p.colors.some((c) => colors.includes(c.name));
      const matchesCat =
        !cats.length ||
        cats.some((cat) => p.category === cat || p.tags.includes(cat as Product["tags"][number]));
      const matchesStock =
        !onlyStock ||
        (colors.length > 0
          ? candidateColors.some((col) => SIZES.some((s) => getProductSizeStock(p, s, col) > 0))
          : inStock(p));
      const matchesPrice = p.price >= price[0] && p.price <= effectiveMaxPrice;
      return matchesSize && matchesColor && matchesCat && matchesStock && matchesPrice;
    });
    l = [...l].sort((a, b) =>
      sort === "low"
        ? a.price - b.price
        : sort === "high"
          ? b.price - a.price
          : sort === "best"
            ? b.sold - a.sold
            : sort === "popular"
              ? b.sold * 0.7 - a.sold * 0.7 + (a.rank - b.rank)
              : Number(b.isNew) - Number(a.isNew) || a.rank - b.rank,
    );
    return l;
  }, [products, sizes, colors, cats, onlyStock, price, effectiveMaxPrice, sort]);

  const toggle = (arr: string[], set: (v: string[]) => void, v: string) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const chips: [string, string][] = [
    ["t-shirts", "All T-Shirts"],
    ["oversized", "Oversized"],
    ["heavyweight", "Heavyweight"],
    ["graphic", "Graphic"],
    ["essentials", "Essentials"],
    ["fan-edition", "Fan Edition"],
  ];

  return (
    <div>
      <section className="relative overflow-hidden border-b border-border">
        <img
          src={fabric}
          srcSet={`${fabricSm} 800w, ${fabric} 1600w`}
          sizes="100vw"
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover opacity-70"
          width={1600}
          height={1008}
        />
        <div className="absolute inset-0 bg-hero-gradient" />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:py-24">
          <p className="font-heading text-xs uppercase tracking-brand text-silver">CAVENHUSRT</p>
          <h1 className="mt-3 font-heading text-5xl sm:text-7xl lg:text-8xl font-bold uppercase tracking-tight leading-none text-foreground">
            {title}
          </h1>
          <p className="mt-3 font-sans text-base sm:text-lg font-medium text-silver">{tagline}</p>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-6 font-sans">
        <div className="flex items-center justify-between text-xs sm:text-sm">
          <nav className="flex items-center gap-2 text-muted-foreground uppercase tracking-wider text-[11px] font-semibold">
            <Link to="/" className="flex items-center gap-1 hover:text-foreground">
              <Home className="h-3.5 w-3.5" />
              Home
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="font-bold text-foreground">{title}</span>
          </nav>
          <span className="font-heading text-xs font-bold uppercase tracking-wider text-silver">
            {list.length} Products
          </span>
        </div>

        <div className="mt-5 flex items-center gap-3 rounded-xl border border-border px-3 py-2">
          <Sheet>
            <SheetTrigger className="flex items-center gap-2 px-2 py-1.5 text-xs font-bold uppercase tracking-wider">
              <SlidersHorizontal className="h-4 w-4" />
              Filter
            </SheetTrigger>
            <SheetContent side="left" className="w-80 overflow-y-auto bg-background">
              <SheetTitle className="font-heading text-2xl font-bold uppercase tracking-tight">
                Filters
              </SheetTitle>
              <SheetDescription className="sr-only">
                Filter apparel by category, size, color, price range, and stock availability.
              </SheetDescription>
              <div className="mt-6 space-y-7 text-sm">
                <FilterGroup title="Men's T-Shirt Styles">
                  {[
                    "t-shirts",
                    "oversized",
                    "heavyweight",
                    "graphic",
                    "essentials",
                    "fan-edition",
                  ].map((c) => (
                    <Pill key={c} on={cats.includes(c)} onClick={() => toggle(cats, setCats, c)}>
                      {c === "t-shirts" ? "All T-Shirts" : c.replace("-", " ")}
                    </Pill>
                  ))}
                </FilterGroup>
                <FilterGroup title="Size">
                  {SIZES.map((s) => (
                    <Pill key={s} on={sizes.includes(s)} onClick={() => toggle(sizes, setSizes, s)}>
                      {s}
                    </Pill>
                  ))}
                </FilterGroup>
                <FilterGroup title="Color">
                  {allColors.map((c) => (
                    <Pill
                      key={c.name}
                      on={colors.includes(c.name)}
                      onClick={() => toggle(colors, setColors, c.name)}
                    >
                      <span
                        className="mr-1.5 inline-block h-3 w-3 rounded-full align-middle"
                        style={{ background: c.hex }}
                        aria-hidden="true"
                      />
                      {c.name}
                    </Pill>
                  ))}
                </FilterGroup>
                <div>
                  <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-silver">
                    Price: {formatINR(price[0])} – {formatINR(effectiveMaxPrice)}
                  </h3>
                  <Slider
                    min={0}
                    max={maxCatalogPrice}
                    step={100}
                    value={[price[0], effectiveMaxPrice]}
                    thumbLabels={["Minimum price", "Maximum price"]}
                    onValueChange={(v) => setPrice(v as [number, number])}
                  />
                </div>
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={onlyStock}
                    onChange={(e) => setOnlyStock(e.target.checked)}
                  />{" "}
                  In stock only
                </label>
                <button
                  type="button"
                  className="text-xs underline text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
                  onClick={() => {
                    setSizes([]);
                    setColors([]);
                    setCats([]);
                    setOnlyStock(false);
                    setPrice([0, maxCatalogPrice]);
                  }}
                >
                  Clear all
                </button>
              </div>
            </SheetContent>
          </Sheet>
          <div className="h-6 w-px bg-border" />
          <label
            htmlFor="collection-sort-select"
            className="flex min-w-0 flex-1 items-center justify-center gap-1 text-xs sm:gap-2 sm:text-sm"
          >
            <span className="hidden font-semibold text-muted-foreground sm:inline">Sort:</span>
            <select
              id="collection-sort-select"
              aria-label="Sort products"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="min-w-0 max-w-full truncate rounded bg-transparent px-1 py-0.5 font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
            >
              {Object.entries(SORTS).map(([k, v]) => (
                <option key={k} value={k} className="bg-background">
                  {v}
                </option>
              ))}
            </select>
          </label>
          <div className="flex shrink-0 gap-1">
            <button
              type="button"
              aria-label="Grid view"
              aria-pressed={view === "grid"}
              onClick={() => setView("grid")}
              className={cn(
                "rounded-md p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric",
                view === "grid" && "bg-primary text-primary-foreground",
              )}
            >
              <Grid2x2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="List view"
              aria-pressed={view === "list"}
              onClick={() => setView("list")}
              className={cn(
                "rounded-md p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric",
                view === "list" && "bg-primary text-primary-foreground",
              )}
            >
              <List className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-2">
          <Link
            to="/shop"
            className={cn(
              "shrink-0 rounded-full border border-border px-4 py-2 text-sm font-semibold",
              !current && "bg-primary font-bold text-primary-foreground",
            )}
          >
            All
          </Link>
          {chips.map(([slug, l]) => (
            <Link
              key={slug}
              to="/collections/$slug"
              params={{ slug }}
              className={cn(
                "shrink-0 rounded-full border border-border px-4 py-2 text-sm font-semibold",
                current === slug && "bg-primary font-bold text-primary-foreground",
              )}
            >
              {l}
            </Link>
          ))}
        </div>

        {loadError ? (
          <ErrorState
            title="Unable to load collection"
            description="We could not retrieve pieces for this collection right now. Please try again."
            {...(onRetry ? { onRetry } : {})}
            className="my-10"
          />
        ) : products.length === 0 ? (
          <EmptyState
            icon={PackageSearch}
            title="No Products Available"
            description="Our artisans are currently preparing new silhouettes in the workshop. Please check back shortly or visit our collections."
            className="my-10"
          />
        ) : list.length === 0 ? (
          <EmptyState
            icon={PackageSearch}
            title="No matching pieces"
            description="No silhouettes matched your active size, color, or price filters."
            className="my-10"
            action={
              <button
                type="button"
                onClick={() => {
                  setSizes([]);
                  setColors([]);
                  setCats([]);
                  setOnlyStock(false);
                  setPrice([0, maxCatalogPrice]);
                }}
                className="rounded-md bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-[0.14em] text-primary-foreground hover:opacity-90 transition-opacity"
              >
                Reset Filters
              </button>
            }
          />
        ) : (
          <div
            className={cn(
              "mt-6 grid gap-3 sm:gap-5",
              view === "grid"
                ? "grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                : "grid-cols-1 lg:grid-cols-2",
            )}
          >
            {list.map((p, idx) => (
              <ProductCard
                key={p.slug}
                p={p}
                layout={view}
                priority={idx < 4}
                highPriority={idx < 2}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-silver">{title}</h3>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
function Pill({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-full border border-border px-3 py-1.5 capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric",
        on && "bg-primary font-bold text-primary-foreground",
      )}
    >
      {children}
    </button>
  );
}
