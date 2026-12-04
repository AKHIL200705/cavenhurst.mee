import { createHmac, timingSafeEqual } from "node:crypto";
import {
  deleteCookie,
  getCookie,
  getRequest,
  getRequestProtocol,
  setCookie,
} from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";

export const SESSION_COOKIE_NAME = "cavenhusrt_session";
export const ADMIN_SESSION_COOKIE_NAME = "cavenhusrt_admin_session";
/** Non-sensitive boolean cookie letting the client pre-paint script know an HttpOnly session may exist. */
export const SESSION_HINT_COOKIE_NAME = "cavenhusrt_logged_in";

function isHttpsRequest(): boolean {
  try {
    return getRequestProtocol({ xForwardedProto: true }) === "https";
  } catch {
    return false;
  }
}

export function setSessionHintCookie(maxAgeSeconds = 30 * 24 * 3600): void {
  try {
    setCookie(SESSION_HINT_COOKIE_NAME, "1", {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      secure: isHttpsRequest(),
      maxAge: maxAgeSeconds,
    });
  } catch {
    // Non-HTTP execution (unit tests / CLI scripts) cleanly ignores cookie headers
  }
}

/**
 * Writes an HttpOnly, SameSite=Lax signed session cookie when inside an active HTTP request context.
 */
export function setSessionCookie(name: string, token: string, maxAgeSeconds = 7 * 24 * 3600): void {
  if (!token) return;
  try {
    setCookie(name, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: isHttpsRequest(),
      maxAge: maxAgeSeconds,
    });
    if (name === SESSION_COOKIE_NAME || name === ADMIN_SESSION_COOKIE_NAME) {
      setCookie(SESSION_HINT_COOKIE_NAME, "1", {
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        secure: isHttpsRequest(),
        maxAge: maxAgeSeconds,
      });
    }
  } catch {
    // Non-HTTP execution (unit tests / CLI scripts) cleanly ignores cookie headers
  }
}

/**
 * Clears HttpOnly session cookies across customer and admin scopes.
 */
export function clearSessionCookies(): void {
  const secure = isHttpsRequest();
  try {
    deleteCookie(ADMIN_SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure,
    });
    deleteCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure,
    });
    deleteCookie(SESSION_HINT_COOKIE_NAME, {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      secure,
    });
  } catch {
    // Safe fallback when executed outside HTTP request lifecycle
  }
}

/**
 * Reads an authenticated session JWT from HttpOnly cookies (preferring admin scope when requested).
 */
export function readSessionCookieToken(preferAdmin = false): string | undefined {
  const primary = preferAdmin ? ADMIN_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME;
  const secondary = preferAdmin ? SESSION_COOKIE_NAME : ADMIN_SESSION_COOKIE_NAME;

  try {
    const val = getCookie(primary) || getCookie(secondary);
    if (val && typeof val === "string" && val.split(".").length === 3) return val;
  } catch {
    // Safe fallback outside standard HTTP lifecycle
  }

  try {
    const req = getRequest();
    const cookieHeader = req?.headers?.get("cookie") || "";
    if (cookieHeader) {
      const match1 = cookieHeader.match(new RegExp(`(?:^|;\\s*)${primary}=([^;]+)`));
      if (match1 && match1[1]) {
        const decoded = decodeURIComponent(match1[1]).trim();
        if (decoded.split(".").length === 3) return decoded;
      }
      const match2 = cookieHeader.match(new RegExp(`(?:^|;\\s*)${secondary}=([^;]+)`));
      if (match2 && match2[1]) {
        const decoded = decodeURIComponent(match2[1]).trim();
        if (decoded.split(".").length === 3) return decoded;
      }
    }
  } catch {
    // Ignore request header extraction exceptions
  }

  return undefined;
}

export interface GoogleSessionPayload {
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
  isAdmin: boolean;
  exp: number;
  iat: number;
}

export interface GoogleUserMetadata {
  full_name: string | null;
  name: string | null;
  avatar_url: string | null;
  picture: string | null;
  email: string;
}

