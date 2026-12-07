import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";
import { getRedis } from "@/server/redis";
import { getAuthenticatedCustomerId } from "./auth-helpers";
import {
  COLOR_PHOTOS,
  PRODUCTS,
  getProduct,
  getProductSizes,
  hasProhibitedApparelTerms,
  isSupportedCatalogSize,
  resolveProductAsset,
  validateApprovedProductCategory,
  type Product,
  type ProductRatingSummary,
  type Size,
} from "@/lib/products";
import type { Json } from "@/integrations/supabase/types";

interface DbProductRow {
  slug: string;
  name: string;
  category_slug?: string | null;
  tags?: string[] | Json | null;
  price?: number | string | null;
  mrp?: number | string | null;
  colors?: Json | Array<string | { name?: string; hex?: string }> | null;
  live_stock?: Record<string, number> | null;
  color_stock?: Record<string, Record<string, number>> | null;
  stock?: Json | Record<string, number> | null;
  images?: string[] | null;
  description?: string | null;
  fabric?: string | null;
  gsm?: number | null;
  variant_weights?: Record<string, number> | null;
  fit?: string | null;
  is_new?: boolean | null;
  sold?: number | string | null;
  rank?: number | string | null;
  review_count?: number | string | null;
  review_avg?: number | string | null;
}

