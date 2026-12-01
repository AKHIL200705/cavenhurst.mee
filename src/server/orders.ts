import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";
import { validateAllowedOrderSizes, type Size } from "@/lib/products";
import { calculateOrderPricingPaise, type CouponPricingRule } from "@/lib/pricing";
import { logStructuredServerError } from "./logger";
import {
  getAuthenticatedCustomerId,
  verifyGoogleSessionOrToken,
  resolveIsActiveAdmin,
  readSessionCookieToken,
} from "./auth-helpers";
import {
  createRazorpayOrder,
  confirmVerifiedPayment,
  getRazorpayKeyId,
  isRazorpayConfigured,
} from "./razorpay";
import {
  createShiprocketShipment,
  checkShiprocketServiceability,
  trackShiprocketShipment,
  loadDispatchSettings,
} from "./shiprocket";
import {
  getVariantAvailableStock,
  parseStockMap,
  releaseExpiredInventoryReservations,
  reserveOrderInventory,
  commitOrderInventory,
  releaseOrderInventoryReservations,
} from "./inventory";
import type { Json } from "@/integrations/supabase/types";

export interface CheckoutCustomerInput {
  name: string;
  phone: string;
  email: string;
  address: string;
  landmark?: string | undefined;
  city: string;
  state: string;
  pin: string;
  selectedAddressId?: string | undefined;
  saveAddress?: boolean | undefined;
}

export interface CheckoutCartItemInput {
  slug: string;
  size: Size;
  color: string;
  qty: number;
}

export interface PlaceOrderInput {
  authToken?: string | undefined;
  customer: CheckoutCustomerInput;
  cart: CheckoutCartItemInput[];
  coupon: string | null;
  paymentMethod: "online" | "cod";
  checkoutMode?: "DIRECT_BUY" | "CART_CHECKOUT" | undefined;
  idempotencyKey?: string | undefined;
  courierCompanyId?: number | undefined;
}

/**
 * Derives authenticated customer identity strictly from the verified server session.
 * Never trust or accept a client-supplied userId!
 */
async function getServerSessionUser(): Promise<{
  id: string;
  email?: string | undefined;
} | null> {
  try {
    const request = getRequest();
    const authHeader = request?.headers?.get("authorization");
    let token =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.replace(/^Bearer\s+/i, "").trim()
        : undefined;
    if (!token) {
      token = readSessionCookieToken(false);
    }
    if (!token || token.split(".").length !== 3) return null;

    // Check Google session first
    try {
      const googleSession = await verifyGoogleSessionOrToken(token);
      if (googleSession) {
        return {
          id: googleSession.sub,
          email: googleSession.email,
        };
      }
    } catch {
      // Continue to Supabase check
    }

    // Try public GoTrue auth lookup with publishable key before falling back to supabaseAdmin
    const supabaseUrl = (
      process.env["SUPABASE_URL"] ||
      process.env["VITE_SUPABASE_URL"] ||
      ""
    ).replace(/\/+$/, "");
    const apiKey = (
      process.env["SUPABASE_PUBLISHABLE_KEY"] ||
      process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
      process.env["SUPABASE_SERVICE_ROLE_KEY"] ||
      ""
    ).trim();

    if (supabaseUrl && apiKey) {
      const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        const user = (await res.json()) as { id?: string; email?: string | null };
        if (user?.id) {
          return {
            id: user.id,
            email: user.email || undefined,
          };
        }
      }
    }

    const {
      data: { user },
      error,
    } = await supabaseAdmin.auth.getUser(token);
    if (error || !user) return null;

    return {
      id: user.id,
      email: user.email,
    };
  } catch {
    return null;
  }
}

/**
 * Checks if a user currently holds active administrator privileges (fail-closed on deactivated admins).
 */
async function checkIsUserAdmin(userId: string, email?: string | null): Promise<boolean> {
  return await resolveIsActiveAdmin(userId, email);
}

function generateOrderNumber(): string {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `CVH-${dateStr}-${rand}`;
}

/**
 * Recalculates order subtotal, discount, shipping and total strictly from Supabase database.
 * Queries current active prices, inventory stock and validates coupons against real database records.
 * Never trusts client prices or fake static product data!
 */
