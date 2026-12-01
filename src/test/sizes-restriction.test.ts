import { describe, expect, it } from "vitest";
import { PRODUCTS, SIZES, isAllowedSize, validateAllowedOrderSizes } from "@/lib/products";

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
});
