import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MyOrdersWorkspace } from "@/components/site/MyOrdersWorkspace";
import {
  mergeDeduplicatedTrackingEvents,
  resolveOrderDisplayState,
  type CustomerOrderDetailDTO,
  type CustomerOrderSummaryDTO,
} from "@/lib/customer-orders";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setViewportWidth(desktop: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query.includes("min-width: 1024px") ? desktop : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }),
  });
}

function makeOrder(overrides: Partial<CustomerOrderSummaryDTO> = {}): CustomerOrderSummaryDTO {
  return {
    id: "ord-1",
    order_number: "CAV-2026-101",
    created_at: "2026-11-28T10:15:00.000Z",
    updated_at: "2026-11-28T12:00:00.000Z",
    delivered_at: null,
    return_requested_at: null,
    status: "processing",
    shipment_status: "processing",
    payment_method: "online",
    payment_status: "paid",
    razorpay_payment_id: "pay_RzpVerified999",
    subtotal: 2499,
    discount: 250,
    shipping_fee: 0,
    shipping_charge: 0,
    taxes: 0,
    total: 2249,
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
    delivery_address: {
      fullName: "Rohan Sharma",
      phone: "9876501234",
      email: "rohan@example.com",
      addressLine1: "22 Heritage Enclave",
      addressLine2: "Floor 3",
      landmark: "Opposite Art Museum",
      city: "Hyderabad",
      state: "Telangana",
      postalCode: "500081",
      country: "India",
    },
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
    ...overrides,
  };
}

function makeDetail(
  order: CustomerOrderSummaryDTO,
  overrides: Partial<CustomerOrderDetailDTO> = {},
): CustomerOrderDetailDTO {
  return {
    order,
    shipment: null,
    trackingStage: "processing",
    trackingStageLabel: "Processing",
    trackingException: null,
    providerStatus: "connected",
    syncSource: "database",
    lastSyncedAt: order.last_tracking_synced_at,
    events: [],
    history: [
      {
        id: `hist-${order.id}-1`,
        order_id: order.id,
        status: "confirmed",
        comment: "Order confirmed at studio.",
        changed_by: "system",
        created_at: order.created_at,
      },
    ],
    ...overrides,
  };
}