async function calculateOrderTotals(
  cart: CheckoutCartItemInput[],
  couponCode: string | null,
  shippingFeeRupeesOverride?: number | undefined,
) {
  validateAllowedOrderSizes(cart);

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
    price: number;
    stock: Json;
    is_published: boolean | null;
    images: string[] | null;
  }> = [];
  const variantsByProductId = new Map<
    string,
    Array<{ id: string; size: string; color: string | null; stock_quantity: number | null }>
  >();
  const inventoryByVariantId = new Map<
    string,
    { stock_quantity: number | null; reserved_quantity: number | null }
  >();

  if (sql) {
    try {
      const prods = uniqueSlugs.length
        ? await sql<typeof dbProducts>`
            SELECT id, slug, name, price, stock, is_published, images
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
            }>
          >`
            SELECT id, product_id, size, color, stock_quantity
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
    }
  }

  if (dbProducts.length === 0 && !sql) {
    const { data: restProducts, error: prodBatchErr } = await supabaseAdmin
      .from("products")
      .select("id, slug, name, price, stock, is_published, images")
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
          .select("id, product_id, size, color, stock_quantity")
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

    const prodVariants = (variantsByProductId.get(dbProd.id) || []).filter(
      (v) => v.size === item.size,
    );
    const cleanColor = item.color?.trim().toLowerCase() || "";
    const matchedVariant =
      (cleanColor
        ? prodVariants.find((v) => (v.color || "").trim().toLowerCase() === cleanColor)
        : undefined) ?? prodVariants[0];

    let available = 0;
    let variantId: string | null = matchedVariant?.id ?? null;

    if (matchedVariant) {
      const inv = inventoryByVariantId.get(matchedVariant.id);
      const totalStock = inv
        ? Number(inv.stock_quantity) || 0
        : Number(matchedVariant.stock_quantity) || 0;
      const reserved = inv ? Number(inv.reserved_quantity) || 0 : 0;
      available = Math.max(0, totalStock - reserved);
    } else if (variantsByProductId.get(dbProd.id)?.length) {
      // Fallback helper if variant lookup needs exact DB resolution
      const stockInfo = await getVariantAvailableStock(dbProd.id, item.size, item.color);
      variantId = stockInfo.variantId;
      available = variantId ? stockInfo.available : (parseStockMap(dbProd.stock)[item.size] ?? 0);
    } else {
      available = parseStockMap(dbProd.stock)[item.size] ?? 0;
    }

    if (available < item.qty) {
      throw new Error(
        `Insufficient inventory for "${dbProd.name}" (${item.size}${item.color ? `, ${item.color}` : ""}). Available: ${available}, requested: ${item.qty}`,
      );
    }

    const price = Number(dbProd.price) || 0;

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
        throw new Error("Could not verify coupon code right now. Please try again.");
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

/**
 * Server Function: Live Coupon Validation against Supabase coupons table
 */
export const validateCouponServerFn = createServerFn({ method: "POST" })
  .validator((input: { code: string; subtotalRupees: number }) => input)
  .handler(async ({ data }) => {
    const cleanCode = (data.code || "").trim().toUpperCase();
    if (!cleanCode) {
      return {
        valid: false as const,
        code: null,
        rule: null,
        message: "Please enter a coupon code.",
      };
    }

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

    const sql = getDb();
    if (sql) {
      try {
        const [row] = await sql<Array<NonNullable<typeof couponRow>>>`
          SELECT code, discount_type, discount_value, min_order_value, max_discount, expires_at, usage_limit, times_used
          FROM public.coupons
          WHERE upper(code) = ${cleanCode} AND is_active = true
          LIMIT 1
        `;
        couponRow = row || null;
      } catch (err) {
        await logStructuredServerError({
          source: "checkout",
          action: "validate_coupon",
          targetId: cleanCode,
          error: err,
        });
        return {
          valid: false as const,
          code: cleanCode,
          rule: null,
          message: "Unable to verify coupon right now. Please try again.",
        };
      }
    } else {
      const { data: restCoupon, error } = await supabaseAdmin
        .from("coupons")
        .select("*")
        .ilike("code", cleanCode)
        .eq("is_active", true)
        .maybeSingle();

      if (error) {
        await logStructuredServerError({
          source: "checkout",
          action: "validate_coupon",
          targetId: cleanCode,
          error,
        });
        return {
          valid: false as const,
          code: cleanCode,
          rule: null,
          message: "Unable to verify coupon right now. Please try again.",
        };
      }
      couponRow = restCoupon;
    }

    if (!couponRow) {
      return {
        valid: false as const,
        code: cleanCode,
        rule: null,
        message: `Coupon code "${cleanCode}" is invalid or inactive.`,
      };
    }

    const now = new Date();
    if (couponRow.expires_at && new Date(couponRow.expires_at) <= now) {
      return {
        valid: false as const,
        code: couponRow.code,
        rule: null,
        message: `Coupon code "${couponRow.code}" has expired.`,
      };
    }
    if (couponRow.usage_limit && (couponRow.times_used || 0) >= couponRow.usage_limit) {
      return {
        valid: false as const,
        code: couponRow.code,
        rule: null,
        message: `Coupon code "${couponRow.code}" has reached its usage limit.`,
      };
    }

    const rule: CouponPricingRule = {
      code: couponRow.code,
      discountType: couponRow.discount_type === "fixed" ? "fixed" : "percentage",
      discountValue: Number(couponRow.discount_value) || 0,
      minOrderValue: couponRow.min_order_value,
      maxDiscount: couponRow.max_discount,
      label:
        couponRow.discount_type === "percentage"
          ? `${couponRow.discount_value}% off${couponRow.min_order_value ? ` orders ₹${couponRow.min_order_value}+` : ""}`
          : `₹${couponRow.discount_value} off`,
    };

    const preview = calculateOrderPricingPaise({
      subtotalRupees: data.subtotalRupees,
      couponCode: rule.code,
      couponRule: rule,
    });

    if (preview.couponRejectionReason) {
      return {
        valid: false as const,
        code: rule.code,
        rule,
        message: preview.couponRejectionReason,
      };
    }

    return {
      valid: true as const,
      code: rule.code,
      rule,
      message: `${rule.code} applied — ${rule.label}`,
    };
  });

/**
 * Server Function: Serviceability Check
 * Checks prepaid and COD serviceability separately using official rules.
 */
export const checkPincodeServiceabilityFn = createServerFn({ method: "POST" })
  .validator(
    (data: {
      pincode: string;
      paymentMode?: "prepaid" | "cod" | undefined;
      weightGrams?: number | undefined;
      declaredValue?: number | undefined;
      courierCompanyId?: number | undefined;
    }) => data,
  )
  .handler(async ({ data }) => {
    return await checkShiprocketServiceability({
      deliveryPincode: data.pincode,
      paymentMode: data.paymentMode || "prepaid",
      weightGrams: data.weightGrams,
      declaredValue: data.declaredValue,
      courierCompanyId: data.courierCompanyId,
    });
  });

/**
 * Server Function: Place Order & Initialize Payment / Shipment
 * Derives authenticated customer from server session, secures guest checkout,
 * checks serviceability, and prevents duplicate orders.
 */
export const placeOrderServerFn = createServerFn({ method: "POST" })
  .validator((input: PlaceOrderInput) => input)
  .handler(async ({ data }) => {
    const { customer, cart, coupon, paymentMethod } = data;

    // 1. Strict input validation
    if (!customer.name.trim() || customer.name.trim().length < 2) {
      throw new Error("Please enter your full name.");
    }
    if (!/^[6-9]\d{9}$/.test(customer.phone.replace(/\D/g, ""))) {
      throw new Error("Please enter a valid 10-digit Indian mobile number.");
    }
    if (!/^\S+@\S+\.\S+$/.test(customer.email.trim())) {
      throw new Error("Please enter a valid email address.");
    }
    if (!customer.address.trim() || !customer.city.trim() || !customer.state.trim()) {
      throw new Error("Please complete your delivery address.");
    }
    if (!/^[1-9]\d{5}$/.test(customer.pin.trim())) {
      throw new Error("Please enter a valid 6-digit delivery PIN code.");
    }
    if (!cart || cart.length === 0) {
      throw new Error("Your shopping bag is empty.");
    }

    // 2. Derive verified user identity strictly from server session or passed token (NEVER use email alone as ownership identifier!)
    const tokenAuth = await getAuthenticatedCustomerId(data.authToken);
    const headerAuth = tokenAuth ? null : await getServerSessionUser();
    const verifiedUserId = tokenAuth?.id ?? headerAuth?.id ?? null;
    if (!verifiedUserId) {
      throw new Error("Please sign in to place an order.");
    }
    const verifiedUserEmail = (tokenAuth?.email ?? headerAuth?.email)?.toLowerCase().trim() || null;
    let customerUuid: string | null = tokenAuth?.customerUuid ?? null;

    const sql = getDb();

    if (!customerUuid && verifiedUserId) {
      if (sql) {
        const [c] = await sql<{ id: string }[]>`
          SELECT id FROM public.customers WHERE auth_provider_uid = ${verifiedUserId} LIMIT 1
        `.catch(() => []);
        if (c) {
          customerUuid = c.id;
        } else {
          // Ensure an authenticated customer row exists bound strictly to verifiedUserId
          const [createdCust] = await sql<{ id: string }[]>`
            INSERT INTO public.customers (
              auth_provider_uid, full_name, email, phone, account_status, registration_date, updated_at
            ) VALUES (
              ${verifiedUserId},
              ${customer.name.trim()},
              ${verifiedUserEmail || customer.email.trim().toLowerCase()},
              ${customer.phone.replace(/\D/g, "").slice(-10)},
              'active',
              now(),
              now()
            )
            ON CONFLICT (auth_provider_uid) DO UPDATE SET
              updated_at = now()
            RETURNING id
          `.catch(() => []);
          if (createdCust) customerUuid = createdCust.id;
        }
      } else {
        const { data: c } = await supabaseAdmin
          .from("customers")
          .select("id")
          .eq("auth_provider_uid", verifiedUserId)
          .maybeSingle();
        if (c) {
          customerUuid = c.id;
        } else {
          const { data: createdCust } = await supabaseAdmin
            .from("customers")
            .insert({
              auth_provider_uid: verifiedUserId,
              full_name: customer.name.trim(),
              email: verifiedUserEmail || customer.email.trim().toLowerCase(),
              phone: customer.phone.replace(/\D/g, "").slice(-10),
              account_status: "active",
            })
            .select("id")
            .maybeSingle();
          if (createdCust) customerUuid = createdCust.id;
        }
      }
    }

    // 2b. Verify live Shiprocket courier serviceability & shipping rate BEFORE finalizing totals
    const dispatchSettings = await loadDispatchSettings();
    const totalQty = cart.reduce((sum, item) => sum + Math.max(1, item.qty), 0);
    const parcelWeightGrams = Math.max(
      dispatchSettings.defaultWeightGrams,
      totalQty * dispatchSettings.defaultWeightGrams,
    );
    const parcelHeightCm =
      dispatchSettings.defaultHeightCm * Math.max(1, Math.min(4, Math.ceil(totalQty / 2)));

    const serviceCheck = await checkShiprocketServiceability({
      deliveryPincode: customer.pin.trim(),
      paymentMode: paymentMethod === "cod" ? "cod" : "prepaid",
      weightGrams: parcelWeightGrams,
      heightCm: parcelHeightCm,
      courierCompanyId: data.courierCompanyId,
    });

    if (serviceCheck.providerStatus === "connected" && !serviceCheck.serviceable) {
      throw new Error(
        serviceCheck.message ||
          "Delivery to this PIN code is currently unavailable. Please verify your address.",
      );
    }

    if (
      serviceCheck.providerStatus === "connected" &&
      paymentMethod === "cod" &&
      !serviceCheck.codAvailable
    ) {
      throw new Error(
        "Cash on Delivery (COD) is not available for this delivery PIN code. Please select Pay Online.",
      );
    }

    // 3. Server-side price calculation directly from Supabase database (integer paise)
    // Checkout shipping price for customers is ₹0 (Free); courier rate stays in shipping metadata.
    const { subtotal, discount, shippingFee, taxes, total, totalPaise, itemsWithDetails } =
      await calculateOrderTotals(cart, coupon, 0);
    if (itemsWithDetails.length === 0) {
      throw new Error("No valid products found in your order.");
    }

    if (paymentMethod === "online") {
      const precheckKeyId = getRazorpayKeyId();
      if (!isRazorpayConfigured() || !precheckKeyId) {
        throw new Error(
          "Online payment is temporarily unavailable. Please select Cash on Delivery or contact store support.",
        );
      }
    }

    const checkoutMode = data.checkoutMode === "DIRECT_BUY" ? "DIRECT_BUY" : "CART_CHECKOUT";
    const cleanIdemKey = data.idempotencyKey?.trim().slice(0, 128) || null;

    // 3b. Idempotency check to block duplicate order creation on double-click or retry
    if (cleanIdemKey) {
      type ExistingOrderIdemRow = {
        id: string;
        order_number: string | null;
        status: string;
        payment_method: string | null;
        payment_status: string | null;
        total: number;
        razorpay_order_id: string | null;
        awb_number: string | null;
        courier_partner: string | null;
      };
      let existingOrder: ExistingOrderIdemRow | null = null;
      if (sql) {
        const [row] = await sql<ExistingOrderIdemRow[]>`
          SELECT id, order_number, status, payment_method, payment_status, total,
                 razorpay_order_id, awb_number, courier_partner
          FROM public.orders
          WHERE shipping->>'idempotencyKey' = ${cleanIdemKey}
            AND user_id = ${verifiedUserId}
          ORDER BY created_at DESC
          LIMIT 1
        `.catch(() => []);
        existingOrder = row || null;
      } else {
        const { data: restExisting } = await supabaseAdmin
          .from("orders")
          .select(
            "id, order_number, status, payment_method, payment_status, total, razorpay_order_id, awb_number, courier_partner",
          )
          .eq("user_id", verifiedUserId)
          .filter("shipping->>idempotencyKey", "eq", cleanIdemKey)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        existingOrder = restExisting;
      }

      if (existingOrder) {
        if (existingOrder.payment_status === "paid") {
          throw new Error(
            "This order has already been paid and confirmed. Please check your Account order history.",
          );
        }
        if (
          existingOrder.payment_method === "online" &&
          existingOrder.status === "pending_payment" &&
          existingOrder.razorpay_order_id &&
          existingOrder.total === total
        ) {
          const rzpKey = getRazorpayKeyId();
          if (rzpKey) {
            return {
              success: true,
              orderId: existingOrder.id,
              orderNumber: existingOrder.order_number || `CVH-${existingOrder.id.slice(0, 8)}`,
              paymentMethod: "online" as const,
              razorpayOrderId: existingOrder.razorpay_order_id,
              amountInPaise: totalPaise,
              currency: "INR",
              keyId: rzpKey,
              total: existingOrder.total,
              reused: true,
            };
          }
        }
        if (existingOrder.payment_method === "cod" && existingOrder.status === "confirmed") {
          return {
            success: true,
            orderId: existingOrder.id,
            orderNumber: existingOrder.order_number || `CVH-${existingOrder.id.slice(0, 8)}`,
            paymentMethod: "cod" as const,
            cod: true,
            total: existingOrder.total,
            awbNumber: existingOrder.awb_number || undefined,
            courierPartner: existingOrder.courier_partner || undefined,
            shipmentSuccess: true,
            reused: true,
          };
        }
      }
    }

    const orderNumber = generateOrderNumber();

    const shippingJson = {
      address: customer.address.trim(),
      ...(customer.landmark?.trim() ? { landmark: customer.landmark.trim() } : {}),
      city: customer.city.trim(),
      weightGrams: parcelWeightGrams,
      heightCm: parcelHeightCm,
      shippingCharge: shippingFee,
      ...(serviceCheck.courierCompanyId ? { courierCompanyId: serviceCheck.courierCompanyId } : {}),
      ...(serviceCheck.courier ? { courierName: serviceCheck.courier } : {}),
      state: customer.state.trim(),
      pincode: customer.pin.trim(),
      country: "India",
      checkoutMode,
      ...(cleanIdemKey ? { idempotencyKey: cleanIdemKey } : {}),
    } as unknown as Json;

    const validCustUuid =
      customerUuid &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customerUuid)
        ? customerUuid
        : null;

    const removeOrderById = async (targetOrderId: string) => {
      if (sql) {
        await sql`DELETE FROM public.orders WHERE id = ${targetOrderId}::uuid`.catch(() => {});
      } else {
        await supabaseAdmin.from("orders").delete().eq("id", targetOrderId);
      }
    };

    // 5. Atomic Postgres transaction for order, order_items, addresses & status history
    let orderId = "";
    if (sql) {
      try {
        orderId = await sql.begin(async (tx) => {
          const [insertedOrder] = await tx<{ id: string }[]>`
            INSERT INTO public.orders (
              user_id, customer_id, order_number, customer_name, customer_email, customer_phone,
              items, subtotal, discount, shipping_fee, taxes, total,
              status, payment_method, payment_status, shipment_status, shipping
            ) VALUES (
              ${verifiedUserId},
              ${validCustUuid ? tx`${validCustUuid}::uuid` : null},
              ${orderNumber},
              ${customer.name.trim()},
              ${customer.email.trim()},
              ${customer.phone.replace(/\D/g, "")},
              ${sql.json(itemsWithDetails as unknown as Json)},
              ${subtotal},
              ${discount},
              ${shippingFee},
              ${taxes},
              ${total},
              ${paymentMethod === "cod" ? "confirmed" : "pending_payment"},
              ${paymentMethod},
              'pending',
              'unfulfilled',
              ${sql.json(shippingJson)}
            ) RETURNING id
          `;
          if (!insertedOrder?.id) {
            throw new Error("Order insert returned null");
          }
          const newOrderId = insertedOrder.id;

          for (const item of itemsWithDetails) {
            await tx`
              INSERT INTO public.order_items (
                order_id, product_id, variant_id, product_slug, name, size, color, price, qty, image
              ) VALUES (
                ${newOrderId}::uuid,
                ${item.productId ? tx`${item.productId}::uuid` : null},
                ${item.variantId ? tx`${item.variantId}::uuid` : null},
                ${item.slug},
                ${item.name},
                ${item.size},
                ${item.color},
                ${item.price},
                ${item.qty},
                ${item.image}
              )
            `;
          }

          await tx`
            INSERT INTO public.order_addresses (
              order_id, address_type, full_name, phone, email, address_line1, address_line2, city, state, postal_code, country
            ) VALUES (
              ${newOrderId}::uuid, 'shipping', ${customer.name.trim()}, ${customer.phone.replace(/\D/g, "")},
              ${customer.email.trim()}, ${customer.address.trim()}, ${customer.landmark?.trim() || null},
              ${customer.city.trim()}, ${customer.state.trim()}, ${customer.pin.trim()}, 'India'
            )
          `;

          await tx`
            INSERT INTO public.shipping_addresses (
              order_id, user_id, full_name, phone, email, address_line1, address_line2, city, state, pincode, country
            ) VALUES (
              ${newOrderId}::uuid, ${verifiedUserId}, ${customer.name.trim()}, ${customer.phone.replace(/\D/g, "")},
              ${customer.email.trim()}, ${customer.address.trim()}, ${customer.landmark?.trim() || null},
              ${customer.city.trim()}, ${customer.state.trim()}, ${customer.pin.trim()}, 'India'
            )
          `;

          if (
            verifiedUserId &&
            validCustUuid &&
            !customer.selectedAddressId &&
            customer.saveAddress !== false
          ) {
            try {
              await tx.savepoint(async (sp) => {
                const cleanPhone = customer.phone.replace(/\D/g, "").slice(-10);
                const cleanLine1 = customer.address.trim();
                const cleanPin = customer.pin.trim();
                const [existingDup] = await sp<{ id: string }[]>`
                  SELECT id FROM public.customer_addresses
                  WHERE customer_id = ${validCustUuid}::uuid
                    AND postal_code = ${cleanPin}
                    AND lower(address_line1) = lower(${cleanLine1})
                  LIMIT 1
                `;
                if (!existingDup) {
                  await sp`
                    INSERT INTO public.customer_addresses (
                      customer_id, customer_auth_uid, address_type, is_default, full_name, phone, address_line1, address_line2, city, state, postal_code, country
                    ) VALUES (
                      ${validCustUuid}::uuid, ${verifiedUserId}, 'shipping', false, ${customer.name.trim()},
                      ${cleanPhone}, ${cleanLine1}, ${customer.landmark?.trim() || null},
                      ${customer.city.trim()}, ${customer.state.trim()}, ${cleanPin}, 'India'
                    )
                  `;
                }
              });
            } catch (addrErr) {
              console.warn("[Customer Address Book] Note: could not save address:", addrErr);
            }
          }

          await tx`
            INSERT INTO public.order_status_history (order_id, status, comment, changed_by)
            VALUES (
              ${newOrderId}::uuid,
              ${paymentMethod === "cod" ? "confirmed" : "pending_payment"},
              ${
                paymentMethod === "cod"
                  ? "Order placed and confirmed with Cash on Delivery (COD)"
                  : "Order created; awaiting Razorpay payment confirmation"
              },
              ${verifiedUserId}
            )
          `;

          return newOrderId;
        });
      } catch (orderErr) {
        await logStructuredServerError({
          source: "checkout",
          action: "create_order",
          targetId: orderNumber,
          actorEmail: customer.email.trim(),
          error: orderErr,
          context: { checkoutMode, paymentMethod, total },
        });
        throw new Error("Failed to create order record. Please try again.", {
          cause: orderErr,
        });
      }
    } else {
      const { data: order, error: orderErr } = await supabaseAdmin
        .from("orders")
        .insert({
          user_id: verifiedUserId,
          customer_id: customerUuid,
          order_number: orderNumber,
          customer_name: customer.name.trim(),
          customer_email: customer.email.trim(),
          customer_phone: customer.phone.replace(/\D/g, ""),
          items: itemsWithDetails as unknown as Json,
          subtotal,
          discount,
          shipping_fee: shippingFee,
          taxes,
          total,
          status: paymentMethod === "cod" ? "confirmed" : "pending_payment",
          payment_method: paymentMethod,
          payment_status: "pending",
          shipment_status: "unfulfilled",
          shipping: shippingJson,
        })
        .select("id")
        .single();

      if (orderErr || !order) {
        await logStructuredServerError({
          source: "checkout",
          action: "create_order",
          targetId: orderNumber,
          actorEmail: customer.email.trim(),
          error: orderErr || new Error("Order insert returned null"),
          context: { checkoutMode, paymentMethod, total },
        });
        throw new Error("Failed to create order record. Please try again.");
      }

      orderId = order.id;

      // 6. Insert line items into order_items with product_id & variant_id
      const orderItemsToInsert = itemsWithDetails.map((item) => ({
        order_id: orderId,
        product_id: item.productId || null,
        variant_id: item.variantId || null,
        product_slug: item.slug,
        name: item.name,
        size: item.size,
        color: item.color,
        price: item.price,
        qty: item.qty,
        image: item.image,
      }));
      const { error: itemsErr } = await supabaseAdmin
        .from("order_items")
        .insert(orderItemsToInsert);
      if (itemsErr) {
        await supabaseAdmin.from("orders").delete().eq("id", orderId);
        throw new Error("Failed to record order items. Please try again.");
      }

      // 7. Insert immutable order address snapshot into order_addresses
      const { error: oaErr } = await supabaseAdmin.from("order_addresses").insert({
        order_id: orderId,
        address_type: "shipping",
        full_name: customer.name.trim(),
        phone: customer.phone.replace(/\D/g, ""),
        email: customer.email.trim(),
        address_line1: customer.address.trim(),
        address_line2: customer.landmark?.trim() || null,
        city: customer.city.trim(),
        state: customer.state.trim(),
        postal_code: customer.pin.trim(),
        country: "India",
      });
      if (oaErr) {
        await supabaseAdmin.from("orders").delete().eq("id", orderId);
        throw new Error("Failed to record delivery address. Please try again.");
      }

      // Also write to shipping_addresses for backwards compatibility
      const { error: saErr } = await supabaseAdmin.from("shipping_addresses").insert({
        order_id: orderId,
        user_id: verifiedUserId,
        full_name: customer.name.trim(),
        phone: customer.phone.replace(/\D/g, ""),
        email: customer.email.trim(),
        address_line1: customer.address.trim(),
        address_line2: customer.landmark?.trim() || null,
        city: customer.city.trim(),
        state: customer.state.trim(),
        pincode: customer.pin.trim(),
        country: "India",
      });
      if (saErr) {
        console.warn("[Shipping Address Snapshot] Write warning:", saErr.message);
      }

      // Save to customer account address book strictly when authenticated, requested, and non-duplicate
      if (
        verifiedUserId &&
        customerUuid &&
        !customer.selectedAddressId &&
        customer.saveAddress !== false
      ) {
        try {
          const cleanPhone = customer.phone.replace(/\D/g, "").slice(-10);
          const cleanLine1 = customer.address.trim();
          const cleanPin = customer.pin.trim();
          const { data: existingDup } = await supabaseAdmin
            .from("customer_addresses")
            .select("id")
            .eq("customer_id", customerUuid)
            .eq("postal_code", cleanPin)
            .ilike("address_line1", cleanLine1)
            .limit(1)
            .maybeSingle();

          if (!existingDup) {
            await supabaseAdmin.from("customer_addresses").insert({
              customer_id: customerUuid,
              customer_auth_uid: verifiedUserId,
              address_type: "shipping",
              is_default: false,
              full_name: customer.name.trim(),
              phone: cleanPhone,
              address_line1: cleanLine1,
              address_line2: customer.landmark?.trim() || null,
              city: customer.city.trim(),
              state: customer.state.trim(),
              postal_code: cleanPin,
              country: "India",
            });
          }
        } catch (addrErr) {
          console.warn("[Customer Address Book] Note: could not save address:", addrErr);
        }
      }

      // 8. Order status history audit trail
      await supabaseAdmin.from("order_status_history").insert({
        order_id: orderId,
        status: paymentMethod === "cod" ? "confirmed" : "pending_payment",
        comment:
          paymentMethod === "cod"
            ? "Order placed and confirmed with Cash on Delivery (COD)"
            : "Order created; awaiting Razorpay payment confirmation",
        changed_by: verifiedUserId || "customer",
      });
    }

    // 9. Atomic inventory reservation / deduction
    const inventoryItems = itemsWithDetails.map((item) => ({
      productId: item.productId || "",
      variantId: item.variantId,
      slug: item.slug,
      name: item.name,
      size: item.size,
      color: item.color,
      qty: item.qty,
    }));

    if (paymentMethod === "online") {
      const reserveRes = await reserveOrderInventory(orderId, inventoryItems);
      if (!reserveRes.success) {
        await removeOrderById(orderId);
        throw new Error(reserveRes.error || "Failed to reserve inventory for this order.");
      }
    } else {
      // For Cash on Delivery, inventory is committed atomically — abort and rollback if stock exhausted
      const commitRes = await commitOrderInventory(
        orderId,
        orderNumber,
        inventoryItems,
        verifiedUserId,
      );
      if (!commitRes.success) {
        await removeOrderById(orderId);
        throw new Error(
          commitRes.error || "Insufficient stock available to place this Cash on Delivery order.",
        );
      }
    }

    // 10. Atomic coupon redemption check & increment (with rollback on payment init failure)
    let redeemedCouponId: string | null = null;
    if (coupon && discount > 0) {
      const cleanCouponCode = coupon.trim().toUpperCase();
      if (sql) {
        const [claimed] = await sql<{ id: string }[]>`
          UPDATE public.coupons
          SET times_used = COALESCE(times_used, 0) + 1, updated_at = NOW()
          WHERE upper(code) = ${cleanCouponCode}
            AND is_active = true
            AND (expires_at IS NULL OR expires_at > NOW())
            AND (usage_limit IS NULL OR COALESCE(times_used, 0) < usage_limit)
          RETURNING id
        `;
        if (!claimed) {
          if (paymentMethod === "online") await releaseOrderInventoryReservations(orderId);
          await removeOrderById(orderId);
          throw new Error(
            `Coupon code "${cleanCouponCode}" has expired or reached its usage limit.`,
          );
        }
        redeemedCouponId = claimed.id;
      } else {
        const { data: cp } = await supabaseAdmin
          .from("coupons")
          .select("id, times_used, usage_limit")
          .ilike("code", cleanCouponCode)
          .eq("is_active", true)
          .maybeSingle();

        if (!cp || (cp.usage_limit && (cp.times_used || 0) >= cp.usage_limit)) {
          if (paymentMethod === "online") await releaseOrderInventoryReservations(orderId);
          await removeOrderById(orderId);
          throw new Error(`Coupon code "${cleanCouponCode}" is no longer available.`);
        }

        await supabaseAdmin
          .from("coupons")
          .update({
            times_used: (cp.times_used || 0) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq("id", cp.id);
        redeemedCouponId = cp.id;
      }

      if (redeemedCouponId) {
        try {
          if (sql) {
            await sql`
              INSERT INTO public.coupon_redemptions (coupon_id, customer_id, order_id, discount_amount)
              VALUES (${redeemedCouponId}::uuid, ${validCustUuid ? sql`${validCustUuid}::uuid` : null}, ${orderId}::uuid, ${discount})
            `;
          } else {
            await supabaseAdmin.from("coupon_redemptions").insert({
              coupon_id: redeemedCouponId,
              customer_id: customerUuid,
              order_id: orderId,
              discount_amount: discount,
            });
          }
        } catch (crErr) {
          console.warn("[Coupon Redemptions] Log note:", crErr);
        }
      }
    }

    // 11. Handle Payment Method
    if (paymentMethod === "online") {
      const razorpayKeyId = getRazorpayKeyId();
      const rollbackOnlineInit = async () => {
        await releaseOrderInventoryReservations(orderId);
        if (redeemedCouponId) {
          if (sql) {
            await sql`UPDATE public.coupons SET times_used = GREATEST(0, times_used - 1) WHERE id = ${redeemedCouponId}::uuid`.catch(
              () => {},
            );
            await sql`DELETE FROM public.coupon_redemptions WHERE order_id = ${orderId}::uuid`.catch(
              () => {},
            );
          } else {
            await supabaseAdmin.from("coupon_redemptions").delete().eq("order_id", orderId);
          }
        }
        await removeOrderById(orderId);
      };

      if (!isRazorpayConfigured() || !razorpayKeyId) {
        await rollbackOnlineInit();
        throw new Error(
          "Online payment is temporarily unavailable. Please select Cash on Delivery or contact store support.",
        );
      }

      // Create Razorpay Order on Razorpay servers using exact integer paise
      const rzpRes = await createRazorpayOrder({
        amountInPaise: totalPaise,
        receipt: orderNumber,
        notes: {
          order_id: orderId,
          order_number: orderNumber,
          checkout_mode: checkoutMode,
          customer_email: customer.email.trim(),
        },
      });

      if (!rzpRes.success || !rzpRes.order) {
        await logStructuredServerError({
          source: "payment",
          action: "create_razorpay_order",
          targetId: orderNumber,
          actorEmail: customer.email.trim(),
          error: rzpRes.error || "Payment initialization failed",
          context: { orderId, totalPaise, checkoutMode },
        });
        await rollbackOnlineInit();
        throw new Error(
          "Secure online payment is temporarily unavailable. Please try again or choose Cash on Delivery.",
        );
      }

      // Record Razorpay order ID & initial pending payment ledger
      if (sql) {
        try {
          await sql`
            UPDATE public.orders
            SET razorpay_order_id = ${rzpRes.order.id}, payment_status = 'pending'
            WHERE id = ${orderId}::uuid
          `;
        } catch {
          await rollbackOnlineInit();
          throw new Error("Failed to bind payment order reference. Please retry checkout.");
        }

        await sql`
          INSERT INTO public.payments (
            order_id, user_id, gateway, payment_method, razorpay_order_id, amount, amount_paise, currency, status
          ) VALUES (
            ${orderId}::uuid, ${verifiedUserId}, 'razorpay', 'online', ${rzpRes.order.id}, ${total}, ${totalPaise}, 'INR', 'pending'
          )
        `.catch((pmtErr) => {
          console.warn("[Payments Ledger] Initial pending payment write notice:", pmtErr);
        });
      } else {
        const { error: ordRzpErr } = await supabaseAdmin
          .from("orders")
          .update({
            razorpay_order_id: rzpRes.order.id,
            payment_status: "pending",
          })
          .eq("id", orderId);
        if (ordRzpErr) {
          await rollbackOnlineInit();
          throw new Error("Failed to bind payment order reference. Please retry checkout.");
        }

        const { error: pmtInsErr } = await supabaseAdmin.from("payments").insert({
          order_id: orderId,
          user_id: verifiedUserId,
          gateway: "razorpay",
          payment_method: "online",
          razorpay_order_id: rzpRes.order.id,
          amount: total,
          amount_paise: totalPaise,
          currency: "INR",
          status: "pending",
        });
        if (pmtInsErr) {
          console.warn(
            "[Payments Ledger] Initial pending payment write notice:",
            pmtInsErr.message,
          );
        }
      }

      return {
        success: true,
        orderId,
        orderNumber,
        paymentMethod: "online" as const,
        razorpayOrderId: rzpRes.order.id,
        amountInPaise: rzpRes.order.amount,
        currency: rzpRes.order.currency,
        keyId: razorpayKeyId,
        total,
      };
    } else {
      // Cash on Delivery (COD) — record payment ledger entry & create Shiprocket shipment
      if (sql) {
        await sql`
          INSERT INTO public.payments (
            order_id, user_id, gateway, payment_method, amount, amount_paise, currency, status
          ) VALUES (
            ${orderId}::uuid, ${verifiedUserId}, 'cod', 'cod', ${total}, ${totalPaise}, 'INR', 'pending'
          )
        `.catch((pmtErr) => {
          console.warn("[Payments Ledger] COD payment record notice:", pmtErr);
        });
      } else {
        await supabaseAdmin
          .from("payments")
          .insert({
            order_id: orderId,
            user_id: verifiedUserId,
            gateway: "cod",
            payment_method: "cod",
            amount: total,
            amount_paise: totalPaise,
            currency: "INR",
            status: "pending",
          })
          .then(({ error: codPmtErr }) => {
            if (codPmtErr) {
              console.warn("[Payments Ledger] COD payment record notice:", codPmtErr.message);
            }
          });
      }

      const shipmentRes = await createShiprocketShipment({
        orderId,
        orderNumber,
        userId: verifiedUserId || undefined,
        customerId: validCustUuid || undefined,
        customerName: customer.name.trim(),
        customerPhone: customer.phone.replace(/\D/g, ""),
        customerEmail: customer.email.trim(),
        shippingAddress: {
          line1: customer.address.trim(),
          ...(customer.landmark?.trim() ? { line2: customer.landmark.trim() } : {}),
          city: customer.city.trim(),
          state: customer.state.trim(),
          pincode: customer.pin.trim(),
        },
        items: itemsWithDetails.map((i) => ({
          name: i.name,
          size: i.size,
          color: i.color,
          qty: i.qty,
          price: i.price,
        })),
        paymentMode: "cod",
        subTotal: total,
        codAmount: total,
        shippingCharge: shippingFee,
        discount,
        weightGrams: parcelWeightGrams,
        heightCm: parcelHeightCm,
        courierCompanyId: serviceCheck.courierCompanyId ?? data.courierCompanyId,
      });

      return {
        success: true,
        orderId,
        orderNumber,
        paymentMethod: "cod" as const,
        cod: true,
        total,
        awbNumber: shipmentRes.awbNumber,
        courierPartner: shipmentRes.courierPartner,
        shipmentSuccess: shipmentRes.success,
        shipmentMessage: shipmentRes.error,
      };
    }
  });

/**
 * Server Function: Verify Razorpay Payment and Dispatch Shiprocket Shipment
 * Cryptographically verifies payment, verifies caller ownership on user-bound orders,
 * ensures captured status, and prevents duplicate processing.
 */
export const verifyPaymentServerFn = createServerFn({ method: "POST" })
  .validator(
    (input: {
      authToken?: string | undefined;
      orderId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    // 1. Derive verified user from session (always require authenticated owner)
    const authUser =
      (await getAuthenticatedCustomerId(data.authToken)) || (await getServerSessionUser());
    const verifiedUserId = authUser ? authUser.id : null;
    const verifiedUserEmail = authUser?.email?.toLowerCase().trim() || null;
    if (!verifiedUserId) {
      throw new Error("Please sign in to complete payment verification.");
    }
    const sql = getDb();

    let ownerCheckUserId: string | null = null;
    let ownerCheckEmail: string | null = null;
    if (sql) {
      const [row] = await sql<{ user_id: string | null; customer_email: string | null }[]>`
        SELECT user_id, customer_email FROM public.orders WHERE id = ${data.orderId}::uuid LIMIT 1
      `.catch(() => []);
      ownerCheckUserId = row?.user_id || null;
      ownerCheckEmail = row?.customer_email?.toLowerCase().trim() || null;
    } else {
      const { data: ownerCheckOrder } = await supabaseAdmin
        .from("orders")
        .select("user_id, customer_email")
        .eq("id", data.orderId)
        .maybeSingle();
      ownerCheckUserId = ownerCheckOrder?.user_id || null;
      ownerCheckEmail = ownerCheckOrder?.customer_email?.toLowerCase().trim() || null;
    }

    if (ownerCheckUserId && ownerCheckUserId !== verifiedUserId) {
      throw new Error("Unauthorized: This order belongs to another account.");
    }
    if (!ownerCheckUserId && (!verifiedUserEmail || ownerCheckEmail !== verifiedUserEmail)) {
      throw new Error("Unauthorized: Unable to verify order ownership.");
    }

    // 2. Verify Razorpay cryptographic signature, amount, currency, and mark order paid
    const verification = await confirmVerifiedPayment({
      orderId: data.orderId,
      razorpayOrderId: data.razorpayOrderId,
      razorpayPaymentId: data.razorpayPaymentId,
      razorpaySignature: data.razorpaySignature,
      userId: verifiedUserId,
    });

    if (!verification.success) {
      throw new Error(verification.error || "Payment verification failed.");
    }

    // 3. Fetch order details to create prepaid shipment via Shiprocket
    type VerifyOrderRow = {
      id: string;
      order_number: string | null;
      customer_name: string | null;
      customer_email: string | null;
      customer_phone: string | null;
      items: Json;
      total: number;
      subtotal: number | null;
      discount: number | null;
      shipping_fee: number | null;
      shipping: Json;
      user_id: string | null;
      customer_id: string | null;
    };
    let order: VerifyOrderRow | null = null;
    if (sql) {
      const [row] = await sql<VerifyOrderRow[]>`
        SELECT id, order_number, customer_name, customer_email, customer_phone, items, total, subtotal, discount, shipping_fee, shipping, user_id, customer_id
        FROM public.orders
        WHERE id = ${data.orderId}::uuid
        LIMIT 1
      `.catch(() => []);
      order = row || null;
    } else {
      const { data: restOrder } = await supabaseAdmin
        .from("orders")
        .select(
          "id, order_number, customer_name, customer_email, customer_phone, items, total, subtotal, discount, shipping_fee, shipping, user_id, customer_id",
        )
        .eq("id", data.orderId)
        .single();
      order = restOrder;
    }

    if (order) {
      const shippingMeta =
        (order.shipping as {
          address?: string;
          landmark?: string;
          city?: string;
          state?: string;
          pincode?: string;
          weightGrams?: number;
          heightCm?: number;
          courierCompanyId?: number;
          shippingCharge?: number;
        }) || {};

      const items =
        (order.items as Array<{
          name: string;
          size: string;
          color: string;
          qty: number;
          price: number;
        }>) || [];

      const shipmentRes = await createShiprocketShipment({
        orderId: order.id,
        orderNumber: order.order_number || `CVH-${order.id.slice(0, 8)}`,
        userId: order.user_id || verifiedUserId || undefined,
        customerId: order.customer_id || undefined,
        customerName: order.customer_name || "Valued Customer",
        customerPhone: order.customer_phone || "",
        customerEmail: order.customer_email || "",
        shippingAddress: {
          line1: shippingMeta.address || "",
          ...(shippingMeta.landmark ? { line2: shippingMeta.landmark } : {}),
          city: shippingMeta.city || "",
          state: shippingMeta.state || "",
          pincode: shippingMeta.pincode || "521212",
        },
        items,
        paymentMode: "prepaid",
        subTotal: order.total,
        shippingCharge: order.shipping_fee ?? shippingMeta.shippingCharge ?? 0,
        discount: order.discount ?? 0,
        weightGrams: shippingMeta.weightGrams,
        heightCm: shippingMeta.heightCm,
        courierCompanyId: shippingMeta.courierCompanyId,
      });

      if (sql) {
        await sql`
          INSERT INTO public.order_status_history (order_id, status, comment, changed_by)
          VALUES (${order.id}::uuid, 'confirmed', 'Payment captured and order confirmed via Razorpay', 'razorpay')
        `.catch(() => {});
      } else {
        await supabaseAdmin.from("order_status_history").insert({
          order_id: order.id,
          status: "confirmed",
          comment: "Payment captured and order confirmed via Razorpay",
          changed_by: "razorpay",
        });
      }

      if (!shipmentRes.success && shipmentRes.error) {
        await logStructuredServerError({
          source: "shipping",
          action: "verify_payment_shiprocket_dispatch",
          targetType: "order",
          targetId: order.id,
          error: shipmentRes.error,
        });
      }

      return {
        success: true,
        orderNumber: verification.orderNumber || data.orderId,
        awbNumber: shipmentRes.awbCode || shipmentRes.awbNumber,
        courierPartner: shipmentRes.courierName || shipmentRes.courierPartner,
        trackingUrl: shipmentRes.trackingUrl,
        shipmentId: shipmentRes.shipmentId,
      };
    }

    return {
      success: true,
      orderNumber: verification.orderNumber || data.orderId,
    };
  });

/**
 * Releases reserved inventory and coupon claim if an unpaid Razorpay checkout fails or is abandoned.
 * Strictly guards against touching paid, COD, or cross-account orders.
 */
export const abandonPendingOnlineOrderServerFn = createServerFn({ method: "POST" })
  .validator(
    (input: {
      authToken?: string | undefined;
      orderId: string;
      razorpayOrderId?: string | undefined;
      reason?: string | undefined;
    }) => input,
  )
  .handler(async ({ data }) => {
    if (!data.orderId) return { released: false };
    const authUser =
      (await getAuthenticatedCustomerId(data.authToken)) || (await getServerSessionUser());
    if (!authUser) {
      throw new Error("Please sign in to manage this order.");
    }
    const callerEmail = authUser.email?.toLowerCase().trim() || null;
    const sql = getDb();

    type AbandonOrderRow = {
      id: string;
      user_id: string | null;
      customer_email: string | null;
      status: string;
      payment_method: string | null;
      payment_status: string | null;
      razorpay_order_id: string | null;
    };
    let order: AbandonOrderRow | null = null;
    if (sql) {
      const [row] = await sql<AbandonOrderRow[]>`
        SELECT id, user_id, customer_email, status, payment_method, payment_status, razorpay_order_id
        FROM public.orders
        WHERE id = ${data.orderId}::uuid
        LIMIT 1
      `.catch(() => []);
      order = row || null;
    } else {
      const { data: restOrder } = await supabaseAdmin
        .from("orders")
        .select(
          "id, user_id, customer_email, status, payment_method, payment_status, razorpay_order_id",
        )
        .eq("id", data.orderId)
        .maybeSingle();
      order = restOrder;
    }

    if (!order) return { released: false };
    if (order.user_id && authUser.id !== order.user_id) {
      throw new Error("Unauthorized: This order belongs to another account.");
    }
    if (
      !order.user_id &&
      (!callerEmail || order.customer_email?.toLowerCase().trim() !== callerEmail)
    ) {
      throw new Error("Unauthorized: Unable to verify order ownership.");
    }
    if (
      data.razorpayOrderId &&
      order.razorpay_order_id &&
      order.razorpay_order_id !== data.razorpayOrderId
    ) {
      throw new Error("Payment reference mismatch.");
    }
    if (
      order.status !== "pending_payment" ||
      order.payment_method !== "online" ||
      order.payment_status !== "pending"
    ) {
      return { released: false };
    }

    await releaseOrderInventoryReservations(order.id);

    if (sql) {
      const [redemption] = await sql<{ id: string; coupon_id: string }[]>`
        SELECT id, coupon_id FROM public.coupon_redemptions WHERE order_id = ${order.id}::uuid LIMIT 1
      `.catch(() => []);
      if (redemption) {
        await sql`
          UPDATE public.coupons SET times_used = GREATEST(0, COALESCE(times_used, 0) - 1)
          WHERE id = ${redemption.coupon_id}::uuid
        `.catch(() => {});
        await sql`
          DELETE FROM public.coupon_redemptions WHERE id = ${redemption.id}::uuid
        `.catch(() => {});
      }

      await sql`
        UPDATE public.payments SET status = 'failed', updated_at = now()
        WHERE order_id = ${order.id}::uuid AND status = 'pending'
      `.catch(() => {});
      await sql`
        UPDATE public.orders SET status = 'cancelled', payment_status = 'failed', updated_at = now()
        WHERE id = ${order.id}::uuid AND status = 'pending_payment'
      `.catch(() => {});
      await sql`
        INSERT INTO public.order_status_history (order_id, status, comment, changed_by)
        VALUES (
          ${order.id}::uuid,
          'cancelled',
          ${data.reason?.trim() || "Online payment failed or cancelled before completion. Stock reservation released."},
          ${authUser?.id || "customer_checkout"}
        )
      `.catch(() => {});
      return { released: true };
    }

    const { data: redemption } = await supabaseAdmin
      .from("coupon_redemptions")
      .select("id, coupon_id")
      .eq("order_id", order.id)
      .maybeSingle();
    if (redemption) {
      const { data: cp } = await supabaseAdmin
        .from("coupons")
        .select("id, times_used")
        .eq("id", redemption.coupon_id)
        .maybeSingle();
      if (cp) {
        await supabaseAdmin
          .from("coupons")
          .update({ times_used: Math.max(0, (cp.times_used || 0) - 1) })
          .eq("id", cp.id);
      }
      await supabaseAdmin.from("coupon_redemptions").delete().eq("id", redemption.id);
    }

    await supabaseAdmin
      .from("payments")
      .update({ status: "failed", updated_at: new Date().toISOString() })
      .eq("order_id", order.id)
      .eq("status", "pending");

    await supabaseAdmin
      .from("orders")
      .update({
        status: "cancelled",
        payment_status: "failed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      .eq("status", "pending_payment");

    await supabaseAdmin.from("order_status_history").insert({
      order_id: order.id,
      status: "cancelled",
      comment:
        data.reason?.trim() ||
        "Online payment failed or cancelled before completion. Stock reservation released.",
      changed_by: authUser?.id || "customer_checkout",
    });

    return { released: true };
  });

/**
 * Server Function: Track Order by Order Number or AWB
 * Authenticated: verifies session and customer ownership (or admin role) to protect order PII.
 */
export const trackOrderServerFn = createServerFn({ method: "POST" })
  .validator((data: { query: string; authToken?: string | undefined }) => data)
  .handler(async ({ data }) => {
    const authUser =
      (await getAuthenticatedCustomerId(data.authToken)) || (await getServerSessionUser());
    if (!authUser) {
      throw new Error("Please sign in to view order and shipment tracking details.");
    }
    const cleanQuery = (data.query || "").trim();
    if (!cleanQuery) {
      throw new Error("Please enter a valid order number or tracking reference.");
    }

    const isAdmin = await resolveIsActiveAdmin(authUser.id, authUser.email);
    if (!isAdmin) {
      const sql = getDb();
      let owned = false;
      if (sql) {
        const rows = await sql<{ id: string }[]>`
          SELECT id FROM public.orders
          WHERE (upper(order_number) = upper(${cleanQuery}) OR awb_number = ${cleanQuery} OR awb_code = ${cleanQuery})
            AND (user_id = ${authUser.id}::uuid ${authUser.email ? sql`OR lower(customer_email) = lower(${authUser.email})` : sql``})
          LIMIT 1
        `.catch(() => []);
        owned = Boolean(rows[0]);
      } else {
        const { data: match } = await supabaseAdmin
          .from("orders")
          .select("id, user_id, customer_email")
          .eq("order_number", cleanQuery)
          .maybeSingle();
        owned = Boolean(
          match &&
          (match.user_id === authUser.id ||
            (authUser.email &&
              match.customer_email?.toLowerCase().trim() === authUser.email.toLowerCase().trim())),
        );
      }
      if (!owned) {
        return {
          found: false,
          providerStatus: "connected" as const,
          message: "No matching order found under your account.",
          events: [],
          history: [],
        };
      }
    }

    return await trackShiprocketShipment(cleanQuery);
  });

/**
 * Server Function: Admin Orders List with Filters
 * Protected: Requires authenticated administrator session!
 */
export const getAdminOrdersServerFn = createServerFn({ method: "GET" })
  .validator((params?: { filter?: string; search?: string }) => params || {})
  .handler(async ({ data }) => {
    // Authenticate and authorize admin
    const authUser = await getServerSessionUser();
    if (!authUser) {
      throw new Error("Unauthorized: Admin authentication required.");
    }

    const isAdmin = await checkIsUserAdmin(authUser.id, authUser.email);
    if (!isAdmin) {
      throw new Error("Forbidden: Access restricted to CAVENHUSRT administrators.");
    }

    interface AdminOrderListRow {
      id: string;
      order_number: string | null;
      customer_name: string | null;
      customer_email: string | null;
      customer_phone: string | null;
      total: number;
      status: string;
      payment_method?: string | null;
      payment_status: string | null;
      shipment_status: string | null;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      awb_number: string | null;
      courier_partner: string | null;
      created_at: string;
    }

    // Try direct PostgreSQL first (bypasses REST key requirements)
    const sql = await getDb();
    if (sql) {
      try {
        let statusFilter = sql`TRUE`;
        if (data.filter && data.filter !== "all") {
          const safeFilter = data.filter.replace(/[^a-zA-Z0-9_-]/g, "");
          if (safeFilter === "cod") {
            statusFilter = sql`payment_method = 'cod'`;
          } else if (safeFilter === "paid") {
            statusFilter = sql`payment_status = 'paid'`;
          } else if (safeFilter === "pending_payment") {
            statusFilter = sql`payment_status = 'pending'`;
          } else if (safeFilter) {
            statusFilter = sql`(status = ${safeFilter} OR shipment_status = ${safeFilter})`;
          }
        }

        let searchFilter = sql`TRUE`;
        if (data.search && data.search.trim()) {
          const s = `%${data.search.trim()}%`;
          searchFilter = sql`(
            order_number ILIKE ${s} OR
            customer_name ILIKE ${s} OR
            customer_email ILIKE ${s} OR
            awb_number ILIKE ${s}
          )`;
        }

        const rows = await sql<AdminOrderListRow[]>`
          SELECT id, order_number, customer_name, customer_email, customer_phone, total, status,
                 COALESCE(payment_method, 'online') as payment_method, payment_status, shipment_status,
                 razorpay_order_id, razorpay_payment_id, awb_number, courier_partner, created_at
          FROM orders
          WHERE ${statusFilter} AND ${searchFilter}
          ORDER BY created_at DESC
          LIMIT 50
        `;

        return { orders: rows || [] };
      } catch (dbErr) {
        console.warn("[Admin Orders Fn] Direct DB query notice, trying REST client:", dbErr);
      }
    }

    let query = supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, customer_name, customer_email, customer_phone, total, status, payment_method, payment_status, shipment_status, razorpay_order_id, razorpay_payment_id, awb_number, courier_partner, created_at",
      )
      .order("created_at", { ascending: false });

    if (data.filter && data.filter !== "all") {
      const safeFilter = data.filter.replace(/[^a-zA-Z0-9_-]/g, "");
      if (safeFilter === "cod") {
        query = query.eq("payment_method", "cod");
      } else if (safeFilter === "paid") {
        query = query.eq("payment_status", "paid");
      } else if (safeFilter === "pending_payment") {
        query = query.eq("payment_status", "pending");
      } else if (safeFilter) {
        query = query.or(`status.eq."${safeFilter}",shipment_status.eq."${safeFilter}"`);
      }
    }

    if (data.search && data.search.trim()) {
      const safeSearch = data.search
        .trim()
        .replace(/[,()*\\"]/g, "")
        .slice(0, 80);
      if (safeSearch) {
        const pat = `"%${safeSearch}%"`;
        query = query.or(
          `order_number.ilike.${pat},customer_name.ilike.${pat},customer_email.ilike.${pat},awb_number.ilike.${pat}`,
        );
      }
    }

    interface AdminOrderListRow {
      id: string;
      order_number: string | null;
      customer_name: string | null;
      customer_email: string | null;
      customer_phone: string | null;
      total: number;
      status: string;
      payment_method?: string | null;
      payment_status: string | null;
      shipment_status: string | null;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      awb_number: string | null;
      courier_partner: string | null;
      created_at: string;
    }

    let ordersList: AdminOrderListRow[] = [];
    const { data: orders, error } = await query.limit(50);
    if (error) {
      console.warn(
        "[Admin Orders] Error fetching orders, attempting fallback query:",
        error.message,
      );
      const fallbackQuery = supabaseAdmin
        .from("orders")
        .select(
          "id, order_number, customer_name, customer_email, customer_phone, total, status, payment_status, shipment_status, razorpay_order_id, razorpay_payment_id, awb_number, courier_partner, created_at",
        )
        .order("created_at", { ascending: false });
      const { data: fallbackOrders, error: fallbackError } = await fallbackQuery.limit(50);
      if (fallbackError) {
        console.error("[Admin Orders] Fallback query failed:", fallbackError);
        throw new Error("Failed to load orders");
      }
      ordersList = (fallbackOrders || []).map((o) => {
        const rec = o as unknown as AdminOrderListRow;
        return {
          ...rec,
          payment_method: rec.payment_method || "online",
        };
      });
    } else {
      ordersList = (orders || []) as unknown as AdminOrderListRow[];
    }

    return ordersList;
  });
