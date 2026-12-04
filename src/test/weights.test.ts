import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  PRODUCTS,
  getProductVariantWeightGrams,
  resolveProductGsmForProduct,
} from "@/lib/products";
import {
  DEFAULT_PACKAGING_WEIGHT_GRAMS,
  WEIGHT_ESTIMATES_200_GSM_GRAMS,
  WEIGHT_ESTIMATES_210_GSM_GRAMS,
  WEIGHT_ESTIMATES_240_GSM_GRAMS,
  applyCourierMinimumSlab,
  calculateParcelWeightBreakdown,
  calculateVolumetricWeightKg,
  extractGsmFromFabric,
  gramsToKilograms,
  resolveEstimatedGarmentWeightGrams,
} from "@/lib/weights";

describe("200 GSM & 240 GSM initial garment weights & strict separation", () => {
  it("matches exact estimated garment weights for 200 GSM (S/M/L/XL) and 240 GSM (S/M/L/XL)", () => {
    expect(WEIGHT_ESTIMATES_200_GSM_GRAMS).toEqual({
      S: 220,
      M: 250,
      L: 280,
      XL: 310,
    });
    expect(WEIGHT_ESTIMATES_210_GSM_GRAMS).toEqual({
      S: 235,
      M: 265,
      L: 295,
      XL: 325,
    });
    expect(WEIGHT_ESTIMATES_240_GSM_GRAMS).toEqual({
      S: 280,
      M: 310,
      L: 340,
      XL: 370,
    });

    expect(resolveEstimatedGarmentWeightGrams({ gsm: 210, size: "S" }).weightGrams).toBe(235);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 210, size: "M" }).weightGrams).toBe(265);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 210, size: "L" }).weightGrams).toBe(295);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 210, size: "XL" }).weightGrams).toBe(325);

    // Automatic selection examples
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 200, size: "S" }).weightGrams).toBe(220);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 200, size: "M" }).weightGrams).toBe(250);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 200, size: "L" }).weightGrams).toBe(280);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 200, size: "XL" }).weightGrams).toBe(310);

    expect(resolveEstimatedGarmentWeightGrams({ gsm: 240, size: "S" }).weightGrams).toBe(280);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 240, size: "M" }).weightGrams).toBe(310);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 240, size: "L" }).weightGrams).toBe(340);
    expect(resolveEstimatedGarmentWeightGrams({ gsm: 240, size: "XL" }).weightGrams).toBe(370);
  });

  it("identifies product GSM automatically from catalog specs and never swaps 200 GSM with 240 GSM", () => {
    expect(extractGsmFromFabric("100% combed cotton, 200 GSM")).toBe(200);
    expect(extractGsmFromFabric("100% cotton, 240 GSM, puff-print")).toBe(240);

    const essentialTee200 = PRODUCTS.find((p) => p.slug === "relaxed-essential-tee")!;
    const oversizedTee240 = PRODUCTS.find((p) => p.slug === "signature-oversized-tee")!;

    expect(resolveProductGsmForProduct(essentialTee200)).toBe(200);
    expect(resolveProductGsmForProduct(oversizedTee240)).toBe(240);

    expect(getProductVariantWeightGrams(essentialTee200, "S")).toBe(220);
    expect(getProductVariantWeightGrams(essentialTee200, "M")).toBe(250);
    expect(getProductVariantWeightGrams(essentialTee200, "L")).toBe(280);
    expect(getProductVariantWeightGrams(essentialTee200, "XL")).toBe(310);

    expect(getProductVariantWeightGrams(oversizedTee240, "S")).toBe(280);
    expect(getProductVariantWeightGrams(oversizedTee240, "M")).toBe(310);
    expect(getProductVariantWeightGrams(oversizedTee240, "L")).toBe(340);
    expect(getProductVariantWeightGrams(oversizedTee240, "XL")).toBe(370);

    // Even if a 200 GSM garment mentions Oversized fit, explicit 200 GSM always wins
    expect(
      resolveEstimatedGarmentWeightGrams({
        gsm: 200,
        fit: "Oversized",
        category: "t-shirts",
        size: "M",
      }).weightGrams,
    ).toBe(250);
  });

  it("supports admin verified manufacturer weight overrides per variant", () => {
    const productWithMeasuredVariant = {
      ...PRODUCTS.find((p) => p.slug === "signature-oversized-tee")!,
      variantWeights: {
        "Midnight Navy|M": 324,
        "Silver Grey|M": 318,
      },
    };
    expect(getProductVariantWeightGrams(productWithMeasuredVariant, "M", "Midnight Navy")).toBe(
      324,
    );
    expect(getProductVariantWeightGrams(productWithMeasuredVariant, "M", "Silver Grey")).toBe(318);
    // Un-overridden variant falls back cleanly to 240 GSM size L estimate
    expect(getProductVariantWeightGrams(productWithMeasuredVariant, "L", "Midnight Navy")).toBe(
      340,
    );
  });
});

