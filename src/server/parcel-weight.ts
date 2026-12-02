import { PRODUCTS, getAllProducts } from "@/lib/products";
import {
  DEFAULT_PACKAGING_WEIGHT_GRAMS,
  calculateParcelWeightBreakdown,
  type ParcelLineItemInput,
  type ParcelWeightBreakdown,
} from "@/lib/weights";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";

export interface OrderParcelWeightItemInput {
  productId?: string | undefined;
  product_id?: string | undefined;
  slug?: string | undefined;
  productSlug?: string | undefined;
  product_slug?: string | undefined;
  name?: string | undefined;
  title?: string | undefined;
  size?: string | null | undefined;
  color?: string | null | undefined;
  qty?: number | undefined;
  quantity?: number | undefined;
  gsm?: number | null | undefined;
  weightGrams?: number | null | undefined;
  weight_grams?: number | null | undefined;
  fabric?: string | null | undefined;
  category?: string | null | undefined;
  fit?: string | null | undefined;
}

interface DbProductWeightRow {
  id: string;
  slug: string;
  name: string;
  category_slug: string | null;
  fabric: string | null;
  gsm: number | null;
  fit: string | null;
}

interface DbVariantWeightRow {
  id: string;
  product_id: string | null;
  size: string;
  color: string | null;
  gsm: number | null;
  weight_grams: number | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves authoritative per-item garment weights from Supabase (products + product_variants)
 * using product ID, slug, name, GSM, size, and colour, then combines with actual packaging weight.
 */
export async function resolveServerOrderParcelWeight(params: {
  items: ReadonlyArray<OrderParcelWeightItemInput>;
  packagingWeightGrams?: number | null | undefined;
  baseDimensionsCm?: { lengthCm?: number; breadthCm?: number; heightCm?: number } | undefined;
  dimensionsCm?: { lengthCm: number; breadthCm: number; heightCm: number } | undefined;
  courierMinSlabKg?: number | null | undefined;
  fallbackItemWeightGrams?: number | undefined;
}): Promise<ParcelWeightBreakdown> {
  const normalizedItems = params.items.map((item) => {
    const productId = (item.productId || item.product_id || "").trim() || undefined;
    const slug = (item.slug || item.productSlug || item.product_slug || "").trim() || undefined;
    const name = (item.name || item.title || "").trim() || undefined;
    const qty = Math.max(1, Math.round(Number(item.qty ?? item.quantity ?? 1) || 1));
    const explicitWeight = item.weightGrams !== undefined ? item.weightGrams : item.weight_grams;
    return {
      productId,
      slug,
      name,
      size: item.size?.trim() || undefined,
      color: item.color?.trim() || undefined,
      qty,
      gsm: item.gsm ?? undefined,
      explicitWeightGrams: explicitWeight ?? undefined,
      fabric: item.fabric ?? undefined,
      category: item.category ?? undefined,
      fit: item.fit ?? undefined,
    };
  });

  const productIds = [
    ...new Set(
      normalizedItems
        .map((i) => i.productId)
        .filter((v): v is string => Boolean(v && UUID_RE.test(v))),
    ),
  ];
  const slugs = [
    ...new Set(normalizedItems.map((i) => i.slug).filter((v): v is string => Boolean(v))),
  ];
  const lowerNames = [
    ...new Set(
      normalizedItems.map((i) => i.name?.toLowerCase()).filter((v): v is string => Boolean(v)),
    ),
  ];

  let dbProducts: DbProductWeightRow[] = [];
  let dbVariants: DbVariantWeightRow[] = [];

  const sql = getDb();
  if (sql && (productIds.length > 0 || slugs.length > 0 || lowerNames.length > 0)) {
    try {
      const prodRows = await sql<DbProductWeightRow[]>`
        SELECT id, slug, name, category_slug, fabric, gsm, fit
        FROM public.products
        WHERE (${productIds.length > 0 ? sql`id = ANY(${productIds}::uuid[])` : sql`false`})
           OR (${slugs.length > 0 ? sql`slug = ANY(${slugs})` : sql`false`})
           OR (${lowerNames.length > 0 ? sql`lower(name) = ANY(${lowerNames})` : sql`false`})
      `;
      dbProducts = Array.from(prodRows || []);
      const foundIds = dbProducts.map((p) => p.id).filter(Boolean);
      if (foundIds.length > 0) {
        const varRows = await sql<DbVariantWeightRow[]>`
          SELECT id, product_id, size, color, gsm, weight_grams
          FROM public.product_variants
          WHERE product_id = ANY(${foundIds}::uuid[])
        `;
        dbVariants = Array.from(varRows || []);
      }
    } catch {
      // Fall back gracefully below
      dbProducts = [];
      dbVariants = [];
    }
  } else if (!sql && (productIds.length > 0 || slugs.length > 0 || lowerNames.length > 0)) {
    try {
      const prodQuery = supabaseAdmin
        .from("products")
        .select("id, slug, name, category_slug, fabric, gsm, fit") as unknown as {
        in?: (col: string, vals: string[]) => Promise<{ data?: DbProductWeightRow[] }>;
      } & PromiseLike<{ data?: DbProductWeightRow[] }>;

      const prodRes =
        slugs.length > 0 && productIds.length === 0 && typeof prodQuery.in === "function"
          ? await prodQuery.in("slug", slugs)
          : await prodQuery;

      const rawProducts = Array.isArray(prodRes?.data) ? prodRes.data : [];
      dbProducts = rawProducts.filter(
        (p) =>
          (p.id && productIds.includes(p.id)) ||
          (p.slug && slugs.includes(p.slug)) ||
          (p.name && lowerNames.includes(p.name.toLowerCase())),
      );
      const foundIds = dbProducts.map((p) => p.id).filter(Boolean);
      if (foundIds.length > 0) {
        const varQuery = supabaseAdmin
          .from("product_variants")
          .select("id, product_id, size, color, gsm, weight_grams") as unknown as {
          in?: (col: string, vals: string[]) => Promise<{ data?: DbVariantWeightRow[] }>;
        } & PromiseLike<{ data?: DbVariantWeightRow[] }>;
        const varRes =
          typeof varQuery.in === "function"
            ? await varQuery.in("product_id", foundIds)
            : await varQuery;
        const rawVars = Array.isArray(varRes?.data) ? varRes.data : [];
        dbVariants = rawVars.filter((v) => v.product_id && foundIds.includes(v.product_id));
      }
    } catch {
      dbProducts = [];
      dbVariants = [];
    }
  }

  const catalogList = getAllProducts();
  const staticList = catalogList.length > 0 ? catalogList : PRODUCTS;

  const lineInputs: ParcelLineItemInput[] = normalizedItems.map((item) => {
    const dbProduct =
      (item.productId ? dbProducts.find((p) => p.id === item.productId) : undefined) ||
      (item.slug ? dbProducts.find((p) => p.slug === item.slug) : undefined) ||
      (item.name
        ? dbProducts.find((p) => p.name.toLowerCase() === item.name!.toLowerCase())
        : undefined);

    const staticProduct =
      (item.slug ? staticList.find((p) => p.slug === item.slug) : undefined) ||
      (dbProduct?.slug ? staticList.find((p) => p.slug === dbProduct.slug) : undefined) ||
      (item.name
        ? staticList.find((p) => p.name.toLowerCase() === item.name!.toLowerCase())
        : undefined);

    const cleanSize = item.size?.trim().toUpperCase() || "";
    const cleanColor = item.color?.trim().toLowerCase() || "";

    const productVariants = dbProduct
      ? dbVariants.filter((v) => v.product_id === dbProduct.id)
      : [];
    const matchingSizeVariants = cleanSize
      ? productVariants.filter((v) => v.size.trim().toUpperCase() === cleanSize)
      : [];
    const matchedVariant =
      (cleanColor
        ? matchingSizeVariants.find((v) => (v.color || "").trim().toLowerCase() === cleanColor)
        : undefined) ?? matchingSizeVariants[0];

    const staticVariantWeight =
      cleanSize && staticProduct?.variantWeights
        ? ((item.color
            ? staticProduct.variantWeights[`${item.color.trim()}|${cleanSize}`]
            : undefined) ?? staticProduct.variantWeights[cleanSize])
        : undefined;

    return {
      productId: dbProduct?.id || item.productId,
      slug: dbProduct?.slug || staticProduct?.slug || item.slug,
      name: dbProduct?.name || staticProduct?.name || item.name || item.slug || "Apparel",
      size: item.size,
      color: item.color,
      qty: item.qty,
      explicitWeightGrams:
        item.explicitWeightGrams ?? matchedVariant?.weight_grams ?? staticVariantWeight,
      gsm: item.gsm ?? matchedVariant?.gsm ?? dbProduct?.gsm ?? staticProduct?.gsm,
      fabric: item.fabric ?? dbProduct?.fabric ?? staticProduct?.fabric,
      category: item.category ?? dbProduct?.category_slug ?? staticProduct?.category,
      fit: item.fit ?? dbProduct?.fit ?? staticProduct?.fit,
    };
  });

  return calculateParcelWeightBreakdown({
    items: lineInputs,
    packagingWeightGrams:
      params.packagingWeightGrams !== undefined && params.packagingWeightGrams !== null
        ? params.packagingWeightGrams
        : DEFAULT_PACKAGING_WEIGHT_GRAMS,
    baseDimensionsCm: params.baseDimensionsCm,
    dimensionsCm: params.dimensionsCm,
    courierMinSlabKg: params.courierMinSlabKg,
    fallbackItemWeightGrams: params.fallbackItemWeightGrams,
  });
}
