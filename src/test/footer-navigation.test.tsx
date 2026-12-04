import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BottomNav, Footer, shouldShowStorefrontFooter } from "@/components/site/Footer";
import { Header } from "@/components/site/Header";
import MobileNavSheet from "@/components/site/MobileNavSheet";
import { generateSitemapXml } from "@/server/seo";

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
    <a href={to} className={className} aria-label={ariaLabel}>
      {children}
    </a>
  ),
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => unknown;
  }) => select({ location: { pathname: "/" } }),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null, sessionToken: null }),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    cart: [],
    wishlist: ["signature-oversized-tee"],
    count: 0,
  }),
  useOptionalStore: () => ({
    cart: [],
    wishlist: ["signature-oversized-tee"],
    count: 0,
  }),
}));

vi.mock("@/server/customers", () => ({
  subscribeNewsletterServerFn: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

describe("Navigation consolidation & Footer visibility", () => {
  it("shows storefront footer on public storefront & account pages while hiding on utility/admin flows", () => {
    const visibleRoutes = [
      "/",
      "/shop",
      "/collections/t-shirts",
      "/collections/oversized",
      "/new-arrivals",
      "/sale",
      "/mens",
      "/product/signature-oversized-tee",
      "/wishlist",
      "/search",
      "/contact",
      "/about",
      "/faqs",
      "/shipping-returns",
      "/privacy",
      "/terms",
      "/account",
      "/account/",
      "/account/orders",
    ];
    for (const route of visibleRoutes) {
      expect(shouldShowStorefrontFooter(route)).toBe(true);
    }

    const hiddenRoutes = [
      "/cart",
      "/checkout",
      "/login",
      "/welcome",
      "/complete-profile",
      "/admin",
      "/admin/login",
    ];
    for (const route of hiddenRoutes) {
      expect(shouldShowStorefrontFooter(route)).toBe(false);
    }
  });

  it("renders Men's T-shirt navigation links without hoodies or unconfigured social handles", () => {
    render(<Footer socialLinks={{}} />);

    expect(screen.queryByRole("heading", { name: /my orders/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /hoodies/i })).toBeNull();
    expect(screen.queryByRole("navigation", { name: /official social media/i })).toBeNull();
    expect(screen.getByRole("link", { name: /track order/i })).toHaveAttribute(
      "href",
      "/track-order",
    );
    expect(screen.getByRole("heading", { name: /^shop$/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^support$/i })).toBeInTheDocument();

    cleanup();
    render(<Footer socialLinks={{ instagram: "https://instagram.com/cavenhurst" }} />);
    expect(screen.getByRole("link", { name: "Instagram" })).toHaveAttribute(
      "href",
      "https://instagram.com/cavenhurst",
    );
  });

  it("renders a single dedicated Wishlist nav link in Header & BottomNav and removes duplicates from MobileNavSheet and Account", () => {
    render(<Header />);
    expect(screen.getByRole("link", { name: /^account$/i })).toHaveAttribute("href", "/account");
    const headerWishlistLinks = screen.getAllByRole("link", { name: /wishlist/i });
    expect(headerWishlistLinks).toHaveLength(1);
    expect(headerWishlistLinks[0]).toHaveAttribute("href", "/wishlist");
    expect(screen.queryByRole("link", { name: /my orders/i })).toBeNull();
    cleanup();

    render(<MobileNavSheet open={true} onOpenChange={() => {}} />);
    expect(screen.getByRole("link", { name: /sign in|my account/i })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.queryByRole("link", { name: /my orders/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /wishlist/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /track order/i })).toBeNull();
    cleanup();

    render(<BottomNav />);
    expect(screen.getByRole("link", { name: /^account$/i })).toHaveAttribute("href", "/account");
    const bottomNavWishlistLinks = screen.getAllByRole("link", { name: /wishlist/i });
    expect(bottomNavWishlistLinks).toHaveLength(1);
    expect(bottomNavWishlistLinks[0]).toHaveAttribute("href", "/wishlist");
  });

  it("excludes /track-order and legacy hoodies from public XML sitemap", async () => {
    const xml = await generateSitemapXml("https://cavenhusrt.in");
    expect(xml).not.toContain("/track-order");
    expect(xml).not.toContain("/collections/hoodies");
    expect(xml).toContain("https://cavenhusrt.in/shop");
    expect(xml).toContain("https://cavenhusrt.in/collections/t-shirts");
  });
});
