import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";
import { logStructuredServerError } from "./logger";

export type ShippingNotificationEventKey =
  | "order_confirmed"
  | "shipment_created"
  | "pickup_scheduled"
  | "picked_up"
  | "in_transit"
  | "reached_destination_hub"
  | "out_for_delivery"
  | "delivery_attempted"
  | "delivery_delayed"
  | "delivered"
  | "pickup_failed"
  | "rto_initiated"
  | "rto_in_transit"
  | "rto_delivered"
  | "cancelled";

export interface NotifyShippingMilestoneInput {
  orderId: string;
  eventKey: ShippingNotificationEventKey | string;
  title: string;
  message: string;
  orderNumber?: string | null | undefined;
  awbCode?: string | null | undefined;
  courierName?: string | null | undefined;
  location?: string | null | undefined;
  trackingUrl?: string | null | undefined;
  customerEmail?: string | null | undefined;
  customerName?: string | null | undefined;
  customerAuthUid?: string | null | undefined;
  customerId?: string | null | undefined;
}

export interface NotifyShippingMilestoneResult {
  created: boolean;
  deduplicated: boolean;
  emailSent: boolean;
  webhookSent: boolean;
}

interface OrderNotificationContext {
  id: string;
  order_number: string;
  customer_email: string | null;
  customer_name: string | null;
  customer_id: string | null;
  user_id: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeUuid(value?: string | null): string | null {
  const clean = (value || "").trim();
  return UUID_REGEX.test(clean) ? clean : null;
}

function readCleanEnv(key: string): string {
  return (process.env[key] || "").replace(/^["']|["']$/g, "").trim();
}

function isTestEmail(email?: string | null): boolean {
  const clean = (email || "").trim().toLowerCase();
  if (!clean) return true;
  if (clean.endsWith("@example.com") || clean.endsWith("@example.org")) return true;
  if (clean.startsWith("e2e.") || clean.startsWith("test+shiprocket")) return true;
  return false;
}

async function resolveOrderNotificationContext(
  orderId: string,
): Promise<OrderNotificationContext | null> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql<OrderNotificationContext[]>`
        SELECT
          o.id,
          o.order_number,
          o.customer_email,
          o.customer_name,
          o.customer_id,
          o.user_id
        FROM public.orders o
        WHERE o.id = ${orderId}
        LIMIT 1
      `;
      if (rows[0]) return rows[0];
    } catch {
      // Fall back to Supabase Admin REST API
    }
  }

  try {
    const { data } = await supabaseAdmin
      .from("orders")
      .select("id, order_number, customer_email, customer_name, customer_id, user_id")
      .eq("id", orderId)
      .maybeSingle();

    if (data) {
      return {
        id: data.id,
        order_number: data.order_number || "",
        customer_email: data.customer_email,
        customer_name: data.customer_name,
        customer_id: data.customer_id,
        user_id: data.user_id,
      };
    }
  } catch {
    // Non-fatal
  }

  return null;
}

async function resolveCustomerRecordId(
  authUid?: string | null,
  email?: string | null,
): Promise<string | null> {
  const sql = getDb();
  if (sql && (authUid || email)) {
    try {
      const rows = await sql<{ id: string }[]>`
        SELECT id
        FROM public.customers
        WHERE (${authUid ?? null}::text IS NOT NULL AND auth_provider_uid = ${authUid ?? null}::text)
           OR (${email ?? null}::text IS NOT NULL AND lower(email) = lower(${email ?? ""}))
        LIMIT 1
      `;
      if (rows[0]?.id) return rows[0].id;
    } catch {
      // Non-fatal
    }
  }
  return null;
}

/**
 * Inserts an idempotent in-app notification row keyed by (order_id, event_key)
 * and optionally triggers external Email / SMS / WhatsApp notifications once per milestone.
 */
