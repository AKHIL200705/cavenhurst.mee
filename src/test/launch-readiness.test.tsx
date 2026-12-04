import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
import {
  calculateOrderPricingPaise,
  computeTotals,
  discountPercent,
  formatINR,
  validateCatalogProductPricing,
  validateCouponRuleSafety,
} from "@/lib/pricing";
import {
  getProductPriceIntegrity,
  inStock,
  isApprovedMensTShirtProduct,
  isProductPurchasable,
  PRODUCTS,
  validateApprovedProductCategory,
  type Product,
} from "@/lib/products";
import { ProductCard } from "@/components/site/ProductCard";
import MobileNavSheet from "@/components/site/MobileNavSheet";
import { Slider } from "@/components/ui/slider";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    className,
    "aria-label": ariaLabel,
  }: {
    to: string;
    children: ReactNode;
    className?: string;
    "aria-label"?: string;
  }) => (
    <a href={typeof to === "string" ? to : "#"} className={className} aria-label={ariaLabel}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null, sessionToken: null }),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    cart: [],
    wishlist: [],
    count: 0,
    toggleWish: vi.fn(() => true),
    add: vi.fn(() => true),
  }),
  useOptionalStore: () => ({
    cart: [],
    wishlist: [],
    count: 0,
  }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("@/server/db");
  vi.doUnmock("@/integrations/supabase/client.server");
  vi.doUnmock("razorpay");
});

describe("Catalog Pricing & Discount Safeguards", () => {
  it("flags ₹1, ₹0, negative, NaN, price > MRP, and extreme >=85% discounts cleanly", () => {
    const oneRupeeTee = validateCatalogProductPricing({ price: 1, mrp: 1099 });
    expect(oneRupeeTee.valid).toBe(false);
    expect(oneRupeeTee.reason).toContain("minimum");

    expect(validateCatalogProductPricing({ price: 0, mrp: 999 }).valid).toBe(false);
    expect(validateCatalogProductPricing({ price: -10, mrp: 999 }).valid).toBe(false);
    expect(validateCatalogProductPricing({ price: Number.NaN, mrp: 999 }).valid).toBe(false);
    expect(validateCatalogProductPricing({ price: 1299, mrp: 999 }).valid).toBe(false);
    expect(validateCatalogProductPricing({ price: 120, mrp: 1099 }).valid).toBe(false); // 89% off >= 85%

    const validTee = validateCatalogProductPricing({ price: 879, mrp: 1099 });
    expect(validTee.valid).toBe(true);
    expect(validTee.discountPercent).toBe(20);
  });

  it("never produces ₹NaN in formatINR or 100%/NaN in discountPercent", () => {
    expect(formatINR(Number.NaN)).toBe("₹—");
    expect(formatINR(-1)).toBe("₹—");
    expect(discountPercent(0, 1099)).toBe(0);
    expect(discountPercent(Number.NaN, 1099)).toBe(0);
    expect(discountPercent(1200, 999)).toBe(0);
    expect(discountPercent(879, 1099)).toBe(20);
  });

  it("blocks unsafe 100% / negative coupons while allowing compliant promotional rules", () => {
    expect(validateCouponRuleSafety({ discountType: "percentage", discountValue: 100 }).safe).toBe(
      false,
    );
    expect(validateCouponRuleSafety({ discountType: "percentage", discountValue: 0 }).safe).toBe(
      false,
    );
    expect(validateCouponRuleSafety({ discountType: "percentage", discountValue: 10 }).safe).toBe(
      true,
    );

    const blockedRes = calculateOrderPricingPaise({
      items: [{ price: 879, qty: 2 }],
      couponCode: "CAVEN10",
      couponRule: {
        code: "CAVEN10",
        discountType: "percentage",
        discountValue: 100,
        minOrderValue: 1,
      },
    });
    expect(blockedRes.discount).toBe(0);
    expect(blockedRes.total).toBe(1758);
    expect(blockedRes.couponRejectionReason).toContain("safe storefront limit");

    // computeTotals also honors minimum threshold for CAVEN10
    expect(computeTotals(879, "CAVEN10").discount).toBe(0);
    expect(computeTotals(1758, "CAVEN10").discount).toBe(176);
  });

  it("validates every seeded product in PRODUCTS and evaluates colorStock in inStock / isProductPurchasable", () => {
    for (const p of PRODUCTS) {
      expect(getProductPriceIntegrity(p).valid).toBe(true);
    }

    const defectiveProduct: Product = {
      ...PRODUCTS[0]!,
      price: 1,
      mrp: 1099,
      stock: { M: 10 },
    };
    expect(isProductPurchasable(defectiveProduct)).toBe(false);

    const colorStockOnly: Product = {
      ...PRODUCTS[0]!,
      stock: { S: 0, M: 0, L: 0, XL: 0 },
      colorStock: { "Midnight Navy": { M: 3 } },
    };
    expect(inStock(colorStockOnly)).toBe(true);
    expect(isProductPurchasable(colorStockOnly)).toBe(true);
  });
});

