import { describe, expect, it } from "vitest";
import {
  PRODUCTS,
  SIZES,
  getProductMeasurement,
  getProductSizeStock,
  getProductSizes,
  isAllowedSize,
  isAllowedSizeForProduct,
  validateAllowedOrderSizes,
} from "@/lib/products";

describe("Storefront & server size restriction (S, M, L, XL only)", () => {
  it("exports strictly S, M, L, XL in SIZES and rejects XS/XXL via isAllowedSize", () => {
    expect([...SIZES]).toEqual(["S", "M", "L", "XL"]);
    expect(isAllowedSize("S")).toBe(true);
    expect(isAllowedSize("M")).toBe(true);
    expect(isAllowedSize("L")).toBe(true);
    expect(isAllowedSize("XL")).toBe(true);
    expect(isAllowedSize("XS")).toBe(false);
    expect(isAllowedSize("XXL")).toBe(false);
    expect(isAllowedSize("")).toBe(false);
  });

  it("ensures all catalog fallback products only list stock keys in S, M, L, XL", () => {
    for (const product of PRODUCTS) {
      for (const sizeKey of Object.keys(product.stock)) {
        expect(isAllowedSize(sizeKey)).toBe(true);
      }
    }
  });

  it("rejects discontinued sizes during checkout size validation", () => {
    expect(() => validateAllowedOrderSizes([{ size: "S" }, { size: "XL" }])).not.toThrow();

    expect(() => validateAllowedOrderSizes([{ size: "XXL" }])).toThrow(
      /no longer available|S, M, L, or XL/i,
    );
    expect(() => validateAllowedOrderSizes([{ size: "XS" }])).toThrow(
      /no longer available|S, M, L, or XL/i,
    );
  });

  it("supports configured numeric garment sizing and per-color stock resolution without forcing one size system", () => {
    const numericProduct = {
      sizes: ["38", "40", "42", "44"],
      stock: { "38": 4, "40": 0, "42": 7, "44": 2 },
      colorStock: {
        Navy: { "38": 3, "40": 0, "42": 5, "44": 1 },
        Cream: { "38": 1, "40": 0, "42": 0, "44": 1 },
      },
      measurements: {
        "42": { chest: "45.25in" },
      },
    };

    expect(getProductSizes(numericProduct)).toEqual(["38", "40", "42", "44"]);
    expect(isAllowedSizeForProduct("42", numericProduct)).toBe(true);
    expect(isAllowedSizeForProduct("M", numericProduct)).toBe(false);
    expect(getProductSizeStock(numericProduct, "42", "Navy")).toBe(5);
    expect(getProductSizeStock(numericProduct, "42", "Cream")).toBe(0);
    expect(getProductMeasurement(numericProduct, "42")).toEqual({ chest: "45.25in" });
    expect(getProductMeasurement(numericProduct, "38")).toBeNull();
    expect(() => validateAllowedOrderSizes([{ size: "42" }])).not.toThrow();
  });
});
