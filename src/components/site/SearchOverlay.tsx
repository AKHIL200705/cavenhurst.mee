import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  COLLECTIONS,
  PRODUCTS,
  formatMensTShirtCategoryLabel,
  imageFor,
  type Product,
} from "@/lib/products";
import { formatINR } from "@/lib/pricing";

const POPULAR_TAGS = [
  { label: "Oversized Tees", query: "oversized" },
  { label: "Heavyweight 240 GSM", query: "heavyweight" },
  { label: "Printed & Graphic", query: "graphic" },
  { label: "Essentials", query: "essential" },
  { label: "Fan Edition", query: "fan" },
];

export default function SearchOverlay({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState<Product[]>(PRODUCTS);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    let active = true;
    void import("@/server/catalog")
      .then(({ getStoreCatalogServerFn }) => getStoreCatalogServerFn())
      .then((list) => {
        if (active && Array.isArray(list) && list.length > 0) {
          setCatalog(list);
        }
      })
      .catch(() => {
        // Silently preserve static catalog baseline if network fetch unavailable
      });
    return () => {
      active = false;
    };
  }, [open]);

  const matches = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return catalog.slice(0, 6);
    return catalog
      .filter((p) => {
        const hay = `${p.name} ${p.category} ${p.tags.join(" ")} ${p.description}`.toLowerCase();
        return hay.includes(clean);
      })
      .slice(0, 6);
  }, [catalog, query]);

  const submitSearch = (targetQuery = query.trim()) => {
    onOpenChange(false);
    void navigate({
      to: "/search",
      search: targetQuery ? { q: targetQuery } : {},
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-panel max-w-2xl border-border p-0 gap-0 overflow-hidden top-[10%] translate-y-0 sm:top-[12%]">
        <DialogTitle className="sr-only">Search CAVENHUSRT catalog</DialogTitle>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitSearch();
          }}
          className="flex items-center gap-3 border-b border-border px-4 py-3.5 sm:px-5"
        >
          <Search className="h-4 w-4 shrink-0 text-silver" aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search oversized, heavyweight, graphic tees..."
            aria-label="Search men's T-shirts"
            className="w-full min-w-0 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search query"
              className="store-motion rounded p-1 text-silver hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="submit"
            className="store-motion shrink-0 rounded-md bg-primary px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90"
          >
            Search
          </button>
        </form>

        <div className="max-h-[65vh] overflow-y-auto p-4 sm:p-5 space-y-5">
          <div>
            <p className="mb-2.5 text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
              Quick Discovery
            </p>
            <div className="flex flex-wrap gap-2">
              {POPULAR_TAGS.map((tag) => (
                <button
                  key={tag.query}
                  type="button"
                  onClick={() => setQuery(tag.query)}
                  className="store-motion rounded-full border border-border bg-background/60 px-3 py-1 text-[11px] font-medium text-silver hover:border-foreground hover:text-foreground"
                >
                  {tag.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
                {query.trim() ? `Matches (${matches.length})` : "Featured Essentials"}
              </p>
              <Link
                to="/search"
                onClick={() => onOpenChange(false)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-silver hover:text-foreground"
              >
                Full Search Page
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {matches.length === 0 ? (
              <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-8 text-center">
                <p className="text-sm font-medium text-silver">
                  No pieces match &ldquo;{query}&rdquo;.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Try searching for oversized, heavyweight, graphic, navy, or cream.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {matches.map((p) => {
                  const thumb = imageFor(p);
                  return (
                    <Link
                      key={p.slug}
                      to="/product/$slug"
                      params={{ slug: p.slug }}
                      onClick={() => onOpenChange(false)}
                      className="store-motion flex items-center gap-3 rounded-xl border border-border/60 bg-card/60 p-2.5 hover:border-foreground/50"
                    >
                      <div className="h-14 w-12 shrink-0 overflow-hidden rounded-lg bg-paper">
                        {thumb && (
                          <img
                            src={thumb}
                            alt={p.name}
                            className="h-full w-full object-contain"
                            loading="lazy"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-heading text-xs font-bold uppercase tracking-wide text-foreground">
                          {p.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {(COLLECTIONS as Record<string, { title: string }>)[p.category]?.title ??
                            formatMensTShirtCategoryLabel(p.category)}
                        </p>
                        <p className="mt-0.5 font-mono text-xs font-semibold text-silver">
                          {formatINR(p.price)}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
