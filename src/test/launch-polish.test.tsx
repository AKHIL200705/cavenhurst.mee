import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Header, AnnouncementBar } from "@/components/site/Header";
import { ProductImageGallery } from "@/components/site/ProductImageGallery";
import { FREE_SHIPPING_THRESHOLD, SHIPPING_FEE } from "@/lib/pricing";
import { PRODUCTS, getProductGalleryImages, resolveProductAsset } from "@/lib/products";

const navigateMock = vi.fn();
const useAuthMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: Record<string, unknown>) => ({
    options: opts,
    useSearch: () => ({}),
  }),
  Link: ({
    to,
    children,
    className,
    "aria-label": ariaLabel,
    "data-testid": dataTestId,
  }: {
    to: string;
    children: ReactNode;
    className?: string;
    "aria-label"?: string;
    "data-testid"?: string;
  }) => (
    <a href={to} className={className} aria-label={ariaLabel} data-testid={dataTestId}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => unknown;
  }) => select({ location: { pathname: "/" } }),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => useAuthMock(),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    cart: [],
    wishlist: [],
    count: 0,
  }),
  useOptionalStore: () => ({
    cart: [],
    wishlist: [],
    count: 0,
  }),
}));

vi.mock("@/server/catalog", () => ({
  getPublicSiteSocialConfigServerFn: vi.fn(async () => ({})),
}));

vi.mock("@/server/customers", () => ({
  submitContactMessageServerFn: vi.fn(),
}));

import { Route as ContactRoute } from "@/routes/contact";
import { Route as TrackOrderRoute } from "@/routes/track-order";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Men's T-shirts catalog imagery & multi-view galleries", () => {
  it("excludes retired female-model and hoodie imagery and provides multiple studio views per tee", () => {
    for (const product of PRODUCTS) {
      const joinedImages = product.images.join("|");
      expect(joinedImages).not.toContain("tee-cream");
      expect(joinedImages).not.toContain("hero-urban-motion");

      const gallery = getProductGalleryImages(product, product.colors[0]?.name);
      expect(gallery.length).toBeGreaterThanOrEqual(2);
    }

    const legacyCreamResolved = resolveProductAsset("/src/assets/tee-cream.jpg");
    expect(legacyCreamResolved).toBeTruthy();
    expect(legacyCreamResolved).not.toContain("tee-cream");
  });
});

describe("Storefront header navigation and product gallery controls", () => {
  it("displays the ₹1,699 free shipping threshold in the storefront announcement bar", () => {
    expect(FREE_SHIPPING_THRESHOLD).toBe(1699);
    expect(SHIPPING_FEE).toBe(99);
    render(<AnnouncementBar />);
    expect(screen.getByText(/free shipping on orders ₹1,699\+/i)).toBeInTheDocument();
  });

  it("prevents desktop navigation items from wrapping awkwardly", () => {
    useAuthMock.mockReturnValue({ user: null, ready: true, sessionToken: null });
    render(<Header />);

    for (const label of ["Shop All", "All Tees", "Oversized", "240 GSM"]) {
      const link = screen.getByRole("link", { name: label });
      expect(link.className).toContain("whitespace-nowrap");
    }

    const editsButton = screen.getByRole("button", { name: /edits/i });
    expect(editsButton.className).toContain("whitespace-nowrap");
  });

  it("provides prev and next gallery buttons for multi-image tees and cycles views", () => {
    render(
      <ProductImageGallery
        images={["/assets/view-1.webp", "/assets/view-2.webp", "/assets/view-3.webp"]}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const prevButton = screen.getByTestId("gallery-prev-button");
    const nextButton = screen.getByTestId("gallery-next-button");

    expect(screen.getByTestId("gallery-thumb-0")).toHaveAttribute("aria-selected", "true");
    fireEvent.click(nextButton);
    expect(screen.getByTestId("gallery-thumb-1")).toHaveAttribute("aria-selected", "true");
    fireEvent.click(prevButton);
    expect(screen.getByTestId("gallery-thumb-0")).toHaveAttribute("aria-selected", "true");
  });

  it("hides prev and next gallery buttons when only a single photo exists", () => {
    render(
      <ProductImageGallery
        images={["/assets/single-view.webp"]}
        productName="Single View Tee"
        color="Pure White"
      />,
    );

    expect(screen.queryByTestId("gallery-prev-button")).toBeNull();
    expect(screen.queryByTestId("gallery-next-button")).toBeNull();
  });
});

describe("Support & tracking route clarity", () => {
  it("removes the failing form for signed-out visitors on /contact and renders clear email + sign-in paths", () => {
    useAuthMock.mockReturnValue({ user: null, ready: true, sessionToken: null });
    const ContactComponent = ContactRoute.options.component as () => ReactNode;
    render(<ContactComponent />);

    expect(screen.getByTestId("contact-guest-panel")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /email support/i })).toHaveAttribute(
      "href",
      "mailto:support@cavenhusrt.in",
    );
    expect(screen.getByTestId("contact-signin-link")).toHaveAttribute("href", "/login");
    expect(screen.queryByTestId("contact-auth-form")).toBeNull();
  });

  it("renders the inquiry form on /contact when signed in", () => {
    useAuthMock.mockReturnValue({
      user: { id: "user-1", email: "buyer@example.com" },
      ready: true,
      sessionToken: "tok-123",
    });
    const ContactComponent = ContactRoute.options.component as () => ReactNode;
    render(<ContactComponent />);

    expect(screen.queryByTestId("contact-guest-panel")).toBeNull();
    expect(screen.getByTestId("contact-auth-form")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send message/i })).toBeInTheDocument();
  });

  it("explains sign-in requirement instead of blindly redirecting signed-out visitors on /track-order", () => {
    useAuthMock.mockReturnValue({ user: null, ready: true, sessionToken: null });
    const TrackOrderComponent = TrackOrderRoute.options.component as () => ReactNode;
    render(<TrackOrderComponent />);

    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("track-order-guest-panel")).toBeInTheDocument();
    expect(screen.getByText(/guest lookup by order id is not supported/i)).toBeInTheDocument();
    expect(screen.getByTestId("track-order-signin-link")).toHaveAttribute("href", "/login");
  });
});