export async function notifyOrderShippingMilestone(
  input: NotifyShippingMilestoneInput,
): Promise<NotifyShippingMilestoneResult> {
  const cleanEventKey = input.eventKey.trim().toLowerCase().slice(0, 80);
  const validOrderId = safeUuid(input.orderId);
  if (!validOrderId || !cleanEventKey) {
    return { created: false, deduplicated: false, emailSent: false, webhookSent: false };
  }

  try {
    const orderCtx = await resolveOrderNotificationContext(validOrderId);
    const orderNumber = input.orderNumber || orderCtx?.order_number || "";
    const customerEmail = input.customerEmail || orderCtx?.customer_email || null;
    const customerName = input.customerName || orderCtx?.customer_name || "Customer";
    const customerAuthUid = safeUuid(input.customerAuthUid || orderCtx?.user_id);
    const customerId = safeUuid(
      input.customerId ||
        orderCtx?.customer_id ||
        (await resolveCustomerRecordId(customerAuthUid || orderCtx?.user_id, customerEmail)),
    );

    const trackTarget = (orderNumber || input.awbCode || "").trim();
    const link = trackTarget
      ? `/account/orders?order=${encodeURIComponent(trackTarget)}`
      : "/account/orders";

    let inserted = false;
    let deduplicated = false;

    const sql = getDb();
    if (sql) {
      try {
        const rows = await sql<{ id: string }[]>`
          INSERT INTO public.notifications (
            customer_id,
            customer_auth_uid,
            order_id,
            event_key,
            title,
            message,
            type,
            link,
            is_read
          ) VALUES (
            ${customerId}::uuid,
            ${customerAuthUid}::uuid,
            ${validOrderId}::uuid,
            ${cleanEventKey},
            ${input.title.slice(0, 200)},
            ${input.message.slice(0, 1000)},
            ${"shipment"},
            ${link},
            false
          )
          ON CONFLICT (order_id, event_key)
          WHERE order_id IS NOT NULL AND event_key IS NOT NULL
          DO NOTHING
          RETURNING id
        `;
        inserted = rows.length > 0;
        deduplicated = !inserted;
      } catch (pgErr) {
        await logStructuredServerError({
          source: "shipping",
          action: "insert_tracking_notification_pg",
          targetType: "order",
          targetId: validOrderId,
          error: pgErr,
        });
      }
    } else {
      const { error } = await supabaseAdmin.from("notifications").insert({
        customer_id: customerId,
        customer_auth_uid: customerAuthUid,
        order_id: validOrderId,
        event_key: cleanEventKey,
        title: input.title.slice(0, 200),
        message: input.message.slice(0, 1000),
        type: "shipment",
        link,
        is_read: false,
      });

      if (!error) {
        inserted = true;
      } else if (
        error.code === "23505" ||
        error.message?.toLowerCase().includes("duplicate") ||
        error.message?.toLowerCase().includes("uq_notifications_order_event_key")
      ) {
        deduplicated = true;
      } else {
        await logStructuredServerError({
          source: "shipping",
          action: "insert_tracking_notification_rest",
          targetType: "order",
          targetId: input.orderId,
          error,
        });
      }
    }

    if (!inserted) {
      return { created: false, deduplicated, emailSent: false, webhookSent: false };
    }

    const isDryRun = readCleanEnv("E2E_DRY_RUN_EMAILJS") === "true";
    let emailSent = false;
    let webhookSent = false;

    const emailNotificationsEnabled =
      readCleanEnv("SHIPPING_EMAIL_NOTIFICATIONS_ENABLED") === "true";
    if (!isDryRun && emailNotificationsEnabled && customerEmail && !isTestEmail(customerEmail)) {
      const serviceId = readCleanEnv("EMAILJS_SERVICE_ID");
      const templateId =
        readCleanEnv("EMAILJS_ORDER_TEMPLATE_ID") || readCleanEnv("EMAILJS_TEMPLATE_ID");
      const publicKey = readCleanEnv("EMAILJS_PUBLIC_KEY");
      const privateKey = readCleanEnv("EMAILJS_PRIVATE_KEY");

      if (serviceId && templateId && publicKey) {
        try {
          const trackUrlFull = trackTarget
            ? `https://www.cavenhusrt.in/account/orders?order=${encodeURIComponent(trackTarget)}`
            : "https://www.cavenhusrt.in/account/orders";

          const emailRes = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: "https://cavenhusrt.com",
              "User-Agent": "CAVENHUSRT-Server/1.0",
            },
            body: JSON.stringify({
              service_id: serviceId,
              template_id: templateId,
              user_id: publicKey,
              ...(privateKey ? { accessToken: privateKey } : {}),
              template_params: {
                to_email: customerEmail,
                email: customerEmail,
                to_name: customerName,
                name: customerName,
                company_name: "CAVENHUSRT",
                brand: "CAVENHUSRT",
                order_number: orderNumber,
                awb_number: input.awbCode || "",
                courier_name: input.courierName || "",
                tracking_url: input.trackingUrl || trackUrlFull,
                location: input.location || "",
                subject: input.title,
                message: input.message,
              },
            }),
            signal: AbortSignal.timeout(10_000),
          });
          emailSent = emailRes.ok;
        } catch (emailErr) {
          await logStructuredServerError({
            source: "shipping",
            action: "send_tracking_email",
            targetType: "order",
            targetId: input.orderId,
            error: emailErr,
          });
        }
      }
    }

    const webhookHooksEnabled = readCleanEnv("SHIPPING_WEBHOOK_NOTIFICATIONS_ENABLED") === "true";
    if (!isDryRun && webhookHooksEnabled) {
      const hookUrls = [
        readCleanEnv("SMS_WEBHOOK_URL"),
        readCleanEnv("WHATSAPP_WEBHOOK_URL"),
      ].filter(Boolean);

      for (const hookUrl of hookUrls) {
        try {
          const hookRes = await fetch(hookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              event: cleanEventKey,
              orderId: input.orderId,
              orderNumber,
              awbCode: input.awbCode || null,
              courierName: input.courierName || null,
              title: input.title,
              message: input.message,
              location: input.location || null,
              trackingUrl: input.trackingUrl || null,
            }),
            signal: AbortSignal.timeout(8_000),
          });
          if (hookRes.ok) {
            webhookSent = true;
          }
        } catch {
          // Non-fatal external notification hook failure
        }
      }
    }

    return {
      created: true,
      deduplicated: false,
      emailSent,
      webhookSent,
    };
  } catch (error) {
    await logStructuredServerError({
      source: "shipping",
      action: "notify_order_shipping_milestone",
      targetType: "order",
      targetId: input.orderId,
      error,
    });
    return { created: false, deduplicated: false, emailSent: false, webhookSent: false };
  }
}

