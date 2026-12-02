import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    className,
  }: {
    children: React.ReactNode;
    to?: string;
    className?: string;
  }) => (
    <a href={typeof to === "string" ? to : "#"} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  getDb: () => null,
  supabaseAdmin: { from: vi.fn() },
  createSupabaseAdminClient: vi.fn(() => {
    throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY");
  }),
}));

vi.mock("@/server/shiprocket", () => ({
  checkShiprocketConfigured: () => false,
  trackShiprocketShipment: vi.fn(),
  cancelShiprocketShipment: vi.fn(async () => ({ cancelled: true })),
}));

vi.mock("@/server/notifications", () => ({
  notifyOrderShippingMilestone: vi.fn(async () => {}),
}));

vi.mock("@/server/catalog", () => ({
  restockOrderInventory: vi.fn(async () => {}),
}));

vi.mock("@/server/orders", () => ({
  releaseOrderInventoryReservations: vi.fn(async () => {}),
}));

import {
  sanitizeCustomerFacingCopy,
  sanitizeCustomerHistoryActor,
  sanitizeCustomerHistoryComment,
  toCustomerErrorMessage,
} from "@/lib/safe-error";
import { buildOrderInvoiceHtml } from "@/lib/invoice";
import {
  MY_ORDERS_FILTERS,
  filterCustomerOrders,
  formatPaymentPresentation,
  type CustomerOrderSummaryDTO,
} from "@/lib/customer-orders";
import { OrderCard3D } from "@/components/account/OrderCard3D";
import { CustomerDashboardOverview } from "@/components/account/CustomerDashboardOverview";
import { cancelAuthenticatedCustomerOrder } from "@/server/customer-orders";

afterEach(() => {
  cleanup();
});

function buildSampleOrder(
  overrides: Partial<CustomerOrderSummaryDTO> = {},
): CustomerOrderSummaryDTO {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    order_number: "CVH-2026-0088",
    created_at: "2026-11-28T10:30:00.000Z",
    updated_at: "2026-11-28T11:00:00.000Z",
    status: "confirmed",
    payment_method: "online",
    payment_status: "paid",
    razorpay_payment_id: "pay_test_999999",
    subtotal: 2499,
    discount: 200,
    shipping_fee: 0,
    taxes: 0,
    total: 2299,
    coupon_code: "CAVEN10",
    items: [
      {
        productSlug: "midnight-oversized-tee",
        name: "Midnight Oversized Tee",
        size: "L",
        color: "Midnight Navy",
        qty: 1,
        price: 2499,
        lineTotal: 2499,
        image: "/images/tee-navy.webp",
      },
    ],
    delivery_address: {
      fullName: "Aarav Verma",
      phone: "9876543210",
      email: "aarav@example.com",
      addressLine1: "42 MG Road",
      addressLine2: "Indiranagar",
      landmark: "Near Metro",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560038",
      country: "India",
    },
    provider: null,
    awb_code: "AWB889911",
    awb_number: "AWB889911",
    courier_name: "BlueDart Air",
    courier_partner: "BlueDart Air",
    shipment_status: "in_transit",
    shipment_status_id: null,
    pickup_status: "picked_up",
    pickup_pincode: "521212",
    delivery_pincode: "560038",
    shiprocket_origin: "Vijayawada, AP",
    shiprocket_destination: "Bengaluru, KA",
    shiprocket_order_id: "SR-1001",
    shiprocket_shipment_id: "SRS-2002",
    current_tracking_location: "Hyderabad Hub",
    estimated_delivery: "2026-12-03",
    pickup_date: "2026-11-29",
    delivered_date: null,
    actual_delivery_date: null,
    last_tracking_synced_at: "2026-11-29T12:00:00.000Z",
    tracking_url: "https://example.com/track/AWB889911",
    ndr_status: null,
    ndr_reason: null,
    ndr_attempts: null,
    tracking_events: [],
    history: [],
    ...overrides,
  } as CustomerOrderSummaryDTO;
}