function normalizeColorStock(
  rawColorStock: Record<string, Record<string, number>> | null | undefined,
): Record<string, Record<string, number>> | undefined {
  if (!rawColorStock || typeof rawColorStock !== "object") return undefined;
  const out: Record<string, Record<string, number>> = {};
  for (const [colorName, sizeMap] of Object.entries(rawColorStock)) {
    if (!colorName || !sizeMap || typeof sizeMap !== "object") continue;
    const cleaned: Record<string, number> = {};
    for (const [sz, qty] of Object.entries(sizeMap)) {
      if (isSupportedCatalogSize(sz)) {
        cleaned[sz] = Math.max(0, Number(qty) || 0);
      }
    }
    if (Object.keys(cleaned).length > 0) {
      out[colorName] = cleaned;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Retired legacy assets (woman model / hoodie) filtered out from synced product galleries. */
const RETIRED_LEGACY_ASSET_RE =
  /(?:^|\/)(?:hero-urban-motion|tee-cream)\.(?:jpe?g|webp|png)(?:$|\?)/i;

/**
 * Maps database product row to the frontend Product type.
 */
function mapDbProductToFrontend(row: DbProductRow): Product {
  const stockObj: Partial<Record<Size, number>> = {};
  const stockSource = row.live_stock || row.stock;
  if (stockSource && typeof stockSource === "object") {
    for (const [k, v] of Object.entries(stockSource)) {
      if (isSupportedCatalogSize(k)) {
        stockObj[k] = Number(v) || 0;
      }
    }
  }
  const colorStock = normalizeColorStock(row.color_stock);

  const colors = Array.isArray(row.colors)
    ? row.colors.map((c) => {
        if (typeof c === "string") return { name: c, hex: "#1C1917" };
        const obj = (c || {}) as { name?: string; hex?: string };
        return { name: obj.name || "Default", hex: obj.hex || "#1C1917" };
      })
    : [{ name: "Standard", hex: "#1C1917" }];

  const category = (row.category_slug as Product["category"]) || "t-shirts";
  const staticFallback = PRODUCTS.find((item) => item.slug === row.slug);
  const rawDbImages = Array.isArray(row.images) ? row.images : [];
  const cleanedDbImages = rawDbImages.filter(
    (img): img is string =>
      typeof img === "string" && img.trim().length > 0 && !RETIRED_LEGACY_ASSET_RE.test(img.trim()),
  );
  const hasExternalDbImages = cleanedDbImages.some((img) => /^https?:\/\//i.test(img.trim()));
  const resolvedDbImages = cleanedDbImages
    .map((img) => resolveProductAsset(img))
    .filter((img): img is string => Boolean(img));
  const staticImages = (staticFallback?.images || []).filter((img): img is string => Boolean(img));
  const resolvedImages = hasExternalDbImages
    ? resolvedDbImages
    : resolvedDbImages.length > 0
      ? Array.from(new Set([...resolvedDbImages, ...staticImages]))
      : staticImages;

  const colorMap =
    staticFallback?.colorImages ??
    (row.slug === "mythic-graphic-tee" || row.slug === "flow-print-tee"
      ? COLOR_PHOTOS["graphic"]
      : COLOR_PHOTOS[category]);

  const sizes = getProductSizes({
    sizes: staticFallback?.sizes,
    stock: stockObj,
    colorStock,
  });

  const reviewCount = Math.max(0, Number(row.review_count) || 0);
  const rawReviewAvg = Number(row.review_avg) || 0;
  const ratingSummary: ProductRatingSummary | undefined =
    reviewCount > 0 && rawReviewAvg > 0
      ? {
          averageRating: Number(rawReviewAvg.toFixed(1)),
          reviewCount,
        }
      : undefined;

  return {
    slug: row.slug,
    name: row.name,
    category,
    tags: Array.isArray(row.tags) ? (row.tags as Product["tags"]) : ["essentials"],
    ...(colorMap ? { colorImages: colorMap } : {}),
    price: Number(row.price) || 0,
    mrp: Number(row.mrp) || Number(row.price) || 0,
    colors,
    sizes,
    stock: stockObj,
    ...(colorStock ? { colorStock } : {}),
    ...(staticFallback?.measurements ? { measurements: staticFallback.measurements } : {}),
    ...(staticFallback?.standardSizingMap
      ? { standardSizingMap: staticFallback.standardSizingMap }
      : {}),
    images: resolvedImages.length > 0 ? resolvedImages : ["/favicon.png"],
    description: row.description || "",
    fabric: row.fabric || "100% Cotton",
    ...(typeof row.gsm === "number" && row.gsm > 0
      ? { gsm: row.gsm }
      : staticFallback?.gsm
        ? { gsm: staticFallback.gsm }
        : {}),
    ...(row.variant_weights && Object.keys(row.variant_weights).length > 0
      ? { variantWeights: row.variant_weights }
      : {}),
    fit: row.fit || "Regular",
    isNew: Boolean(row.is_new),
    sold: Number(row.sold) || 0,
    rank: Number(row.rank) || 99,
    ...(ratingSummary ? { ratingSummary } : {}),
  };
}

let _cachedCatalog: { data: Product[]; expiresAt: number } | null = null;
let _inflightCatalog: Promise<Product[]> | null = null;
let _cacheEpoch = 0;
const CATALOG_CACHE_TTL_MS = 60_000; // 60 seconds in-memory per-instance hot cache
const REDIS_CATALOG_KEY = "cavenhusrt:catalog:published:v6";
const REDIS_CATALOG_TTL_SEC = 300; // 5 minutes shared cross-instance cache

async function readCatalogFromRedis(): Promise<Product[] | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const res = await Promise.race([
      redis.get<Product[]>(REDIS_CATALOG_KEY),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
    ]);
    if (Array.isArray(res) && res.length > 0) {
      return res;
    }
  } catch {
    // Non-fatal: fall through to database
  }
  return null;
}

function writeCatalogToRedis(products: Product[]): void {
  const redis = getRedis();
  if (!redis || products.length === 0) return;
  void redis
    .set(REDIS_CATALOG_KEY, JSON.stringify(products), { ex: REDIS_CATALOG_TTL_SEC })
    .catch(() => {});
}

export function invalidateCatalogCache(): void {
  _cacheEpoch++;
  _cachedCatalog = null;
  _inflightCatalog = null;
  const redis = getRedis();
  if (redis) {
    void redis.del(REDIS_CATALOG_KEY).catch(() => {});
  }
}

async function fetchStoreCatalogUncached(): Promise<Product[]> {
  const epoch = _cacheEpoch;

  const redisHit = await readCatalogFromRedis();
  if (redisHit) {
    if (epoch === _cacheEpoch) {
      _cachedCatalog = { data: redisHit, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
    }
    return redisHit;
  }

  const sql = getDb();
  if (sql) {
    try {
      const queryPromise = sql`
          WITH color_size_stock AS (
            SELECT
              v.product_id,
              COALESCE(NULLIF(TRIM(v.color), ''), 'Default') AS color,
              v.size,
              SUM(GREATEST(0, COALESCE(i.stock_quantity - COALESCE(i.reserved_quantity, 0), v.stock_quantity, 0)))::int AS avail
            FROM public.product_variants v
            LEFT JOIN public.inventory i ON i.variant_id = v.id
            WHERE v.size IS NOT NULL
              AND UPPER(v.size) NOT IN ('XS', 'XXL', 'XXS', 'XXXL')
              AND v.is_available IS NOT false
            GROUP BY v.product_id, COALESCE(NULLIF(TRIM(v.color), ''), 'Default'), v.size
          ),
          size_stock AS (
            SELECT
              product_id,
              size,
              SUM(avail)::int AS avail
            FROM color_size_stock
            GROUP BY product_id, size
          ),
          prod_stock AS (
            SELECT
              product_id,
              jsonb_object_agg(size, avail) AS live_stock
            FROM size_stock
            GROUP BY product_id
          ),
          color_maps AS (
            SELECT
              product_id,
              color,
              jsonb_object_agg(size, avail) AS size_map
            FROM color_size_stock
            GROUP BY product_id, color
          ),
          prod_color_stock AS (
            SELECT
              product_id,
              jsonb_object_agg(color, size_map) AS color_stock
            FROM color_maps
            GROUP BY product_id
          ),
          prod_variant_weights AS (
            SELECT
              product_id,
              jsonb_object_agg(weight_key, weight_grams) AS variant_weights
            FROM (
              SELECT
                v.product_id,
                COALESCE(NULLIF(TRIM(v.color), ''), 'Default') || '|' || UPPER(TRIM(v.size)) AS weight_key,
                MAX(v.weight_grams)::int AS weight_grams
              FROM public.product_variants v
              WHERE v.size IS NOT NULL
                AND v.weight_grams IS NOT NULL
                AND v.weight_grams > 0
                AND UPPER(v.size) NOT IN ('XS', 'XXL', 'XXS', 'XXXL')
              GROUP BY v.product_id, COALESCE(NULLIF(TRIM(v.color), ''), 'Default'), UPPER(TRIM(v.size))
            ) w
            GROUP BY product_id
          ),
          prod_reviews AS (
            SELECT
              r.product_id,
              COUNT(*)::int AS review_count,
              ROUND(AVG(r.rating)::numeric, 2)::float AS review_avg
            FROM public.product_reviews r
            WHERE r.status = 'approved'
            GROUP BY r.product_id
          )
          SELECT
            p.slug, p.name, p.category_slug, p.tags, p.price, p.mrp,
            p.colors, p.stock, p.images, p.description, p.fabric, p.gsm, p.fit,
            p.is_new, p.sold, p.rank,
            COALESCE(ps.live_stock, p.stock) AS live_stock,
            pcs.color_stock AS color_stock,
            pvw.variant_weights AS variant_weights,
            COALESCE(pr.review_count, 0)::int AS review_count,
            pr.review_avg AS review_avg
          FROM public.products p
          LEFT JOIN prod_stock ps ON ps.product_id = p.id
          LEFT JOIN prod_color_stock pcs ON pcs.product_id = p.id
          LEFT JOIN prod_variant_weights pvw ON pvw.product_id = p.id
          LEFT JOIN prod_reviews pr ON pr.product_id = p.id
          WHERE p.is_published = true
          ORDER BY p.rank ASC
        `;
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Direct DB catalog query timeout")), 2500),
      );
      const rows = await Promise.race([queryPromise, timeoutPromise]);
      if (rows && rows.length > 0) {
        const approvedRows = (rows as unknown as DbProductRow[]).filter(
          (row) =>
            validateApprovedProductCategory(
              row.category_slug || "t-shirts",
              row.name,
              row.description,
            ).valid,
        );
        const mapped = approvedRows.map(mapDbProductToFrontend);
        if (epoch === _cacheEpoch) {
          _cachedCatalog = { data: mapped, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
          writeCatalogToRedis(mapped);
        }
        return mapped;
      }
    } catch (dbErr) {
      console.error(
        "[Catalog ServerFn] Direct DB query fallback note:",
        dbErr instanceof Error ? dbErr.message : dbErr,
      );
    }
  }

  try {
    const restPromise = supabaseAdmin
      .from("products")
      .select(
        "slug, name, category_slug, tags, price, mrp, colors, stock, images, description, fabric, gsm, fit, is_new, sold, rank",
      )
      .eq("is_published", true)
      .order("rank", { ascending: true });
    const restTimeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Supabase REST catalog query timeout")), 2500),
    );
    const { data: dbProducts, error } = await Promise.race([restPromise, restTimeout]);

    if (error || !dbProducts || dbProducts.length === 0) {
      console.warn("[Catalog ServerFn] DB products notice, using fallback catalog:", error);
      return PRODUCTS;
    }

    const approvedRestRows = (dbProducts as unknown as DbProductRow[]).filter(
      (r) =>
        validateApprovedProductCategory(r.category_slug || "t-shirts", r.name, r.description).valid,
    );
    const mapped = approvedRestRows.map(mapDbProductToFrontend);
    if (epoch === _cacheEpoch) {
      _cachedCatalog = { data: mapped, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
      writeCatalogToRedis(mapped);
    }
    return mapped;
  } catch (err) {
    console.warn("[Catalog ServerFn] Unexpected error, using fallback catalog:", err);
    return PRODUCTS;
  }
}

/**
 * Returns all active products directly from Supabase (shared Redis + per-instance hot cache).
 */
export const getStoreCatalogServerFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<Product[]> => {
    const now = Date.now();
    if (_cachedCatalog && _cachedCatalog.expiresAt > now && _cachedCatalog.data.length > 0) {
      return _cachedCatalog.data;
    }
    if (_inflightCatalog) {
      return _inflightCatalog;
    }
    const pending = fetchStoreCatalogUncached().finally(() => {
      if (_inflightCatalog === pending) {
        _inflightCatalog = null;
      }
    });
    _inflightCatalog = pending;
    return pending;
  },
);

/**
 * Returns a single product by slug strictly from Supabase.
 */
export const getProductBySlugServerFn = createServerFn({ method: "POST" })
  .validator((params: { slug: string }) => params)
  .handler(async ({ data }): Promise<Product | null> => {
    // Instant cache hit if catalog is already warm in memory or Redis
    if (_cachedCatalog && _cachedCatalog.expiresAt > Date.now()) {
      const match = _cachedCatalog.data.find((p) => p.slug === data.slug);
      if (match) return match;
    }

    const redisHit = await readCatalogFromRedis();
    if (redisHit) {
      _cachedCatalog = { data: redisHit, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
      const match = redisHit.find((p) => p.slug === data.slug);
      if (match) return match;
    }

    const sql = getDb();
    if (sql) {
      try {
        const [row] = await sql<DbProductRow[]>`
          SELECT
            p.slug, p.name, p.category_slug, p.tags, p.price, p.mrp,
            p.colors, p.stock, p.images, p.description, p.fabric, p.gsm, p.fit,
            p.is_new, p.sold, p.rank,
            (
              SELECT jsonb_object_agg(w.weight_key, w.weight_grams)
              FROM (
                SELECT
                  COALESCE(NULLIF(TRIM(v.color), ''), 'Default') || '|' || UPPER(TRIM(v.size)) AS weight_key,
                  MAX(v.weight_grams)::int AS weight_grams
                FROM public.product_variants v
                WHERE v.product_id = p.id
                  AND v.size IS NOT NULL
                  AND v.weight_grams IS NOT NULL
                  AND v.weight_grams > 0
                  AND UPPER(v.size) NOT IN ('XS', 'XXL', 'XXS', 'XXXL')
                GROUP BY COALESCE(NULLIF(TRIM(v.color), ''), 'Default'), UPPER(TRIM(v.size))
              ) w
            ) AS variant_weights,
            COALESCE(
              (
                SELECT jsonb_object_agg(sz.size, sz.avail)
                FROM (
                  SELECT
                    v.size,
                    SUM(GREATEST(0, COALESCE(i.stock_quantity - COALESCE(i.reserved_quantity, 0), v.stock_quantity, 0)))::int AS avail
                  FROM public.product_variants v
                  LEFT JOIN public.inventory i ON i.variant_id = v.id
                  WHERE v.product_id = p.id
                    AND v.size IS NOT NULL
                    AND UPPER(v.size) NOT IN ('XS', 'XXL', 'XXS', 'XXXL')
                    AND v.is_available IS NOT false
                  GROUP BY v.size
                ) sz
              ),
              p.stock
            ) AS live_stock,
            (
              SELECT jsonb_object_agg(cm.color, cm.size_map)
              FROM (
                SELECT
                  cs.color,
                  jsonb_object_agg(cs.size, cs.avail) AS size_map
                FROM (
                  SELECT
                    COALESCE(NULLIF(TRIM(v.color), ''), 'Default') AS color,
                    v.size,
                    SUM(GREATEST(0, COALESCE(i.stock_quantity - COALESCE(i.reserved_quantity, 0), v.stock_quantity, 0)))::int AS avail
                  FROM public.product_variants v
                  LEFT JOIN public.inventory i ON i.variant_id = v.id
                  WHERE v.product_id = p.id
                    AND v.size IS NOT NULL
                    AND UPPER(v.size) NOT IN ('XS', 'XXL', 'XXS', 'XXXL')
                    AND v.is_available IS NOT false
                  GROUP BY COALESCE(NULLIF(TRIM(v.color), ''), 'Default'), v.size
                ) cs
                GROUP BY cs.color
              ) cm
            ) AS color_stock,
            (
              SELECT COUNT(*)::int
              FROM public.product_reviews r
              WHERE r.product_id = p.id AND r.status = 'approved'
            ) AS review_count,
            (
              SELECT ROUND(AVG(r.rating)::numeric, 2)::float
              FROM public.product_reviews r
              WHERE r.product_id = p.id AND r.status = 'approved'
            ) AS review_avg
          FROM public.products p
          WHERE p.slug = ${data.slug} AND p.is_published = true
          LIMIT 1
        `;
        if (row) {
          if (
            !validateApprovedProductCategory(
              row.category_slug || "t-shirts",
              row.name,
              row.description,
            ).valid
          ) {
            return null;
          }
          return mapDbProductToFrontend(row);
        }
      } catch (dbErr) {
        console.error(
          "[Product Detail ServerFn] Direct DB error, falling back to Supabase client:",
          dbErr,
        );
      }
    }

    try {
      const { data: row, error } = await supabaseAdmin
        .from("products")
        .select(
          "slug, name, category_slug, tags, price, mrp, colors, stock, images, description, fabric, gsm, fit, is_new, sold, rank",
        )
        .eq("slug", data.slug)
        .eq("is_published", true)
        .maybeSingle();

      if (!error && row) {
        const typedRow = row as unknown as DbProductRow;
        if (
          !validateApprovedProductCategory(
            typedRow.category_slug || "t-shirts",
            typedRow.name,
            typedRow.description,
          ).valid
        ) {
          return null;
        }
        return mapDbProductToFrontend(typedRow);
      }
      return getProduct(data.slug) || null;
    } catch (err) {
      console.warn("[Product Detail ServerFn] DB error, checking fallback product:", err);
      return getProduct(data.slug) || null;
    }
  });

interface ProductReviewRow {
  id: string;
  customer_name: string | null;
  rating: number;
  title: string | null;
  review_text: string | null;
  created_at: string | null;
  is_verified_purchase: boolean;
  helpful_votes?: number | null;
}

export interface ProductReviewEligibility {
  canReview: boolean;
  reason: "not_signed_in" | "no_verified_order" | "already_reviewed" | "eligible" | "unavailable";
  eligibleOrderId?: string;
  eligibleOrderItemId?: string;
  eligibleOrderNumber?: string;
  existingReviewStatus?: string;
}

export interface PublicSocialLinks {
  instagram?: string;
  facebook?: string;
  youtube?: string;
  x?: string;
}

const _reviewsCache = new Map<string, { data: ProductReviewRow[]; expiresAt: number }>();
const REVIEWS_CACHE_TTL_MS = 60_000;
const REDIS_REVIEWS_PREFIX = "cavenhusrt:reviews:v2:";
const REDIS_REVIEWS_TTL_SEC = 300;
let _reviewsEpoch = 0;

export function invalidateProductReviewsCache(productSlug?: string): void {
  _reviewsEpoch++;
  if (productSlug) {
    _reviewsCache.delete(productSlug);
    const redis = getRedis();
    if (redis) {
      void redis.del(`${REDIS_REVIEWS_PREFIX}${productSlug}`).catch(() => {});
    }
  } else {
    _reviewsCache.clear();
  }
}

/**
 * Returns customer reviews for a given product (Redis + in-memory cache + single SQL JOIN).
 */
export const getProductReviewsServerFn = createServerFn({ method: "POST" })
  .validator((params: { productSlug: string }) => params)
  .handler(async ({ data }): Promise<ProductReviewRow[]> => {
    const slug = data.productSlug;
    const now = Date.now();
    const memHit = _reviewsCache.get(slug);
    if (memHit && memHit.expiresAt > now) {
      return memHit.data;
    }

    const epoch = _reviewsEpoch;
    const redis = getRedis();
    if (redis) {
      try {
        const res = await Promise.race([
          redis.get<ProductReviewRow[]>(`${REDIS_REVIEWS_PREFIX}${slug}`),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
        ]);
        if (Array.isArray(res)) {
          if (epoch === _reviewsEpoch) {
            _reviewsCache.set(slug, { data: res, expiresAt: Date.now() + REVIEWS_CACHE_TTL_MS });
          }
          return res;
        }
      } catch {
        // Non-fatal: fall through to database
      }
    }

    const cacheAndReturn = (list: ProductReviewRow[]) => {
      if (epoch === _reviewsEpoch) {
        _reviewsCache.set(slug, { data: list, expiresAt: Date.now() + REVIEWS_CACHE_TTL_MS });
        if (redis) {
          void redis
            .set(`${REDIS_REVIEWS_PREFIX}${slug}`, JSON.stringify(list), {
              ex: REDIS_REVIEWS_TTL_SEC,
            })
            .catch(() => {});
        }
      }
      return list;
    };

    const sql = getDb();
    if (sql) {
      try {
        const rows = await Promise.race([
          sql<ProductReviewRow[]>`
            SELECT
              r.id,
              r.customer_name,
              r.rating,
              r.title,
              r.review_text,
              r.created_at,
              COALESCE(r.is_verified_purchase, false) AS is_verified_purchase,
              COALESCE(r.helpful_votes, 0)::int AS helpful_votes
            FROM public.product_reviews r
            JOIN public.products p ON p.id = r.product_id
            WHERE p.slug = ${slug}
              AND p.is_published = true
              AND r.status = 'approved'
            ORDER BY r.created_at DESC
            LIMIT 50
          `,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Product reviews DB timeout")), 2000),
          ),
        ]);
        return cacheAndReturn(Array.isArray(rows) ? rows : []);
      } catch {
        // Fallback to REST client
      }
    }

    try {
      const restResult = await Promise.race([
        (async () => {
          const { data: prod } = await supabaseAdmin
            .from("products")
            .select("id")
            .eq("slug", slug)
            .eq("is_published", true)
            .maybeSingle();

          if (!prod?.id) return [] as ProductReviewRow[];

          const { data: reviews, error } = await supabaseAdmin
            .from("product_reviews")
            .select(
              "id, customer_name, rating, title, review_text, created_at, is_verified_purchase, helpful_votes",
            )
            .eq("product_id", prod.id)
            .eq("status", "approved")
            .order("created_at", { ascending: false })
            .limit(50);

          if (error) return null;
          return (reviews || []) as ProductReviewRow[];
        })(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
      ]);

      if (restResult !== null) {
        return cacheAndReturn(restResult);
      }
      return [];
    } catch {
      return [];
    }
  });

/**
 * Checks whether the signed-in customer holds an unreviewed verified purchase
 * (paid online or delivered order) for this approved Men's T-shirt.
 */
export const getProductReviewEligibilityServerFn = createServerFn({ method: "POST" })
  .validator((params: { authToken?: string | undefined; productSlug: string }) => params)
  .handler(async ({ data }): Promise<ProductReviewEligibility> => {
    const auth = await getAuthenticatedCustomerId(data.authToken);
    if (!auth) {
      return { canReview: false, reason: "not_signed_in" };
    }

    const sql = getDb();
    const custUuid =
      auth.customerUuid &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.customerUuid)
        ? auth.customerUuid
        : null;

    if (sql) {
      try {
        const [prod] = await sql<
          {
            id: string;
            name: string;
            category_slug: string | null;
            description: string | null;
          }[]
        >`
          SELECT id, name, category_slug, description
          FROM public.products
          WHERE slug = ${data.productSlug} AND is_published = true
          LIMIT 1
        `;
        if (
          !prod?.id ||
          !validateApprovedProductCategory(
            prod.category_slug || "t-shirts",
            prod.name,
            prod.description,
          ).valid
        ) {
          return { canReview: false, reason: "unavailable" };
        }

        const purchaseRows = await sql<
          {
            order_id: string;
            order_item_id: string;
            order_number: string | null;
            existing_review_id: string | null;
            existing_review_status: string | null;
          }[]
        >`
          SELECT
            o.id AS order_id,
            oi.id AS order_item_id,
            o.order_number,
            pr.id AS existing_review_id,
            pr.status AS existing_review_status
          FROM public.order_items oi
          JOIN public.orders o ON o.id = oi.order_id
          LEFT JOIN public.product_reviews pr
            ON pr.order_id = o.id
           AND pr.product_id = ${prod.id}::uuid
          WHERE oi.product_id = ${prod.id}::uuid
            AND (
              o.user_id = ${auth.id}
              OR (${custUuid ? sql`o.customer_id = ${custUuid}::uuid` : sql`false`})
            )
            AND lower(coalesce(o.status, '')) NOT IN ('cancelled', 'failed', 'pending_payment')
            AND (
              lower(coalesce(o.status, '')) = 'delivered'
              OR lower(coalesce(o.shipment_status, '')) = 'delivered'
              OR lower(coalesce(o.payment_status, '')) = 'paid'
            )
          ORDER BY (pr.id IS NOT NULL) ASC, o.created_at DESC
          LIMIT 10
        `;

        if (!purchaseRows || purchaseRows.length === 0) {
          return { canReview: false, reason: "no_verified_order" };
        }

        const unreviewed = purchaseRows.find((r) => !r.existing_review_id);
        if (unreviewed) {
          return {
            canReview: true,
            reason: "eligible",
            eligibleOrderId: unreviewed.order_id,
            eligibleOrderItemId: unreviewed.order_item_id,
            ...(unreviewed.order_number ? { eligibleOrderNumber: unreviewed.order_number } : {}),
          };
        }

        return {
          canReview: false,
          reason: "already_reviewed",
          ...(purchaseRows[0]?.existing_review_status
            ? { existingReviewStatus: purchaseRows[0].existing_review_status }
            : {}),
        };
      } catch (err) {
        console.warn("[Review Eligibility] Direct DB fallback:", err);
      }
    }

    const { data: prod } = await supabaseAdmin
      .from("products")
      .select("id, name, category_slug, description")
      .eq("slug", data.productSlug)
      .eq("is_published", true)
      .maybeSingle();

    if (
      !prod?.id ||
      !validateApprovedProductCategory(
        prod.category_slug || "t-shirts",
        prod.name,
        prod.description,
      ).valid
    ) {
      return { canReview: false, reason: "unavailable" };
    }

    const { data: orderItems } = await supabaseAdmin
      .from("order_items")
      .select("id, order_id")
      .eq("product_id", prod.id);

    const candidateOrderIds = (orderItems || []).map((item) => item.order_id);
    if (candidateOrderIds.length === 0) {
      return { canReview: false, reason: "no_verified_order" };
    }

    const { data: orders } = await supabaseAdmin
      .from("orders")
      .select("id, order_number, user_id, customer_id, status, shipment_status, payment_status")
      .in("id", candidateOrderIds);

    const eligibleOrders = (orders || []).filter((o) => {
      const owns = o.user_id === auth.id || (Boolean(custUuid) && o.customer_id === custUuid);
      if (!owns) return false;
      const st = (o.status || "").toLowerCase();
      if (["cancelled", "failed", "pending_payment"].includes(st)) return false;
      return (
        st === "delivered" ||
        (o.shipment_status || "").toLowerCase() === "delivered" ||
        (o.payment_status || "").toLowerCase() === "paid"
      );
    });

    if (eligibleOrders.length === 0) {
      return { canReview: false, reason: "no_verified_order" };
    }

    const { data: existingReviews } = await supabaseAdmin
      .from("product_reviews")
      .select("id, status, order_id, customer_auth_uid")
      .eq("product_id", prod.id);

    const reviewedOrderIds = new Set(
      (existingReviews || [])
        .map((r) => (r as { order_id?: string | null }).order_id)
        .filter((id): id is string => Boolean(id)),
    );
    const unreviewedOrder = eligibleOrders.find((o) => !reviewedOrderIds.has(o.id));
    if (unreviewedOrder) {
      const matchedItem = (orderItems || []).find((i) => i.order_id === unreviewedOrder.id);
      return {
        canReview: true,
        reason: "eligible",
        eligibleOrderId: unreviewedOrder.id,
        ...(matchedItem?.id ? { eligibleOrderItemId: matchedItem.id } : {}),
        ...(unreviewedOrder.order_number
          ? { eligibleOrderNumber: unreviewedOrder.order_number }
          : {}),
      };
    }

    return { canReview: false, reason: "already_reviewed" };
  });

/**
 * Submits a verified-purchase customer review (blocks unverified & duplicate per-order reviews).
 */
export const submitProductReviewServerFn = createServerFn({ method: "POST" })
  .validator(
    (params: {
      authToken?: string | undefined;
      productSlug: string;
      customerName: string;
      rating: number;
      title?: string | undefined;
      reviewText: string;
      customerAuthUid?: string | undefined;
    }) => params,
  )
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data.authToken);
    if (!auth) {
      throw new Error("Please sign in to submit a product review.");
    }

    const customerName = data.customerName.trim().slice(0, 100);
    if (customerName.length < 2) {
      throw new Error("Please enter your name before submitting a review.");
    }

    const reviewText = data.reviewText.trim();
    if (!reviewText || reviewText.length < 3) {
      throw new Error("Please enter a review before submitting.");
    }

    const normalizedRating = Math.min(5, Math.max(1, Math.round(data.rating)));

    let prodId: string | null = null;
    let eligibleOrderId: string | null;
    let eligibleOrderItemId: string | null;
    const custUuid =
      auth.customerUuid &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.customerUuid)
        ? auth.customerUuid
        : null;

    const sql = getDb();
    if (sql) {
      try {
        const [p] = await sql<
          {
            id: string;
            name: string;
            category_slug: string | null;
            description: string | null;
          }[]
        >`
          SELECT id, name, category_slug, description
          FROM public.products
          WHERE slug = ${data.productSlug} AND is_published = true
          LIMIT 1
        `;
        if (p?.id) {
          if (
            !validateApprovedProductCategory(p.category_slug || "t-shirts", p.name, p.description)
              .valid
          ) {
            throw new Error("This product is not eligible for reviews.");
          }
          prodId = p.id;
        }
      } catch (prodErr) {
        if (prodErr instanceof Error && prodErr.message.includes("not eligible")) {
          throw prodErr;
        }
      }
    }

    if (!prodId) {
      const { data: prod } = await supabaseAdmin
        .from("products")
        .select("id, name, category_slug, description")
        .eq("slug", data.productSlug)
        .eq("is_published", true)
        .maybeSingle();
      if (prod?.id) {
        if (
          !validateApprovedProductCategory(
            prod.category_slug || "t-shirts",
            prod.name,
            prod.description,
          ).valid
        ) {
          throw new Error("This product is not eligible for reviews.");
        }
        prodId = prod.id;
      }
    }

    if (!prodId) throw new Error("Product not found");

    // Verify a paid/delivered purchase exists and hasn't already been reviewed for this product
    if (sql) {
      const purchaseRows = await sql<
        {
          order_id: string;
          order_item_id: string;
          existing_review_id: string | null;
        }[]
      >`
        SELECT
          o.id AS order_id,
          oi.id AS order_item_id,
          pr.id AS existing_review_id
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        LEFT JOIN public.product_reviews pr
          ON pr.order_id = o.id
         AND pr.product_id = ${prodId}::uuid
        WHERE oi.product_id = ${prodId}::uuid
          AND (
            o.user_id = ${auth.id}
            OR (${custUuid ? sql`o.customer_id = ${custUuid}::uuid` : sql`false`})
          )
          AND lower(coalesce(o.status, '')) NOT IN ('cancelled', 'failed', 'pending_payment')
          AND (
            lower(coalesce(o.status, '')) = 'delivered'
            OR lower(coalesce(o.shipment_status, '')) = 'delivered'
            OR lower(coalesce(o.payment_status, '')) = 'paid'
          )
        ORDER BY (pr.id IS NOT NULL) ASC, o.created_at DESC
        LIMIT 10
      `;

      if (!purchaseRows || purchaseRows.length === 0) {
        throw new Error(
          "Only verified buyers who have completed payment or received this Men's T-shirt can leave a review.",
        );
      }

      const unreviewed = purchaseRows.find((r) => !r.existing_review_id);
      if (!unreviewed) {
        throw new Error("You have already submitted a review for your order of this T-shirt.");
      }

      eligibleOrderId = unreviewed.order_id;
      eligibleOrderItemId = unreviewed.order_item_id;

      try {
        const [inserted] = await sql<{ id: string }[]>`
          INSERT INTO public.product_reviews (
            product_id, customer_id, customer_name, customer_auth_uid,
            order_id, order_item_id,
            rating, title, review_text, is_verified_purchase, status
          ) VALUES (
            ${prodId}::uuid,
            ${custUuid ? sql`${custUuid}::uuid` : null},
            ${customerName},
            ${auth.id},
            ${eligibleOrderId}::uuid,
            ${eligibleOrderItemId}::uuid,
            ${normalizedRating},
            ${data.title?.trim().slice(0, 120) || null},
            ${reviewText.slice(0, 2000)},
            true,
            'pending'
          ) RETURNING id
        `;
        if (inserted?.id) {
          return { success: true, id: inserted.id, status: "pending" as const };
        }
      } catch (dbErr) {
        const pgErr = dbErr as { code?: string };
        if (pgErr?.code === "23505") {
          throw new Error("You have already submitted a review for this order.", { cause: dbErr });
        }
        console.warn("[Submit Review] Direct DB notice, falling back to REST:", dbErr);
      }
    } else {
      const { data: orderItems } = await supabaseAdmin
        .from("order_items")
        .select("id, order_id")
        .eq("product_id", prodId);
      const orderIds = (orderItems || []).map((i) => i.order_id);
      if (orderIds.length === 0) {
        throw new Error(
          "Only verified buyers who have completed payment or received this Men's T-shirt can leave a review.",
        );
      }
      const { data: orders } = await supabaseAdmin
        .from("orders")
        .select("id, user_id, customer_id, status, shipment_status, payment_status")
        .in("id", orderIds);

      const eligibleOrders = (orders || []).filter((o) => {
        const owns = o.user_id === auth.id || (Boolean(custUuid) && o.customer_id === custUuid);
        if (!owns) return false;
        const st = (o.status || "").toLowerCase();
        if (["cancelled", "failed", "pending_payment"].includes(st)) return false;
        return (
          st === "delivered" ||
          (o.shipment_status || "").toLowerCase() === "delivered" ||
          (o.payment_status || "").toLowerCase() === "paid"
        );
      });

      if (eligibleOrders.length === 0) {
        throw new Error(
          "Only verified buyers who have completed payment or received this Men's T-shirt can leave a review.",
        );
      }

      const { data: existingReviews } = await supabaseAdmin
        .from("product_reviews")
        .select("order_id")
        .eq("product_id", prodId);
      const reviewedIds = new Set(
        (existingReviews || [])
          .map((r) => (r as { order_id?: string | null }).order_id)
          .filter((id): id is string => Boolean(id)),
      );
      const unreviewed = eligibleOrders.find((o) => !reviewedIds.has(o.id));
      if (!unreviewed) {
        throw new Error("You have already submitted a review for your order of this T-shirt.");
      }
      eligibleOrderId = unreviewed.id;
      eligibleOrderItemId =
        (orderItems || []).find((i) => i.order_id === unreviewed.id)?.id || null;
    }

    const { data: inserted, error } = await supabaseAdmin
      .from("product_reviews")
      .insert({
        product_id: prodId,
        customer_id: auth.customerUuid || null,
        customer_name: customerName,
        customer_auth_uid: auth.id,
        order_id: eligibleOrderId,
        order_item_id: eligibleOrderItemId,
        rating: normalizedRating,
        title: data.title?.trim().slice(0, 120) || null,
        review_text: reviewText.slice(0, 2000),
        is_verified_purchase: true,
        status: "pending",
      } as never)
      .select("id")
      .single();

    if (error) {
      if (error.code === "23505") {
        throw new Error("You have already submitted a review for this order.");
      }
      throw new Error(error.message);
    }
    return { success: true, id: inserted.id, status: "pending" as const };
  });

