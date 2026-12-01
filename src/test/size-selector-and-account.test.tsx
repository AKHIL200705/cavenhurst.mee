import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductSizeSelector } from "@/components/site/ProductSizeSelector";
import { CustomerDashboardOverview } from "@/components/account/CustomerDashboardOverview";
import { PRODUCTS, type Product } from "@/lib/products";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
});

describe("ProductSizeSelector redesign", () => {
  const sampleTee = PRODUCTS[0]!;

  it("updates garment measurements dynamically when selecting sizes and opens/closes Size Chart modal", () => {
    const onSelectSize = vi.fn();
    const { rerender } = render(
      <ProductSizeSelector
        product={sampleTee}
        selectedSize={null}
        selectedColor={sampleTee.colors[0]?.name}
        onSelectSize={onSelectSize}
      />,
    );

    expect(screen.getByTestId("garment-measurement-line")).toHaveTextContent(
      /Select a size to view exact garment measurements/i,
    );
    expect(screen.queryByText(/Compare with standard sizing/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^L$/ }));
    expect(onSelectSize).toHaveBeenCalledWith("L");

    rerender(
      <ProductSizeSelector
        product={sampleTee}
        selectedSize="L"
        selectedColor={sampleTee.colors[0]?.name}
        onSelectSize={onSelectSize}
      />,
    );

    expect(screen.getByText(/GARMENT:/i)).toHaveTextContent(
      "GARMENT: Chest 44in · Length 30in · Shoulder 21in",
    );

    fireEvent.click(screen.getByRole("button", { name: /Size Chart/i }));
    expect(screen.getByRole("heading", { name: /^Size Chart$/i })).toBeInTheDocument();
    expect(screen.getByText("44in")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /^Close$/i })[0]!);
    expect(screen.queryByRole("heading", { name: /^Size Chart$/i })).toBeNull();
  });

  it("supports per-product numeric sizing, color-specific availability, and brand-neutral standard sizing comparison when configured", () => {
    const tailoredProduct: Pick<
      Product,
      | "slug"
      | "name"
      | "category"
      | "fit"
      | "sizes"
      | "stock"
      | "colorStock"
      | "measurements"
      | "standardSizingMap"
    > = {
      slug: "tailored-overshirt",
      name: "Tailored Overshirt",
      category: "t-shirts",
      fit: "Tailored",
      sizes: ["38", "40", "42", "44"],
      stock: { "38": 3, "40": 2, "42": 4, "44": 1 },
      colorStock: {
        Midnight: { "38": 3, "40": 2, "42": 4, "44": 1 },
        Stone: { "38": 3, "40": 0, "42": 4, "44": 0 },
      },
      measurements: {
        "38": { chest: "41.25in", length: "28.5in" },
        "40": { chest: "43.25in", length: "29.0in" },
        "42": { chest: "45.25in", length: "29.5in" },
        "44": { chest: "47.25in", length: "30.0in" },
      },
      standardSizingMap: {
        "38": "S",
        "40": "M",
        "42": "L",
        "44": "XL",
      },
    };

    const { rerender } = render(
      <ProductSizeSelector
        product={tailoredProduct}
        selectedSize="42"
        selectedColor="Midnight"
        onSelectSize={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: /^38$/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /^40$/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /^42$/ })).toBeEnabled();
    expect(screen.getByText(/GARMENT:/i)).toHaveTextContent(
      "GARMENT: Chest 45.25in · Length 29.5in",
    );

    const compareCheckbox = screen.getByRole("checkbox", {
      name: /Compare with standard sizing/i,
    });
    expect(compareCheckbox).toBeInTheDocument();
    fireEvent.click(compareCheckbox);
    expect(screen.getByText(/42 \(L\)/)).toBeInTheDocument();

    rerender(
      <ProductSizeSelector
        product={tailoredProduct}
        selectedSize="42"
        selectedColor="Stone"
        onSelectSize={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: /Size 40 Out of stock/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Size 44 Out of stock/i })).toBeDisabled();
  });
});

describe("CustomerDashboardOverview redesigned Account cards", () => {
  it("renders profile header, preferences card, shopping activity, real payments/services, and coupons card without fake entries", () => {
    const onNavigate = vi.fn();
    render(
      <CustomerDashboardOverview
        customerName="Akhil Kumar"
        customerEmail="akhil@example.com"
        customerPhone="9876543210"
        sizePreference="L"
        orders={[]}
        savedBagCount={2}
        wishlistCount={3}
        addressesCount={1}
        couponsCount={2}
        onSelectOrder={vi.fn()}
        onNavigateSection={onNavigate}
        onEditProfile={vi.fn()}
      />,
    );

    expect(screen.getByText("Akhil Kumar")).toBeInTheDocument();
    expect(screen.getByText(/Size Fit: L/)).toBeInTheDocument();
    expect(screen.getByText(/Akhil's Preferences/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Personal Details, Saved Addresses, Size Preferences/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /My Orders/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Wishlist/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Coupons/i })).toBeInTheDocument();

    // Ensure no unimplemented/fake financial or third-party cards leaked
    expect(
      screen.queryByText(/Credit Card|Pay Later|Personal Loan|Gift Cards|MynCash/i),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Akhil's Preferences/i }));
    expect(onNavigate).toHaveBeenCalledWith("profile");

    fireEvent.click(screen.getByRole("button", { name: /Coupons/i }));
    expect(onNavigate).toHaveBeenCalledWith("coupons");
  });
});
