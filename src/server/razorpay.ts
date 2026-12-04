import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";
import { commitOrderInventory, releaseOrderInventoryReservations } from "./inventory";
import { logStructuredServerError } from "./logger";
import { dispatchShiprocketForPaidOrder } from "./shiprocket";
import type { Json } from "@/integrations/supabase/types";

const RazorpayCtor = (Razorpay as unknown as { default?: typeof Razorpay }).default ?? Razorpay;

export interface CreateRazorpayOrderInput {
  amountInPaise: number;
  currency?: string | undefined;
  receipt: string;
  notes?: Record<string, string> | undefined;
}

export interface VerifyPaymentInput {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  orderId: string;
  userId?: string | null | undefined;
}

function readTrimmedEnv(name: string): string | null {
  const raw = process.env[name];
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function isRazorpayConfigured(): boolean {
  return Boolean(getRazorpayKeyId() && readTrimmedEnv("RAZORPAY_KEY_SECRET"));
}

export function getRazorpayKeyId(): string | null {
  return readTrimmedEnv("RAZORPAY_KEY_ID") || readTrimmedEnv("VITE_RAZORPAY_KEY_ID") || null;
}

function getRazorpayClient(): { client: Razorpay; keyId: string; keySecret: string } | null {
  const keyId = getRazorpayKeyId();
  const keySecret = readTrimmedEnv("RAZORPAY_KEY_SECRET");
  if (!keyId || !keySecret) return null;

  return {
    client: new RazorpayCtor({ key_id: keyId, key_secret: keySecret }),
    keyId,
    keySecret,
  };
}

function extractRazorpayError(
  error: unknown,
  fallbackMessage: string,
): {
  statusCode: number;
  message: string;
  raw?: unknown;
} {
  if (error && typeof error === "object" && "statusCode" in error) {
    const sdkErr = error as {
      statusCode?: unknown;
      error?: { description?: unknown; message?: unknown; code?: unknown } | undefined;
    };
    const rawStatus = typeof sdkErr.statusCode === "number" ? sdkErr.statusCode : 500;
    const mappedStatus =
      rawStatus === 401 ? 401 : rawStatus >= 400 && rawStatus < 500 ? rawStatus : 500;
    const desc =
      (typeof sdkErr.error?.description === "string" && sdkErr.error.description) ||
      (typeof sdkErr.error?.message === "string" && sdkErr.error.message) ||
      fallbackMessage;
    return { statusCode: mappedStatus, message: desc, raw: error };
  }

  return {
    statusCode: 500,
    message: error instanceof Error ? error.message : fallbackMessage,
    raw: error,
  };
}

/**
 * Creates an order directly on Razorpay's API via the official Razorpay SDK.
 * Amounts are in paise (1 INR = 100 paise, minimum 100 paise).
 */
export async function createRazorpayOrder(input: CreateRazorpayOrderInput) {
  const rzp = getRazorpayClient();

  if (!rzp) {
    console.error("[Razorpay Config Error] Gateway credentials are missing on the server.");
    return {
      success: false,
      configured: false,
      statusCode: 401,
      error:
        "Secure online payment is temporarily unavailable. Please select Cash on Delivery or try again shortly.",
    };
  }

  if (!Number.isInteger(input.amountInPaise) || input.amountInPaise < 100) {
    return {
      success: false,
      configured: true,
      statusCode: 400,
      error: "Amount must be an integer of at least 100 paise (INR 1.00).",
    };
  }

  try {
    const receipt = (input.receipt || `rcpt_${Date.now()}`).slice(0, 40);
    const data = await rzp.client.orders.create({
      amount: input.amountInPaise,
      currency: input.currency || "INR",
      receipt,
      ...(input.notes && Object.keys(input.notes).length > 0 ? { notes: input.notes } : {}),
    });

    return {
      success: true,
      configured: true,
      statusCode: 200,
      order: {
        id: data.id,
        amount: Number(data.amount),
        currency: data.currency,
        receipt: data.receipt ?? receipt,
        status: data.status,
      },
    };
  } catch (error) {
    const parsed = extractRazorpayError(error, "Failed to communicate with payment provider.");
    console.error("[Razorpay] Order creation failed:", parsed.statusCode, parsed.message);
    return {
      success: false,
      configured: true,
      statusCode: parsed.statusCode === 401 ? 401 : 500,
      error: "Secure online payment could not be initialized. Please try again.",
    };
  }
}

/**
 * Cryptographically verifies Razorpay payment signature server-side.
 * Formula: HMAC SHA256 (order_id + "|" + razorpay_payment_id, secret) == razorpay_signature
 * Uses timingSafeEqual to prevent timing attacks.
 */
export function verifyRazorpaySignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  const keySecret = readTrimmedEnv("RAZORPAY_KEY_SECRET");
  if (
    !keySecret ||
    !params.razorpayOrderId ||
    !params.razorpayPaymentId ||
    !params.razorpaySignature
  ) {
    return false;
  }

  const payload = `${params.razorpayOrderId}|${params.razorpayPaymentId}`;
  const generatedSignature = createHmac("sha256", keySecret).update(payload).digest("hex");

  try {
    const signatureBuffer = Buffer.from(params.razorpaySignature, "utf8");
    const generatedBuffer = Buffer.from(generatedSignature, "utf8");

    if (signatureBuffer.length !== generatedBuffer.length) {
      return false;
    }

    return timingSafeEqual(signatureBuffer, generatedBuffer);
  } catch {
    return false;
  }
}

