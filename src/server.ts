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
import { generateLlmsTxt, generateRobotsTxt, generateSitemapXml } from "./server/seo";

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
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    } catch (err) {
      console.error("[Razorpay Webhook] Error processing event:", err);
      return new Response(JSON.stringify({ error: "Internal webhook handler error" }), {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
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
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    } catch (err: unknown) {
      const msg = toCustomerErrorMessage(err, "auth", "Failed to send verification code.");
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status: 400,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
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
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    } catch (err: unknown) {
      const msg = toCustomerErrorMessage(
        err,
        "auth",
        "Invalid registration key. Please request a new verification code.",
      );
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status: 400,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    }
  }

  if (pathname === "/api/auth/resend-otp") {
    try {
      const body = await request.json().catch(() => ({}));
      const result = await processResendOtpApi(body);
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    } catch (err: unknown) {
      const msg = toCustomerErrorMessage(err, "auth", "Failed to resend verification code.");
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status: 400,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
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

  const jsonPrivateHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
  };

  const passedToken = extractRequestAuthToken(request);
  const authUser = await getAuthenticatedCustomerId(passedToken);
  if (!authUser) {
    return new Response(JSON.stringify({ error: "Please sign in to continue with payment." }), {
      status: 401,
      headers: jsonPrivateHeaders,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON request body." }), {
      status: 400,
      headers: jsonPrivateHeaders,
    });
  }

  const result =
    pathname === "/api/create-order"
      ? await processCreateOrderApi(body, { authUser, requireLinkedOrder: true })
      : processVerifyPaymentApi(body);

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: jsonPrivateHeaders,
  });
}

async function handleSeoRoute(request: Request, url: URL): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const rawConfigured = (process.env["SITE_URL"] || process.env["VITE_SITE_URL"] || "")
    .replace(/^["']|["']$/g, "")
    .trim()
    .replace(/\/+$/, "");
  const origin = rawConfigured
    ? rawConfigured.replace(/^http:\/\/(?!localhost|127\.0\.0\.1)/i, "https://")
    : "https://cavenhusrt.in";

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

  if (pathname === "/llms.txt") {
    const md = await generateLlmsTxt(origin);
    return new Response(request.method === "HEAD" ? null : md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
  }

  const indexNowKey = (process.env["INDEXNOW_KEY"] || "").replace(/^["']|["']$/g, "").trim();
  if (/^[A-Za-z0-9-]{8,128}$/.test(indexNowKey) && pathname === `/${indexNowKey}.txt`) {
    return new Response(request.method === "HEAD" ? null : indexNowKey, {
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
    clean === "/login" ||
    clean === "/track-order" ||
    clean === "/search"
  );
}

function applyDocumentCacheHeaders(request: Request, url: URL, response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("X-Content-Type-Options")) headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("X-Frame-Options")) headers.set("X-Frame-Options", "SAMEORIGIN");
  if (!headers.has("Referrer-Policy")) {
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }

  if (request.method !== "GET" && request.method !== "HEAD") return response;
  const contentType = headers.get("content-type") || "";
  if (!contentType.includes("text/html")) return response;

  const cleanPath = url.pathname.replace(/\/+$/, "") || "/";
  const isSearchPath = cleanPath === "/search";
  const isContactOrderQuery = cleanPath === "/contact" && url.searchParams.has("order");

  if (response.status === 404 || response.status >= 500) {
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("X-Robots-Tag", "noindex, nofollow");
  } else if (
    isPrivateNoStorePath(url.pathname) ||
    headers.has("set-cookie") ||
    isContactOrderQuery
  ) {
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("X-Robots-Tag", isSearchPath ? "noindex, follow" : "noindex, nofollow");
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