describe("Parcel weight calculation, volumetric separation & courier slab rules", () => {
  it("computes mixed GSM, multi-quantity, multi-size/color parcel weights plus actual packaging weight", () => {
    // 1 × 200 GSM M (250g) + 1 × 240 GSM XL (370g) + 20g packaging = 640g = 0.64kg
    const mixedDefaultPkg = calculateParcelWeightBreakdown({
      items: [
        { slug: "relaxed-essential-tee", size: "M", color: "Cream", qty: 1, gsm: 200 },
        { slug: "signature-oversized-tee", size: "XL", color: "Midnight Navy", qty: 1, gsm: 240 },
      ],
      packagingWeightGrams: DEFAULT_PACKAGING_WEIGHT_GRAMS,
    });
    expect(mixedDefaultPkg.garmentsWeightGrams).toBe(620);
    expect(mixedDefaultPkg.packagingWeightGrams).toBe(20);
    expect(mixedDefaultPkg.actualWeightGrams).toBe(640);
    expect(mixedDefaultPkg.actualWeightKg).toBe(0.64);

    // Configured 50g box packaging example -> 250 + 370 + 50 = 670g = 0.67kg
    const mixed50gPkg = calculateParcelWeightBreakdown({
      items: [
        { slug: "relaxed-essential-tee", size: "M", color: "Cream", qty: 1, gsm: 200 },
        { slug: "signature-oversized-tee", size: "XL", color: "Silver Grey", qty: 1, gsm: 240 },
      ],
      packagingWeightGrams: 50,
    });
    expect(mixed50gPkg.actualWeightGrams).toBe(670);
    expect(mixed50gPkg.actualWeightKg).toBe(0.67);

    // Multi-qty mixed GSM + sizes + colors in one parcel:
    // 2 × 200 GSM S (440g) + 3 × 240 GSM L (1020g) + 1 × 240 GSM M (310g) + 20g pkg = 1790g = 1.79kg
    const multiParcel = calculateParcelWeightBreakdown({
      items: [
        { slug: "relaxed-essential-tee", size: "S", color: "Cream", qty: 2, gsm: 200 },
        { slug: "signature-oversized-tee", size: "L", color: "Midnight Navy", qty: 3, gsm: 240 },
        { slug: "mythic-graphic-tee", size: "M", color: "Jet Black", qty: 1, gsm: 240 },
      ],
      packagingWeightGrams: 20,
    });
    expect(multiParcel.garmentsWeightGrams).toBe(1770);
    expect(multiParcel.actualWeightGrams).toBe(1790);
    expect(multiParcel.actualWeightKg).toBe(1.79);
  });

  it("keeps actual weight and volumetric weight separate and applies courier slab only when required", () => {
    expect(gramsToKilograms(240)).toBe(0.24);
    expect(calculateVolumetricWeightKg({ lengthCm: 30, breadthCm: 25, heightCm: 4 })).toBe(0.6);

    const noSlab = applyCourierMinimumSlab({
      actualWeightKg: 0.24,
      volumetricWeightKg: 0.6,
      courierMinSlabKg: null,
    });
    expect(noSlab.actualWeightKg).toBe(0.24);
    expect(noSlab.volumetricWeightKg).toBe(0.6);
    expect(noSlab.chargeableWeightKg).toBe(0.6);
    expect(noSlab.slabApplied).toBe(false);

    // Flat mailer: volumetric 0.15 kg, actual 0.24 kg, courier requires 0.5 kg min slab -> slabApplied = true
    const surfaceCourierSlab = applyCourierMinimumSlab({
      actualWeightKg: 0.24,
      volumetricWeightKg: 0.15,
      courierMinSlabKg: 0.5,
    });
    expect(surfaceCourierSlab.actualWeightKg).toBe(0.24);
    expect(surfaceCourierSlab.volumetricWeightKg).toBe(0.15);
    expect(surfaceCourierSlab.chargeableWeightKg).toBe(0.5);
    expect(surfaceCourierSlab.slabApplied).toBe(true);
  });
});

