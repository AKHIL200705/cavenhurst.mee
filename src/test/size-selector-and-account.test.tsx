import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductSizeSelector } from "@/components/site/ProductSizeSelector";
import { CustomerDashboardOverview } from "@/components/account/CustomerDashboardOverview";
import { PRODUCTS, type Product } from "@/lib/products";
import { WishlistProductCard } from "@/routes/wishlist";

const mockAddToCart = vi.fn(() => true);
const mockToggleWish = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: Record<string, unknown>) => ({
    ...opts,
    useLoaderData: () => ({ products: [], error: false }),
  }),
  Link: ({
    to,
    params,
    children,
    className,
  }: {
    to: string;
    params?: { slug?: string };
    children: ReactNode;
    className?: string;
  }) => (
    <a href={params?.slug ? to.replace("$slug", params.slug) : to} className={className}>
      {children}
    </a>
  ),
  useRouter: () => ({ invalidate: vi.fn() }),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    wishlist: [PRODUCTS[0]!.slug],
    add: mockAddToCart,
    toggleWish: mockToggleWish,
  }),
}));

vi.mock("@/server/catalog", () => ({
  getStoreCatalogServerFn: vi.fn(async () => PRODUCTS),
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

describe("CustomerDashboardOverview consolidated mobile-first Account UI", () => {
  it("renders strictly the 5 Account items without Wishlist, Coupons, or duplicate dashboard clutter", () => {
    const onNavigate = vi.fn();
    const onSignOut = vi.fn();
    render(
      <CustomerDashboardOverview
        customerName="Akhil Kumar"
        customerEmail="akhil@example.com"
        customerPhone="9876543210"
        sizePreference="L"
        ordersCount={4}
        addressesCount={1}
        onNavigateSection={onNavigate}
        onSignOut={onSignOut}
      />,
    );

    expect(screen.getByRole("heading", { name: /^My Profile$/i })).toBeInTheDocument();
    expect(screen.getByText("Akhil Kumar")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /My Orders/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /Personal Details/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /Saved Addresses/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /Sign Out/i })).toHaveLength(1);

    // Ensure Wishlist, Coupons, and duplicate dashboard / fake financial / admin elements do not exist in Account
    expect(screen.queryByRole("button", { name: /Wishlist/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Coupons|Rewards/i })).toBeNull();
    expect(
      screen.queryByText(
        /Wishlist|Rewards & Coupons|Private Client Dashboard|Atelier Account|Total Orders|Active Orders|Total Spent|Recent Orders|Saved Bag|Admin Console|Credit Card|Pay Later|Personal Loan|Gift Cards|MynCash/i,
      ),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Personal Details/i }));
    expect(onNavigate).toHaveBeenCalledWith("profile");

    fireEvent.click(screen.getByRole("button", { name: /My Orders/i }));
    expect(onNavigate).toHaveBeenCalledWith("orders");

    fireEvent.click(screen.getByRole("button", { name: /Sign Out/i }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});

describe("WishlistProductCard standalone Wishlist functionality", () => {
  it("shows image, link, price, available colours & sizes, and supports Add to Cart and Remove", () => {
    mockAddToCart.mockClear();
    mockToggleWish.mockClear();

    const productWithColors: Product = {
      ...PRODUCTS[0]!,
      name: "Heritage Heavyweight Tee",
      slug: "heritage-heavyweight-tee",
      price: 1799,
      mrp: 2499,
      colors: [
        { name: "Obsidian", hex: "#141414" },
        { name: "Ecru", hex: "#f4efe6" },
      ],
      colorImages: {
        Obsidian: "/img/obsidian.jpg",
        Ecru: "/img/ecru.jpg",
      },
      sizes: ["S", "M", "L", "XL"],
      stock: { S: 0, M: 3, L: 2, XL: 1 },
      colorStock: {
        Obsidian: { S: 0, M: 3, L: 2, XL: 1 },
        Ecru: { S: 0, M: 2, L: 4, XL: 1 },
      },
    };

    render(<WishlistProductCard p={productWithColors} />);

    const productLinks = screen.getAllByRole("link", { name: /Heritage Heavyweight Tee/i });
    expect(productLinks).toHaveLength(2);
    for (const link of productLinks) {
      expect(link).toHaveAttribute("href", "/product/heritage-heavyweight-tee");
    }
    expect(
      screen.getByRole("img", { name: /Heritage Heavyweight Tee in Obsidian/i }),
    ).toHaveAttribute("src", "/img/obsidian.jpg");
    expect(screen.getByText(/₹1,799/)).toBeInTheDocument();

    // Out-of-stock variant is disabled cleanly
    expect(
      screen.getByRole("button", { name: /Heritage Heavyweight Tee size S out of stock/i }),
    ).toBeDisabled();

    // Switching colour updates preview image and chooses available size
    fireEvent.click(screen.getByRole("button", { name: /Heritage Heavyweight Tee colour Ecru/i }));
    expect(screen.getByRole("img", { name: /Heritage Heavyweight Tee in Ecru/i })).toHaveAttribute(
      "src",
      "/img/ecru.jpg",
    );

    fireEvent.click(screen.getByRole("button", { name: /^Heritage Heavyweight Tee size L$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Add to Cart/i }));
    expect(mockAddToCart).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: "heritage-heavyweight-tee",
        color: "Ecru",
        size: "L",
        qty: 1,
        maxStock: 4,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Remove Heritage Heavyweight Tee from wishlist/i }),
    );
    expect(mockToggleWish).toHaveBeenCalledWith("heritage-heavyweight-tee");
  });
});
