// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  fetchAuthenticatedCustomerOrderDetails,
  listAuthenticatedCustomerOrders,
} from "@/server/customer-orders";

describe("My Orders server authentication & customer isolation (Scenario 17)", () => {
  it("returns empty list when unauthenticated caller requests customer orders", async () => {
    const orders = await listAuthenticatedCustomerOrders(null, {
      getDb: () => null,
    });
    expect(orders).toEqual([]);
  });

  it("rejects unauthenticated caller attempting to fetch order details", async () => {
    await expect(
      fetchAuthenticatedCustomerOrderDetails(
        null,
        { orderId: "CAV-2026-9999" },
        { getDb: () => null },
      ),
    ).rejects.toThrow(/Authentication required/i);
  });

  it("prevents Customer A from reading Customer B order summary, address, or timeline (REST fallback mode)", async () => {
    const customerBOrder = {
      id: "22222222-2222-4222-8222-222222222222",
      user_id: "customer-b-uid",
      customer_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      order_number: "CAV-SECRET-B",
      status: "shipped",
      payment_method: "online",
      payment_status: "paid",
      razorpay_payment_id: "pay_secretB123",
      subtotal: 1999,
      discount: 0,
      shipping_fee: 0,
      taxes: 0,
      total: 1999,
      items: [
        { name: "Heritage Navy Tee", size: "M", color: "Midnight Navy", qty: 1, price: 1999 },
      ],
      shipping: {
        name: "Victim B",
        phone: "9999999999",
        address: "42 Private Street",
        city: "Bengaluru",
        state: "Karnataka",
        pin: "560001",
      },
      created_at: "2026-11-28T10:00:00.000Z",
    };

    const fakeSupabaseAdmin = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            or: () => ({
              maybeSingle: async () =>
                table === "orders"
                  ? { data: customerBOrder, error: null }
                  : { data: null, error: null },
            }),
          }),
        }),
      }),
    };

    await expect(
      fetchAuthenticatedCustomerOrderDetails(
        { id: "customer-a-uid", customerUuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
        { orderId: "CAV-SECRET-B" },
        {
          getDb: () => null,
          supabaseAdmin: fakeSupabaseAdmin as never,
          isShiprocketConfigured: () => true,
        },
      ),
    ).rejects.toThrow(/Order not found|permission/i);
  });

  it("enforces owner predicate in direct Postgres SQL mode and strips sensitive checkout metadata & legacy carrier URLs", async () => {
    const capturedSqlTexts: string[] = [];
    const ownerOrder = {
      id: "11111111-1111-4111-8111-111111111111",
      user_id: "customer-a-uid",
      customer_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      order_number: "CAV-2026-1001",
      status: "shipped",
      shipment_status: "in_transit",
      payment_method: "online",
      payment_status: "paid",
      razorpay_payment_id: "pay_RzpLive1001",
      subtotal: 2999,
      discount: 300,
      shipping_fee: 0,
      taxes: 0,
      total: 2699,
      items: [
        {
          product_slug: "heritage-navy-tee",
          name: "Heritage Navy Tee",
          size: "L",
          color: "Midnight Navy",
          qty: 1,
          price: 2999,
        },
      ],
      shipping: {
        name: "Aarav Rao",
        phone: "9876543210",
        address: "101 Heritage Lane",
        landmark: "Near Clock Tower",
        city: "Vijayawada",
        state: "Andhra Pradesh",
        pin: "521212",
        idempotencyKey: "secret-idem-key",
        checkoutMode: "DIRECT_BUY",
      },
      tracking_url: "https://shipmaxx360.com/legacy/AWB123",
      awb_code: "SR12345678",
      courier_name: "Blue Dart",
      shiprocket_shipment_id: "998877",
      last_tracking_synced_at: new Date().toISOString(),
      created_at: "2026-11-29T08:00:00.000Z",
    };

    const fakeSql = ((strings: TemplateStringsArray) => {
      const text = strings.join(" ? ");
      capturedSqlTexts.push(text);
      if (text.includes("FROM public.orders o")) {
        return Promise.resolve([ownerOrder]);
      }
      if (text.includes("FROM public.shipments")) {
        return Promise.resolve([
          {
            id: "33333333-3333-4333-8333-333333333333",
            order_id: ownerOrder.id,
            order_number: ownerOrder.order_number,
            provider: "shiprocket",
            awb_code: "SR12345678",
            courier_name: "Blue Dart",
            status: "in_transit",
            shipment_status: "in_transit",
            estimated_delivery: "2026-12-03",
            tracking_url: "https://shiprocket.co/tracking/SR12345678",
            pickup_pincode: "521212",
            delivery_pincode: "520001",
            created_at: "2026-11-29T09:00:00.000Z",
            updated_at: "2026-11-30T10:00:00.000Z",
          },
        ]);
      }
      if (text.includes("FROM public.shipment_tracking_events")) {
        return Promise.resolve([
          {
            id: "ev-2",
            order_id: ownerOrder.id,
            awb_number: "SR12345678",
            status: "In Transit",
            location: "Hyderabad Hub",
            details: "Shipment arrived at Hyderabad Hub",
            event_time: "2026-11-30T09:30:00.000Z",
            created_at: "2026-11-30T09:30:00.000Z",
          },
        ]);
      }
      return Promise.resolve([]);
    }) as unknown as NonNullable<
      ReturnType<
        NonNullable<
          NonNullable<Parameters<typeof fetchAuthenticatedCustomerOrderDetails>[2]>["getDb"]
        >
      >
    >;

    const mockSync = vi.fn(async () => ({ found: false })) as unknown as NonNullable<
      NonNullable<
        Parameters<typeof fetchAuthenticatedCustomerOrderDetails>[2]
      >["trackShiprocketShipment"]
    >;

    const result = await fetchAuthenticatedCustomerOrderDetails(
      { id: "customer-a-uid", customerUuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
      { orderId: ownerOrder.id, forceSync: true },
      {
        getDb: () => fakeSql,
        trackShiprocketShipment: mockSync,
        isShiprocketConfigured: () => true,
      },
    );

    // Owner SQL query enforces user_id / customer_id ownership
    const ordersSelectSql = capturedSqlTexts.find((t) => t.includes("FROM public.orders o"));
    expect(ordersSelectSql).toBeDefined();
    expect(ordersSelectSql).toMatch(/o\.user_id =/i);
    expect(capturedSqlTexts.join("\n")).toMatch(/o\.customer_id =/i);

    // Order summary populated & legacy/secret fields cleaned
    expect(result.order.order_number).toBe("CAV-2026-1001");
    expect(result.order.delivery_address?.fullName).toBe("Aarav Rao");
    expect(
      (result.order.delivery_address as unknown as Record<string, unknown>)["idempotencyKey"],
    ).toBeUndefined();
    expect(result.shipment?.tracking_url).toBe("https://shiprocket.co/tracking/SR12345678");
    expect(result.events[0]?.classified_label).toBe("Arrived at transit hub");

    // Recent sync (<30s ago) keeps manual forceSync throttled so Shiprocket isn't hammered
    expect(mockSync).toHaveBeenCalledWith("SR12345678", { forceSync: false });
  });

  it("throws explicit error when database order query fails instead of masking as empty history", async () => {
    const failingAdmin = {
      from: () => ({
        select: () => ({
          or: () => ({
            order: async () => ({ data: null, error: { message: "connection timeout" } }),
          }),
        }),
      }),
    };

    await expect(
      listAuthenticatedCustomerOrders(
        { id: "customer-a-uid" },
        { getDb: () => null, supabaseAdmin: failingAdmin as never },
      ),
    ).rejects.toThrow(/unable to load your orders/i);
  });

  it("loads historical orders linked solely by user_id (when legacy customer_id is null) alongside newest orders", async () => {
    const historicalOrder = {
      id: "44444444-4444-4444-8444-444444444444",
      user_id: "customer-a-uid",
      customer_id: null,
      order_number: "CVH-20261115-HIST",
      status: "delivered",
      shipment_status: "delivered",
      payment_method: "online",
      payment_status: "paid",
      subtotal: 1499,
      discount: 0,
      shipping_fee: 0,
      taxes: 0,
      total: 1499,
      items: [{ name: "Legacy Tee", size: "M", color: "Jet Black", qty: 1, price: 1499 }],
      shipping: { name: "Aarav", city: "Mumbai", state: "Maharashtra", pin: "400001" },
      created_at: "2026-11-15T10:00:00.000Z",
    };

    const restClient = {
      from: () => ({
        select: () => ({
          or: () => ({
            order: async () => ({ data: [historicalOrder], error: null }),
          }),
        }),
      }),
    };

    const list = await listAuthenticatedCustomerOrders(
      { id: "customer-a-uid", customerUuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
      { getDb: () => null, supabaseAdmin: restClient as never },
    );

    expect(list).toHaveLength(1);
    expect(list[0]?.order_number).toBe("CVH-20261115-HIST");
    expect(list[0]?.items[0]?.price).toBe(1499);
  });

  it("matches legacy orders linked by customerUuid in user_id when signed in via Google provider UID (REST & detail defense)", async () => {
    const custUuid = "87d005b5-99d4-4361-abb0-b9f71d84597c";
    const legacyGoogleUserOrder = {
      id: "44444444-4444-4444-8444-444444444444",
      user_id: custUuid,
      customer_id: null,
      order_number: "CVH-20261115-A101",
      status: "confirmed",
      payment_method: "online",
      payment_status: "paid",
      subtotal: 1999,
      discount: 0,
      shipping_fee: 0,
      taxes: 0,
      total: 1999,
      items: [{ name: "Heritage Polo", size: "M", color: "Jet Black", qty: 1, price: 1999 }],
      shipping: { name: "Akhil", city: "Hyderabad", state: "Telangana", pin: "500081" },
      created_at: "2026-11-15T10:00:00.000Z",
    };

    const capturedOr: string[] = [];
    const restClient = {
      from: (table: string) => ({
        select: () => {
          if (table === "orders") {
            return {
              or: (expr: string) => {
                capturedOr.push(expr);
                return {
                  order: async () => ({ data: [legacyGoogleUserOrder], error: null }),
                };
              },
              eq: () => ({
                or: (expr: string) => {
                  capturedOr.push(expr);
                  return {
                    maybeSingle: async () => ({ data: legacyGoogleUserOrder, error: null }),
                  };
                },
              }),
            };
          }
          return {
            eq: () => ({
              order: () => ({
                limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
                then: (cb: (res: { data: unknown[]; error: null }) => unknown) =>
                  Promise.resolve(cb({ data: [], error: null })),
              }),
              limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
              then: (cb: (res: { data: unknown[]; error: null }) => unknown) =>
                Promise.resolve(cb({ data: [], error: null })),
            }),
          };
        },
      }),
    };

    const list = await listAuthenticatedCustomerOrders(
      { id: "105574256507676507795", customerUuid: custUuid },
      { getDb: () => null, supabaseAdmin: restClient as never },
    );
    expect(list).toHaveLength(1);
    expect(list[0]?.order_number).toBe("CVH-20261115-A101");
    expect(capturedOr[0]).toContain(`user_id.eq."${custUuid}"`);

    const detail = await fetchAuthenticatedCustomerOrderDetails(
      { id: "105574256507676507795", customerUuid: custUuid },
      { orderId: "CVH-20261115-A101", syncTracking: false },
      {
        getDb: () => null,
        supabaseAdmin: restClient as never,
        isShiprocketConfigured: () => false,
      },
    );
    expect(detail.order.order_number).toBe("CVH-20261115-A101");
  });
});
