import "./lib/error-capture";

import defaultServerEntry, { createServerEntry } from "@tanstack/react-start/server-entry";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import {
  processCreateOrderApi,
  processRazorpayWebhook,
  processVerifyPaymentApi,
  verifyRazorpayWebhookSignature,
} from "./server/razorpay";
import {
  handleCronSyncTrackingHttpRequest,
  handleShiprocketWebhookHttpRequest,
} from "./server/shiprocket";
import {
  processSendOtpApi,
  processVerifyOtpApi,
  processResendOtpApi,
} from "./server/auth-api.server";
import {
  ADMIN_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  getAuthenticatedCustomerId,
  setSessionCookie,
  setSessionHintCookie,
} from "./server/auth-helpers";
import { toCustomerErrorMessage } from "./lib/safe-error";
import { generateRobotsTxt, generateSitemapXml } from "./server/seo";

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/**
 * Handles incoming webhooks for Razorpay and Shiprocket with strict cryptographic authentication.
 */
async function handleWebhookRoute(request: Request, url: URL): Promise<Response | null> {
  // 1. Razorpay Payment Webhook
  if (url.pathname === "/api/webhooks/razorpay" && request.method === "POST") {
    try {
      const rawBody = await request.text();
      const signature = request.headers.get("x-razorpay-signature");
      const eventIdHeader = request.headers.get("x-razorpay-event-id");

      // Webhook authenticity verification: reject unsigned or invalid requests
      if (!signature) {
        console.error("[Razorpay Webhook] Rejected: Missing x-razorpay-signature header");
        return new Response(JSON.stringify({ error: "Missing x-razorpay-signature header" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
        console.error("[Razorpay Webhook] Rejected: Invalid cryptographic HMAC signature");
        return new Response(JSON.stringify({ error: "Invalid webhook signature" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      const eventPayload = JSON.parse(rawBody);
      await processRazorpayWebhook(eventPayload, eventIdHeader);

      return new Response(JSON.stringify({ status: "success" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      console.error("[Razorpay Webhook] Error processing event:", err);
      return new Response(JSON.stringify({ error: "Internal webhook handler error" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  // 2. Shiprocket Tracking Webhook (primary endpoint + legacy /api/webhooks/shipping alias)
  const pathname = url.pathname.replace(/\/+$/, "");
  if (pathname === "/api/webhooks/shipping-updates" || pathname === "/api/webhooks/shipping") {
    return await handleShiprocketWebhookHttpRequest(request);
  }

  return null;
}

/**
 * Handles scheduled cron jobs such as `/api/cron/sync-tracking` authenticated via CRON_SECRET.
 */
async function handleCronRoute(request: Request, url: URL): Promise<Response | null> {
  const pathname = url.pathname.replace(/\/+$/, "");
  if (pathname === "/api/cron/sync-tracking") {
    return await handleCronSyncTrackingHttpRequest(request);
  }
  return null;
}

/**
 * Handles REST API authentication endpoints (/api/auth/send-otp, verify-otp, resend-otp, register)
 */
async function handleAuthApiRoute(request: Request, url: URL): Promise<Response | null> {
  const pathname = url.pathname.replace(/\/+$/, "");

  if (request.method !== "POST") return null;

  if (pathname === "/api/auth/send-otp" || pathname === "/api/auth/register") {
    try {
      const body = await request.json().catch(() => ({}));
      const result = await processSendOtpApi(body);
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err: unknown) {
      const msg = toCustomerErrorMessage(err, "auth", "Failed to send verification code.");
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  if (pathname === "/api/auth/verify-otp") {
    try {
      const body = await request.json().catch(() => ({}));
      const result = await processVerifyOtpApi(body);
      if (result.sessionToken) {
        setSessionCookie(SESSION_COOKIE_NAME, result.sessionToken);
        setSessionHintCookie();
      }
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err: unknown) {
      const msg = toCustomerErrorMessage(
        err,
        "auth",
        "Invalid registration key. Please request a new verification code.",
      );
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  if (pathname === "/api/auth/resend-otp") {
    try {
      const body = await request.json().catch(() => ({}));
      const result = await processResendOtpApi(body);
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err: unknown) {
      const msg = toCustomerErrorMessage(err, "auth", "Failed to resend verification code.");
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  return null;
}

/**
 * Handles REST API checkout payment endpoints (/api/create-order, /api/verify-payment).
 * Requires an authenticated customer session so external callers cannot abuse merchant keys.
 */
function extractRequestAuthToken(request: Request): string | undefined {
  const authHeader = request.headers.get("authorization");
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (bearer) return bearer;
  }
  const cookieHeader = request.headers.get("cookie") || "";
  if (!cookieHeader) return undefined;
  for (const cookieName of [SESSION_COOKIE_NAME, ADMIN_SESSION_COOKIE_NAME]) {
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`));
    if (match?.[1]) {
      const decoded = decodeURIComponent(match[1]).trim();
      if (decoded) return decoded;
    }
  }
  return undefined;
}

async function handleRazorpayApiRoute(request: Request, url: URL): Promise<Response | null> {
  if (request.method !== "POST") return null;
  const pathname = url.pathname.replace(/\/+$/, "");

  if (pathname !== "/api/create-order" && pathname !== "/api/verify-payment") {
    return null;
  }

  const passedToken = extractRequestAuthToken(request);
  const authUser = await getAuthenticatedCustomerId(passedToken);
  if (!authUser) {
    return new Response(JSON.stringify({ error: "Please sign in to continue with payment." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON request body." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const result =
    pathname === "/api/create-order"
      ? await processCreateOrderApi(body)
      : processVerifyPaymentApi(body);

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "Content-Type": "application/json" },
  });
}

async function handleSeoRoute(request: Request, url: URL): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const proto =
    request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "") || "https";
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host)
    .trim()
    .toLowerCase();
  const configuredSite = (process.env["SITE_URL"] || process.env["VITE_SITE_URL"] || "")
    .replace(/^["']|["']$/g, "")
    .trim()
    .replace(/\/+$/, "");
  const isCanonicalDomain = /^(www\.)?cavenhusrt\.in(:\d+)?$/i.test(host);
  const origin =
    configuredSite || (isCanonicalDomain ? `${proto}://${host}` : "https://www.cavenhusrt.in");

  if (pathname === "/sitemap.xml") {
    const xml = await generateSitemapXml(origin);
    return new Response(request.method === "HEAD" ? null : xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
  }

  if (pathname === "/robots.txt") {
    const txt = generateRobotsTxt(origin);
    return new Response(request.method === "HEAD" ? null : txt, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
  }

  return null;
}

const PUBLIC_CACHEABLE_EXACT = new Set([
  "/",
  "/shop",
  "/new-arrivals",
  "/sale",
  "/mens",
  "/about",
  "/faqs",
  "/shipping-returns",
  "/contact",
  "/privacy",
  "/terms",
]);

function isPublicCacheableHtmlPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (PUBLIC_CACHEABLE_EXACT.has(clean)) return true;
  return clean.startsWith("/collections/") || clean.startsWith("/product/");
}

function isPrivateNoStorePath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, "") || "/";
  return (
    clean.startsWith("/account") ||
    clean.startsWith("/checkout") ||
    clean.startsWith("/admin") ||
    clean === "/cart" ||
    clean === "/wishlist" ||
    clean === "/welcome" ||
    clean === "/complete-profile" ||
    clean === "/login"
  );
}

function applyDocumentCacheHeaders(request: Request, url: URL, response: Response): Response {
  if (request.method !== "GET" && request.method !== "HEAD") return response;
  if (response.status !== 200) return response;
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) return response;

  const headers = new Headers(response.headers);
  if (isPrivateNoStorePath(url.pathname) || headers.has("set-cookie")) {
    headers.set("Cache-Control", "private, no-store, max-age=0");
  } else if (isPublicCacheableHtmlPath(url.pathname)) {
    // Cache strictly non-personalized public storefront HTML on CDN while forcing browser revalidation.
    headers.set("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default createServerEntry({
  async fetch(request, opts) {
    try {
      const url = new URL(request.url);

      // Dynamic sitemap.xml & robots.txt for search engines
      const seoResponse = await handleSeoRoute(request, url);
      if (seoResponse) {
        return seoResponse;
      }

      // Webhook route interceptor (handles raw body extraction before framework parser)
      const webhookResponse = await handleWebhookRoute(request, url);
      if (webhookResponse) {
        return webhookResponse;
      }

      // Scheduled Cron route interceptor (/api/cron/sync-tracking)
      const cronResponse = await handleCronRoute(request, url);
      if (cronResponse) {
        return cronResponse;
      }

      // REST Auth API route interceptor (/api/auth/send-otp, verify-otp, resend-otp, register)
      const authApiResponse = await handleAuthApiRoute(request, url);
      if (authApiResponse) {
        return authApiResponse;
      }

      // REST Razorpay API route interceptor (/api/create-order, /api/verify-payment)
      const razorpayApiResponse = await handleRazorpayApiRoute(request, url);
      if (razorpayApiResponse) {
        return razorpayApiResponse;
      }

      const response = await defaultServerEntry.fetch(request, opts);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return applyDocumentCacheHeaders(request, url, normalized);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
});
