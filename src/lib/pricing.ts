export const FREE_SHIPPING_THRESHOLD = 1699;
export const SHIPPING_FEE = 99;
export const FREE_SHIPPING_THRESHOLD_PAISE = FREE_SHIPPING_THRESHOLD * 100;
export const SHIPPING_FEE_PAISE = SHIPPING_FEE * 100;

export const MIN_SAFE_PRODUCT_PRICE_INR = 99;
export const MAX_SAFE_DISCOUNT_PERCENT = 85;
export const MAX_SAFE_COUPON_PERCENT = 85;

export interface CatalogPriceIntegrity {
  valid: boolean;
  reason: string | null;
  normalizedPrice: number;
  normalizedMrp: number;
  discountPercent: number;
}

/**
 * Guards catalog items against ₹0/₹1 test pricing, NaN/negative amounts, inverted MRP (`price > mrp`),
 * and improbable extreme markdowns (`>= 85% OFF`, e.g. 100% OFF).
 */
export function validateCatalogProductPricing(params: {
  price: unknown;
  mrp?: unknown;
}): CatalogPriceIntegrity {
  const price = Number(params.price);
  if (!Number.isFinite(price) || price <= 0) {
    return {
      valid: false,
      reason: "Invalid or missing product price.",
      normalizedPrice: 0,
      normalizedMrp: 0,
      discountPercent: 0,
    };
  }
  if (price < MIN_SAFE_PRODUCT_PRICE_INR) {
    return {
      valid: false,
      reason: `Suspiciously low item price (₹${Math.round(price)} < ₹${MIN_SAFE_PRODUCT_PRICE_INR} minimum) requires verification.`,
      normalizedPrice: price,
      normalizedMrp: price,
      discountPercent: 0,
    };
  }

  const hasExplicitMrp =
    params.mrp !== undefined && params.mrp !== null && String(params.mrp).trim() !== "";
  const mrp = hasExplicitMrp ? Number(params.mrp) : price;
  if (!Number.isFinite(mrp) || mrp <= 0) {
    return {
      valid: false,
      reason: "Invalid product MRP.",
      normalizedPrice: price,
      normalizedMrp: 0,
      discountPercent: 0,
    };
  }
  if (price > mrp) {
    return {
      valid: false,
      reason: `Selling price (₹${price}) exceeds MRP (₹${mrp}).`,
      normalizedPrice: price,
      normalizedMrp: mrp,
      discountPercent: 0,
    };
  }

  const pct = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
  if (pct >= MAX_SAFE_DISCOUNT_PERCENT) {
    return {
      valid: false,
      reason: `Implausible discount (${pct}% OFF >= ${MAX_SAFE_DISCOUNT_PERCENT}% limit) requires verification.`,
      normalizedPrice: price,
      normalizedMrp: mrp,
      discountPercent: pct,
    };
  }

  return {
    valid: true,
    reason: null,
    normalizedPrice: price,
    normalizedMrp: mrp,
    discountPercent: pct,
  };
}

/**
 * Guards promo coupons against zero/negative rules or 90–100% test coupons that bypass checkout payment.
 */
export function validateCouponRuleSafety(
  rule: Pick<CouponPricingRule, "discountType" | "discountValue"> | null | undefined,
): { safe: boolean; reason: string | null } {
  if (!rule) return { safe: false, reason: "Missing coupon rule." };
  const val = Number(rule.discountValue);
  if (!Number.isFinite(val) || val <= 0) {
    return { safe: false, reason: "Coupon discount value must be greater than zero." };
  }
  if (rule.discountType === "percentage" && val > MAX_SAFE_COUPON_PERCENT) {
    return {
      safe: false,
      reason: `Coupon discount (${val}%) exceeds the safe storefront limit (${MAX_SAFE_COUPON_PERCENT}%).`,
    };
  }
  return { safe: true, reason: null };
}

export interface CouponPricingRule {
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  minOrderValue?: number | null | undefined;
  maxDiscount?: number | null | undefined;
  label?: string | undefined;
}

export const COUPONS: Record<string, { percent: number; label: string; minOrderValue?: number }> = {
  CAVEN10: { percent: 10, label: "10% off orders ₹1,500+", minOrderValue: 1500 },
};

export interface PricedLineItem {
  price: number;
  qty: number;
}

export interface OrderPricingBreakdown {
  subtotalPaise: number;
  discountPaise: number;
  afterDiscountPaise: number;
  shippingPaise: number;
  codFeePaise: number;
  taxPaise: number;
  totalPaise: number;
  subtotal: number;
  discount: number;
  shipping: number;
  codFee: number;
  taxes: number;
  total: number;
  appliedCouponCode: string | null;
  couponRejectionReason: string | null;
}

/** Converts INR rupees to integer paise without floating-point drift. */
export function toPaise(rupees: number): number {
  const safe = Number(rupees);
  if (!Number.isFinite(safe) || safe <= 0) return 0;
  return Math.round(safe * 100);
}

/** Converts integer paise back to whole INR rupees matching persisted integer totals. */
export function fromPaise(paise: number): number {
  const safe = Number(paise);
  if (!Number.isFinite(safe) || safe <= 0) return 0;
  return Math.round(safe / 100);
}

/**
 * Single integer-paise pricing calculator shared by cart, direct Buy Now checkout,
 * server-side order verification, and Razorpay payment initialization.
 */