describe("MyOrdersWorkspace UI & Instant Shipment Timeline (Scenarios 1–16)", () => {
  it("1. renders empty state when customer has 0 orders", () => {
    setViewportWidth(true);
    render(<MyOrdersWorkspace orders={[]} sessionToken="tok" />);

    expect(screen.getByTestId("my-orders-empty")).toBeInTheDocument();
    expect(screen.getByText(/no orders yet/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /explore collection/i })).toHaveAttribute(
      "href",
      "/shop",
    );
  });

  it("2 & 5. renders single Prepaid Razorpay order card without any Track Shipment button and shows full verified summary immediately", async () => {
    setViewportWidth(true);
    const prepaidOrder = makeOrder();
    const fetcher = vi.fn(async () => makeDetail(prepaidOrder));

    render(
      <MyOrdersWorkspace orders={[prepaidOrder]} sessionToken="tok" fetchOrderDetail={fetcher} />,
    );

    const card = screen.getByTestId("order-card-CAV-2026-101");
    expect(card).toHaveTextContent("Essential Heavyweight Tee");
    expect(card).toHaveTextContent("Size M");
    expect(card).toHaveTextContent("Midnight Navy");
    expect(card).toHaveTextContent("Qty 1");
    expect(card).toHaveTextContent("#CAV-2026-101");
    expect(card).toHaveTextContent("₹2,249");

    // Zero separate "Track Shipment" or "Track Order" CTA clutter
    expect(screen.queryByText(/track shipment/i)).toBeNull();
    expect(screen.queryByRole("link", { name: /track order/i })).toBeNull();

    // Detail summary + timeline already open on desktop immediately
    const panel = screen.getByTestId("order-details-panel");
    expect(panel).toHaveTextContent("Secure Online Payment");
    expect(panel).toHaveTextContent("Paid · Verified");
    expect(panel.textContent).not.toMatch(/razorpay|shiprocket/i);
    expect(panel).toHaveTextContent("Ref pay_RzpVerified999");
    expect(panel).toHaveTextContent("Rohan Sharma");
    expect(panel).toHaveTextContent("22 Heritage Enclave");
    expect(panel).toHaveTextContent("Hyderabad, Telangana – 500081");
    expect(panel).toHaveTextContent("− ₹250");
    expect(panel).toHaveTextContent("Shipment Timeline");

    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  });

  it("3 & 4. filters Processing, Shipped, Delivered, Cancelled, Returned orders & switches details instantaneously on click", async () => {
    setViewportWidth(true);

    const procOrder = makeOrder({
      id: "ord-proc",
      order_number: "CAV-PROC-1",
      status: "processing",
      shipment_status: "packed",
      items: [
        {
          productSlug: "p1",
          name: "Processing Linen Shirt",
          size: "L",
          color: "Pure White",
          qty: 1,
          price: 1999,
          lineTotal: 1999,
          image: null,
        },
      ],
      total: 1999,
    });
    const shippedOrder = makeOrder({
      id: "ord-ship",
      order_number: "CAV-SHIP-2",
      status: "shipped",
      shipment_status: "in_transit",
      courier_name: "Delhivery",
      awb_code: "DLV778899",
      estimated_delivery: "2026-12-03",
      items: [
        {
          productSlug: "p2",
          name: "In Transit Heavyweight Tee",
          size: "XL",
          color: "Jet Black",
          qty: 2,
          price: 2500,
          lineTotal: 5000,
          image: null,
        },
      ],
      subtotal: 5000,
      discount: 0,
      total: 5000,
    });
    const deliveredOrder = makeOrder({
      id: "ord-delv",
      order_number: "CAV-DELV-3",
      status: "delivered",
      shipment_status: "delivered",
      delivered_at: "2026-11-26T15:00:00.000Z",
    });
    const cancelledOrder = makeOrder({
      id: "ord-canc",
      order_number: "CAV-CANC-4",
      status: "cancelled",
      shipment_status: "cancelled",
    });
    const returnedOrder = makeOrder({
      id: "ord-rto",
      order_number: "CAV-RTO-5",
      status: "shipped",
      shipment_status: "rto_in_transit",
      return_number: "RET-901",
      return_status: "approved",
    });

    let resolveSecondDetail!: (value: CustomerOrderDetailDTO) => void;
    const secondFetchPromise = new Promise<CustomerOrderDetailDTO>((res) => {
      resolveSecondDetail = res;
    });

    const fetcher = vi.fn(async ({ orderId }: { orderId: string }) => {
      if (orderId === "ord-ship") {
        return secondFetchPromise;
      }
      return makeDetail(procOrder);
    });

    render(
      <MyOrdersWorkspace
        orders={[procOrder, shippedOrder, deliveredOrder, cancelledOrder, returnedOrder]}
        sessionToken="tok"
        fetchOrderDetail={fetcher}
      />,
    );

    // Filter tab counts accurate
    expect(screen.getByRole("tab", { name: /all/i })).toHaveTextContent("5");
    expect(screen.getByRole("tab", { name: /processing/i })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /shipped/i })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /delivered/i })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /cancelled/i })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /returned/i })).toHaveTextContent("1");

    // Click second card while async fetch hasn't even resolved -> instant switch!
    fireEvent.click(screen.getByTestId("order-card-CAV-SHIP-2"));
    const instantPanel = screen.getByTestId("order-details-panel");
    expect(instantPanel).toHaveTextContent("#CAV-SHIP-2");
    expect(instantPanel).toHaveTextContent("In Transit Heavyweight Tee");
    expect(instantPanel).toHaveTextContent("₹5,000");
    // Scenario 15: shows subtle non-blocking "Updating live status" while Order Summary stays visible!
    await waitFor(() => expect(instantPanel).toHaveTextContent(/updating live status/i));

    resolveSecondDetail(
      makeDetail(shippedOrder, {
        trackingStage: "in_transit",
        trackingStageLabel: "In transit",
      }),
    );

    await waitFor(() => {
      expect(screen.queryByText(/updating live status/i)).toBeNull();
    });

    // Verify category filtering hides unrelated cards cleanly
    fireEvent.click(screen.getByRole("tab", { name: /delivered/i }));
    expect(screen.getByTestId("order-card-CAV-DELV-3")).toBeInTheDocument();
    expect(screen.queryByTestId("order-card-CAV-PROC-1")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /cancelled/i }));
    expect(screen.getByTestId("order-card-CAV-CANC-4")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /returned/i }));
    expect(screen.getByTestId("order-card-CAV-RTO-5")).toBeInTheDocument();
  });

  it("6. displays Cash on Delivery details cleanly on COD order summary", async () => {
    setViewportWidth(true);
    const codOrder = makeOrder({
      id: "ord-cod",
      order_number: "CAV-COD-77",
      payment_method: "cod",
      payment_status: "cod_pending",
      razorpay_payment_id: null,
      shipping_fee: 99,
      total: 2598,
      discount: 0,
    });

    const codFetcher = vi.fn(async () => makeDetail(codOrder));
    render(
      <MyOrdersWorkspace orders={[codOrder]} sessionToken="tok" fetchOrderDetail={codFetcher} />,
    );

    const panel = screen.getByTestId("order-details-panel");
    expect(panel).toHaveTextContent("Cash on Delivery");
    expect(panel).toHaveTextContent("Pay on Delivery (COD)");
    expect(panel).toHaveTextContent("₹99");
    expect(panel).toHaveTextContent("₹2,598");
    await waitFor(() => expect(codFetcher).toHaveBeenCalledTimes(1));
  });

  it("7, 8, 9, 10, 11. resolves honest Processing, In-transit, Delivered, Cancelled, and RTO/Returned states", () => {
    expect(
      resolveOrderDisplayState(makeOrder({ status: "processing", shipment_status: "packed" }))
        .badgeLabel,
    ).toBe("Packed");

    const transit = resolveOrderDisplayState(
      makeOrder({
        status: "shipped",
        shipment_status: "out_for_delivery",
        current_tracking_location: "Vijayawada Local Hub",
      }),
    );
    expect(transit.filterCategory).toBe("shipped");
    expect(transit.badgeLabel).toBe("Out for delivery");

    const delv = resolveOrderDisplayState(
      makeOrder({ status: "delivered", shipment_status: "delivered" }),
    );
    expect(delv.filterCategory).toBe("delivered");
    expect(delv.isDelivered).toBe(true);

    const canc = resolveOrderDisplayState(makeOrder({ status: "cancelled" }));
    expect(canc.filterCategory).toBe("cancelled");
    expect(canc.isCancelled).toBe(true);

    const rto = resolveOrderDisplayState(
      makeOrder({ status: "shipped", shipment_status: "rto_delivered" }),
    );
    expect(rto.filterCategory).toBe("returned");
    expect(rto.badgeLabel).toBe("RTO delivered");
    expect(rto.isReturnedOrRto).toBe(true);
  });

  it("12 & 13. renders multi-event real courier scan timeline without inventing missing hubs & handles empty pre-handover history honestly", async () => {
    setViewportWidth(true);

    // Scenario 13: pre-handover order with 0 courier scan events
    const preHandoverOrder = makeOrder({
      id: "ord-pre",
      order_number: "CAV-PRE-1",
      status: "processing",
      shipment_status: "processing",
    });

    const { rerender } = render(
      <MyOrdersWorkspace
        orders={[preHandoverOrder]}
        sessionToken="tok"
        fetchOrderDetail={async () => makeDetail(preHandoverOrder, { events: [] })}
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId("prehandover-timeline-state")).toHaveTextContent(
        /awaiting courier handover/i,
      ),
    );
    expect(screen.queryByTestId("courier-scan-timeline")).toBeNull();

    // Scenario 12: multi-event Shiprocket scan history including exceptions (delay/NDR) and omitted location
    const inTransitOrder = makeOrder({
      id: "ord-multi",
      order_number: "CAV-MULTI-2",
      status: "shipped",
      shipment_status: "out_for_delivery",
      awb_code: "BLUEDART900",
      courier_name: "Blue Dart",
      shiprocket_shipment_id: "880011",
    });

    const multiDetail = makeDetail(inTransitOrder, {
      trackingStage: "out_for_delivery",
      trackingStageLabel: "Out for delivery",
      trackingException: { key: "delivery_attempted", label: "Delivery attempted" },
      events: [
        {
          id: "ev-4",
          shipment_id: "s-1",
          order_id: inTransitOrder.id,
          awb_number: "BLUEDART900",
          status: "Delivery Attempted - Customer Unavailable",
          current_status: "Delivery Attempted - Customer Unavailable",
          location: "Banjara Hills Hub, Hyderabad",
          status_location: "Banjara Hills Hub, Hyderabad",
          details: "Consignee not available at premises, will re-attempt",
          activity: "Consignee not available at premises, will re-attempt",
          classified_key: "customer_unavailable",
          classified_label: "Customer unavailable",
          category: "exception",
          is_exception: true,
          event_time: "2026-11-30T11:30:00.000Z",
          status_time: "2026-11-30T11:30:00.000Z",
          created_at: "2026-11-30T11:30:00.000Z",
        },
        {
          id: "ev-3",
          shipment_id: "s-1",
          order_id: inTransitOrder.id,
          awb_number: "BLUEDART900",
          status: "Out For Delivery",
          current_status: "Out For Delivery",
          location: null,
          status_location: null,
          details: "Assigned to delivery executive",
          activity: "Assigned to delivery executive",
          classified_key: "out_for_delivery",
          classified_label: "Out for delivery",
          category: "milestone",
          is_exception: false,
          event_time: "2026-11-30T08:15:00.000Z",
          status_time: "2026-11-30T08:15:00.000Z",
          created_at: "2026-11-30T08:15:00.000Z",
        },
        {
          id: "ev-2",
          shipment_id: "s-1",
          order_id: inTransitOrder.id,
          awb_number: "BLUEDART900",
          status: "Reached Destination Hub",
          current_status: "Reached Destination Hub",
          location: "Hyderabad Mother Hub",
          status_location: "Hyderabad Mother Hub",
          details: "Bagged & processed at destination facility",
          activity: "Bagged & processed at destination facility",
          classified_key: "reached_destination_hub",
          classified_label: "Reached destination hub",
          category: "milestone",
          is_exception: false,
          event_time: "2026-11-29T22:00:00.000Z",
          status_time: "2026-11-29T22:00:00.000Z",
          created_at: "2026-11-29T22:00:00.000Z",
        },
        {
          id: "ev-1",
          shipment_id: "s-1",
          order_id: inTransitOrder.id,
          awb_number: "BLUEDART900",
          status: "Picked Up",
          current_status: "Picked Up",
          location: "Vijayawada Hub",
          status_location: "Vijayawada Hub",
          details: "Shipment picked up from CAVENHUSRT",
          activity: "Shipment picked up from CAVENHUSRT",
          classified_key: "shipment_picked_up",
          classified_label: "Shipment picked up",
          category: "milestone",
          is_exception: false,
          event_time: "2026-11-29T14:00:00.000Z",
          status_time: "2026-11-29T14:00:00.000Z",
          created_at: "2026-11-29T14:00:00.000Z",
        },
      ],
    });

    const trackedFetcher = vi.fn(async () => multiDetail);
    rerender(
      <MyOrdersWorkspace
        orders={[inTransitOrder]}
        sessionToken="tok"
        initialOrderId="ord-multi"
        fetchOrderDetail={trackedFetcher}
      />,
    );

    await waitFor(() => expect(screen.getByTestId("courier-scan-timeline")).toBeInTheDocument());
    expect(screen.getByTestId("latest-tracking-event")).toHaveTextContent("Customer unavailable");
    expect(screen.getByTestId("latest-tracking-event")).toHaveTextContent(
      "Consignee not available at premises, will re-attempt",
    );
    expect(screen.getByTestId("courier-scan-timeline")).toHaveTextContent("Scan History (4)");
    expect(screen.getByTestId("courier-scan-timeline")).toHaveTextContent("Hyderabad Mother Hub");
    expect(screen.getByTestId("courier-scan-timeline")).toHaveTextContent("Vijayawada Hub");

    // Manual refresh triggers forceSync: true on non-terminal shipment
    const refreshBtn = screen.getByRole("button", { name: /refresh tracking status/i });
    fireEvent.click(refreshBtn);
    await waitFor(() =>
      expect(trackedFetcher).toHaveBeenCalledWith(
        expect.objectContaining({ orderId: "ord-multi", forceSync: true }),
      ),
    );
  });

  it("14. deduplicates webhook / real-time tracking updates & refreshes open timeline automatically", async () => {
    setViewportWidth(true);

    const existingEv = makeDetail(
      makeOrder({ id: "ord-live", status: "shipped", shipment_status: "in_transit" }),
    );
    const ev1 = {
      id: "ev-1",
      shipment_id: "s-1",
      order_id: "ord-live",
      awb_number: "AWBLIVE1",
      status: "Picked Up",
      current_status: "Picked Up",
      location: "Vijayawada",
      status_location: "Vijayawada",
      details: "Picked up from seller",
      activity: "Picked up from seller",
      event_time: "2026-11-29T10:00:00.000Z",
      status_time: "2026-11-29T10:00:00.000Z",
      created_at: "2026-11-29T10:00:00.000Z",
    };
    const dupEv1 = { ...ev1, id: "ev-1-webhook-dup" };
    const ev2 = {
      id: "ev-2",
      shipment_id: "s-1",
      order_id: "ord-live",
      awb_number: "AWBLIVE1",
      status: "Delivered",
      current_status: "Delivered",
      location: "Hyderabad",
      status_location: "Hyderabad",
      details: "Delivered to consignee",
      activity: "Delivered to consignee",
      event_time: "2026-11-30T14:00:00.000Z",
      status_time: "2026-11-30T14:00:00.000Z",
      created_at: "2026-11-30T14:00:00.000Z",
    };

    const deduped = mergeDeduplicatedTrackingEvents([ev1], [dupEv1, ev2]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0]?.location).toBe("Hyderabad");
    expect(deduped[1]?.location).toBe("Vijayawada");

    // Live realtimeTick updates an open detail view cleanly
    let callCount = 0;
    const liveFetcher = vi.fn(async () => {
      callCount += 1;
      return {
        ...existingEv,
        events: callCount >= 2 ? [ev2, ev1] : [ev1],
      };
    });

    const { rerender } = render(
      <MyOrdersWorkspace
        orders={[existingEv.order]}
        sessionToken="tok"
        realtimeTick={0}
        fetchOrderDetail={liveFetcher}
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId("latest-tracking-event")).toHaveTextContent(/shipment picked up/i),
    );

    rerender(
      <MyOrdersWorkspace
        orders={[existingEv.order]}
        sessionToken="tok"
        realtimeTick={1}
        fetchOrderDetail={liveFetcher}
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId("latest-tracking-event")).toHaveTextContent(
        /delivered successfully/i,
      ),
    );
    expect(screen.getByTestId("courier-scan-timeline")).toHaveTextContent("Scan History (2)");
  });

  it("16. supports mobile full-screen order details and intuitive Back to My Orders navigation", async () => {
    setViewportWidth(false);
    const mobileOrder = makeOrder({
      id: "ord-mob",
      order_number: "CAV-MOB-88",
    });

    render(
      <MyOrdersWorkspace
        orders={[mobileOrder]}
        sessionToken="tok"
        fetchOrderDetail={async () => makeDetail(mobileOrder)}
      />,
    );

    // On mobile initially, order list is visible and detail panel is not open
    expect(screen.getByTestId("order-card-CAV-MOB-88")).toBeInTheDocument();
    expect(screen.queryByTestId("order-details-panel")).toBeNull();

    // Tap order card -> details panel opens immediately with Back button
    fireEvent.click(screen.getByTestId("order-card-CAV-MOB-88"));
    const panel = screen.getByTestId("order-details-panel");
    expect(panel).toBeInTheDocument();

    const backBtn = screen.getByRole("button", { name: /back to my orders/i });
    fireEvent.click(backBtn);

    await waitFor(() => {
      expect(screen.queryByTestId("order-details-panel")).toBeNull();
    });
    expect(screen.getByTestId("order-card-CAV-MOB-88")).toBeInTheDocument();
  });

  it("17. displays database error with Retry button, paginates > 10 orders, shows unit price, dual order/shipment status, Shiprocket IDs & payment pending state", async () => {
    setViewportWidth(true);
    const onRetry = vi.fn();

    // Error banner state must NOT mimic 0 orders empty state
    const { rerender } = render(
      <MyOrdersWorkspace
        orders={null}
        sessionToken="tok"
        error="Unable to load your orders right now. Please try again."
        onRetry={onRetry}
      />,
    );
    expect(screen.getByTestId("my-orders-error")).toHaveTextContent(/unable to load your orders/i);
    expect(screen.queryByTestId("my-orders-empty")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    // 12 orders -> paginates cleanly with 10 on page 1 and 2 on page 2, plus Shiprocket IDs & card fields
    const manyOrders: CustomerOrderSummaryDTO[] = Array.from({ length: 12 }, (_, idx) =>
      makeOrder({
        id: `ord-page-${idx + 1}`,
        order_number: `CAV-PG-${String(idx + 1).padStart(2, "0")}`,
        status: idx === 0 ? "pending_payment" : "confirmed",
        payment_status: idx === 0 ? "pending" : "paid",
        shipment_status: idx === 0 ? "unfulfilled" : "in_transit",
        shiprocket_order_id: idx === 1 ? "SR-ORD-771" : null,
        shiprocket_shipment_id: idx === 1 ? "SR-SHIP-662" : null,
        courier_name: idx === 1 ? "Delhivery" : null,
        awb_code: idx === 1 ? "DLV555" : null,
      }),
    );

    const fetcher = vi.fn(async ({ orderId }: { orderId: string }) => {
      const matched = manyOrders.find((o) => o.id === orderId) || manyOrders[0]!;
      return makeDetail(matched);
    });

    rerender(
      <MyOrdersWorkspace orders={manyOrders} sessionToken="tok" fetchOrderDetail={fetcher} />,
    );

    expect(screen.getByTestId("order-card-CAV-PG-01")).toHaveTextContent("₹2,499");
    expect(screen.getByTestId("order-card-CAV-PG-01")).toHaveTextContent("Payment pending");
    expect(screen.getByTestId("order-card-CAV-PG-01")).toHaveTextContent("Shipment:");
    expect(screen.getByTestId("orders-pagination")).toHaveTextContent("Showing 1–10 of 12");
    expect(screen.queryByTestId("order-card-CAV-PG-11")).toBeNull();

    // Selecting order #2 reveals Shiprocket Order ID & Shipment ID in timeline strip
    fireEvent.click(screen.getByTestId("order-card-CAV-PG-02"));
    await waitFor(() =>
      expect(screen.getByTestId("order-details-panel")).toHaveTextContent("SR-ORD-771"),
    );
    expect(screen.getByTestId("order-details-panel")).toHaveTextContent("SR-SHIP-662");

    // Advance to page 2 -> shows orders 11 & 12
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(screen.getByTestId("orders-pagination")).toHaveTextContent("Showing 11–12 of 12");
    expect(screen.getByTestId("order-card-CAV-PG-11")).toBeInTheDocument();
  });
});
