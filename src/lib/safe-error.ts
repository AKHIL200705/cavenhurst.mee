/**
 * Centralized customer-facing error & log sanitization utilities.
 * Ensures raw database, SQL, gateway, shipping-provider, or env-var strings
 * are never surfaced to shoppers while preserving clear validation messages.
 */

export type SafeErrorCategory =
  "network" | "payment" | "order" | "auth" | "profile" | "shipping" | "generic";

const DEFAULT_MESSAGES: Record<SafeErrorCategory, string> = {
  network: "We couldn't connect right now. Please check your internet connection and try again.",
  payment: "Your payment could not be completed. Please try again.",
  order: "We couldn't load your order details. Please refresh and try again.",
  auth: "We couldn't verify your account. Please sign in again.",
  profile: "Unable to save your account details right now. Please try again.",
  shipping: "Delivery availability could not be verified right now. Please try again.",
  generic: "Something went wrong on our end. Please try again in a moment.",
};

const TECHNICAL_LEAK_RE =
  /\b(supabase\w*|razorpay\w*|shiprocket\w*|postgres\w*|postgrest\w*|pg_\w*|drizzle|sql|webhook\w*|rls|env|emailjs\w*|upstash\w*|redis|gotrue|pkce|jwks|hmackey|bearer|rzp_\w*|service_role|anon_key|cron_secret|session_secret|database_url\w*|database error|database connection|database unavailable|econnrefused|enotfound|etimedout|err_network|fetch failed|unexpected token|syntaxerror|typeerror|referenceerror|duplicate key value violates|violates row-level security|relation ".*" does not exist|column ".*" does not exist)\b/i;

/**
 * Replaces technical infrastructure or provider phrases with calm customer-facing wording.
 */
export function sanitizeCustomerFacingCopy(raw: string): string {
  return raw
    .replace(/\bRazorpay\s+Verified\b/gi, "Verified")
    .replace(/\bPrepaid\s*\(Razorpay\)/gi, "Secure Online Payment")
    .replace(/\bvia\s+Razorpay\b/gi, "via Secure Payment")
    .replace(/\bRazorpay\b/gi, "Secure Payment")
    .replace(/\bShiprocket\s+couriers?\b/gi, "our courier partner")
    .replace(/\bAssigned\s+via\s+Shiprocket\b/gi, "Assigned to Courier Partner")
    .replace(/\bShiprocket\s+Order\s+ID\b/gi, "Dispatch Reference")
    .replace(/\bShiprocket\s+Shipment\s+ID\b/gi, "Shipment Reference")
    .replace(/\bShiprocket\s+AWB\b/gi, "AWB")
    .replace(/\bvia\s+Shiprocket\b/gi, "with our courier partner")
    .replace(/\bShiprocket\b/gi, "our courier partner")
    .replace(/\bSupabase\s+Auth\b/gi, "Secure Sign In")
    .replace(/\bSupabase\b/gi, "Account Services")
    .replace(/\bfrom\s+the\s+database\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Converts unknown runtime/server exceptions into safe, refined customer-facing copy.
 */
export function toCustomerErrorMessage(
  err: unknown,
  categoryOrFallback: SafeErrorCategory | string = "generic",
  explicitFallback?: string,
): string {
  const isCategory = categoryOrFallback in DEFAULT_MESSAGES;
  const category = (isCategory ? categoryOrFallback : "generic") as SafeErrorCategory;
  const fallback =
    explicitFallback ?? (isCategory ? DEFAULT_MESSAGES[category] : categoryOrFallback);

  const rawMessage =
    typeof err === "string"
      ? err.trim()
      : err instanceof Error
        ? err.message.trim()
        : typeof err === "object" && err !== null && "message" in err
          ? String((err as { message?: unknown }).message || "").trim()
          : "";

  if (!rawMessage) return fallback;

  if (
    /network|failed to fetch|fetch failed|econnrefused|enotfound|etimedout|timeout/i.test(
      rawMessage,
    )
  ) {
    return DEFAULT_MESSAGES.network;
  }

  if (TECHNICAL_LEAK_RE.test(rawMessage) || /at\s+\S+\s*\(.*:\d+:\d+\)/.test(rawMessage)) {
    return fallback;
  }

  // Strip excessive multi-line internals or brackets like [Server Error]
  const cleaned =
    sanitizeCustomerFacingCopy(rawMessage.replace(/^\[[^\]]+\]\s*/g, ""))
      .split("\n")[0]
      ?.trim() || "";
  if (!cleaned || cleaned.length > 220) return fallback;
  return cleaned;
}

/**
 * Maps internal order history `changed_by` identifiers (admin emails, UUIDs, etc.)
 * into safe customer-facing labels so staff emails are never disclosed to shoppers.
 */
export function sanitizeCustomerHistoryActor(changedBy?: string | null): string | null {
  const val = (changedBy || "").trim();
  if (!val) return null;
  if (val.includes("@") || /admin|ops|staff/i.test(val)) {
    return "CAVENHUSRT Studio";
  }
  if (/shiprocket|webhook|courier|tracking/i.test(val)) {
    return "Courier Updates";
  }
  if (/customer/i.test(val)) {
    return "Customer";
  }
  if (/system|cron|razorpay|payment/i.test(val)) {
    return "Order System";
  }
  return null;
}

/**
 * Strips internal gateway/provider IDs or emails from customer-visible history comments.
 */
export function sanitizeCustomerHistoryComment(comment?: string | null): string | null {
  const val = (comment || "").trim();
  if (!val) return null;
  if (/pay_[A-Za-z0-9]+|order_[A-Za-z0-9]+/i.test(val) && /razorpay|webhook/i.test(val)) {
    return "Payment verified and order confirmed.";
  }
  return sanitizeCustomerFacingCopy(val.replace(/via\s+operations\s+portal/gi, "by customer care"));
}