export function calculateOrderPricingPaise(params: {
  items?: ReadonlyArray<PricedLineItem> | undefined;
  subtotalRupees?: number | undefined;
  couponCode?: string | null | undefined;
  couponRule?: CouponPricingRule | null | undefined;
  shippingFeeRupeesOverride?: number | undefined;
  codFeeRupees?: number | undefined;
  taxRateBps?: number | undefined;
}): OrderPricingBreakdown {
  const rawSubtotalPaise = params.items
    ? params.items.reduce((sum, item) => {
        const unitPaise = toPaise(item.price);
        const qty = Math.max(0, Math.floor(Number(item.qty) || 0));
        return sum + unitPaise * qty;
      }, 0)
    : toPaise(params.subtotalRupees ?? 0);

  // Align subtotal to whole INR paise multiples so DB integer columns match paise / 100 1:1.
  const subtotalPaise = Math.round(rawSubtotalPaise / 100) * 100;
  const subtotal = fromPaise(subtotalPaise);

  let discountPaise = 0;
  let appliedCouponCode: string | null = null;
  let couponRejectionReason: string | null = null;

  const normalizedCode = params.couponCode?.trim().toUpperCase() || null;
  if (normalizedCode && subtotalPaise > 0) {
    const fallbackCoupon = COUPONS[normalizedCode];
    const resolvedRule: CouponPricingRule | null =
      params.couponRule && params.couponRule.code.toUpperCase() === normalizedCode
        ? params.couponRule
        : fallbackCoupon
          ? {
              code: normalizedCode,
              discountType: "percentage",
              discountValue: fallbackCoupon.percent,
              minOrderValue: fallbackCoupon.minOrderValue ?? null,
              label: fallbackCoupon.label,
            }
          : null;

    if (!resolvedRule) {
      couponRejectionReason = `Coupon code "${normalizedCode}" is invalid or expired.`;
    } else {
      const ruleCheck = validateCouponRuleSafety(resolvedRule);
      const minOrderPaise = toPaise(resolvedRule.minOrderValue ?? 0);
      if (!ruleCheck.safe) {
        couponRejectionReason = ruleCheck.reason || `Coupon "${resolvedRule.code}" is unavailable.`;
      } else if (minOrderPaise > 0 && subtotalPaise < minOrderPaise) {
        couponRejectionReason = `Minimum order of ${formatINR(fromPaise(minOrderPaise))} required for ${resolvedRule.code}.`;
      } else {
        const computedPaise =
          resolvedRule.discountType === "percentage"
            ? Math.round((subtotalPaise * resolvedRule.discountValue) / 100)
            : toPaise(resolvedRule.discountValue);
        const maxDiscountPaise =
          resolvedRule.maxDiscount != null && resolvedRule.maxDiscount > 0
            ? toPaise(resolvedRule.maxDiscount)
            : computedPaise;
        const cappedPaise = Math.min(subtotalPaise, computedPaise, maxDiscountPaise);
        discountPaise = Math.min(subtotalPaise, Math.round(cappedPaise / 100) * 100);
        appliedCouponCode = resolvedRule.code.toUpperCase();
      }
    }
  }

  const afterDiscountPaise = Math.max(0, subtotalPaise - discountPaise);
  const shippingPaise =
    subtotalPaise === 0
      ? 0
      : typeof params.shippingFeeRupeesOverride === "number" &&
          Number.isFinite(params.shippingFeeRupeesOverride) &&
          params.shippingFeeRupeesOverride >= 0
        ? toPaise(params.shippingFeeRupeesOverride)
        : afterDiscountPaise >= FREE_SHIPPING_THRESHOLD_PAISE
          ? 0
          : SHIPPING_FEE_PAISE;
  const codFeePaise =
    subtotalPaise === 0 ? 0 : Math.round(toPaise(params.codFeeRupees ?? 0) / 100) * 100;
  const taxRateBps = Math.max(0, Math.floor(Number(params.taxRateBps) || 0));
  const rawTaxPaise = taxRateBps > 0 ? Math.round((afterDiscountPaise * taxRateBps) / 10000) : 0;
  const taxPaise = Math.round(rawTaxPaise / 100) * 100;
  const totalPaise = Math.max(0, afterDiscountPaise + shippingPaise + codFeePaise + taxPaise);

  return {
    subtotalPaise,
    discountPaise,
    afterDiscountPaise,
    shippingPaise,
    codFeePaise,
    taxPaise,
    totalPaise,
    subtotal,
    discount: fromPaise(discountPaise),
    shipping: fromPaise(shippingPaise),
    codFee: fromPaise(codFeePaise),
    taxes: fromPaise(taxPaise),
    total: fromPaise(totalPaise),
    appliedCouponCode,
    couponRejectionReason,
  };
}

export function formatINR(n: number) {
  const safe = Number(n);
  if (!Number.isFinite(safe) || safe < 0) {
    return "₹—";
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(safe);
}

export function discountPercent(price: number, mrp: number) {
  const cleanPrice = Number(price);
  const cleanMrp = Number(mrp);
  if (
    !Number.isFinite(cleanPrice) ||
    !Number.isFinite(cleanMrp) ||
    cleanPrice <= 0 ||
    cleanMrp <= cleanPrice
  ) {
    return 0;
  }
  return Math.min(99, Math.round(((cleanMrp - cleanPrice) / cleanMrp) * 100));
}

export function computeTotals(subtotal: number, couponCode?: string | null) {
  const safeSubtotal = Number.isFinite(subtotal) && subtotal > 0 ? subtotal : 0;
  const coupon = couponCode ? COUPONS[couponCode.toUpperCase()] : undefined;
  const eligible =
    coupon && (!coupon.minOrderValue || safeSubtotal >= coupon.minOrderValue) ? coupon : undefined;
  const discount = eligible ? Math.round((safeSubtotal * eligible.percent) / 100) : 0;
  const afterDiscount = Math.max(0, safeSubtotal - discount);
  const shipping =
    safeSubtotal === 0 || afterDiscount >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  return { subtotal: safeSubtotal, discount, shipping, total: afterDiscount + shipping };
}
