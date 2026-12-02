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

describe("Complete Shiprocket automation, real-time tracking, cron sync, NDR/RTO & notification tests", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  function createFullLogisticsMockDb(seed?: {
    orders?: Array<Record<string, unknown>>;
    shipments?: Array<Record<string, unknown>>;
    trackingEvents?: Array<Record<string, unknown>>;
  }) {
    const orders = seed?.orders ?? [];
    const shipments = seed?.shipments ?? [];
    const trackingEvents = seed?.trackingEvents ?? [];
    const webhookEvents: Array<Record<string, unknown>> = [];
    const history: Array<Record<string, unknown>> = [];
    const notifications: Array<Record<string, unknown>> = [];

    const tableMap: Record<string, Array<Record<string, unknown>>> = {
      orders,
      shipments,
      shipment_tracking_events: trackingEvents,
      shipping_webhook_events: webhookEvents,
      order_status_history: history,
      notifications,
      customers: [{ id: "cust-uuid-1", auth_provider_uid: "uid-1", email: "buyer@cavenhusrt.com" }],
      shipping_settings: [
        {
          id: "default",
          pickup_pincode: "521212",
          pickup_address_name: "CAVENHURST Hub",
          shiprocket_pickup_location: "Primary",
          default_package_weight_grams: 500,
          packaging_weight_grams: 20,
          default_length_cm: 30,
          default_breadth_cm: 25,
          default_height_cm: 4,
          package_type: "One packed T-shirt",
          cod_enabled: true,
        },
      ],
    };

    const makeBuilder = (table: string) => {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let pendingUpdate: Record<string, unknown> | null = null;
      let sortCol: string | null = null;
      let sortAsc = true;
      let limitVal: number | null = null;

      const queryRows = () => {
        const list = [...(tableMap[table] || [])].filter((r) => filters.every((fn) => fn(r)));
        if (sortCol) {
          const col = sortCol;
          list.sort((a, b) => {
            const av = a[col] ? String(a[col]) : "";
            const bv = b[col] ? String(b[col]) : "";
            return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        return limitVal !== null ? list.slice(0, limitVal) : list;
      };

      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push((r) => String(r[col] ?? "") === String(val ?? ""));
          return builder;
        },
        not: (col: string, op: string, val: unknown) => {
          filters.push((r) => {
            if (op === "is" && val === null) return r[col] !== null && r[col] !== undefined;
            if (op === "in" && typeof val === "string") {
              const items = val
                .replace(/^\(|\)$/g, "")
                .split(",")
                .map((s) => s.trim());
              return !items.includes(String(r[col] ?? ""));
            }
            return true;
          });
          return builder;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          sortCol = col;
          sortAsc = opts?.ascending !== false;
          return builder;
        },
        limit: (n: number) => {
          limitVal = n;
          return builder;
        },
        maybeSingle: async () => {
          const rows = queryRows();
          return { data: rows[0] ? { ...rows[0] } : null, error: null };
        },
        single: async () => {
          const rows = queryRows();
          return { data: rows[0] ? { ...rows[0] } : { id: `${table}-new` }, error: null };
        },
        insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
          const rows = Array.isArray(payload) ? payload : [payload];
          for (const row of rows) {
            if (table === "notifications") {
              const dup = notifications.some(
                (n) =>
                  n["order_id"] === row["order_id"] &&
                  n["event_key"] &&
                  n["event_key"] === row["event_key"],
              );
              if (dup) {
                return Promise.resolve({
                  error: { code: "23505", message: "duplicate uq_notifications_order_event_key" },
                });
              }
            }
            const inserted = { id: `${table}-${(tableMap[table]?.length || 0) + 1}`, ...row };
            tableMap[table]?.push(inserted);
            filters.splice(0, filters.length, (r) => r["id"] === inserted.id);
          }
          if (table === "shipments" && !Array.isArray(payload)) {
            return builder;
          }
          return Promise.resolve({ error: null });
        },
        update: (payload: Record<string, unknown>) => {
          pendingUpdate = payload;
          return builder;
        },
        then: (resolve: (val: unknown) => unknown) => {
          if (pendingUpdate) {
            for (const row of tableMap[table] || []) {
              if (filters.every((fn) => fn(row))) {
                Object.assign(row, pendingUpdate);
              }
            }
            return Promise.resolve({ error: null }).then(resolve);
          }
          return Promise.resolve({ data: queryRows().map((r) => ({ ...r })), error: null }).then(
            resolve,
          );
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

    return { orders, shipments, trackingEvents, webhookEvents, history, notifications };
  }

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    process.env["SHIPROCKET_EMAIL"] = "api@cavenhurst.test";
    process.env["SHIPROCKET_PASSWORD"] = "secret-pass";
    process.env["SHIPROCKET_WEBHOOK_SECRET"] = "test_sr_webhook_secret_key_2026";
    process.env["CRON_SECRET"] = "test_cron_secret_2026";
    process.env["E2E_DRY_RUN_EMAILJS"] = "true";
    process.env["SHIPPING_EMAIL_NOTIFICATIONS_ENABLED"] = "true";
    delete process.env["UPSTASH_REDIS_REST_URL"];
    delete process.env["UPSTASH_REDIS_REST_TOKEN"];
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.doUnmock("@/integrations/supabase/client.server");
    vi.doUnmock("@/server/db");
  });

  it("classifies all courier milestones & exceptions accurately without falsely marking delays as delivered", async () => {
    const { classifyCourierScanMilestone, normalizeCustomerTrackingStage } =
      await import("@/lib/tracking");

    expect(classifyCourierScanMilestone("Reached at Destination Hub").key).toBe(
      "reached_destination_hub",
    );
    expect(classifyCourierScanMilestone("Arrived at Nearest Delivery Centre").key).toBe(
      "reached_nearest_delivery_hub",
    );
    expect(classifyCourierScanMilestone("Departed Origin Hub").key).toBe("departed_origin_hub");
    expect(classifyCourierScanMilestone("Delivery Delayed - Weather").key).toBe("delivery_delayed");
    expect(classifyCourierScanMilestone("Undelivered - Customer not available").key).toBe(
      "customer_unavailable",
    );
    expect(classifyCourierScanMilestone("NDR Raised - Incomplete Address").key).toBe(
      "address_issue",
    );
    expect(classifyCourierScanMilestone("RTO IN TRANSIT").key).toBe("rto_in_transit");
    expect(classifyCourierScanMilestone("RTO DELIVERED").key).toBe("rto_delivered");
    expect(classifyCourierScanMilestone("PICKUP EXCEPTION").key).toBe("pickup_failed");

    // Undelivered / Delayed / Delivery Attempted must NEVER collapse to "Delivered"
    expect(normalizeCustomerTrackingStage("in_transit", "delivery_delayed").stage).toBe(
      "in_transit",
    );
    expect(normalizeCustomerTrackingStage("in_transit", "undelivered").stage).toBe("in_transit");
    expect(normalizeCustomerTrackingStage("in_transit", "delivery_attempted").stage).toBe(
      "in_transit",
    );
    expect(normalizeCustomerTrackingStage("delivered", "delivered").stage).toBe("delivered");
  });

  it("Case A: dispatches prepaid paid order with multi-qty weight, deduplicates notifications & omits PII in tracking DTO", async () => {
    const orderUuid = "11111111-1111-4111-8111-111111111111";
    const db = createFullLogisticsMockDb({
      orders: [
        {
          id: orderUuid,
          order_number: "CVH-PREPAID-100",
          customer_name: "Secret Name",
          customer_email: "secret.buyer@cavenhusrt.com",
          customer_phone: "9988776655",
          user_id: "uid-1",
          payment_method: "online",
          payment_status: "paid",
          status: "confirmed",
          shipment_status: "unfulfilled",
          subtotal: 3998,
          discount: 0,
          shipping_fee: 0,
          total: 3998,
          items: [
            {
              slug: "relaxed-essential-tee",
              name: "Relaxed Essential Tee",
              size: "M",
              color: "Cream",
              qty: 2,
              price: 749,
            },
          ],
          shipping: {
            fullName: "Secret Name",
            address: "Flat 404 Secret Street",
            city: "Bengaluru",
            state: "Karnataka",
            pincode: "560001",
            phone: "9988776655",
          },
          created_at: "2026-12-01T08:00:00Z",
          updated_at: "2026-12-01T08:00:00Z",
        },
      ],
    });

    let capturedWeight: unknown = null;
    let emailCalled = false;
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes("emailjs.com")) {
        emailCalled = true;
        return new Response("OK", { status: 200 });
      }
      if (url.endsWith("/auth/login")) {
        return new Response(JSON.stringify({ token: "tok-a" }), { status: 200 });
      }
      if (url.endsWith("/settings/company/pickup")) {
        return new Response(
          JSON.stringify({
            data: { shipping_address: [{ pickup_location: "Home", pin_code: "521212" }] },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/orders/create/adhoc")) {
        const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
        capturedWeight = body["weight"];
        return new Response(JSON.stringify({ order_id: 901, shipment_id: 902 }), { status: 200 });
      }
      if (url.endsWith("/courier/assign/awb")) {
        return new Response(
          JSON.stringify({
            response: {
              data: {
                awb_code: "AWB-PREPAID-902",
                courier_name: "Blue Dart Air",
                courier_company_id: 24,
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const { dispatchShiprocketForPaidOrder, trackShiprocketShipment, resetShiprocketCaches } =
      await import("@/server/shiprocket");
    const { notifyOrderShippingMilestone } = await import("@/server/notifications");
    resetShiprocketCaches();

    const dispatchRes = await dispatchShiprocketForPaidOrder(orderUuid);
    expect(dispatchRes?.success).toBe(true);
    expect(dispatchRes?.awbCode).toBe("AWB-PREPAID-902");
    expect(capturedWeight).toBe(0.52); // 2 × 200 GSM M (250g) + 20g packaging = 520g = 0.52 kg
    expect(db.notifications).toHaveLength(1);
    expect(db.notifications[0]?.["event_key"]).toBe("shipment_created");
    // Dry run must prevent live EmailJS delivery in tests
    expect(emailCalled).toBe(false);

    // Duplicate notification call is strictly idempotent
    const dupNotif = await notifyOrderShippingMilestone({
      orderId: orderUuid,
      eventKey: "shipment_created",
      title: "Duplicate",
      message: "Should be deduplicated",
    });
    expect(dupNotif.created).toBe(false);
    expect(dupNotif.deduplicated).toBe(true);
    expect(db.notifications).toHaveLength(1);

    // Public tracking response strips customer PII and keeps safe city/state/items
    db.shipments[0]!["last_tracking_synced_at"] = new Date().toISOString();
    const trackRes = await trackShiprocketShipment("CVH-PREPAID-100");
    expect(trackRes.found).toBe(true);
    expect(trackRes.order?.destination_city).toBe("Bengaluru");
    expect(trackRes.order?.destination_state).toBe("Karnataka");
    expect(trackRes.order?.items?.[0]?.qty).toBe(2);
    const serialized = JSON.stringify(trackRes);
    expect(serialized).not.toContain("Secret Name");
    expect(serialized).not.toContain("secret.buyer@cavenhusrt.com");
    expect(serialized).not.toContain("9988776655");
    expect(serialized).not.toContain("Flat 404 Secret Street");
  });

  it("Case B: supports courier reassignment, pickup failure handling, NDR resolution & COD remittance", async () => {
    const orderUuid = "22222222-2222-4222-8222-222222222222";
    const db = createFullLogisticsMockDb({
      orders: [
        {
          id: orderUuid,
          order_number: "CVH-COD-200",
          customer_email: "cod@cavenhusrt.com",
          payment_method: "cod",
          payment_status: "pending",
          status: "ready_to_ship",
          shipment_status: "ready_to_ship",
          total: 1499,
          created_at: "2026-12-01T09:00:00Z",
          updated_at: "2026-12-01T09:00:00Z",
        },
      ],
      shipments: [
        {
          id: "ship-cod-200",
          order_id: orderUuid,
          order_number: "CVH-COD-200",
          provider: "shiprocket",
          shiprocket_order_id: "501",
          shiprocket_shipment_id: "601",
          awb_code: "AWB-OLD-1",
          awb_number: "AWB-OLD-1",
          courier_name: "Old Courier",
          status: "ready_to_ship",
          shipment_status: "ready_to_ship",
          pickup_pincode: "521212",
          delivery_pincode: "500001",
          created_at: "2026-12-01T09:00:00Z",
          updated_at: "2026-12-01T09:00:00Z",
        },
      ],
    });

    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return new Response(JSON.stringify({ token: "tok-b" }), { status: 200 });
      }
      if (url.endsWith("/courier/assign/awb")) {
        return new Response(
          JSON.stringify({
            response: {
              data: {
                awb_code: "AWB-NEW-2",
                courier_name: "Delhivery Surface",
                courier_company_id: 51,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/courier/generate/pickup")) {
        return new Response(JSON.stringify({ message: "Warehouse closed - pickup failed" }), {
          status: 422,
        });
      }
      if (url.endsWith("/ndr/AWB-NEW-2/action")) {
        return new Response(JSON.stringify({ message: "Re-attempt scheduled" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const mod = await import("@/server/shiprocket");
    mod.resetShiprocketCaches();

    const reassignRes = await mod.reassignShiprocketAwb({
      orderId: orderUuid,
      courierCompanyId: 51,
    });
    expect(reassignRes.success).toBe(true);
    expect(reassignRes.awbCode).toBe("AWB-NEW-2");
    expect(db.shipments[0]?.["courier_name"]).toBe("Delhivery Surface");

    // Pickup failure records diagnostic & triggers pickup_failed notification
    const failPickup = await mod.scheduleShiprocketPickup({ orderId: orderUuid });
    expect(failPickup.success).toBe(false);
    expect(failPickup.pickupStatus).toBe("failed");
    expect(db.shipments[0]?.["pickup_status"]).toBe("failed");
    expect(db.notifications.some((n) => n["event_key"] === "pickup_failed")).toBe(true);

    // NDR re-attempt action updates state
    const ndrRes = await mod.submitShiprocketNdrAction({
      orderId: orderUuid,
      action: "re-attempt",
      comments: "Customer confirmed afternoon slot",
    });
    expect(ndrRes.success).toBe(true);
    expect(db.shipments[0]?.["shipment_status"]).toBe("delivery_rescheduled");

    // COD Remittance reconciliation marks remitted + reference
    const remitRes = await mod.updateCodRemittanceAndRtoState({
      orderId: orderUuid,
      codRemittanceStatus: "remitted",
      codRemittanceReference: "UTR-SR-9988",
    });
    expect(remitRes.success).toBe(true);
    expect(db.shipments[0]?.["cod_remittance_status"]).toBe("remitted");
    expect(db.shipments[0]?.["cod_remittance_reference"]).toBe("UTR-SR-9988");
  });

  it("Case C & E: tracks via shipment_id fallback, handles 429 rate-limits, stops on terminal orders & runs Cron sync securely", async () => {
    const orderActiveId = "33333333-3333-4333-8333-333333333333";
    const orderDeliveredId = "44444444-4444-4444-8444-444444444444";
    const db = createFullLogisticsMockDb({
      orders: [
        {
          id: orderActiveId,
          order_number: "CVH-SYNC-1",
          payment_method: "online",
          payment_status: "paid",
          status: "in_transit",
          shipment_status: "in_transit",
          created_at: "2026-12-01T08:00:00Z",
          updated_at: "2026-12-01T08:00:00Z",
        },
        {
          id: orderDeliveredId,
          order_number: "CVH-TERM-2",
          payment_method: "online",
          payment_status: "paid",
          status: "delivered",
          shipment_status: "delivered",
          created_at: "2026-11-28T08:00:00Z",
          updated_at: "2026-11-29T18:00:00Z",
        },
      ],
      shipments: [
        {
          id: "ship-sync-1",
          order_id: orderActiveId,
          order_number: "CVH-SYNC-1",
          provider: "shiprocket",
          shiprocket_shipment_id: "77665544",
          awb_code: null,
          awb_number: null,
          status: "in_transit",
          shipment_status: "in_transit",
          pickup_pincode: "521212",
          delivery_pincode: "400001",
          last_tracking_synced_at: null,
          created_at: "2026-12-01T08:00:00Z",
          updated_at: "2026-12-01T08:00:00Z",
        },
        {
          id: "ship-term-2",
          order_id: orderDeliveredId,
          order_number: "CVH-TERM-2",
          provider: "shiprocket",
          shiprocket_shipment_id: "11223344",
          awb_code: "AWB-DONE-2",
          status: "delivered",
          shipment_status: "delivered",
          pickup_pincode: "521212",
          delivery_pincode: "560001",
          created_at: "2026-11-28T08:00:00Z",
          updated_at: "2026-11-29T18:00:00Z",
        },
      ],
    });

    let shipTrackHits = 0;
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return new Response(JSON.stringify({ token: "tok-c" }), { status: 200 });
      }
      if (url.includes("/courier/track/shipment/77665544")) {
        shipTrackHits += 1;
        // First hit returns 429 rate-limit -> automatic retry recovers seamlessly!
        if (shipTrackHits === 1) {
          return new Response(JSON.stringify({ message: "Too Many Requests" }), { status: 429 });
        }
        return new Response(
          JSON.stringify({
            tracking_data: {
              track_status: 1,
              shipment_status: 38,
              etd: "2026-12-04",
              shipment_track: [
                {
                  current_status: "Reached at Destination Hub",
                  current_status_id: 38,
                  origin: "Vijayawada",
                  destination: "Mumbai",
                  awb_code: "AWB-FALLBACK-776",
                  pickup_date: "2026-12-01 14:00:00",
                },
              ],
              shipment_track_activities: [
                {
                  date: "2026-12-02 09:30:00",
                  status: "REACHED_DESTINATION_HUB",
                  "sr-status-label": "Reached at Destination Hub",
                  activity: "Arrived at Mumbai Bhiwandi Hub",
                  location: "Bhiwandi, Maharashtra",
                },
                {
                  date: "2026-12-01 18:10:00",
                  status: "IN_TRANSIT",
                  "sr-status-label": "In Transit",
                  activity: "Linehaul departed Vijayawada Hub",
                  location: "Vijayawada, AP",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/courier/track/awb/AWB-DONE-2")) {
        throw new Error("Terminal delivered shipment must NEVER be polled automatically!");
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const { handleCronSyncTrackingHttpRequest, trackShiprocketShipment, resetShiprocketCaches } =
      await import("@/server/shiprocket");
    resetShiprocketCaches();

    // Unauthorized cron call fails closed
    const unauthCron = await handleCronSyncTrackingHttpRequest(
      new Request("https://www.cavenhusrt.in/api/cron/sync-tracking", { method: "GET" }),
    );
    expect(unauthCron.status).toBe(401);

    // Authorized cron sync recovers from 429, hits shipment_id fallback, skips delivered shipment
    const authCron = await handleCronSyncTrackingHttpRequest(
      new Request("https://www.cavenhusrt.in/api/cron/sync-tracking", {
        method: "GET",
        headers: { Authorization: "Bearer test_cron_secret_2026" },
      }),
    );
    expect(authCron.status).toBe(200);
    const cronBody = (await authCron.json()) as Record<string, unknown>;
    expect(cronBody["syncedCount"]).toBe(1);
    expect(db.shipments[0]?.["current_tracking_location"]).toBe("Bhiwandi, Maharashtra");
    expect(db.shipments[0]?.["shiprocket_origin"]).toBe("Vijayawada");
    expect(db.shipments[0]?.["shiprocket_destination"]).toBe("Mumbai");
    expect(db.trackingEvents).toHaveLength(2);
    // Chronological latest-first check when fetched via trackShiprocketShipment (respects 3-min cooldown!)
    const cachedTrack = await trackShiprocketShipment("CVH-SYNC-1");
    expect(cachedTrack.syncSource).toBe("cached");
    expect(cachedTrack.events[0]?.location).toBe("Bhiwandi, Maharashtra");
    expect(cachedTrack.events[0]?.classified_key).toBe("reached_destination_hub");
    // Terminal delivered check never calls Shiprocket API automatically
    const termTrack = await trackShiprocketShipment("CVH-TERM-2");
    expect(termTrack.syncSource).toBe("database");
  });

  it("dispatches Shiprocket mixed GSM Prepaid and multi-color COD orders with exact kg weights, dimensions & separate volumetric slabs", async () => {
    const prepaidOrderId = "33333333-3333-4333-8333-333333333301";
    const codOrderId = "33333333-3333-4333-8333-333333333302";
    const db = createFullLogisticsMockDb({
      orders: [
        {
          id: prepaidOrderId,
          order_number: "CVH-MIX-PREPAID",
          customer_name: "Ananya Verma",
          customer_email: "ananya@cavenhusrt.com",
          customer_phone: "9876543210",
          user_id: "uid-mix-1",
          payment_method: "online",
          payment_status: "paid",
          status: "confirmed",
          shipment_status: "unfulfilled",
          subtotal: 1628,
          discount: 0,
          shipping_fee: 0,
          total: 1628,
          items: [
            {
              slug: "relaxed-essential-tee",
              name: "Relaxed Essential Tee",
              size: "M",
              color: "Cream",
              qty: 1,
              price: 749,
            },
            {
              slug: "signature-oversized-tee",
              name: "Signature Oversized Tee",
              size: "XL",
              color: "Midnight Navy",
              qty: 1,
              price: 879,
            },
          ],
          shipping: {
            fullName: "Ananya Verma",
            address: "18 Park Avenue",
            city: "Hyderabad",
            state: "Telangana",
            pincode: "500001",
            phone: "9876543210",
          },
          created_at: "2026-12-02T10:00:00Z",
          updated_at: "2026-12-02T10:00:00Z",
        },
        {
          id: codOrderId,
          order_number: "CVH-MIX-COD",
          customer_name: "Kiran Patel",
          customer_email: "kiran@cavenhusrt.com",
          customer_phone: "9123456789",
          user_id: "uid-mix-2",
          payment_method: "cod",
          payment_status: "pending",
          status: "confirmed",
          shipment_status: "unfulfilled",
          subtotal: 2377,
          discount: 0,
          shipping_fee: 0,
          total: 2377,
          items: [
            {
              slug: "sky-essential-tee",
              name: "Sky Essential Tee",
              size: "S",
              color: "Sky Blue",
              qty: 2,
              price: 749,
            },
            {
              slug: "mythic-graphic-tee",
              name: "Mythic Graphic Tee",
              size: "L",
              color: "Jet Black",
              qty: 1,
              price: 839,
            },
          ],
          shipping: {
            fullName: "Kiran Patel",
            address: "42 MG Road",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411001",
            phone: "9123456789",
          },
          created_at: "2026-12-02T10:05:00Z",
          updated_at: "2026-12-02T10:05:00Z",
        },
      ],
    });

    const adhocPayloads: Array<Record<string, unknown>> = [];
    let capturedServiceabilityUrl = "";
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return new Response(JSON.stringify({ token: "tok-mix" }), { status: 200 });
      }
      if (url.endsWith("/settings/company/pickup")) {
        return new Response(
          JSON.stringify({
            data: { shipping_address: [{ pickup_location: "Home", pin_code: "521212" }] },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/courier/serviceability/")) {
        capturedServiceabilityUrl = url;
        return new Response(
          JSON.stringify({
            status: 200,
            data: {
              recommended_courier_company_id: 24,
              available_courier_companies: [
                {
                  courier_company_id: 24,
                  courier_name: "Blue Dart Surface 0.5kg",
                  rate: 65,
                  freight_charge: 65,
                  cod_charges: 0,
                  estimated_delivery_days: 3,
                  min_weight: 0.5,
                  cod: 1,
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/orders/create/adhoc")) {
        adhocPayloads.push(JSON.parse(String(init?.body || "{}")) as Record<string, unknown>);
        const n = adhocPayloads.length;
        return new Response(JSON.stringify({ order_id: 700 + n, shipment_id: 800 + n }), {
          status: 200,
        });
      }
      if (url.endsWith("/courier/assign/awb")) {
        return new Response(
          JSON.stringify({
            response: {
              data: {
                awb_code: `AWB-MIX-${adhocPayloads.length}`,
                courier_name: "Blue Dart",
                courier_company_id: 24,
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const { dispatchShiprocketForPaidOrder, checkShiprocketServiceability, resetShiprocketCaches } =
      await import("@/server/shiprocket");
    resetShiprocketCaches();

    // 1. Serviceability for single 200 GSM S tee (220g + 20g packaging = 240g = 0.24 kg)
    // Volumetric weight for flat mailer (30×25×1 = 750/5000 = 0.15 kg) stays separate from courier 0.5 kg slab
    const rateRes = await checkShiprocketServiceability({
      deliveryPincode: "500001",
      paymentMode: "prepaid",
      weightGrams: 240,
      lengthCm: 30,
      breadthCm: 25,
      heightCm: 1,
    });
    expect(capturedServiceabilityUrl).toContain("weight=0.24");
    expect(rateRes.actualWeightKg).toBe(0.24);
    expect(rateRes.volumetricWeightKg).toBe(0.15);
    expect(rateRes.chargeableWeightKg).toBe(0.5);
    expect(rateRes.couriers?.[0]?.minWeightKg).toBe(0.5);
    expect(rateRes.couriers?.[0]?.slabApplied).toBe(true);

    // 2. Prepaid Mixed GSM Order: 1 × 200 GSM M (250g) + 1 × 240 GSM XL (370g) + 20g pkg = 640g = 0.64 kg
    const prepaidRes = await dispatchShiprocketForPaidOrder(prepaidOrderId);
    expect(prepaidRes?.success).toBe(true);
    expect(adhocPayloads[0]?.["payment_method"]).toBe("Prepaid");
    expect(adhocPayloads[0]?.["weight"]).toBe(0.64);
    expect(adhocPayloads[0]?.["length"]).toBe(30);
    expect(adhocPayloads[0]?.["breadth"]).toBe(25);
    expect(adhocPayloads[0]?.["height"]).toBe(4);
    expect(db.shipments[0]?.["package_weight_grams"]).toBe(640);
    expect(db.shipments[0]?.["package_weight"]).toBe(0.64);
    expect(db.shipments[0]?.["volumetric_weight"]).toBe(0.6);

    // 3. COD Multi-qty & Multi-color/size Order: 2 × 200 GSM S (440g) + 1 × 240 GSM L (340g) + 20g pkg = 800g = 0.8 kg
    const codRes = await dispatchShiprocketForPaidOrder(codOrderId);
    expect(codRes?.success).toBe(true);
    expect(adhocPayloads[1]?.["payment_method"]).toBe("COD");
    expect(adhocPayloads[1]?.["weight"]).toBe(0.8);
    expect(adhocPayloads[1]?.["height"]).toBe(8); // 3 stacked garments -> 2 layers × 4cm
    expect(db.shipments[1]?.["package_weight_grams"]).toBe(800);
    expect(db.shipments[1]?.["package_weight"]).toBe(0.8);
    expect(db.shipments[1]?.["volumetric_weight"]).toBe(1.2); // 30 × 25 × 8 / 5000 = 1.2 kg kept separate!
  });

  it("skips mutating Shiprocket HTTP calls when E2E_DRY_RUN_SHIPROCKET=true", async () => {
    process.env["E2E_DRY_RUN_SHIPROCKET"] = "true";
    const orderId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    createFullLogisticsMockDb({
      orders: [
        {
          id: orderId,
          order_number: "CVH-DRY-RUN-1",
          customer_name: "Dry Run Buyer",
          customer_email: "dryrun@cavenhurst.test",
          customer_phone: "9876543210",
          payment_method: "prepaid",
          payment_status: "paid",
          status: "confirmed",
          total: 999,
          items: [
            {
              slug: "signature-oversized-tee",
              name: "Signature Oversized Tee",
              size: "M",
              qty: 1,
              price: 999,
            },
          ],
          shipping: {
            address: "10 Road",
            city: "Hyderabad",
            state: "Telangana",
            pincode: "500001",
          },
        },
      ],
    });

    const fetchSpy = vi.fn(() => {
      throw new Error("Should not call live Shiprocket API in E2E dry-run mode");
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { dispatchShiprocketForPaidOrder, resetShiprocketCaches } =
      await import("@/server/shiprocket");
    resetShiprocketCaches();

    const res = await dispatchShiprocketForPaidOrder(orderId);
    expect(res?.success).toBe(false);
    expect(res?.error).toContain("dry-run mode");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