function filterApprovedStoreBanners<
  T extends {
    title?: string | null;
    subtitle?: string | null;
    link_url?: string | null;
    image_url?: string | null;
  },
>(rows: T[]): T[] {
  return rows.filter(
    (b) => !hasProhibitedApparelTerms(b.title, b.subtitle, b.link_url, b.image_url),
  );
}

/**
 * Returns active store promotional banners (Men's T-shirts only).
 */
export const getStoreBannersServerFn = createServerFn({ method: "GET" }).handler(async () => {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`
        SELECT * FROM public.banners WHERE is_active = true ORDER BY sort_order ASC
      `;
      if (rows) {
        return filterApprovedStoreBanners(
          Array.from(rows) as Array<{
            title?: string | null;
            subtitle?: string | null;
            link_url?: string | null;
            image_url?: string | null;
          }>,
        );
      }
    } catch {
      // Fallback to REST
    }
  }

  try {
    const { data: banners, error } = await supabaseAdmin
      .from("banners")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (error) return [];
    return filterApprovedStoreBanners(banners || []);
  } catch {
    return [];
  }
});

let _cachedSocialLinks: { data: PublicSocialLinks; expiresAt: number } | null = null;
const SOCIAL_CACHE_TTL_MS = 60_000;

export function invalidateSocialSettingsCache(): void {
  _cachedSocialLinks = null;
}

