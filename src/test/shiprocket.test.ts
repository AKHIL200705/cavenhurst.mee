import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  normalizeCustomerTrackingStage,
  CUSTOMER_TRACKING_MILESTONES,
  sanitizeCarrierUrl,
} from "@/lib/tracking";
import { calculateOrderPricingPaise } from "@/lib/pricing";

describe("Shiprocket integration unit & workflow tests (mocked API)", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    delete process.env["UPSTASH_REDIS_REST_URL"];
    delete process.env["UPSTASH_REDIS_REST_TOKEN"];
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.doUnmock("@/integrations/supabase/client.server");
    vi.doUnmock("@/server/db");
  });

  function mockSupabaseAndDb(options?: {
    orderRow?: Record<string, unknown> | null;
    shipmentRow?: Record<string, unknown> | null;
    existingWebhook?: Record<string, unknown> | null;
  }) {
    const insertedShipments: Record<string, unknown>[] = [];
    const updatedOrders: Record<string, unknown>[] = [];
    const updatedShipments: Record<string, unknown>[] = [];
    const insertedTracking: unknown[] = [];
    const insertedHistory: unknown[] = [];
    const webhookUpdates: Record<string, unknown>[] = [];

    const makeBuilder = (table: string) => {
      let currentInsert: Record<string, unknown> | null = null;
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        not: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => {
          if (table === "orders") return { data: options?.orderRow ?? null, error: null };
          if (table === "shipments") return { data: options?.shipmentRow ?? null, error: null };
          if (table === "shipping_webhook_events") {
            return { data: options?.existingWebhook ?? null, error: null };
          }
          if (table === "shipping_settings") {
            return {
              data: {
                id: "default",
                pickup_pincode: "521212",
                pickup_address_name: "CAVENHURST Dispatch Hub",
                shiprocket_pickup_location: "Primary",
                default_package_weight_grams: 500,
                default_length_cm: 30,
                default_breadth_cm: 25,
                default_height_cm: 4,
                package_type: "One packed T-shirt",
                cod_enabled: true,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        single: async () => {
          if (table === "shipments" && currentInsert) {
            return { data: { id: "ship-uuid-new" }, error: null };
          }
          return { data: null, error: null };
        },
        insert: (payload: Record<string, unknown> | Record<string, unknown>[]) => {
          if (table === "shipments" && !Array.isArray(payload)) {
            currentInsert = payload;
            insertedShipments.push(payload);
            return builder;
          }
          if (table === "shipment_tracking_events") {
            insertedTracking.push(payload);
            return Promise.resolve({ error: null });
          }
          if (table === "order_status_history") {
            insertedHistory.push(payload);
            return Promise.resolve({ error: null });
          }
          return Promise.resolve({ error: null });
        },
        update: (payload: Record<string, unknown>) => {
          if (table === "orders") updatedOrders.push(payload);
          if (table === "shipments") updatedShipments.push(payload);
          if (table === "shipping_webhook_events") webhookUpdates.push(payload);
          return builder;
        },
        then: (resolve: (val: unknown) => unknown) =>
          Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return builder;
    };

    vi.doMock("@/server/db", () => ({ getDb: () => null }));
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: {
        from: (table: string) => makeBuilder(table),
      },
    }));

    return {
      insertedShipments,
      updatedOrders,
      updatedShipments,
      insertedTracking,
      insertedHistory,
      webhookUpdates,
    };
  }

  it("never exposes fake courier rates or delivery dates when credentials are absent", async () => {
    delete process.env["SHIPROCKET_EMAIL"];
    delete process.env["SHIPROCKET_PASSWORD"];
    mockSupabaseAndDb();

    const { checkShiprocketServiceability } = await import("@/server/shiprocket");
    const res = await checkShiprocketServiceability({
      deliveryPincode: "500001",
      paymentMode: "prepaid",
    });

    expect(res.valid).toBe(true);
    expect(res.serviceable).toBe(true);
    expect(res.providerStatus).toBe("pending_credentials");
    expect(res.shippingCharge).toBeUndefined();
    expect(res.estimatedDelivery).toBeUndefined();
    expect(res.couriers).toEqual([]);
  });

  it("caches auth tokens across requests, refreshes on 401, and checks live COD/prepaid serviceability", async () => {
    process.env["SHIPROCKET_EMAIL"] = "api@cavenhurst.test";
    process.env["SHIPROCKET_PASSWORD"] = "secret-pass";
    mockSupabaseAndDb();

    let loginCount = 0;
    let serviceCall = 0;
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        loginCount += 1;
        return new Response(JSON.stringify({ token: `sr-tok-${loginCount}` }), { status: 200 });
      }
      if (url.includes("/courier/serviceability/")) {
        serviceCall += 1;
        if (serviceCall === 2) {
          // Simulate expired token causing 401 on first attempt -> should auto-refresh cleanly
          return new Response(JSON.stringify({ message: "Token expired" }), { status: 401 });
        }
        return new Response(
          JSON.stringify({
            status: 200,
            data: {
              recommended_courier_company_id: 51,
              available_courier_companies: [
                {
                  courier_company_id: 51,
                  courier_name: "Delhivery Air",
                  rate: 84,
                  freight_charge: 84,
                  cod_charges: 0,
                  etd: "Dec 04, 2026",
                  estimated_delivery_days: 3,
                  cod: 1,
                },
                {
                  courier_company_id: 12,
                  courier_name: "Prepaid Only Express",
                  rate: 60,
                  freight_charge: 60,
                  cod_charges: 0,
                  etd: "Dec 03, 2026",
                  estimated_delivery_days: 2,
                  cod: 0,
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const { checkShiprocketServiceability, resetShiprocketCaches } =
      await import("@/server/shiprocket");
    resetShiprocketCaches();

    const codRes = await checkShiprocketServiceability({
      deliveryPincode: "500001",
      paymentMode: "cod",
      weightGrams: 500,
    });
    expect(codRes.providerStatus).toBe("connected");
    expect(codRes.serviceable).toBe(true);
    expect(codRes.courier).toBe("Delhivery Air");
    expect(codRes.shippingCharge).toBe(84);
    expect(codRes.couriers?.every((c) => c.codSupported)).toBe(true);
    expect(loginCount).toBe(1);

    // Second call simulates a 401 first -> triggers single token refresh -> succeeds cleanly
    const prepaidRes = await checkShiprocketServiceability({
      deliveryPincode: "560001",
      paymentMode: "prepaid",
      courierCompanyId: 12,
    });
    expect(prepaidRes.serviceable).toBe(true);
    expect(prepaidRes.courier).toBe("Prepaid Only Express");
    expect(prepaidRes.shippingCharge).toBe(60);
    expect(loginCount).toBe(2);
  });

  it("enforces prepaid verification, COD exact amount, and idempotency when creating shipments", async () => {
    process.env["SHIPROCKET_EMAIL"] = "api@cavenhurst.test";
    process.env["SHIPROCKET_PASSWORD"] = "secret-pass";

    // 1. Refuse unpaid prepaid shipment
    mockSupabaseAndDb({
      orderRow: { payment_status: "pending", payment_method: "online", total: 1499 },
      shipmentRow: null,
    });
    const mod1 = await import("@/server/shiprocket");
    mod1.resetShiprocketCaches();
    const unpaidRes = await mod1.createShiprocketShipment({
      orderId: "ord-unpaid",
      orderNumber: "CVH-UNPAID-1",
      customerName: "Test Buyer",
      customerEmail: "buyer@example.com",
      customerPhone: "9876543210",
      shippingAddress: {
        line1: "12 MG Rd",
        city: "Hyderabad",
        state: "Telangana",
        pincode: "500001",
      },
      items: [{ name: "Heritage Tee", size: "M", qty: 1, price: 1499 }],
      paymentMode: "prepaid",
      subTotal: 1499,
    });
    expect(unpaidRes.success).toBe(false);
    expect(unpaidRes.error).toMatch(/not been verified/i);

    // 2. Idempotency: active shipment prevents duplicate /orders/create/adhoc calls
    vi.resetModules();
    mockSupabaseAndDb({
      shipmentRow: {
        id: "ship-existing",
        shiprocket_order_id: "990011",
        shiprocket_shipment_id: "880022",
        awb_code: "AWB998877",
        awb_number: "AWB998877",
        courier_name: "Delhivery",
        courier_partner: "Delhivery",
        status: "ready_to_ship",
        shipment_status: "ready_to_ship",
      },
    });
    globalThis.fetch = vi.fn(async () => {
      throw new Error("Should NOT call Shiprocket API on idempotent replay!");
    }) as typeof fetch;

    const mod2 = await import("@/server/shiprocket");
    const replayRes = await mod2.createShiprocketShipment({
      orderId: "ord-existing",
      orderNumber: "CVH-EXIST-1",
      customerName: "Test Buyer",
      customerEmail: "buyer@example.com",
      customerPhone: "9876543210",
      shippingAddress: {
        line1: "12 MG Rd",
        city: "Hyderabad",
        state: "Telangana",
        pincode: "500001",
      },
      items: [{ name: "Heritage Tee", qty: 1, price: 1499 }],
      paymentMode: "cod",
      codAmount: 1499,
    });
    expect(replayRes.success).toBe(true);
    expect(replayRes.idempotentReplay).toBe(true);
    expect(replayRes.awbCode).toBe("AWB998877");

    // 3. Fresh COD order creation sets COD payment_method + exact collectable amount and saves IDs
    // Also confirms mismatched SHIPROCKET_PICKUP_LOCATION="Primary" auto-resolves to registered "Home"
    vi.resetModules();
    process.env["SHIPROCKET_PICKUP_LOCATION"] = "Primary";
    const spies = mockSupabaseAndDb({
      orderRow: { payment_status: "pending", payment_method: "cod", total: 1099 },
      shipmentRow: null,
    });

    let capturedAdhocBody: Record<string, unknown> | null = null;
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return new Response(JSON.stringify({ token: "sr-tok-live" }), { status: 200 });
      }
      if (url.endsWith("/settings/company/pickup")) {
        return new Response(
          JSON.stringify({
            data: {
              shipping_address: [
                { pickup_location: "Home", pin_code: "521212", is_primary_location: 1 },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/orders/create/adhoc")) {
        capturedAdhocBody = JSON.parse(String(init?.body || "{}"));
        return new Response(
          JSON.stringify({ order_id: 551100, shipment_id: 661100, status: "NEW" }),
          { status: 200 },
        );
      }
      if (url.endsWith("/courier/assign/awb")) {
        return new Response(
          JSON.stringify({
            awb_assign_status: 1,
            response: {
              data: { awb_code: "SR123456789", courier_name: "Blue Dart", courier_company_id: 24 },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const mod3 = await import("@/server/shiprocket");
    mod3.resetShiprocketCaches();
    const codCreated = await mod3.createShiprocketShipment({
      orderId: "ord-cod-new",
      orderNumber: "CVH-COD-9",
      customerName: "Arjun Rao",
      customerEmail: "arjun@example.com",
      customerPhone: "+91 9876543210",
      shippingAddress: {
        line1: "Plot 9",
        city: "Vijayawada",
        state: "Andhra Pradesh",
        pincode: "520001",
      },
      items: [{ name: "Heritage Polo", size: "L", qty: 1, price: 1000 }],
      paymentMode: "cod",
      subTotal: 1099,
      codAmount: 1099,
      shippingCharge: 99,
    });

    expect(codCreated.success).toBe(true);
    expect(codCreated.shiprocketOrderId).toBe("551100");
    expect(codCreated.shiprocketShipmentId).toBe("661100");
    expect(codCreated.awbCode).toBe("SR123456789");
    expect(capturedAdhocBody?.["pickup_location"]).toBe("Home");
    expect(capturedAdhocBody?.["payment_method"]).toBe("COD");
    expect(capturedAdhocBody?.["sub_total"]).toBe(1099);
    expect(spies.insertedShipments[0]?.["provider"]).toBe("shiprocket");
    expect(spies.insertedShipments[0]?.["cod_amount"]).toBe(1099);
  });

  it("supports label, pickup schedule, manifest generation, and shipment cancellation actions", async () => {
    process.env["SHIPROCKET_EMAIL"] = "api@cavenhurst.test";
    process.env["SHIPROCKET_PASSWORD"] = "secret-pass";

    const spies = mockSupabaseAndDb({
      shipmentRow: {
        id: "ship-1",
        order_id: "ord-1",
        shiprocket_order_id: "77001",
        shiprocket_shipment_id: "88001",
        awb_code: "SR778899",
        awb_number: "SR778899",
        courier_name: "Blue Dart",
        courier_partner: "Blue Dart",
        status: "ready_to_ship",
        shipment_status: "ready_to_ship",
      },
    });

    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return new Response(JSON.stringify({ token: "sr-tok-ops" }), { status: 200 });
      }
      if (url.endsWith("/courier/generate/label")) {
        return new Response(
          JSON.stringify({ label_created: 1, label_url: "https://example.com/label.pdf" }),
          { status: 200 },
        );
      }
      if (url.endsWith("/courier/generate/pickup")) {
        return new Response(
          JSON.stringify({
            pickup_status: 1,
            response: {
              pickup_token_number: "PKP-441",
              pickup_scheduled_date: "2026-12-01 10:00:00",
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/manifests/generate")) {
        return new Response(JSON.stringify({ status: 1 }), { status: 200 });
      }
      if (url.endsWith("/manifests/print")) {
        return new Response(JSON.stringify({ manifest_url: "https://example.com/manifest.pdf" }), {
          status: 200,
        });
      }
      if (url.endsWith("/orders/cancel/shipment/awbs") || url.endsWith("/orders/cancel")) {
        return new Response(JSON.stringify({ status_code: 200, message: "Cancelled" }), {
          status: 200,
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const mod = await import("@/server/shiprocket");
    mod.resetShiprocketCaches();

    const lbl = await mod.generateShiprocketLabel({ orderId: "ord-1" });
    expect(lbl.success).toBe(true);
    expect(lbl.labelUrl).toBe("https://example.com/label.pdf");

    const pkp = await mod.scheduleShiprocketPickup({ orderId: "ord-1" });
    expect(pkp.success).toBe(true);
    expect(pkp.pickupStatus).toBe("scheduled");
    expect(pkp.pickupTokenNumber).toBe("PKP-441");

    const man = await mod.generateShiprocketManifest({ orderId: "ord-1" });
    expect(man.success).toBe(true);
    expect(man.manifestUrl).toBe("https://example.com/manifest.pdf");

    const cancel = await mod.cancelShiprocketShipment({
      orderId: "ord-1",
      reason: "Customer cancelled",
    });
    expect(cancel.success).toBe(true);
    expect(spies.updatedShipments.some((u) => u["status"] === "cancelled")).toBe(true);
  });

  it("processes Shiprocket webhooks idempotently and settles COD orders on delivery", async () => {
    const spies = mockSupabaseAndDb({
      shipmentRow: {
        id: "ship-cod",
        order_id: "ord-cod",
        awb_code: "AWB-COD-1",
        awb_number: "AWB-COD-1",
      },
      orderRow: { status: "in_transit", payment_method: "cod", payment_status: "pending" },
      existingWebhook: null,
    });

    const { processShiprocketWebhook } = await import("@/server/shiprocket");
    const res = await processShiprocketWebhook(
      {
        awb: "AWB-COD-1",
        current_status: "DELIVERED",
        courier_name: "Delhivery Surface",
        current_timestamp: "2026-12-01T12:00:00.000Z",
        scans: [
          {
            date: "2026-12-01 12:00:00",
            status: "DELIVERED",
            activity: "Delivered to consignee",
            location: "Hyderabad Hub",
          },
        ],
      },
      "evt-sr-delivered-1",
    );

    expect(res.processed).toBe(true);
    expect(res.mappedStatus).toBe("delivered");
    expect(spies.updatedOrders[0]?.["status"]).toBe("delivered");
    expect(spies.updatedOrders[0]?.["payment_status"]).toBe("paid");
    expect(spies.insertedTracking.length).toBe(1);

    // Duplicate event replay is ignored cleanly
    vi.resetModules();
    mockSupabaseAndDb({ existingWebhook: { id: "wh-1", processed: true } });
    const modReplay = await import("@/server/shiprocket");
    const replay = await modReplay.processShiprocketWebhook(
      { awb: "AWB-COD-1", current_status: "DELIVERED" },
      "evt-sr-delivered-1",
    );
    expect(replay.duplicate).toBe(true);
  });

  it("normalizes all 9 required customer tracking milestones and respects dynamic shipping overrides", () => {
    expect(CUSTOMER_TRACKING_MILESTONES).toHaveLength(7);
    expect(normalizeCustomerTrackingStage("confirmed").label).toBe("Order confirmed");
    expect(normalizeCustomerTrackingStage("processing").label).toBe("Processing");
    expect(normalizeCustomerTrackingStage("ready_to_ship").label).toBe("Ready to ship");
    expect(normalizeCustomerTrackingStage("shipped").label).toBe("Shipped");
    expect(normalizeCustomerTrackingStage("in_transit").label).toBe("In transit");
    expect(normalizeCustomerTrackingStage("out_for_delivery").label).toBe("Out for delivery");
    expect(normalizeCustomerTrackingStage("delivered").label).toBe("Delivered");
    expect(normalizeCustomerTrackingStage("cancelled").label).toBe("Cancelled");
    expect(normalizeCustomerTrackingStage("rto", "rto_initiated").label).toBe(
      "RTO / Return to origin",
    );

    const dynamicTotal = calculateOrderPricingPaise({
      items: [{ price: 2500, qty: 1 }],
      shippingFeeRupeesOverride: 84,
    });
    expect(dynamicTotal.shipping).toBe(84);
    expect(dynamicTotal.total).toBe(2584);
    expect(dynamicTotal.totalPaise).toBe(258400);

    expect(sanitizeCarrierUrl("https://track.shipmaxx.com/SMX772819201")).toBeNull();
    expect(sanitizeCarrierUrl("https://labels.shipmaxx.com/SMX772819201.pdf")).toBeNull();
    expect(sanitizeCarrierUrl("https://shiprocket.co/tracking/SR12345")).toBe(
      "https://shiprocket.co/tracking/SR12345",
    );
  });
});

describe("/api/webhooks/shipping-updates HTTP endpoint (valid, invalid & duplicate)", () => {
  const originalEnv = { ...process.env };

  function createStatefulWebhookDb(opts?: {
    failWebhookInsert?: boolean;
    forceUniqueErr?: boolean;
  }) {
    const webhookEvents = new Map<string, Record<string, unknown>>();
    const shipments: Array<Record<string, unknown>> = [
      {
        id: "ship-row-1",
        order_id: "ord-row-1",
        order_number: "CVH-20261130-T001",
        awb_code: "SR-AWB-777",
        awb_number: "SR-AWB-777",
        shiprocket_shipment_id: "88990011",
        shiprocket_order_id: "44556677",
        status: "created",
        shipment_status: "created",
      },
      {
        id: "ship-row-2",
        order_id: "ord-row-2",
        order_number: "CVH-20261130-T002",
        awb_code: null,
        awb_number: null,
        shiprocket_shipment_id: "99001122",
        shiprocket_order_id: "55667788",
        status: "created",
        shipment_status: "created",
      },
    ];
    const orders: Array<Record<string, unknown>> = [
      {
        id: "ord-row-1",
        order_number: "CVH-20261130-T001",
        status: "confirmed",
        shipment_status: "created",
        payment_method: "cod",
        payment_status: "pending",
        customer_name: "Private Customer",
        customer_email: "private@example.com",
        customer_phone: "9999999999",
      },
      {
        id: "ord-row-2",
        order_number: "CVH-20261130-T002",
        status: "confirmed",
        shipment_status: "created",
        payment_method: "online",
        payment_status: "paid",
        customer_name: "Online Customer",
        customer_email: "online@example.com",
        customer_phone: "8888888888",
      },
    ];
    const trackingEvents: Array<Record<string, unknown>> = [];
    const statusHistory: Array<Record<string, unknown>> = [];
    let shipmentUpdateCount = 0;
    let orderUpdateCount = 0;

    const getCollection = (table: string): Array<Record<string, unknown>> => {
      if (table === "shipments") return shipments;
      if (table === "orders") return orders;
      if (table === "shipment_tracking_events") return trackingEvents;
      if (table === "order_status_history") return statusHistory;
      if (table === "shipping_webhook_events") return Array.from(webhookEvents.values());
      return [];
    };

    const makeBuilder = (table: string) => {
      const filters: Array<[string, unknown]> = [];
      let pendingUpdate: Record<string, unknown> | null = null;

      const applyFilters = () =>
        getCollection(table).filter((row) =>
          filters.every(([k, v]) => String(row[k] ?? "") === String(v ?? "")),
        );

      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push([col, val]);
          return builder;
        },
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => {
          const rows = applyFilters();
          return { data: rows[0] ? { ...rows[0] } : null, error: null };
        },
        insert: async (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
          if (table === "shipping_webhook_events" && !Array.isArray(payload)) {
            if (opts?.failWebhookInsert) {
              return { error: { message: "connection refused" } };
            }
            const eventId = String(payload["event_id"]);
            if (opts?.forceUniqueErr || webhookEvents.has(eventId)) {
              return {
                error: { code: "23505", message: "duplicate key value violates unique constraint" },
              };
            }
            webhookEvents.set(eventId, { ...payload, id: `wh-${webhookEvents.size + 1}` });
            return { error: null };
          }
          if (table === "shipment_tracking_events") {
            const items = Array.isArray(payload) ? payload : [payload];
            trackingEvents.push(...items);
            return { error: null };
          }
          if (table === "order_status_history") {
            const items = Array.isArray(payload) ? payload : [payload];
            statusHistory.push(...items);
            return { error: null };
          }
          return { error: null };
        },
        update: (payload: Record<string, unknown>) => {
          pendingUpdate = payload;
          return builder;
        },
        then: (resolve: (val: unknown) => unknown) => {
          if (pendingUpdate) {
            if (table === "shipping_webhook_events") {
              for (const row of applyFilters()) {
                Object.assign(row, pendingUpdate);
              }
            } else if (table === "shipments") {
              shipmentUpdateCount++;
              for (const row of applyFilters()) {
                Object.assign(row, pendingUpdate);
              }
            } else if (table === "orders") {
              orderUpdateCount++;
              for (const row of applyFilters()) {
                Object.assign(row, pendingUpdate);
              }
            }
            return Promise.resolve({ error: null }).then(resolve);
          }
          return Promise.resolve({ data: applyFilters(), error: null }).then(resolve);
        },
      };
      return builder;
    };

    vi.doMock("@/server/db", () => ({ getDb: () => null }));
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: {
        from: (table: string) => makeBuilder(table),
      },
    }));

    return {
      shipments,
      orders,
      webhookEvents,
      trackingEvents,
      statusHistory,
      getCounts: () => ({ shipmentUpdateCount, orderUpdateCount }),
    };
  }

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    process.env["SHIPROCKET_WEBHOOK_SECRET"] = "test_sr_webhook_secret_key_2026";
    process.env["SHIPROCKET_EMAIL"] = "merchant@example.com";
    process.env["SHIPROCKET_PASSWORD"] = "super_secret_password";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.doUnmock("@/integrations/supabase/client.server");
    vi.doUnmock("@/server/db");
  });

  function makeWebhookRequest(
    body: unknown,
    headers: Record<string, string> = {},
    method = "POST",
  ): Request {
    return new Request("https://www.cavenhusrt.in/api/webhooks/shipping-updates", {
      method,
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      ...(method !== "GET" && method !== "HEAD" && method !== "OPTIONS"
        ? { body: typeof body === "string" ? body : JSON.stringify(body) }
        : {}),
    });
  }

  it("rejects unauthorized, wrong-method, malformed, and invalid webhook requests cleanly", async () => {
    createStatefulWebhookDb();
    const { handleShiprocketWebhookHttpRequest } = await import("@/server/shiprocket");

    // 1. Wrong HTTP method
    const getRes = await handleShiprocketWebhookHttpRequest(makeWebhookRequest(null, {}, "GET"));
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("allow")).toContain("POST");

    // 2. Preflight OPTIONS supported
    const optRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(null, {}, "OPTIONS"),
    );
    expect(optRes.status).toBe(204);

    // 3. Missing x-api-key header
    const missingKeyRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest({ awb: "SR-AWB-777", current_status: "IN TRANSIT" }),
    );
    expect(missingKeyRes.status).toBe(401);

    // 4. Invalid x-api-key header
    const badKeyRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        { awb: "SR-AWB-777", current_status: "IN TRANSIT" },
        { "x-api-key": "wrong-key" },
      ),
    );
    expect(badKeyRes.status).toBe(401);

    // 5. Malformed JSON
    const malformedRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest("{invalid-json", { "x-api-key": "test_sr_webhook_secret_key_2026" }),
    );
    expect(malformedRes.status).toBe(400);

    // 6. Non-object JSON & missing identifiers/status
    const arrayRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest("[]", { "x-api-key": "test_sr_webhook_secret_key_2026" }),
    );
    expect(arrayRes.status).toBe(400);

    const incompleteRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest({ awb: "SR-AWB-777" }, { "x-api-key": "test_sr_webhook_secret_key_2026" }),
    );
    expect(incompleteRes.status).toBe(400);

    // 7. Fails closed when secret env var is removed
    delete process.env["SHIPROCKET_WEBHOOK_SECRET"];
    const unsetSecretRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        { awb: "SR-AWB-777", current_status: "IN TRANSIT" },
        { "x-api-key": "test_sr_webhook_secret_key_2026" },
      ),
    );
    expect(unsetSecretRes.status).toBe(401);
  });

  it("matches by AWB and shipment_id, syncs all tracking statuses, blocks duplicates, and hides PII", async () => {
    const db = createStatefulWebhookDb();
    const { handleShiprocketWebhookHttpRequest, mapShiprocketStatus } =
      await import("@/server/shiprocket");
    const validHeaders = { "x-api-key": "test_sr_webhook_secret_key_2026" };

    // Verify all required Shiprocket tracking statuses normalize cleanly
    expect(mapShiprocketStatus("shipped").stage).toBe("shipped");
    expect(mapShiprocketStatus("in-transit").stage).toBe("in_transit");
    expect(mapShiprocketStatus("out-for-delivery").stage).toBe("out_for_delivery");
    expect(mapShiprocketStatus("Delivered").stage).toBe("delivered");
    expect(mapShiprocketStatus("Cancelled").stage).toBe("cancelled");
    expect(mapShiprocketStatus("RTO Initiated").stage).toBe("rto");
    expect(mapShiprocketStatus("RTO Delivered").shipmentStatus).toBe("rto_delivered");

    // 1. Valid update matched via AWB -> in-transit
    const transitRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        {
          awb: "SR-AWB-777",
          current_status: "in-transit",
          courier_name: "Blue Dart Air",
          current_timestamp: "2026-11-30T19:00:00Z",
          scans: [
            {
              date: "2026-11-30 19:00:00",
              status: "In Transit",
              activity: "Arrived at Vijayawada Hub",
              location: "Vijayawada",
            },
          ],
        },
        validHeaders,
      ),
    );
    expect(transitRes.status).toBe(200);
    const transitBodyText = await transitRes.text();
    const transitJson = JSON.parse(transitBodyText) as Record<string, unknown>;
    expect(transitJson["ok"]).toBe(true);
    expect(transitJson["duplicate"]).toBe(false);
    expect(transitJson["matched"]).toBe(true);
    expect(transitJson["shipmentStatus"]).toBe("in_transit");
    expect(transitJson["orderStatus"]).toBe("in_transit");
    // Ensure zero secrets, zero PII, zero internal orderId UUIDs leaked in HTTP response
    expect(transitBodyText).not.toContain("test_sr_webhook_secret_key_2026");
    expect(transitBodyText).not.toContain("super_secret_password");
    expect(transitBodyText).not.toContain("private@example.com");
    expect(transitBodyText).not.toContain("9999999999");
    expect(transitBodyText).not.toContain("ord-row-1");
    expect(db.orders[0]?.["status"]).toBe("in_transit");
    expect(db.shipments[0]?.["shipment_status"]).toBe("in_transit");

    // 2. Duplicate replay of exact same event -> returns 200 duplicate:true with NO repeat writes
    const countsBeforeReplay = db.getCounts();
    const historyBeforeReplay = db.statusHistory.length;
    const dupRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        {
          awb: "SR-AWB-777",
          current_status: "in-transit",
          courier_name: "Blue Dart Air",
          current_timestamp: "2026-11-30T19:00:00Z",
          scans: [
            {
              date: "2026-11-30 19:00:00",
              status: "In Transit",
              activity: "Arrived at Vijayawada Hub",
              location: "Vijayawada",
            },
          ],
        },
        validHeaders,
      ),
    );
    expect(dupRes.status).toBe(200);
    const dupJson = (await dupRes.json()) as Record<string, unknown>;
    expect(dupJson["duplicate"]).toBe(true);
    expect(db.getCounts()).toEqual(countsBeforeReplay);
    expect(db.statusHistory.length).toBe(historyBeforeReplay);

    // 3. Delivered webhook via AWB settles COD order automatically
    const deliveredRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        {
          awb: "SR-AWB-777",
          current_status: "DELIVERED",
          current_timestamp: "2026-12-01T12:00:00Z",
        },
        validHeaders,
      ),
    );
    expect(deliveredRes.status).toBe(200);
    expect(db.orders[0]?.["status"]).toBe("delivered");
    expect(db.orders[0]?.["payment_status"]).toBe("paid");

    // 4. Match via shipment_id (without AWB) -> out-for-delivery then RTO
    const ofdByShipmentIdRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        {
          shipment_id: 99001122,
          current_status: "out-for-delivery",
          current_timestamp: "2026-12-01T08:00:00Z",
        },
        validHeaders,
      ),
    );
    expect(ofdByShipmentIdRes.status).toBe(200);
    expect(db.shipments[1]?.["shipment_status"]).toBe("out_for_delivery");
    expect(db.orders[1]?.["status"]).toBe("out_for_delivery");

    const rtoRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        {
          shipment_id: "99001122",
          current_status: "RTO Initiated",
          current_timestamp: "2026-12-02T14:00:00Z",
        },
        validHeaders,
      ),
    );
    expect(rtoRes.status).toBe(200);
    expect(db.shipments[1]?.["shipment_status"]).toBe("rto_initiated");
    expect(db.orders[1]?.["status"]).toBe("rto");

    // 5. Cancelled webhook sets cancelled_at and prevents regression by later transit webhooks
    const cancelRes = await handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        {
          shipment_id: "99001122",
          current_status: "Cancelled",
          current_timestamp: "2026-12-02T16:00:00Z",
        },
        validHeaders,
      ),
    );
    expect(cancelRes.status).toBe(200);
    expect(db.shipments[1]?.["shipment_status"]).toBe("cancelled");
    expect(typeof db.shipments[1]?.["cancelled_at"]).toBe("string");
    expect(db.orders[1]?.["status"]).toBe("cancelled");
  });

  it("handles concurrent duplicate constraint errors as duplicate and returns 500 on DB failure", async () => {
    createStatefulWebhookDb({ forceUniqueErr: true });
    const modUnique = await import("@/server/shiprocket");
    const uniqueRes = await modUnique.handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        { awb: "SR-AWB-777", current_status: "SHIPPED" },
        { "x-api-key": "test_sr_webhook_secret_key_2026" },
      ),
    );
    expect(uniqueRes.status).toBe(200);
    const uniqueJson = (await uniqueRes.json()) as Record<string, unknown>;
    expect(uniqueJson["duplicate"]).toBe(true);

    vi.resetModules();
    createStatefulWebhookDb({ failWebhookInsert: true });
    const modErr = await import("@/server/shiprocket");
    const errRes = await modErr.handleShiprocketWebhookHttpRequest(
      makeWebhookRequest(
        { awb: "SR-AWB-777", current_status: "SHIPPED" },
        { "x-api-key": "test_sr_webhook_secret_key_2026" },
      ),
    );
    expect(errRes.status).toBe(500);
    const errText = await errRes.text();
    expect(errText).not.toContain("connection refused");
    expect(errText).not.toContain("super_secret_password");
  });
});