export interface GoogleAuthUser {
  id: string;
  email: string;
  phone: string | null;
  user_metadata: GoogleUserMetadata;
  app_metadata: {
    provider: "google";
  };
  isAdmin: boolean;
}

const DEFAULT_ADMIN_EMAILS = [
  "akhilsaiabbireddy2007@gmail.com",
  "akhilsaiabbireddy1011@gmail.com",
  "cavenhurst@gmail.com",
];

export function getGoogleClientId(): string {
  const raw = process.env["GOOGLE_CLIENT_ID"] || process.env["VITE_GOOGLE_CLIENT_ID"] || "";
  return raw.replace(/^["']|["']$/g, "").trim();
}

export function getGoogleClientSecret(): string {
  const raw = process.env["GOOGLE_CLIENT_SECRET"] || "";
  return raw.replace(/^["']|["']$/g, "").trim();
}

export function isWhitelistedAdminEmail(email?: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.toLowerCase().trim();

  if (
    process.env["ALLOW_BOOTSTRAP_ADMIN_EMAILS"] === "true" &&
    DEFAULT_ADMIN_EMAILS.includes(normalized)
  ) {
    return true;
  }

  const rawEnv = process.env["ADMIN_EMAILS"] || "";
  const envAdmins = rawEnv
    .split(",")
    .map((e) => e.toLowerCase().trim())
    .filter(Boolean);

  return envAdmins.includes(normalized);
}

/**
 * Authoritative fail-closed server-side administrator privilege check.
 * Checks public.admin_users FIRST so an explicitly deactivated admin (is_active = false)
 * cannot regain access via fallback role/whitelist checks.
 */
export async function resolveIsActiveAdmin(
  userId?: string | null,
  email?: string | null,
): Promise<boolean> {
  const cleanEmail = email?.toLowerCase().trim() || null;
  const cleanUid = userId?.trim() || null;
  if (!cleanUid && !cleanEmail) return false;

  const sql = getDb();
  if (sql) {
    try {
      const [adminRow] = await sql<{ is_active: boolean }[]>`
        SELECT is_active FROM public.admin_users
        WHERE (${cleanUid ? sql`auth_user_id = ${cleanUid}` : sql`false`})
           OR (${cleanEmail ? sql`lower(email) = ${cleanEmail}` : sql`false`})
        ORDER BY updated_at DESC NULLS LAST
        LIMIT 1
      `;
      if (adminRow) {
        return Boolean(adminRow.is_active);
      }

      if (cleanEmail && isWhitelistedAdminEmail(cleanEmail)) {
        return true;
      }

      const [roleRow] = await sql<{ role: string }[]>`
        SELECT role FROM public.user_roles
        WHERE ((${cleanUid ? sql`user_id = ${cleanUid}` : sql`false`})
            OR (${cleanEmail ? sql`lower(user_id) = ${cleanEmail}` : sql`false`}))
          AND role IN ('admin', 'superadmin')
        LIMIT 1
      `;
      if (roleRow) return true;

      if (cleanEmail) {
        const [wl] = await sql<{ email: string }[]>`
          SELECT email FROM public.admin_whitelist WHERE lower(email) = ${cleanEmail} LIMIT 1
        `;
        if (wl) return true;
      }

      return false;
    } catch {
      // Fall through to PostgREST client lookup
    }
  }

  try {
    if (cleanUid) {
      const { data: byUid } = await supabaseAdmin
        .from("admin_users")
        .select("is_active")
        .eq("auth_user_id", cleanUid)
        .maybeSingle();
      if (byUid) return Boolean(byUid.is_active);
    }

    if (cleanEmail) {
      const { data: byEmail } = await supabaseAdmin
        .from("admin_users")
        .select("is_active")
        .ilike("email", cleanEmail)
        .maybeSingle();
      if (byEmail) return Boolean(byEmail.is_active);

      if (isWhitelistedAdminEmail(cleanEmail)) return true;
    }

    if (cleanUid) {
      const { data: roleByUid } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", cleanUid)
        .in("role", ["admin", "superadmin"])
        .maybeSingle();
      if (roleByUid) return true;
    }

    if (cleanEmail) {
      const { data: roleByEmail } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .ilike("user_id", cleanEmail)
        .in("role", ["admin", "superadmin"])
        .maybeSingle();
      if (roleByEmail) return true;

      const { data: whitelist } = await supabaseAdmin
        .from("admin_whitelist")
        .select("email")
        .ilike("email", cleanEmail)
        .maybeSingle();
      if (whitelist) return true;
    }

    return false;
  } catch {
    return false;
  }
}

function getSessionSecret(): string {
  const explicit = (process.env["SESSION_SECRET"] || "").replace(/^["']|["']$/g, "").trim();
  if (explicit) return explicit;

  const serviceRole = (
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ||
    process.env["STORAGE_SUPABASE_SERVICE_ROLE_KEY"] ||
    process.env["SUPABASE_SECRET_KEY"] ||
    process.env["STORAGE_SUPABASE_SECRET_KEY"] ||
    ""
  )
    .replace(/^["']|["']$/g, "")
    .trim();
  if (serviceRole) {
    return createHmac("sha256", "cavenhusrt-session-signing-v1").update(serviceRole).digest("hex");
  }

  throw new Error(
    "[Auth Security Error] SESSION_SECRET (or SUPABASE_SERVICE_ROLE_KEY) is not configured in server environment.",
  );
}

async function createHmacSha256(data: string, secret: string): Promise<string> {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Creates a cryptographically signed HMAC-SHA256 session token.
 */
export async function signSessionToken(
  payload: Omit<GoogleSessionPayload, "exp" | "iat">,
  expiresInSec: number = 30 * 24 * 3600,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: GoogleSessionPayload = {
    sub: payload.sub,
    email: payload.email,
    name: payload.name,
    picture: payload.picture,
    isAdmin: payload.isAdmin,
    iat: now,
    exp: now + expiresInSec,
  };

  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const data = `${header}.${body}`;
  const sig = await createHmacSha256(data, getSessionSecret());

  return `${data}.${sig}`;
}

/**
 * Verifies and decodes a signed HMAC-SHA256 session token using timing-safe signature validation.
 */
export async function verifySessionToken(token: string): Promise<GoogleSessionPayload | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const header = parts[0];
    const body = parts[1];
    const sig = parts[2];
    if (!header || !body || !sig) return null;

    const parsedHeader = JSON.parse(Buffer.from(header, "base64url").toString("utf8")) as {
      alg?: string;
      typ?: string;
    };
    if (parsedHeader?.alg !== "HS256" || parsedHeader?.typ !== "JWT") {
      return null;
    }

    const data = `${header}.${body}`;
    const expected = await createHmacSha256(data, getSessionSecret());

    if (!timingSafeCompareStrings(sig, expected)) return null;

    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as GoogleSessionPayload;
    if (
      !parsed ||
      typeof parsed.sub !== "string" ||
      !parsed.sub ||
      typeof parsed.email !== "string" ||
      !parsed.email ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

/**
 * Verifies a Google ID token directly with Google's tokeninfo endpoint.
 */
export async function verifyGoogleIdToken(idToken: string): Promise<{
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
}> {
  const cleanToken = idToken.trim();
  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cleanToken)}`,
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Google token verification failed: ${res.status} ${errText}`);
  }

  const info = (await res.json()) as {
    iss?: string | undefined;
    sub?: string | undefined;
    aud?: string | undefined;
    email?: string | undefined;
    email_verified?: string | boolean | undefined;
    name?: string | undefined;
    picture?: string | undefined;
    exp?: string | undefined;
  };

  if (!info.sub || !info.email) {
    throw new Error("Invalid Google token payload: missing sub or email");
  }

  const configuredClientId = getGoogleClientId();
  if (configuredClientId && info.aud !== configuredClientId) {
    throw new Error("Google token client ID (aud) mismatch");
  }

  const isVerified = info.email_verified === "true" || info.email_verified === true;
  if (!isVerified) {
    throw new Error("Google account email is not verified");
  }

  if (info.exp && Number(info.exp) * 1000 < Date.now()) {
    throw new Error("Google token has expired");
  }

  return {
    sub: info.sub,
    email: info.email,
    name: info.name ?? null,
    picture: info.picture ?? null,
  };
}

/**
 * Verifies a Google Access Token directly with Google's userinfo endpoint and tokeninfo audience check.
 */
export async function verifyGoogleAccessToken(accessToken: string): Promise<{
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
}> {
  const cleanToken = accessToken.trim();
  const configuredClientId = getGoogleClientId();

  if (configuredClientId) {
    const tokenInfoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(cleanToken)}`,
    );
    if (!tokenInfoRes.ok) {
      throw new Error(`Google token validation failed: ${tokenInfoRes.status}`);
    }
    const tokenInfo = (await tokenInfoRes.json()) as {
      aud?: string | undefined;
      azp?: string | undefined;
      expires_in?: string | number | undefined;
    };
    const tokenAudience = tokenInfo.aud || tokenInfo.azp || "";
    if (
      tokenAudience &&
      tokenAudience !== configuredClientId &&
      tokenInfo.azp !== configuredClientId
    ) {
      throw new Error("Google access token client ID mismatch");
    }
    if (tokenInfo.expires_in !== undefined && Number(tokenInfo.expires_in) <= 0) {
      throw new Error("Google access token has expired");
    }
  }

  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: {
      Authorization: `Bearer ${cleanToken}`,
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Google userinfo request failed: ${res.status} ${errText}`);
  }

  const info = (await res.json()) as {
    sub?: string | undefined;
    email?: string | undefined;
    email_verified?: boolean | string | undefined;
    name?: string | undefined;
    picture?: string | undefined;
  };

  if (!info.sub || !info.email) {
    throw new Error("Invalid Google userinfo response: missing sub or email");
  }

  const isVerified = info.email_verified === true || info.email_verified === "true";
  if (!isVerified) {
    throw new Error("Google account email is not verified");
  }

  return {
    sub: info.sub,
    email: info.email,
    name: info.name ?? null,
    picture: info.picture ?? null,
  };
}

/**
 * Verifies whether a token is a valid signed session token or raw Google ID token.
 */
export async function verifyGoogleSessionOrToken(
  token?: string | null | undefined,
): Promise<GoogleSessionPayload | null> {
  if (!token) return null;

  // 1. Try internal signed session token
  const session = await verifySessionToken(token);
  if (session) return session;

  // Only inspect JWT issuer to avoid sending non-Google (e.g. Supabase) JWTs to Google's tokeninfo endpoint.
  // Authoritative cryptographic verification always happens inside verifyGoogleIdToken below.
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const rawClaims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      iss?: unknown;
    };
    if (
      rawClaims?.iss !== "https://accounts.google.com" &&
      rawClaims?.iss !== "accounts.google.com"
    ) {
      return null;
    }
  } catch {
    return null;
  }

  // 2. Try raw Google ID token
  try {
    const googleUser = await verifyGoogleIdToken(token);
    const isAdmin = await resolveIsActiveAdmin(googleUser.sub, googleUser.email);
    const now = Math.floor(Date.now() / 1000);
    return {
      sub: googleUser.sub,
      email: googleUser.email,
      name: googleUser.name,
      picture: googleUser.picture,
      isAdmin,
      exp: now + 3600,
      iat: now,
    };
  } catch {
    return null;
  }
}

export function formatAuthUser(payload: {
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
  isAdmin: boolean;
}): GoogleAuthUser {
  const displayName = payload.name || payload.email.split("@")[0] || "Customer";
  return {
    id: payload.sub,
    email: payload.email,
    phone: null,
    user_metadata: {
      full_name: displayName,
      name: displayName,
      avatar_url: payload.picture,
      picture: payload.picture,
      email: payload.email,
    },
    app_metadata: {
      provider: "google",
    },
    isAdmin: payload.isAdmin,
  };
}

async function lookupCustomerUuid(
  authUid: string,
  email?: string | null,
): Promise<string | undefined> {
  const cleanEmail = email?.toLowerCase().trim() || null;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(authUid);
  const sql = getDb();
  if (sql) {
    try {
      const [cust] = await sql<{ id: string }[]>`
        SELECT id FROM public.customers
        WHERE auth_provider_uid = ${authUid}
           OR (${isUuid ? sql`id = ${authUid}::uuid` : sql`false`})
           OR (${cleanEmail ? sql`email IS NOT NULL AND lower(email) = ${cleanEmail}` : sql`false`})
        LIMIT 1
      `;
      return cust?.id;
    } catch (dbErr) {
      console.warn("[lookupCustomerUuid] Direct DB query fallback note:", dbErr);
    }
  }

  const { data: cust } = await supabaseAdmin
    .from("customers")
    .select("id")
    .eq("auth_provider_uid", authUid)
    .maybeSingle();

  if (cust?.id) return cust.id;

  if (isUuid) {
    const { data: custById } = await supabaseAdmin
      .from("customers")
      .select("id")
      .eq("id", authUid)
      .maybeSingle();
    if (custById?.id) return custById.id;
  }

  if (cleanEmail) {
    const { data: custByEmail } = await supabaseAdmin
      .from("customers")
      .select("id")
      .ilike("email", cleanEmail)
      .maybeSingle();
    if (custByEmail?.id) return custByEmail.id;
  }

  return undefined;
}

/**
 * Derives authenticated customer identity strictly from verified server session or passed bearer token.
 */
export async function getAuthenticatedCustomerId(passedToken?: string | null): Promise<{
  id: string; // Auth provider UID or Supabase UUID
  customerUuid?: string | undefined;
  email?: string | undefined;
} | null> {
  try {
    let token = passedToken?.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      const request = getRequest();
      if (request?.headers) {
        const authHeader = request.headers.get("authorization");
        if (authHeader && authHeader.startsWith("Bearer ")) {
          token = authHeader.replace(/^Bearer\s+/i, "").trim();
        }
      }
    }
    if (!token) {
      token = readSessionCookieToken(false);
    }
    if (!token || token.split(".").length !== 3) return null;

    // 1. Google / HMAC signed session check
    const googleSession = await verifyGoogleSessionOrToken(token);
    if (googleSession) {
      const customerUuid = await lookupCustomerUuid(googleSession.sub, googleSession.email);
      return {
        id: googleSession.sub,
        customerUuid,
        email: googleSession.email,
      };
    }

    // 2. Direct Supabase GoTrue verification using publishable key (does not require service_role key)
    try {
      const supabaseUrl = (
        process.env["SUPABASE_URL"] ||
        process.env["VITE_SUPABASE_URL"] ||
        ""
      ).replace(/\/+$/, "");
      const apiKey = (
        process.env["SUPABASE_PUBLISHABLE_KEY"] ||
        process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
        process.env["SUPABASE_SERVICE_ROLE_KEY"] ||
        ""
      ).trim();

      if (supabaseUrl && apiKey) {
        const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
          headers: {
            apikey: apiKey,
            Authorization: `Bearer ${token}`,
          },
        });
        if (res.ok) {
          const user = (await res.json()) as { id: string; email?: string | null };
          if (user?.id) {
            const customerUuid = await lookupCustomerUuid(user.id, user.email || undefined);
            return {
              id: user.id,
              customerUuid,
              email: user.email || undefined,
            };
          }
        }
      }
    } catch {
      // Fall through to next checks
    }

    // 3. Supabase JWT verification (fast cached JWKS via getClaims, automatic getUser fallback for HS256)
    try {
      const { data: claimsData, error: claimsErr } = await supabaseAdmin.auth.getClaims(token);
      const claims = claimsData?.claims as { sub?: string; email?: string } | undefined;
      if (!claimsErr && claims?.sub) {
        const customerUuid = await lookupCustomerUuid(claims.sub, claims.email);
        return {
          id: claims.sub,
          customerUuid,
          email: claims.email,
        };
      }
    } catch {
      // Fall through to GoTrue getUser check
    }

    const {
      data: { user },
      error,
    } = await supabaseAdmin.auth.getUser(token);
    if (!error && user) {
      const customerUuid = await lookupCustomerUuid(user.id, user.email);
      return {
        id: user.id,
        customerUuid,
        email: user.email,
      };
    }

    return null;
  } catch {
    return null;
  }
}
