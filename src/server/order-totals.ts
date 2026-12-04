import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import {
  calculateOrderPricingPaise,
  validateCatalogProductPricing,
  validateCouponRuleSafety,
  type CouponPricingRule,
} from "@/lib/pricing";
import {
  validateAllowedOrderSizes,
  validateApprovedProductCategory,
  type Size,
} from "@/lib/products";
import { getDb } from "@/server/db";
import { parseStockMap, releaseExpiredInventoryReservations } from "./inventory";
import { logStructuredServerError } from "./logger";

export interface OrderTotalsCartItemInput {
  slug: string;
  size: Size;
  color: string;
  qty: number;
}

/**
 * Recalculates order subtotal, discount, shipping and total strictly from Supabase database.
 * Queries current active prices, inventory stock and validates coupons against real database records.
 * Never trusts client prices or fake static product data!
 */
export async function calculateOrderTotals(
  cart: OrderTotalsCartItemInput[],
  couponCode: string | null,
  shippingFeeRupeesOverride?: number | undefined,
) {
  validateAllowedOrderSizes(cart);

  for (const item of cart) {
    if (!Number.isInteger(item.qty) || item.qty <= 0) {
      throw new Error(`Invalid quantity requested for "${item.slug}".`);
    }
  }

  const itemsWithDetails: Array<{
    productId?: string | undefined;
    variantId?: string | undefined;
    slug: string;
    name: string;
    size: string;
    color: string;
    price: number;
    qty: number;
    image: string | null;
  }> = [];

  await releaseExpiredInventoryReservations(false);

  const uniqueSlugs = [...new Set(cart.map((item) => item.slug).filter(Boolean))];
  const sql = getDb();

  let dbProducts: Array<{
    id: string;
    slug: string;
    name: string;
    category_slug: string | null;
    description: string | null;
    price: number;
    mrp: number | null;
    stock: Json;
    is_published: boolean | null;
    images: string[] | null;
  }> = [];
  const variantsByProductId = new Map<
    string,
    Array<{
      id: string;
      size: string;
      color: string | null;
      stock_quantity: number | null;
      additional_price: number | null;
    }>
  >();
  const inventoryByVariantId = new Map<
    string,
    { stock_quantity: number | null; reserved_quantity: number | null }
  >();

  let shouldFallbackToRest = !sql;
  if (sql) {
    try {
      const prods = uniqueSlugs.length
        ? await sql<typeof dbProducts>`
            SELECT id, slug, name, category_slug, description, price, mrp, stock, is_published, images
            FROM public.products
            WHERE slug = ANY(${uniqueSlugs}) AND is_published = true
          `
        : [];
      dbProducts = Array.from(prods || []);
      const productIds = dbProducts.map((p) => p.id);
      if (productIds.length > 0) {
        const [allVariants, allInv] = await Promise.all([
          sql<
            Array<{
              id: string;
              product_id: string | null;
              size: string;
              color: string | null;
              stock_quantity: number | null;
              additional_price: number | null;
            }>
          >`
            SELECT id, product_id, size, color, stock_quantity, additional_price
            FROM public.product_variants
            WHERE product_id = ANY(${productIds})
          `,
          sql<
            Array<{
              variant_id: string | null;
              stock_quantity: number | null;
              reserved_quantity: number | null;
            }>
          >`
            SELECT variant_id, stock_quantity, reserved_quantity
            FROM public.inventory
            WHERE product_id = ANY(${productIds})
          `,
        ]);

        for (const v of allVariants || []) {
          if (!v.product_id) continue;
          const list = variantsByProductId.get(v.product_id) || [];
          list.push(v);
          variantsByProductId.set(v.product_id, list);
        }

        for (const inv of allInv || []) {
          if (!inv.variant_id) continue;
          inventoryByVariantId.set(inv.variant_id, {
            stock_quantity: inv.stock_quantity,
            reserved_quantity: inv.reserved_quantity,
          });
        }
      }
    } catch (dbErr) {
      console.warn("[Checkout Totals] Direct DB notice, falling back to REST:", dbErr);
      dbProducts = [];
      variantsByProductId.clear();
      inventoryByVariantId.clear();
      shouldFallbackToRest = true;
    }
  }

  if (dbProducts.length === 0 && shouldFallbackToRest) {
    const { data: restProducts, error: prodBatchErr } = await supabaseAdmin
      .from("products")
      .select("id, slug, name, category_slug, description, price, mrp, stock, is_published, images")
      .in("slug", uniqueSlugs)
      .eq("is_published", true);

    if (prodBatchErr) {
      throw new Error("Could not load products for checkout right now. Please try again.");
    }

    dbProducts = restProducts || [];
    const productIds = dbProducts.map((p) => p.id);

    if (productIds.length > 0) {
      const [{ data: allVariants }, { data: allInv }] = await Promise.all([
        supabaseAdmin
          .from("product_variants")
          .select("id, product_id, size, color, stock_quantity, additional_price")
          .in("product_id", productIds),
        supabaseAdmin
          .from("inventory")
          .select("variant_id, stock_quantity, reserved_quantity")
          .in("product_id", productIds),
      ]);

      for (const v of allVariants || []) {
        if (!v.product_id) continue;
        const list = variantsByProductId.get(v.product_id) || [];
        list.push(v);
        variantsByProductId.set(v.product_id, list);
      }

      for (const inv of allInv || []) {
        if (!inv.variant_id) continue;
        inventoryByVariantId.set(inv.variant_id, {
          stock_quantity: inv.stock_quantity,
          reserved_quantity: inv.reserved_quantity,
        });
      }
    }
  }

  const productBySlug = new Map(dbProducts.map((p) => [p.slug, p]));

  for (const item of cart) {
    const dbProd = productBySlug.get(item.slug);
    if (!dbProd) {
      throw new Error(`Product "${item.slug}" is no longer available in the store catalog.`);
    }

    const categoryCheck = validateApprovedProductCategory(
      dbProd.category_slug || "t-shirts",
      dbProd.name,
      dbProd.description,
    );
    if (!categoryCheck.valid) {
      throw new Error(
        `"${dbProd.name}" is unavailable (${categoryCheck.reason || "Men's T-shirts only"}).`,
      );
    }

    const allProductVariants = variantsByProductId.get(dbProd.id) || [];
    const prodVariants = allProductVariants.filter((v) => v.size === item.size);
    const cleanColor = item.color?.trim().toLowerCase() || "";
    const matchedVariant = cleanColor
      ? prodVariants.find((v) => (v.color || "").trim().toLowerCase() === cleanColor)
      : prodVariants[0];

    if (allProductVariants.length > 0 && !matchedVariant) {
      throw new Error(
        `Requested variant (${item.size}${item.color ? `, ${item.color}` : ""}) for "${dbProd.name}" is not available.`,
      );
    }

    let available: number;
    const variantId: string | null = matchedVariant?.id ?? null;

    if (matchedVariant) {
      const inv = inventoryByVariantId.get(matchedVariant.id);
      const totalStock = inv
        ? Number(inv.stock_quantity) || 0
        : Number(matchedVariant.stock_quantity) || 0;
      const reserved = inv ? Number(inv.reserved_quantity) || 0 : 0;
      available = Math.max(0, totalStock - reserved);
    } else {
      available = parseStockMap(dbProd.stock)[item.size] ?? 0;
    }

    if (available < item.qty) {
      throw new Error(
        `Insufficient inventory for "${dbProd.name}" (${item.size}${item.color ? `, ${item.color}` : ""}). Available: ${available}, requested: ${item.qty}`,
      );
    }

    const priceCheck = validateCatalogProductPricing({
      price: dbProd.price,
      mrp: dbProd.mrp,
    });
    if (!priceCheck.valid) {
      throw new Error(
        `"${dbProd.name}" is temporarily unavailable due to a pricing verification check.`,
      );
    }

    const variantAddon = Number(matchedVariant?.additional_price) || 0;
    if (variantAddon < 0) {
      throw new Error(
        `"${dbProd.name}" variant pricing is temporarily unavailable due to a verification check.`,
      );
    }
    const effectivePriceCheck =
      variantAddon > 0
        ? validateCatalogProductPricing({
            price: priceCheck.normalizedPrice + variantAddon,
            mrp: dbProd.mrp ? dbProd.mrp + variantAddon : dbProd.mrp,
          })
        : priceCheck;
    if (!effectivePriceCheck.valid) {
      throw new Error(
        `"${dbProd.name}" is temporarily unavailable due to a pricing verification check.`,
      );
    }

    const price = effectivePriceCheck.normalizedPrice;

    itemsWithDetails.push({
      productId: dbProd.id,
      variantId: variantId || undefined,
      slug: dbProd.slug,
      name: dbProd.name,
      size: item.size,
      color: item.color,
      price,
      qty: item.qty,
      image: (dbProd.images && dbProd.images[0]) || null,
    });
  }

  // 2. Validate coupon strictly from Supabase coupons table
  let couponRule: CouponPricingRule | null = null;
  const cleanCode = couponCode?.trim().toUpperCase() || null;

  if (cleanCode) {
    let couponRow: {
      code: string;
      discount_type: string;
      discount_value: number;
      min_order_value: number | null;
      max_discount: number | null;
      expires_at: string | null;
      usage_limit: number | null;
      times_used: number | null;
    } | null = null;

    if (sql) {
      try {
        const [row] = await sql<Array<NonNullable<typeof couponRow>>>`
          SELECT code, discount_type, discount_value, min_order_value, max_discount, expires_at, usage_limit, times_used
          FROM public.coupons
          WHERE upper(code) = ${cleanCode} AND is_active = true
          LIMIT 1
        `;
        couponRow = row || null;
      } catch (couponErr) {
        await logStructuredServerError({
          source: "checkout",
          action: "load_coupon",
          targetId: cleanCode,
          error: couponErr,
        });
        throw new Error("Could not verify coupon code right now. Please try again.", {
          cause: couponErr,
        });
      }
    } else {
      const { data: restCoupon, error: couponErr } = await supabaseAdmin
        .from("coupons")
        .select("*")
        .ilike("code", cleanCode)
        .eq("is_active", true)
        .maybeSingle();

      if (couponErr) {
        await logStructuredServerError({
          source: "checkout",
          action: "load_coupon",
          targetId: cleanCode,
          error: couponErr,
        });
        throw new Error("Could not verify coupon code right now. Please try again.");
      }
      couponRow = restCoupon;
    }

    if (!couponRow) {
      throw new Error(`Coupon code "${cleanCode}" is invalid or inactive.`);
    }

    const now = new Date();
    const notExpired = !couponRow.expires_at || new Date(couponRow.expires_at) > now;
    const underUsageLimit =
      !couponRow.usage_limit || (couponRow.times_used || 0) < couponRow.usage_limit;

    if (!notExpired) {
      throw new Error(`Coupon code "${cleanCode}" has expired.`);
    }
    if (!underUsageLimit) {
      throw new Error(`Coupon code "${cleanCode}" has reached its redemption limit.`);
    }

    couponRule = {
      code: couponRow.code,
      discountType: couponRow.discount_type === "fixed" ? "fixed" : "percentage",
      discountValue: Number(couponRow.discount_value) || 0,
      minOrderValue: couponRow.min_order_value,
      maxDiscount: couponRow.max_discount,
    };

    const couponSafety = validateCouponRuleSafety(couponRule);
    if (!couponSafety.safe) {
      throw new Error(
        `Coupon code "${couponRow.code}" is temporarily disabled pending verification.`,
      );
    }
  }

  // 3. Single integer-paise calculation engine aligned 1:1 with UI and Razorpay
  const pricing = calculateOrderPricingPaise({
    items: itemsWithDetails.map((item) => ({ price: item.price, qty: item.qty })),
    couponCode: cleanCode,
    couponRule,
    shippingFeeRupeesOverride,
  });

  if (cleanCode && pricing.couponRejectionReason) {
    throw new Error(pricing.couponRejectionReason);
  }

  return {
    subtotal: pricing.subtotal,
    discount: pricing.discount,
    shippingFee: pricing.shipping,
    taxes: pricing.taxes,
    total: pricing.total,
    totalPaise: pricing.totalPaise,
    appliedCouponCode: pricing.appliedCouponCode,
    itemsWithDetails,
  };
}