describe("Storefront Price Defect Blocking & Accessibility Controls", () => {
  it("hides 100% OFF, disables purchase CTA, and labels review state on defective ₹1 ProductCard", () => {
    const defective: Product = {
      ...PRODUCTS[0]!,
      slug: "signature-oversized-tee",
      price: 1,
      mrp: 1099,
    };

    render(<ProductCard p={defective} />);

    expect(screen.queryByText(/100% OFF/i)).toBeNull();
    expect(screen.getByText("Price Review")).toBeInTheDocument();
    expect(screen.getByText(/Unavailable — Price Review/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Temporarily unavailable/i })).toBeDisabled();
  });

  it("renders Privacy & Terms links in MobileNavSheet without duplicating Wishlist and labels dual Slider thumbs", () => {
    render(<MobileNavSheet open={true} onOpenChange={() => {}} />);

    expect(screen.getByRole("link", { name: /Privacy Policy/i })).toHaveAttribute(
      "href",
      "/privacy",
    );
    expect(screen.getByRole("link", { name: /Terms & Conditions/i })).toHaveAttribute(
      "href",
      "/terms",
    );
    expect(screen.queryByRole("link", { name: /Wishlist/i })).toBeNull();

    cleanup();
    render(
      <Slider
        min={0}
        max={5000}
        step={100}
        value={[500, 3000]}
        thumbLabels={["Minimum price", "Maximum price"]}
      />,
    );

    expect(screen.getByRole("slider", { name: "Minimum price" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Maximum price" })).toBeInTheDocument();
  });
});

describe("Server Order, Payment & Admin Price Safeguards", () => {
  it("blocks ₹1 product checkout & 100% coupons in calculateOrderTotals and falls back to REST on SQL error", async () => {
    const failingSql = Object.assign(() => Promise.reject(new Error("transient db read error")), {
      json: (v: unknown) => v,
    });

    const restProducts = [
      {
        id: "prod-1-uuid",
        slug: "signature-oversized-tee",
        name: "Signature Oversized Tee",
        price: 1,
        mrp: 1099,
        stock: { M: 10 },
        is_published: true,
        images: [],
      },
    ];

    vi.doMock("@/server/db", () => ({ getDb: () => failingSql }));
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: {
        from: (table: string) => ({
          select: () => ({
            in: () => ({
              eq: async () => ({ data: table === "products" ? restProducts : [], error: null }),
            }),
            lt: () => ({
              eq: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        }),
      },
    }));

    const { calculateOrderTotals } = await import("@/server/order-totals");
    await expect(
      calculateOrderTotals(
        [{ slug: "signature-oversized-tee", size: "M", color: "Midnight Navy", qty: 1 }],
        null,
        0,
      ),
    ).rejects.toThrow(/pricing verification check/i);

    // Non-positive quantity is also rejected upfront
    await expect(
      calculateOrderTotals(
        [{ slug: "signature-oversized-tee", size: "M", color: "Midnight Navy", qty: 0 }],
        null,
        0,
      ),
    ).rejects.toThrow(/Invalid quantity/i);
  });

  it("rejects non-INR currency and tampered order amounts in processCreateOrderApi", async () => {
    process.env["RAZORPAY_KEY_ID"] = "rzp_test_launch_check";
    process.env["RAZORPAY_KEY_SECRET"] = "secret_launch_check";

    const mockOrderId = "11111111-1111-4111-8111-111111111111";
    const mockSql = Object.assign(async () => [{ total: 1199, payment_status: "pending" }], {
      json: (v: unknown) => v,
    });

    vi.doMock("@/server/db", () => ({ getDb: () => mockSql }));
    vi.doMock("razorpay", () => ({
      default: class MockRazorpay {
        orders = { create: vi.fn() };
        payments = { fetch: vi.fn(), refund: vi.fn() };
      },
    }));

    const { processCreateOrderApi } = await import("@/server/razorpay");

    const badCurrency = await processCreateOrderApi({ amount: 119900, currency: "USD" });
    expect(badCurrency.status).toBe(400);

    const tampered = await processCreateOrderApi({
      amount: 100, // tampered ₹1 instead of ₹1,199
      currency: "INR",
      orderId: mockOrderId,
    });
    expect(tampered.status).toBe(400);
    expect(String(tampered.body["error"])).toContain("mismatch");
  });

  it("enforces Men's T-Shirts Only across catalog items and rejects prohibited categories", () => {
    for (const prod of PRODUCTS) {
      expect(isApprovedMensTShirtProduct(prod)).toBe(true);
    }

    expect(validateApprovedProductCategory("t-shirts", "Classic Tee").valid).toBe(true);
    expect(validateApprovedProductCategory("oversized", "Boxy Oversized Tee").valid).toBe(true);
    expect(validateApprovedProductCategory("heavyweight", "240 GSM Heavyweight Tee").valid).toBe(
      true,
    );
    expect(validateApprovedProductCategory("hoodies", "Classic Hoodie").valid).toBe(false);
    expect(validateApprovedProductCategory("t-shirts", "Women's Cropped Tee").valid).toBe(false);
    expect(validateApprovedProductCategory("t-shirts", "Unisex Boxy Tee").valid).toBe(false);
    expect(validateApprovedProductCategory("jackets", "Bomber Jacket").valid).toBe(false);
    expect(validateApprovedProductCategory("shirts", "Formal Linen Shirt").valid).toBe(false);
  });

  it("blocks non-T-shirt products and mismatched variant colors in calculateOrderTotals", async () => {
    const restProducts = [
      {
        id: "prod-hoodie-uuid",
        slug: "classic-hoodie",
        name: "Classic Hoodie",
        category_slug: "hoodies",
        description: "Legacy hoodie",
        price: 1899,
        mrp: 2499,
        stock: { M: 10 },
        is_published: true,
        images: [],
      },
      {
        id: "prod-tee-uuid",
        slug: "signature-oversized-tee",
        name: "Signature Oversized Tee",
        category_slug: "t-shirts",
        description: "240 GSM men's tee",
        price: 899,
        mrp: 1099,
        stock: { M: 5 },
        is_published: true,
        images: [],
      },
    ];
    const restVariants = [
      {
        id: "var-tee-navy-m",
        product_id: "prod-tee-uuid",
        size: "M",
        color: "Midnight Navy",
        stock_quantity: 5,
        additional_price: 0,
      },
    ];

    vi.doMock("@/server/db", () => ({ getDb: () => null }));
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: {
        from: (table: string) => ({
          select: () => ({
            in: (_col: string) => ({
              eq: async () => ({
                data: table === "products" ? restProducts : [],
                error: null,
              }),
              then: (resolve: (val: unknown) => void) =>
                resolve({
                  data: table === "product_variants" ? restVariants : [],
                  error: null,
                }),
            }),
            lt: () => ({
              eq: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        }),
      },
    }));

    const { calculateOrderTotals } = await import("@/server/order-totals");

    await expect(
      calculateOrderTotals(
        [{ slug: "classic-hoodie", size: "M", color: "Jet Black", qty: 1 }],
        null,
        0,
      ),
    ).rejects.toThrow(/Men's T-shirts/i);

    await expect(
      calculateOrderTotals(
        [{ slug: "signature-oversized-tee", size: "M", color: "NonExistent Color", qty: 1 }],
        null,
        0,
      ),
    ).rejects.toThrow(/not available/i);
  });

  it("sanitizes social links to HTTPS only and strips insecure URLs", async () => {
    const { normalizePublicSocialLinks } = await import("@/server/catalog");
    expect(
      normalizePublicSocialLinks({
        instagram: "https://instagram.com/cavenhurst",
        facebook: "http://facebook.com/insecure",
        youtube: "javascript:alert(1)",
        x: "https://x.com/cavenhurst",
      }),
    ).toEqual({
      instagram: "https://instagram.com/cavenhurst",
      x: "https://x.com/cavenhurst",
    });
  });
});