/**
 * Helper mapping a normalized milestone or exception key to a clean customer notification message.
 */
export function buildCustomerTrackingNotificationCopy(params: {
  eventKey: ShippingNotificationEventKey;
  orderNumber: string;
  courierName?: string | null | undefined;
  awbCode?: string | null | undefined;
  location?: string | null | undefined;
}): { title: string; message: string } {
  const courier = params.courierName || "our courier partner";
  const awbSuffix = params.awbCode ? ` (AWB: ${params.awbCode})` : "";
  const locSuffix = params.location ? ` at ${params.location}` : "";

  switch (params.eventKey) {
    case "order_confirmed":
      return {
        title: `Order ${params.orderNumber} Confirmed`,
        message: `Thank you for ordering from CAVENHUSRT. Your order ${params.orderNumber} is confirmed and being prepared.`,
      };
    case "shipment_created":
      return {
        title: `Shipment Ready — ${params.orderNumber}`,
        message: `Your order ${params.orderNumber} is packed and assigned to ${courier}${awbSuffix}.`,
      };
    case "pickup_scheduled":
      return {
        title: `Pickup Scheduled — ${params.orderNumber}`,
        message: `Courier pickup has been scheduled with ${courier}${awbSuffix}.`,
      };
    case "picked_up":
      return {
        title: `Order Shipped — ${params.orderNumber}`,
        message: `Your package has been picked up by ${courier}${awbSuffix}${locSuffix}.`,
      };
    case "in_transit":
      return {
        title: `In Transit — ${params.orderNumber}`,
        message: `Your CAVENHUSRT package is in transit${locSuffix}${awbSuffix}.`,
      };
    case "reached_destination_hub":
      return {
        title: `Reached Destination Hub — ${params.orderNumber}`,
        message: `Your package has reached the destination city hub${locSuffix}.`,
      };
    case "out_for_delivery":
      return {
        title: `Out for Delivery — ${params.orderNumber}`,
        message: `Your package is out for delivery today with ${courier}${locSuffix}.`,
      };
    case "delivery_attempted":
      return {
        title: `Delivery Attempted — ${params.orderNumber}`,
        message: `${courier} attempted delivery for ${params.orderNumber}${locSuffix}. Please ensure someone is available to receive it.`,
      };
    case "delivery_delayed":
      return {
        title: `Delivery Update — ${params.orderNumber}`,
        message: `There is a transit delay for order ${params.orderNumber}${locSuffix}. We are monitoring it closely with ${courier}.`,
      };
    case "delivered":
      return {
        title: `Delivered — ${params.orderNumber}`,
        message: `Your order ${params.orderNumber} has been delivered${locSuffix}. Thank you for choosing CAVENHUSRT.`,
      };
    case "pickup_failed":
      return {
        title: `Dispatch Update — ${params.orderNumber}`,
        message: `Courier pickup for ${params.orderNumber} needs rescheduling with ${courier}.`,
      };
    case "rto_initiated":
    case "rto_in_transit":
    case "rto_delivered":
      return {
        title: `Return to Origin Update — ${params.orderNumber}`,
        message: `Shipment for ${params.orderNumber} is being returned to our fulfillment centre${locSuffix}. Our team will assist you.`,
      };
    case "cancelled":
      return {
        title: `Shipment Cancelled — ${params.orderNumber}`,
        message: `Shipment for order ${params.orderNumber} has been cancelled.`,
      };
  }
}