/**
 * Verifies Razorpay Webhook signature using RAZORPAY_WEBHOOK_SECRET.
 */
export function verifyRazorpayWebhookSignature(rawBody: string, signature: string): boolean {
  const webhookSecret = readTrimmedEnv("RAZORPAY_WEBHOOK_SECRET");
  if (!webhookSecret || !signature) return false;

  try {
    const expectedSignature = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
    const signatureBuffer = Buffer.from(signature, "utf8");
    const expectedBuffer = Buffer.from(expectedSignature, "utf8");

    if (signatureBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return timingSafeEqual(signatureBuffer, expectedBuffer);
  } catch {
    return false;
  }
}

/**
 * Updates an order's pending payment ledger row or creates one if absent,
 * preventing duplicate payment rows across checkout verification and webhook delivery.
 */
async function upsertOrderPaymentLedger(params: {
  orderId: string;
  userId?: string | null | undefined;
  razorpayOrderId?: string | null | undefined;
  razorpayPaymentId?: string | null | undefined;
  razorpaySignature?: string | null | undefined;
  amount: number;
  status: "captured" | "failed";
  payload?: Json | undefined;
}) {
  const sql = getDb();
  if (sql) {
    try {
      const [byOrder] = await sql<Array<{ id: string }>>`
        SELECT id FROM public.payments
        WHERE order_id = ${params.orderId}::uuid
        ORDER BY created_at DESC
        LIMIT 1
      `;
      let existingId = byOrder?.id;
      if (!existingId && params.razorpayPaymentId) {
        const [byPay] = await sql<Array<{ id: string }>>`
          SELECT id FROM public.payments
          WHERE razorpay_payment_id = ${params.razorpayPaymentId}
          LIMIT 1
        `;
        existingId = byPay?.id;
      }

      if (existingId) {
        await sql`
          UPDATE public.payments
          SET status = ${params.status},
              razorpay_order_id = COALESCE(${params.razorpayOrderId ?? null}, razorpay_order_id),
              razorpay_payment_id = COALESCE(${params.razorpayPaymentId ?? null}, razorpay_payment_id),
              razorpay_signature = COALESCE(${params.razorpaySignature ?? null}, razorpay_signature),
              payload = COALESCE(${params.payload !== undefined ? sql.json(params.payload) : null}, payload),
              updated_at = now()
          WHERE id = ${existingId}::uuid
        `;
        return;
      }

      await sql`
        INSERT INTO public.payments (
          order_id, user_id, gateway, payment_method, razorpay_order_id,
          razorpay_payment_id, razorpay_signature, amount, amount_paise, currency, status, payload
        ) VALUES (
          ${params.orderId}::uuid,
          ${params.userId || null},
          'razorpay',
          'online',
          ${params.razorpayOrderId || null},
          ${params.razorpayPaymentId || null},
          ${params.razorpaySignature || null},
          ${params.amount},
          ${Math.round(params.amount * 100)},
          'INR',
          ${params.status},
          ${params.payload !== undefined ? sql.json(params.payload) : null}
        )
      `;
      return;
    } catch (dbErr) {
      console.warn("[Razorpay Ledger] Direct DB notice, falling back to REST:", dbErr);
    }
  }

  const { data: byOrder } = await supabaseAdmin
    .from("payments")
    .select("id")
    .eq("order_id", params.orderId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const existingId =
    byOrder?.id ??
    (params.razorpayPaymentId
      ? (
          await supabaseAdmin
            .from("payments")
            .select("id")
            .eq("razorpay_payment_id", params.razorpayPaymentId)
            .maybeSingle()
        ).data?.id
      : undefined);

  const updateFields = {
    status: params.status,
    ...(params.razorpayOrderId ? { razorpay_order_id: params.razorpayOrderId } : {}),
    ...(params.razorpayPaymentId ? { razorpay_payment_id: params.razorpayPaymentId } : {}),
    ...(params.razorpaySignature ? { razorpay_signature: params.razorpaySignature } : {}),
    ...(params.payload !== undefined ? { payload: params.payload } : {}),
    updated_at: new Date().toISOString(),
  };

  if (existingId) {
    await supabaseAdmin.from("payments").update(updateFields).eq("id", existingId);
    return;
  }

  await supabaseAdmin.from("payments").insert({
    order_id: params.orderId,
    user_id: params.userId || null,
    gateway: "razorpay",
    payment_method: "online",
    razorpay_order_id: params.razorpayOrderId || null,
    razorpay_payment_id: params.razorpayPaymentId || null,
    razorpay_signature: params.razorpaySignature || null,
    amount: params.amount,
    amount_paise: Math.round(params.amount * 100),
    currency: "INR",
    status: params.status,
    ...(params.payload !== undefined ? { payload: params.payload } : {}),
  });
}

/**
 * Verifies payment, checks order ID match, verifies amount/currency,
 * ensures captured status, prevents duplicate processing, and marks order as paid in Supabase.
 */
export async function confirmVerifiedPayment(input: VerifyPaymentInput) {
  const sql = getDb();
  let existingOrder: {
    id: string;
    order_number: string | null;
    status: string;
    payment_status: string | null;
    total: number;
    razorpay_order_id: string | null;
    user_id: string | null;
  } | null = null;

  if (sql) {
    const [row] = await sql<Array<NonNullable<typeof existingOrder>>>`
      SELECT id, order_number, status, payment_status, total, razorpay_order_id, user_id
      FROM public.orders
      WHERE id = ${input.orderId}::uuid
      LIMIT 1
    `.catch(() => []);
    existingOrder = row || null;
  }

  if (!existingOrder && !sql) {
    const { data: restOrder, error: orderFetchErr } = await supabaseAdmin
      .from("orders")
      .select("id, order_number, status, payment_status, total, razorpay_order_id, user_id")
      .eq("id", input.orderId)
      .single();
    if (!orderFetchErr && restOrder) {
      existingOrder = restOrder;
    }
  }

  if (!existingOrder) {
    return { success: false, error: "Associated order could not be found." };
  }

  // 2. Security Check: verify stored Razorpay order ID matches payment response
  if (
    existingOrder.razorpay_order_id &&
    existingOrder.razorpay_order_id !== input.razorpayOrderId
  ) {
    await logStructuredServerError({
      source: "payment",
      action: "order_id_mismatch",
      targetId: existingOrder.order_number || input.orderId,
      error: `Order ID mismatch: stored=${existingOrder.razorpay_order_id}, received=${input.razorpayOrderId}`,
    });
    return {
      success: false,
      error: "Security validation error: Stored order reference does not match payment response.",
    };
  }

  // 3. Cryptographic HMAC signature verification
  const validSignature = verifyRazorpaySignature({
    razorpayOrderId: input.razorpayOrderId,
    razorpayPaymentId: input.razorpayPaymentId,
    razorpaySignature: input.razorpaySignature,
  });

  if (!validSignature) {
    await logStructuredServerError({
      source: "payment",
      action: "invalid_signature",
      targetId: existingOrder.order_number || input.orderId,
      error: "Cryptographic HMAC SHA256 signature verification failed.",
      context: {
        razorpayOrderId: input.razorpayOrderId,
        razorpayPaymentId: input.razorpayPaymentId,
      },
    });
    // Record failed verification attempt in payments ledger
    if (sql) {
      await sql`
        INSERT INTO public.payments (
          order_id, user_id, gateway, payment_method, razorpay_order_id,
          razorpay_payment_id, razorpay_signature, amount, amount_paise, currency,
          status, error_code, error_description, payload
        ) VALUES (
          ${input.orderId}::uuid,
          ${input.userId || existingOrder.user_id || null},
          'razorpay',
          'online',
          ${input.razorpayOrderId},
          ${input.razorpayPaymentId},
          ${input.razorpaySignature},
          0, 0, 'INR', 'failed', 'INVALID_SIGNATURE',
          'Cryptographic HMAC SHA256 signature verification failed.',
          ${sql.json(input as unknown as Json)}
        )
      `.catch(() => {});
    } else {
      await supabaseAdmin.from("payments").insert({
        order_id: input.orderId,
        user_id: input.userId || existingOrder.user_id || null,
        gateway: "razorpay",
        payment_method: "online",
        razorpay_order_id: input.razorpayOrderId,
        razorpay_payment_id: input.razorpayPaymentId,
        razorpay_signature: input.razorpaySignature,
        amount: 0,
        amount_paise: 0,
        currency: "INR",
        status: "failed",
        error_code: "INVALID_SIGNATURE",
        error_description: "Cryptographic HMAC SHA256 signature verification failed.",
        payload: input as unknown as Json,
      });
    }

    return {
      success: false,
      error:
        "Payment verification failed: Invalid cryptographic signature. This attempt has been logged.",
    };
  }

  // 4. Idempotency Check: if already paid, return confirmed without re-processing
  if (existingOrder.payment_status === "paid") {
    return {
      success: true,
      alreadyProcessed: true,
      orderNumber: existingOrder.order_number || input.orderId,
    };
  }

  // 5. Verification against Razorpay API (amount, currency, captured status)
  const rzp = getRazorpayClient();

  if (!rzp) {
    return {
      success: false,
      error: "Payment gateway credentials are not configured on the server.",
    };
  }

  try {
    const paymentData = await rzp.client.payments.fetch(input.razorpayPaymentId);

    // Verify order reference on payment entity
    if (paymentData.order_id && paymentData.order_id !== input.razorpayOrderId) {
      return {
        success: false,
        error: "Payment verification failed: Payment entity order_id does not match order.",
      };
    }

    // Verify currency
    if (paymentData.currency && paymentData.currency !== "INR") {
      return {
        success: false,
        error: `Payment verification failed: Currency mismatch (${paymentData.currency}). Expected INR.`,
      };
    }

    // Verify amount in paise matches order total
    const expectedPaise = Math.round(existingOrder.total * 100);
    const actualPaise = Number(paymentData.amount);
    if (actualPaise !== expectedPaise) {
      console.error(
        `[Razorpay Amount Mismatch] expected=${expectedPaise} paise, received=${actualPaise} paise`,
      );
      return {
        success: false,
        error: `Payment verification failed: Amount mismatch. Expected ₹${existingOrder.total}, received ₹${actualPaise / 100}.`,
      };
    }

    // Verify status is strictly captured (never treat authorized as captured!)
    if (paymentData.status !== "captured") {
      return {
        success: false,
        error: `Payment verification failed: Payment status is '${paymentData.status}'. Payment must be fully captured to confirm order.`,
      };
    }
  } catch (err) {
    const parsed = extractRazorpayError(
      err,
      "Unable to verify payment status with payment gateway. Please contact support.",
    );
    console.error("[Razorpay Verification Error]", parsed.statusCode, parsed.message);
    return {
      success: false,
      error:
        parsed.statusCode >= 500
          ? "Unable to verify payment status with payment gateway. Please contact support."
          : "Payment verification failed with provider API.",
    };
  }

  // 6. Update existing pending ledger row or insert if missing (prevent duplicate payment records)
  await upsertOrderPaymentLedger({
    orderId: input.orderId,
    userId: input.userId || existingOrder.user_id || null,
    razorpayOrderId: input.razorpayOrderId,
    razorpayPaymentId: input.razorpayPaymentId,
    razorpaySignature: input.razorpaySignature,
    amount: existingOrder.total,
    status: "captured",
    payload: input as unknown as Json,
  });

  // 7. Update order state to paid & confirmed (never touch shipment_status!)
  if (sql) {
    await sql`
      UPDATE public.orders
      SET status = 'confirmed',
          payment_status = 'paid',
          razorpay_order_id = ${input.razorpayOrderId},
          razorpay_payment_id = ${input.razorpayPaymentId},
          updated_at = now()
      WHERE id = ${input.orderId}::uuid
    `;

    await sql`
      INSERT INTO public.order_status_history (order_id, status, comment, changed_by)
      VALUES (
        ${input.orderId}::uuid,
        'confirmed',
        ${`Payment of ₹${existingOrder.total} verified and captured via Razorpay (${input.razorpayPaymentId})`},
        ${input.userId || "razorpay_gateway"}
      )
    `.catch(() => {});

    try {
      const orderItems = await sql<
        Array<{
          product_id: string | null;
          variant_id: string | null;
          product_slug: string;
          name: string;
          size: string;
          color: string;
          qty: number;
        }>
      >`
        SELECT product_id, variant_id, product_slug, name, size, color, qty
        FROM public.order_items
        WHERE order_id = ${input.orderId}::uuid
      `;

      if (orderItems && orderItems.length > 0) {
        await commitOrderInventory(
          input.orderId,
          existingOrder.order_number || input.orderId,
          orderItems.map((oi) => ({
            productId: oi.product_id || "",
            variantId: oi.variant_id || undefined,
            slug: oi.product_slug,
            name: oi.name,
            size: oi.size,
            color: oi.color,
            qty: oi.qty,
          })),
          input.userId || existingOrder.user_id,
        );
      }
    } catch (invErr) {
      console.error("[Razorpay Confirmation] Inventory commit error:", invErr);
    }

    return {
      success: true,
      alreadyProcessed: false,
      orderNumber: existingOrder.order_number || input.orderId,
    };
  }

  const { error: ordUpdateErr } = await supabaseAdmin
    .from("orders")
    .update({
      status: "confirmed",
      payment_status: "paid",
      razorpay_order_id: input.razorpayOrderId,
      razorpay_payment_id: input.razorpayPaymentId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.orderId);

  if (ordUpdateErr) {
    throw new Error(`Failed to mark order as paid: ${ordUpdateErr.message}`);
  }

  // Mandatory write to order_status_history
  await supabaseAdmin.from("order_status_history").insert({
    order_id: input.orderId,
    status: "confirmed",
    comment: `Payment of ₹${existingOrder.total} verified and captured via Razorpay (${input.razorpayPaymentId})`,
    changed_by: input.userId || "razorpay_gateway",
  });

  // 8. Commit reserved inventory atomically
  try {
    const { data: orderItems } = await supabaseAdmin
      .from("order_items")
      .select("product_id, variant_id, product_slug, name, size, color, qty")
      .eq("order_id", input.orderId);

    if (orderItems && orderItems.length > 0) {
      await commitOrderInventory(
        input.orderId,
        existingOrder.order_number || input.orderId,
        orderItems.map((oi) => ({
          productId: oi.product_id || "",
          variantId: oi.variant_id || undefined,
          slug: oi.product_slug,
          name: oi.name,
          size: oi.size,
          color: oi.color,
          qty: oi.qty,
        })),
        input.userId || existingOrder.user_id,
      );
    }
  } catch (invErr) {
    console.error("[Razorpay Confirmation] Inventory commit error:", invErr);
  }

  return {
    success: true,
    alreadyProcessed: false,
    orderNumber: existingOrder.order_number || input.orderId,
  };
}

/**
 * Handles Razorpay webhook event with reliable idempotency.
 * Updates payment status without overwriting shipment status.
 */
export async function processRazorpayWebhook(
  eventPayload: {
    id?: string;
    event_id?: string;
    event: string;
    payload: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          currency?: string;
          status?: string;
        };
      };
      order?: { entity?: { id?: string; receipt?: string; status?: string; amount?: number } };
    };
  },
  headerEventId?: string | null,
) {
  const eventType = eventPayload.event;
  const paymentEntity = eventPayload.payload.payment?.entity;
  const orderEntity = eventPayload.payload.order?.entity;

  const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
  const razorpayPaymentId = paymentEntity?.id;

  if (!razorpayOrderId) {
    return { processed: false, reason: "Missing Razorpay order ID in webhook payload" };
  }

  // Reliable deterministic event ID for true idempotency
  const eventId =
    headerEventId ||
    eventPayload.id ||
    eventPayload.event_id ||
    `rzp_${eventType}_${razorpayPaymentId || razorpayOrderId}`;

  // Idempotency check: record event in payment_webhook_events
  const sql = getDb();
  if (sql) {
    try {
      await sql`
        INSERT INTO public.payment_webhook_events (event_id, event_type, gateway, payload, processed)
        VALUES (
          ${eventId},
          ${eventType},
          'razorpay',
          ${sql.json(eventPayload as unknown as Json)},
          false
        )
      `;
    } catch (err: unknown) {
      const pgErr = err as { code?: string; message?: string };
      if (pgErr?.code === "23505") {
        return { processed: true, duplicate: true };
      }
      console.error("[Razorpay Webhook] Direct DB persistence failed:", err);
      throw new Error(`Webhook event persistence error: ${pgErr?.message || "Database error"}`, {
        cause: err,
      });
    }

    if (eventType === "payment.captured" || eventType === "order.paid") {
      const [order] = await sql<
        Array<{
          id: string;
          order_number: string | null;
          payment_status: string | null;
          total: number;
          user_id: string | null;
          razorpay_order_id: string | null;
        }>
      >`
        SELECT id, order_number, payment_status, total, user_id, razorpay_order_id
        FROM public.orders
        WHERE razorpay_order_id = ${razorpayOrderId}
        LIMIT 1
      `;

      if (order && order.payment_status !== "paid") {
        if (typeof paymentEntity?.amount === "number") {
          const expectedPaise = Math.round(order.total * 100);
          if (paymentEntity.amount !== expectedPaise) {
            console.error(
              `[Webhook Amount Mismatch] Order total ${order.total} does not match payment ${paymentEntity.amount / 100}`,
            );
            await sql`
              UPDATE public.payment_webhook_events
              SET processed = false,
                  error = ${`Amount mismatch: expected ${expectedPaise}, received ${paymentEntity.amount}`}
              WHERE event_id = ${eventId}
            `.catch(() => {});
            return { processed: false, error: "Payment amount mismatch in webhook payload" };
          }
        }

        await upsertOrderPaymentLedger({
          orderId: order.id,
          userId: order.user_id,
          razorpayOrderId: order.razorpay_order_id || razorpayOrderId,
          razorpayPaymentId: razorpayPaymentId || null,
          amount: order.total,
          status: "captured",
          payload: eventPayload as unknown as Json,
        });

        await sql`
          UPDATE public.orders
          SET status = 'confirmed',
              payment_status = 'paid',
              razorpay_payment_id = ${razorpayPaymentId || null},
              updated_at = now()
          WHERE id = ${order.id}::uuid
        `;

        await sql`
          INSERT INTO public.order_status_history (order_id, status, comment, changed_by)
          VALUES (
            ${order.id}::uuid,
            'confirmed',
            ${`Payment confirmed and captured via Razorpay Webhook (${razorpayPaymentId || "verified"}). Inventory committed.`},
            'razorpay_webhook'
          )
        `.catch(() => {});

        try {
          const orderItems = await sql<
            Array<{
              product_id: string | null;
              variant_id: string | null;
              product_slug: string;
              name: string;
              size: string;
              color: string;
              qty: number;
            }>
          >`
            SELECT product_id, variant_id, product_slug, name, size, color, qty
            FROM public.order_items
            WHERE order_id = ${order.id}::uuid
          `;

          if (orderItems && orderItems.length > 0) {
            const commitRes = await commitOrderInventory(
              order.id,
              order.order_number || order.id,
              orderItems.map((oi) => ({
                productId: oi.product_id || "",
                variantId: oi.variant_id || undefined,
                slug: oi.product_slug,
                name: oi.name,
                size: oi.size,
                color: oi.color,
                qty: oi.qty,
              })),
            );
            if (!commitRes.success) {
              await logStructuredServerError({
                source: "payment",
                action: "webhook_commit_inventory",
                targetId: order.id,
                error: commitRes.error || "Inventory commit failed during payment webhook",
              });
            }
          }
        } catch (invErr) {
          console.error("[Webhook Payment Captured] Inventory commit error:", invErr);
        }

        // Dispatch Shiprocket order automatically & idempotently if client confirm timed out
        try {
          await dispatchShiprocketForPaidOrder(order.id);
        } catch (shipErr) {
          console.error("[Webhook Payment Captured] Auto Shiprocket dispatch note:", shipErr);
        }
      }
    } else if (eventType === "payment.failed") {
      const [order] = await sql<
        Array<{
          id: string;
          payment_status: string | null;
          total: number;
          user_id: string | null;
          razorpay_order_id: string | null;
        }>
      >`
        SELECT id, payment_status, total, user_id, razorpay_order_id
        FROM public.orders
        WHERE razorpay_order_id = ${razorpayOrderId}
        LIMIT 1
      `;

      if (order && order.payment_status === "pending") {
        await upsertOrderPaymentLedger({
          orderId: order.id,
          userId: order.user_id,
          razorpayOrderId: order.razorpay_order_id || razorpayOrderId,
          razorpayPaymentId: razorpayPaymentId || null,
          amount: order.total,
          status: "failed",
          payload: eventPayload as unknown as Json,
        });

        await sql`
          UPDATE public.orders
          SET status = 'cancelled', payment_status = 'failed', updated_at = now()
          WHERE id = ${order.id}::uuid
        `;

        await sql`
          INSERT INTO public.order_status_history (order_id, status, comment, changed_by)
          VALUES (
            ${order.id}::uuid,
            'cancelled',
            'Online payment failed via Razorpay Webhook. Stock reservations released.',
            'razorpay_webhook'
          )
        `.catch(() => {});

        await releaseOrderInventoryReservations(order.id);
        const [redemption] = await sql<Array<{ id: string; coupon_id: string }>>`
          SELECT id, coupon_id FROM public.coupon_redemptions WHERE order_id = ${order.id}::uuid LIMIT 1
        `.catch(() => []);
        if (redemption) {
          await sql`
            UPDATE public.coupons SET times_used = GREATEST(0, COALESCE(times_used, 0) - 1)
            WHERE id = ${redemption.coupon_id}::uuid
          `.catch(() => {});
          await sql`
            DELETE FROM public.coupon_redemptions WHERE id = ${redemption.id}::uuid
          `.catch(() => {});
        }
      }
    }

    await sql`
      UPDATE public.payment_webhook_events SET processed = true WHERE event_id = ${eventId}
    `.catch(() => {});

    return { processed: true };
  }

  const { error: eventErr } = await supabaseAdmin.from("payment_webhook_events").insert({
    event_id: eventId,
    event_type: eventType,
    gateway: "razorpay",
    payload: eventPayload as unknown as Json,
    processed: false,
  });

  if (eventErr) {
    if (eventErr.code === "23505") {
      return { processed: true, duplicate: true };
    }
    console.error("[Razorpay Webhook] Failed to persist webhook event:", eventErr);
    throw new Error(`Webhook event persistence error: ${eventErr.message}`);
  }

  if (eventType === "payment.captured" || eventType === "order.paid") {
    // Find matching order in Supabase
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, order_number, payment_status, total, user_id, razorpay_order_id")
      .eq("razorpay_order_id", razorpayOrderId)
      .maybeSingle();

    if (order && order.payment_status !== "paid") {
      // Amount verification if amount is present in webhook payload
      if (typeof paymentEntity?.amount === "number") {
        const expectedPaise = Math.round(order.total * 100);
        if (paymentEntity.amount !== expectedPaise) {
          console.error(
            `[Webhook Amount Mismatch] Order total ${order.total} does not match payment ${paymentEntity.amount / 100}`,
          );
          await supabaseAdmin
            .from("payment_webhook_events")
            .update({
              processed: false,
              error: `Amount mismatch: expected ${expectedPaise}, received ${paymentEntity.amount}`,
            })
            .eq("event_id", eventId);
          return { processed: false, error: "Payment amount mismatch in webhook payload" };
        }
      }

      await upsertOrderPaymentLedger({
        orderId: order.id,
        userId: order.user_id,
        razorpayOrderId: order.razorpay_order_id || razorpayOrderId,
        razorpayPaymentId: razorpayPaymentId || null,
        amount: order.total,
        status: "captured",
        payload: eventPayload as unknown as Json,
      });

      const { error: orderUpdErr } = await supabaseAdmin
        .from("orders")
        .update({
          status: "confirmed",
          payment_status: "paid",
          razorpay_payment_id: razorpayPaymentId || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      if (orderUpdErr) {
        await supabaseAdmin
          .from("payment_webhook_events")
          .update({ processed: false, error: orderUpdErr.message })
          .eq("event_id", eventId);
        throw new Error(`Order payment update failed: ${orderUpdErr.message}`);
      }

      // Mandatory write to order_status_history
      await supabaseAdmin.from("order_status_history").insert({
        order_id: order.id,
        status: "confirmed",
        comment: `Payment confirmed and captured via Razorpay Webhook (${razorpayPaymentId || "verified"}). Inventory committed.`,
        changed_by: "razorpay_webhook",
      });

      // Commit inventory atomically
      try {
        const { data: orderItems } = await supabaseAdmin
          .from("order_items")
          .select("product_id, variant_id, product_slug, name, size, color, qty")
          .eq("order_id", order.id);

        if (orderItems && orderItems.length > 0) {
          const commitRes = await commitOrderInventory(
            order.id,
            order.order_number || order.id,
            orderItems.map((oi) => ({
              productId: oi.product_id || "",
              variantId: oi.variant_id || undefined,
              slug: oi.product_slug,
              name: oi.name,
              size: oi.size,
              color: oi.color,
              qty: oi.qty,
            })),
          );
          if (!commitRes.success) {
            await logStructuredServerError({
              source: "payment",
              action: "webhook_commit_inventory",
              targetId: order.id,
              error: commitRes.error || "Inventory commit failed during payment webhook",
            });
          }
        }
      } catch (invErr) {
        console.error("[Webhook Payment Captured] Inventory commit error:", invErr);
      }

      // Dispatch Shiprocket order automatically & idempotently in REST fallback path too
      try {
        await dispatchShiprocketForPaidOrder(order.id);
      } catch (shipErr) {
        console.error("[Webhook Payment Captured] Auto Shiprocket dispatch note:", shipErr);
      }
    }
  } else if (eventType === "payment.failed") {
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, payment_status, total, user_id, razorpay_order_id")
      .eq("razorpay_order_id", razorpayOrderId)
      .maybeSingle();

    if (order && order.payment_status === "pending") {
      await upsertOrderPaymentLedger({
        orderId: order.id,
        userId: order.user_id,
        razorpayOrderId: order.razorpay_order_id || razorpayOrderId,
        razorpayPaymentId: razorpayPaymentId || null,
        amount: order.total,
        status: "failed",
        payload: eventPayload as unknown as Json,
      });

      await supabaseAdmin
        .from("orders")
        .update({
          status: "cancelled",
          payment_status: "failed",
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      // Mandatory write to order_status_history
      await supabaseAdmin.from("order_status_history").insert({
        order_id: order.id,
        status: "cancelled",
        comment: "Online payment failed via Razorpay Webhook. Stock reservations released.",
        changed_by: "razorpay_webhook",
      });

      // Release reserved stock and any coupon redemption claimed at checkout
      await releaseOrderInventoryReservations(order.id);
      const { data: redemption } = await supabaseAdmin
        .from("coupon_redemptions")
        .select("id, coupon_id")
        .eq("order_id", order.id)
        .maybeSingle();
      if (redemption) {
        const { data: cp } = await supabaseAdmin
          .from("coupons")
          .select("id, times_used")
          .eq("id", redemption.coupon_id)
          .maybeSingle();
        if (cp) {
          await supabaseAdmin
            .from("coupons")
            .update({ times_used: Math.max(0, (cp.times_used || 0) - 1) })
            .eq("id", cp.id);
        }
        await supabaseAdmin.from("coupon_redemptions").delete().eq("id", redemption.id);
      }
    }
  }

  // Mark event as processed
  await supabaseAdmin
    .from("payment_webhook_events")
    .update({ processed: true })
    .eq("event_id", eventId);

  return { processed: true };
}

/**
 * Initiates an official server-side refund for a captured Razorpay payment.
 */
export async function refundRazorpayPayment(input: {
  paymentId: string;
  amountInPaise?: number | undefined;
  notes?: Record<string, string> | undefined;
}): Promise<{
  success: boolean;
  refundId?: string | undefined;
  amount?: number | undefined;
  status?: string | undefined;
  error?: string | undefined;
  raw?: unknown | undefined;
}> {
  const rzp = getRazorpayClient();

  if (!rzp) {
    return {
      success: false,
      error: "Razorpay credentials are not configured on the server. Cannot process refund.",
    };
  }

  try {
    const payload: { amount?: number; notes?: Record<string, string | number> } = {};
    if (input.amountInPaise && input.amountInPaise > 0) {
      payload.amount = input.amountInPaise;
    }
    if (input.notes) {
      payload.notes = input.notes;
    }

    const data = await rzp.client.payments.refund(input.paymentId, payload);

    const refundId = data.id || undefined;
    const amountVal = typeof data.amount === "number" ? data.amount / 100 : undefined;
    const statusVal = data.status || undefined;

    return {
      success: true,
      refundId,
      amount: amountVal,
      status: statusVal,
      raw: data,
    };
  } catch (err) {
    const parsed = extractRazorpayError(err, "Razorpay refund request was rejected by gateway.");
    console.error("[Razorpay Refund Failed]", parsed.statusCode, parsed.message);
    return {
      success: false,
      error: parsed.message,
      raw: parsed.raw,
    };
  }
}

export interface ApiRouteResult {
  status: number;
  body: Record<string, unknown>;
}

export interface CreateOrderApiContext {
  authUser?: {
    id: string;
    email?: string | null | undefined;
    customerUuid?: string | null | undefined;
  };
  requireLinkedOrder?: boolean | undefined;
}

/**
 * REST handler logic for POST /api/create-order.
 * Validates minimum 100 paise amount, delegates order creation to Razorpay SDK,
 * and returns 400/401/403/500 error codes cleanly.
 */
export async function processCreateOrderApi(
  rawBody: unknown,
  context?: CreateOrderApiContext,
): Promise<ApiRouteResult> {
  const payload = (rawBody && typeof rawBody === "object" ? rawBody : {}) as Record<
    string,
    unknown
  >;
  const amount = Number(payload["amount"]);
  const currency =
    typeof payload["currency"] === "string" && payload["currency"].trim()
      ? payload["currency"].trim().toUpperCase()
      : "INR";
  const receipt =
    typeof payload["receipt"] === "string" && payload["receipt"].trim()
      ? payload["receipt"].trim().slice(0, 40)
      : `rcpt_${Date.now()}`;
  const notes =
    payload["notes"] && typeof payload["notes"] === "object" && !Array.isArray(payload["notes"])
      ? Object.fromEntries(
          Object.entries(payload["notes"] as Record<string, unknown>).map(([k, v]) => [
            k,
            String(v),
          ]),
        )
      : undefined;

  if (!Number.isInteger(amount) || amount < 100) {
    return {
      status: 400,
      body: {
        error: "Invalid amount. Minimum order amount is 100 paise (INR 1.00).",
      },
    };
  }

  if (currency !== "INR") {
    return {
      status: 400,
      body: {
        error: "Unsupported currency. Only INR payments are accepted.",
      },
    };
  }

  // If a persisted storefront order reference is attached, strictly bind payment amount to DB total
  const linkedOrderId =
    typeof payload["orderId"] === "string"
      ? payload["orderId"].trim()
      : typeof notes?.["order_id"] === "string"
        ? notes["order_id"].trim()
        : typeof notes?.["orderId"] === "string"
          ? notes["orderId"].trim()
          : "";

  if (context?.requireLinkedOrder && !linkedOrderId) {
    return {
      status: 400,
      body: { error: "A valid order reference (orderId) is required." },
    };
  }

  if (linkedOrderId) {
    const sql = getDb();
    let orderTotalRow: {
      total: number;
      payment_status: string | null;
      user_id?: string | null;
      customer_id?: string | null;
      customer_email?: string | null;
    } | null;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      linkedOrderId,
    );
    if (sql && isUuid) {
      const [row] = await sql<
        {
          total: number;
          payment_status: string | null;
          user_id: string | null;
          customer_id: string | null;
          customer_email: string | null;
        }[]
      >`
        SELECT total, payment_status, user_id, customer_id, customer_email FROM public.orders WHERE id = ${linkedOrderId}::uuid LIMIT 1
      `.catch(() => []);
      orderTotalRow = row || null;
    } else {
      const { data: row } = await supabaseAdmin
        .from("orders")
        .select("total, payment_status, user_id, customer_id, customer_email")
        .eq(isUuid ? "id" : "order_number", linkedOrderId)
        .maybeSingle();
      orderTotalRow =
        (row as {
          total: number;
          payment_status: string | null;
          user_id: string | null;
          customer_id: string | null;
          customer_email: string | null;
        } | null) || null;
    }

    if (!orderTotalRow) {
      return {
        status: 404,
        body: { error: "Referenced order could not be found." },
      };
    }

    if (context?.authUser) {
      const caller = context.authUser;
      const callerEmail = caller.email?.toLowerCase().trim() || "";
      const ownsOrder =
        (orderTotalRow.user_id && orderTotalRow.user_id === caller.id) ||
        (caller.customerUuid &&
          orderTotalRow.customer_id &&
          orderTotalRow.customer_id === caller.customerUuid) ||
        (!orderTotalRow.user_id &&
          !orderTotalRow.customer_id &&
          callerEmail &&
          orderTotalRow.customer_email?.toLowerCase().trim() === callerEmail);
      if (!ownsOrder) {
        return {
          status: 403,
          body: { error: "Forbidden: This order belongs to another account." },
        };
      }
    }

    if (orderTotalRow.payment_status === "paid") {
      return {
        status: 400,
        body: { error: "Referenced order is already paid." },
      };
    }
    const expectedPaise = Math.round(Number(orderTotalRow.total || 0) * 100);
    if (expectedPaise < 100 || expectedPaise !== amount) {
      return {
        status: 400,
        body: { error: "Order payment amount mismatch detected." },
      };
    }
  }

  const res = await createRazorpayOrder({
    amountInPaise: amount,
    currency,
    receipt,
    ...(notes ? { notes } : {}),
  });

  if (!res.success || !res.order) {
    return {
      status: res.statusCode === 401 ? 401 : res.statusCode === 400 ? 400 : 500,
      body: {
        error: res.error || "Failed to create Razorpay order.",
      },
    };
  }

  return {
    status: 200,
    body: {
      order_id: res.order.id,
      amount: res.order.amount,
      currency: res.order.currency,
      receipt: res.order.receipt,
    },
  };
}

/**
 * REST handler logic for POST /api/verify-payment.
 * Computes HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, KEY_SECRET)
 * and uses constant-time signature comparison.
 */
export function processVerifyPaymentApi(rawBody: unknown): ApiRouteResult {
  const payload = (rawBody && typeof rawBody === "object" ? rawBody : {}) as Record<
    string,
    unknown
  >;
  const razorpayOrderId =
    typeof payload["razorpay_order_id"] === "string"
      ? payload["razorpay_order_id"].trim()
      : typeof payload["razorpayOrderId"] === "string"
        ? payload["razorpayOrderId"].trim()
        : "";
  const razorpayPaymentId =
    typeof payload["razorpay_payment_id"] === "string"
      ? payload["razorpay_payment_id"].trim()
      : typeof payload["razorpayPaymentId"] === "string"
        ? payload["razorpayPaymentId"].trim()
        : "";
  const razorpaySignature =
    typeof payload["razorpay_signature"] === "string"
      ? payload["razorpay_signature"].trim()
      : typeof payload["razorpaySignature"] === "string"
        ? payload["razorpaySignature"].trim()
        : "";

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return {
      status: 400,
      body: {
        success: false,
        verified: false,
        error:
          "Missing required payment verification fields (razorpay_order_id, razorpay_payment_id, razorpay_signature).",
      },
    };
  }

  if (!readTrimmedEnv("RAZORPAY_KEY_SECRET")) {
    return {
      status: 500,
      body: {
        success: false,
        verified: false,
        error: "Razorpay key secret is not configured on the server.",
      },
    };
  }

  const verified = verifyRazorpaySignature({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  });

  if (!verified) {
    return {
      status: 400,
      body: {
        success: false,
        verified: false,
        error: "Payment signature verification failed.",
      },
    };
  }

  return {
    status: 200,
    body: {
      success: true,
      verified: true,
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: razorpayPaymentId,
    },
  };
}