describe("Customer-facing sanitization & error safety", () => {
  it("masks technical infrastructure strings while preserving clear validation copy", () => {
    expect(toCustomerErrorMessage(new Error("Supabase postgrest error"), "order")).toBe(
      "We couldn't load your order details. Please refresh and try again.",
    );
    expect(toCustomerErrorMessage(new Error("Razorpay order_123 webhook failed"), "payment")).toBe(
      "Your payment could not be completed. Please try again.",
    );
    expect(toCustomerErrorMessage(new Error("Shiprocket CRON_SECRET missing"), "shipping")).toBe(
      "Delivery availability could not be verified right now. Please try again.",
    );
    expect(toCustomerErrorMessage(new Error("EMAILJS_PRIVATE_KEY error"), "auth")).toBe(
      "We couldn't verify your account. Please sign in again.",
    );
    expect(toCustomerErrorMessage(new Error("Enter a valid 6-digit PIN code."), "shipping")).toBe(
      "Enter a valid 6-digit PIN code.",
    );
    expect(sanitizeCustomerFacingCopy("Prepaid (Razorpay) shipped via Shiprocket")).not.toMatch(
      /razorpay|shiprocket/i,
    );
  });

  it("sanitizes staff emails and gateway refs in order history", () => {
    expect(sanitizeCustomerHistoryActor("ops@cavenhusrt.in")).toBe("CAVENHURST Studio");
    expect(sanitizeCustomerHistoryActor("shiprocket_webhook")).toBe("Courier Updates");
    expect(sanitizeCustomerHistoryActor("razorpay_cron")).toBe("Order System");
    expect(sanitizeCustomerHistoryComment("Razorpay webhook verified pay_123456")).toBe(
      "Payment verified and order confirmed.",
    );
  });
});

