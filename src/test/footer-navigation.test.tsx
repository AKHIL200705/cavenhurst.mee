import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Footer } from "@/components/site/Footer";
import MobileNavSheet from "@/components/site/MobileNavSheet";
import { generateSitemapXml } from "@/server/seo";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null, sessionToken: null }),
}));

vi.mock("@/server/customers", () => ({
  subscribeNewsletterServerFn: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

describe("Footer & Mobile Navigation update (My Orders replaces Track Order)", () => {
  it("renders dedicated My Orders section in Footer and removes all Track Order links", () => {
    render(<Footer />);

    const myOrdersHeading = screen.getByRole("heading", { name: /my orders/i });
    expect(myOrdersHeading).toBeInTheDocument();

    const myOrdersLinks = screen.getAllByRole("link", { name: /^my orders$/i });
    expect(myOrdersLinks.length).toBeGreaterThanOrEqual(1);
    expect(myOrdersLinks[0]).toHaveAttribute("href", "/account/orders");

    expect(screen.queryByRole("link", { name: /track order/i })).toBeNull();
    expect(screen.queryByText(/track order/i)).toBeNull();
  });

  it("replaces Track Order with My Orders inside MobileNavSheet drawer", () => {
    render(<MobileNavSheet open={true} onOpenChange={() => {}} />);

    const drawerOrderLink = screen.getByRole("link", { name: /^my orders$/i });
    expect(drawerOrderLink).toHaveAttribute("href", "/account/orders");
    expect(screen.queryByRole("link", { name: /track order/i })).toBeNull();
  });

  it("excludes /track-order from public XML sitemap", async () => {
    const xml = await generateSitemapXml("https://www.cavenhusrt.in");
    expect(xml).not.toContain("/track-order");
    expect(xml).toContain("https://www.cavenhusrt.in/shop");
  });
});