describe("Server variant weight resolver (DB + catalog fallback)", () => {
  afterEach(() => {
    vi.doUnmock("@/server/db");
    vi.doUnmock("@/integrations/supabase/client.server");
  });

  beforeEach(() => {
    vi.resetModules();
  });

  it("resolves DB product_variants measured weight overrides separately per product, color, and size", async () => {
    const dbProducts = [
      {
        id: "11111111-1111-4111-8111-111111111101",
        slug: "relaxed-essential-tee",
        name: "Relaxed Essential Tee",
        category_slug: "t-shirts",
        fabric: "100% combed cotton, 200 GSM",
        gsm: 200,
        fit: "Relaxed",
      },
      {
        id: "11111111-1111-4111-8111-111111111102",
        slug: "signature-oversized-tee",
        name: "Signature Oversized Tee",
        category_slug: "t-shirts",
        fabric: "100% combed cotton, 240 GSM",
        gsm: 240,
        fit: "Oversized",
      },
    ];
    const dbVariants = [
      {
        id: "v1",
        product_id: "11111111-1111-4111-8111-111111111101",
        size: "M",
        color: "Cream",
        gsm: 200,
        weight_grams: 256, // Admin-updated measured 200 GSM Cream M weight
      },
      {
        id: "v2",
        product_id: "11111111-1111-4111-8111-111111111102",
        size: "XL",
        color: "Midnight Navy",
        gsm: 240,
        weight_grams: 370,
      },
    ];

    vi.doMock("@/server/db", () => ({
      getDb: () => null,
    }));
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: {
        from: (table: string) => ({
          select: () => ({
            in: async () => ({
              data: table === "products" ? dbProducts : dbVariants,
              error: null,
            }),
          }),
        }),
      },
    }));

    const { resolveServerOrderParcelWeight } = await import("@/server/parcel-weight");
    const result = await resolveServerOrderParcelWeight({
      items: [
        { slug: "relaxed-essential-tee", size: "M", color: "Cream", qty: 2 },
        { slug: "signature-oversized-tee", size: "XL", color: "Midnight Navy", qty: 1 },
      ],
      packagingWeightGrams: 20,
    });

    // 2 * 256 (DB override) + 1 * 370 + 20 packaging = 902 g = 0.902 kg
    expect(result.garmentsWeightGrams).toBe(882);
    expect(result.packagingWeightGrams).toBe(20);
    expect(result.actualWeightGrams).toBe(902);
    expect(result.actualWeightKg).toBe(0.902);
    expect(result.items[0]?.weightSource).toBe("variant_override");
    expect(result.items[0]?.gsm).toBe(200);
    expect(result.items[1]?.gsm).toBe(240);
  });
});
