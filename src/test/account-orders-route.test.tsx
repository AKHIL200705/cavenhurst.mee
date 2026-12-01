import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerOrderSummaryDTO } from "@/lib/customer-orders";

const navigateMock = vi.fn();
const signOutMock = vi.fn(async () => {});
const getCustomerOrdersMock = vi.fn();
const useAuthMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: Record<string, unknown>) => ({
    options: opts,
    useSearch: () => ({}),
  }),
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => useAuthMock(),
}));

vi.mock("@/server/customers", () => ({
  getCustomerOrdersServerFn: (args: unknown) => getCustomerOrdersMock(args),
  getCustomerOrderDetailsServerFn: vi.fn(),
  cancelCustomerOrderServerFn: vi.fn(),
}));

vi.mock("@/hooks/useCustomerOrdersRealtime", () => ({
  useCustomerOrdersRealtime: () => {},
}));

const sampleOrder: CustomerOrderSummaryDTO = {
  id: "ord-cookie-1",
  order_number: "CVH-COOKIE-01",
  created_at: "2026-11-30T10:00:00.000Z",
  updated_at: null,
  delivered_at: null,
  return_requested_at: null,
  status: "confirmed",
  shipment_status: "created",
  payment_method: "online",
  payment_status: "paid",
  razorpay_payment_id: "pay_123",
  subtotal: 2499,
  discount: 0,
  shipping_fee: 0,
  shipping_charge: 0,
  taxes: 0,
  total: 2499,
  items: [
    {
      productSlug: "essential-heavyweight-tee",
      name: "Essential Heavyweight Tee",
      size: "M",
      color: "Midnight Navy",
      qty: 1,
      price: 2499,
      lineTotal: 2499,
      image: "tee-navy.webp",
    },
  ],
  delivery_address: null,
  awb_number: null,
  awb_code: null,
  courier_partner: null,
  courier_name: null,
  tracking_url: null,
  pickup_status: null,
  shiprocket_order_id: null,
  shiprocket_shipment_id: null,
  estimated_delivery: null,
  pickup_date: null,
  delivered_date: null,
  actual_delivery_date: null,
  shiprocket_origin: null,
  shiprocket_destination: null,
  current_tracking_location: null,
  last_tracking_synced_at: null,
  ndr_status: null,
  ndr_reason: null,
  return_status: null,
  return_number: null,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("/account/orders page authentication modes", () => {
  it("loads and renders customer orders when signed in via HttpOnly session cookie (sessionToken is null)", async () => {
    useAuthMock.mockReturnValue({
      user: { id: "87d005b5-99d4-4361-abb0-b9f71d84597c", email: "customer@example.com" },
      sessionToken: null,
      ready: true,
      signOut: signOutMock,
    });
    getCustomerOrdersMock.mockResolvedValue([sampleOrder]);

    const { Route } = await import("@/routes/account_.orders");
    const AccountOrdersPage = (Route as unknown as { options: { component: () => ReactNode } })
      .options.component;

    render(<AccountOrdersPage />);

    await waitFor(() => {
      expect(getCustomerOrdersMock).toHaveBeenCalledWith({
        data: { authToken: undefined },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("order-card-CVH-COOKIE-01")).toBeInTheDocument();
    });
  });

  it("redirects unauthenticated visitors to /login with returnTo=/account/orders", async () => {
    useAuthMock.mockReturnValue({
      user: null,
      sessionToken: null,
      ready: true,
      signOut: signOutMock,
    });

    const { Route } = await import("@/routes/account_.orders");
    const AccountOrdersPage = (Route as unknown as { options: { component: () => ReactNode } })
      .options.component;

    render(<AccountOrdersPage />);

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith({
        to: "/login",
        search: { returnTo: "/account/orders" },
        replace: true,
      });
    });
    expect(getCustomerOrdersMock).not.toHaveBeenCalled();
  });
});