describe("Luxury customer order UI, invoice, and Out for Delivery filter", () => {
  it("exposes Out for Delivery filter and hides gateway names from payment labels", () => {
    expect(MY_ORDERS_FILTERS.some((f) => f.key === "out_for_delivery")).toBe(true);
    const outOrder = buildSampleOrder({ shipment_status: "out_for_delivery" });
    const processingOrder = buildSampleOrder({
      id: "22222222-2222-4222-8222-222222222222",
      order_number: "CVH-2026-0089",
      shipment_status: "confirmed",
      status: "confirmed",
    });
    expect(filterCustomerOrders([outOrder, processingOrder], "out_for_delivery")).toHaveLength(1);

    const payment = formatPaymentPresentation("online", "paid", "pay_999");
    expect(payment.methodLabel).toBe("Secure Online Payment");
    expect(payment.statusLabel).toBe("Paid · Verified");
    expect(`${payment.methodLabel} ${payment.statusLabel}`).not.toMatch(/razorpay|shiprocket/i);
  });

  it("builds HTML order invoice safely escaping XSS payloads without leaking providers", () => {
    const html = buildOrderInvoiceHtml(
      buildSampleOrder({
        items: [
          {
            productSlug: "xss-tee",
            name: `<script>alert("xss")</script> Heavy Tee`,
            size: "M",
            color: "Noir",
            qty: 1,
            price: 1999,
            lineTotal: 1999,
            image: "/images/tee-navy.webp",
          },
        ],
      }),
    );
    expect(html).toContain("CVH-2026-0088");
    expect(html).not.toContain("<script>");
    expect(html).not.toMatch(/razorpay|shiprocket|supabase/i);
  });

  it("flips OrderCard3D between front imagery and back payment summary", () => {
    const onInspect = vi.fn();
    render(<OrderCard3D order={buildSampleOrder()} onInspectOrder={onInspect} index={0} />);

    const scene = screen.getByTestId("order-card-3d-CVH-2026-0088");
    const inner = scene.querySelector("[data-flipped]");
    expect(inner).toHaveAttribute("data-flipped", "false");

    fireEvent.click(screen.getByRole("button", { name: "Flip card for order CVH-2026-0088" }));
    expect(inner).toHaveAttribute("data-flipped", "true");
    expect(scene).toHaveTextContent("Secure Online Payment");

    fireEvent.click(screen.getByRole("button", { name: "Show front for order CVH-2026-0088" }));
    expect(inner).toHaveAttribute("data-flipped", "false");

    fireEvent.click(screen.getByRole("button", { name: /Order & Timeline/i }));
    expect(onInspect).toHaveBeenCalledTimes(1);
  });

  it("renders strictly the 5 Account options without Wishlist, Coupons, or dashboard statistics", () => {
    const onSelectSection = vi.fn();
    const onSignOut = vi.fn();

    render(
      <CustomerDashboardOverview
        customerName="Rhea Kapoor"
        customerEmail="rhea@example.com"
        ordersCount={2}
        addressesCount={2}
        onNavigateSection={onSelectSection}
        onSignOut={onSignOut}
      />,
    );

    expect(screen.getByText("Rhea Kapoor")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^My Profile$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /My Orders/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Personal Details/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Saved Addresses/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign Out/i })).toBeInTheDocument();

    // Ensure Wishlist, Coupons, and removed Private Client Dashboard elements do not render in Account
    expect(screen.queryByRole("button", { name: /Wishlist/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Coupons|Rewards/i })).toBeNull();
    expect(screen.queryByText(/Wishlist|Rewards & Coupons/i)).toBeNull();
    expect(screen.queryByText(/Private Client Dashboard/i)).toBeNull();
    expect(screen.queryByText(/Total Orders/i)).toBeNull();
    expect(screen.queryByText(/Saved Bag/i)).toBeNull();
    expect(screen.queryByText(/Admin Console/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /My Orders/i }));
    expect(onSelectSection).toHaveBeenCalledWith("orders");

    fireEvent.click(screen.getByRole("button", { name: /Sign Out/i }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});

describe("Security hardening & fail-closed invariants", () => {
  it("fails closed when unauthenticated or invalid UUID passed to order cancellation", async () => {
    await expect(
      cancelAuthenticatedCustomerOrder(null, { orderId: "11111111-1111-4111-8111-111111111111" }),
    ).rejects.toThrow(/sign in/i);

    await expect(
      cancelAuthenticatedCustomerOrder(
        { id: "user-1", email: "user@example.com" },
        { orderId: "not-a-uuid" },
      ),
    ).rejects.toThrow(/Invalid order reference/i);
  });

  it("enforces hardened admin client, HSTS header, OTP cookie emission, and post-auth backfill", () => {
    const clientServer = fs.readFileSync(
      path.resolve(process.cwd(), "src/integrations/supabase/client.server.ts"),
      "utf8",
    );
    expect(clientServer).not.toContain("SUPABASE_ANON_KEY");

    const vercelConfig = fs.readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8");
    expect(vercelConfig).toContain("Strict-Transport-Security");

    const serverEntry = fs.readFileSync(path.resolve(process.cwd(), "src/server.ts"), "utf8");
    const otpVerifyStart = serverEntry.indexOf('pathname === "/api/auth/verify-otp"');
    const otpVerifyBlock = serverEntry.slice(otpVerifyStart, otpVerifyStart + 1800);
    expect(otpVerifyBlock).toContain("setSessionCookie");
    expect(otpVerifyBlock).toContain("setSessionHintCookie");

    const authFile = fs.readFileSync(path.resolve(process.cwd(), "src/server/auth.ts"), "utf8");
    const signInCallIdx = authFile.indexOf("signInWithPassword");
    const backfillIdx = authFile.indexOf("UPDATE public.profiles SET phone =");
    expect(signInCallIdx).toBeGreaterThan(-1);
    expect(backfillIdx).toBeGreaterThan(signInCallIdx);
  });
});
