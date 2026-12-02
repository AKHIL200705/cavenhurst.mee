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

describe("Navigation consolidation & Account-only Footer visibility", () => {
  it("shows storefront footer strictly on /account and hides it across shopping & browsing routes", () => {
    expect(shouldShowStorefrontFooter("/account")).toBe(true);
    expect(shouldShowStorefrontFooter("/account/")).toBe(true);

    const hiddenRoutes = [
      "/",
      "/shop",
      "/collections/t-shirts",
      "/collections/oversized",
      "/new-arrivals",
      "/sale",
      "/mens",
      "/product/signature-oversized-tee",
      "/cart",
      "/checkout",
      "/wishlist",
      "/search",
      "/contact",
      "/about",
      "/faqs",
      "/shipping-returns",
      "/privacy",
      "/terms",
      "/login",
      "/complete-profile",
      "/account/orders",
    ];
    for (const route of hiddenRoutes) {
      expect(shouldShowStorefrontFooter(route)).toBe(false);
    }
  });

  it("removes duplicate My Orders & Account columns from Footer", () => {
    render(<Footer />);

    expect(screen.queryByRole("heading", { name: /my orders/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^my orders$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /track order/i })).toBeNull();
    expect(screen.getByRole("heading", { name: /^shop$/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^support$/i })).toBeInTheDocument();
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

  it("excludes /track-order from public XML sitemap", async () => {
    const xml = await generateSitemapXml("https://www.cavenhusrt.in");
    expect(xml).not.toContain("/track-order");
    expect(xml).toContain("https://www.cavenhusrt.in/shop");
  });
});