export function sanitizePublicSocialUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function normalizePublicSocialLinks(raw: unknown): PublicSocialLinks {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const out: PublicSocialLinks = {};
  const instagram =
    typeof obj["instagram"] === "string" ? sanitizePublicSocialUrl(obj["instagram"]) : undefined;
  const facebook =
    typeof obj["facebook"] === "string" ? sanitizePublicSocialUrl(obj["facebook"]) : undefined;
  const youtube =
    typeof obj["youtube"] === "string" ? sanitizePublicSocialUrl(obj["youtube"]) : undefined;
  const x = typeof obj["x"] === "string" ? sanitizePublicSocialUrl(obj["x"]) : undefined;
  if (instagram) out.instagram = instagram;
  if (facebook) out.facebook = facebook;
  if (youtube) out.youtube = youtube;
  if (x) out.x = x;
  return out;
}

/**
 * Returns configured official HTTPS social profile URLs from public.site_settings ('social').
 * Returns empty object when none are configured so storefront never renders fake handles.
 */
export const getPublicSiteSocialConfigServerFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicSocialLinks> => {
    const now = Date.now();
    if (_cachedSocialLinks && _cachedSocialLinks.expiresAt > now) {
      return _cachedSocialLinks.data;
    }

    const sql = getDb();
    if (sql) {
      try {
        const [row] = await sql<{ value: unknown }[]>`
          SELECT value FROM public.site_settings WHERE key = 'social' LIMIT 1
        `;
        const links = normalizePublicSocialLinks(row?.value);
        _cachedSocialLinks = { data: links, expiresAt: Date.now() + SOCIAL_CACHE_TTL_MS };
        return links;
      } catch {
        // Fallback to REST
      }
    }

    try {
      const { data } = await supabaseAdmin
        .from("site_settings")
        .select("value")
        .eq("key", "social")
        .maybeSingle();
      const links = normalizePublicSocialLinks(data?.value);
      _cachedSocialLinks = { data: links, expiresAt: Date.now() + SOCIAL_CACHE_TTL_MS };
      return links;
    } catch {
      return {};
    }
  },
);
