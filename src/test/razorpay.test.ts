// @vitest-environment node
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("razorpay");
});

describe("Razorpay Standard Checkout SDK & REST API Handlers", () => {
  it("validates minimum 100 paise and handles 401/500 errors cleanly in /api/create-order", async () => {
    process.env["RAZORPAY_KEY_ID"] = "rzp_test_unit_key";
    process.env["RAZORPAY_KEY_SECRET"] = "unit_secret_value";

    const createMock = vi.fn().mockResolvedValue({
      id: "order_test_123",
      amount: 149900,
      currency: "INR",
      receipt: "rcpt_test_1",
      status: "created",
    });

    vi.doMock("razorpay", () => ({
      default: class MockRazorpay {
        orders = { create: createMock };
        payments = { fetch: vi.fn(), refund: vi.fn() };
      },
    }));

    const { processCreateOrderApi } = await import("@/server/razorpay");

    // 1. Amount below 100 paise -> 400
    const tooLow = await processCreateOrderApi({ amount: 99, currency: "INR", receipt: "r1" });
    expect(tooLow.status).toBe(400);
    expect(createMock).not.toHaveBeenCalled();

    // 2. Valid order -> 200 with order_id, amount, currency
    const created = await processCreateOrderApi({
      amount: 149900,
      currency: "INR",
      receipt: "rcpt_test_1",
    });
    expect(created.status).toBe(200);
    expect(created.body).toEqual({
      order_id: "order_test_123",
      amount: 149900,
      currency: "INR",
      receipt: "rcpt_test_1",
    });

    // 3. Razorpay auth failure -> 401
    createMock.mockRejectedValueOnce({
      statusCode: 401,
      error: { description: "Authentication failed" },
    });
    const authErr = await processCreateOrderApi({ amount: 50000, receipt: "r_auth" });
    expect(authErr.status).toBe(401);

    // 4. Razorpay upstream/network failure -> 500
    createMock.mockRejectedValueOnce(new Error("Gateway timeout"));
    const apiErr = await processCreateOrderApi({ amount: 50000, receipt: "r_api" });
    expect(apiErr.status).toBe(500);
  });

  it("enforces missing fields, HMAC-SHA256 verification, and fail-closed secret guard in /api/verify-payment", async () => {
    process.env["RAZORPAY_KEY_ID"] = "rzp_test_unit_key";
    process.env["RAZORPAY_KEY_SECRET"] = "unit_verify_secret_xyz";

    const { processVerifyPaymentApi } = await import("@/server/razorpay");

    // 1. Missing required fields -> 400
    const missing = processVerifyPaymentApi({ razorpay_order_id: "order_1" });
    expect(missing.status).toBe(400);
    expect(missing.body["verified"]).toBe(false);

    // 2. Signature mismatch -> 400
    const wrong = processVerifyPaymentApi({
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_1",
      razorpay_signature: "0".repeat(64),
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body["verified"]).toBe(false);

    // 3. Valid HMAC-SHA256 signature -> 200
    const validSig = createHmac("sha256", "unit_verify_secret_xyz")
      .update("order_1|pay_1")
      .digest("hex");
    const valid = processVerifyPaymentApi({
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_1",
      razorpay_signature: validSig,
    });
    expect(valid.status).toBe(200);
    expect(valid.body).toEqual({
      success: true,
      verified: true,
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_1",
    });

    // 4. Missing RAZORPAY_KEY_SECRET -> fail closed 500
    delete process.env["RAZORPAY_KEY_SECRET"];
    const unconfigured = processVerifyPaymentApi({
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_1",
      razorpay_signature: validSig,
    });
    expect(unconfigured.status).toBe(500);
    expect(unconfigured.body["verified"]).toBe(false);

    // 5. Trims wrapping quotes and accidental whitespace from env secrets
    process.env["RAZORPAY_KEY_SECRET"] = ' "unit_verify_secret_xyz"\n';
    const trimmedValid = processVerifyPaymentApi({
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_1",
      razorpay_signature: validSig,
    });
    expect(trimmedValid.status).toBe(200);
  });

  it("never hardcodes Razorpay credentials or exposes RAZORPAY_KEY_SECRET in frontend source", () => {
    const clientFiles = ["src/routes/checkout.tsx"];
    for (const rel of clientFiles) {
      const content = fs.readFileSync(path.resolve(rel), "utf8");
      expect(content).not.toContain("RAZORPAY_KEY_SECRET");
      expect(content).not.toMatch(/rzp_(test|live)_[A-Za-z0-9]{8,}/);
    }

    const serverFiles = ["src/server/razorpay.ts", "src/server/orders.ts", "src/server.ts"];
    for (const rel of serverFiles) {
      const content = fs.readFileSync(path.resolve(rel), "utf8");
      expect(content).not.toMatch(/rzp_(test|live)_[A-Za-z0-9]{8,}/);
    }
  });
});
