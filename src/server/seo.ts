import { COLLECTIONS, PRODUCTS, validateApprovedProductCategory } from "@/lib/products";
import { absoluteUrl, DEFAULT_SITE_DESCRIPTION, getSiteUrl, SITE_NAME } from "@/lib/seo";
import { getDb } from "@/server/db";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

interface SitemapEntry {
  loc: string;
  lastmod?: string | undefined;
  changefreq: "daily" | "weekly" | "monthly";
  priority: string;
}

interface SeoProductEntry {
  slug: string;
  name: string;
  price?: number | string | null | undefined;
  fabric?: string | null | undefined;
  fit?: string | null | undefined;
  updated_at?: string | null | undefined;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

let _cachedSitemap: { xml: string; origin: string; timestamp: number } | null = null;
let _cachedLlmsTxt: { text: string; origin: string; timestamp: number } | null = null;

async function fetchPublishedProductsForSeo(): Promise<SeoProductEntry[]> {
  const fetchWithTimeout = async (): Promise<SeoProductEntry[] | null> => {
    const sql = getDb();
    if (sql) {
      try {
        const rows = await sql<
          {
            slug: string;
            name: string;
            category_slug: string | null;
            description: string | null;
            price?: number | string | null;
            fabric?: string | null;
            fit?: string | null;
            updated_at?: string | null;
          }[]
        >`
          SELECT slug, name, category_slug, description, price, fabric, fit, updated_at
          FROM public.products
          WHERE is_published = true
          ORDER BY rank ASC
        `;
        if (rows && rows.length > 0) {
          return rows.filter(
            (r) => validateApprovedProductCategory(r.category_slug, r.name, r.description).valid,
          );
        }
      } catch {
        // Fallback to Supabase REST / static catalog
      }
    }

    try {
      const { data, error } = await supabaseAdmin
        .from("products")
        .select("slug, name, category_slug, description, price, fabric, fit, updated_at")
        .eq("is_published", true)
        .order("rank", { ascending: true });
      if (!error && data && data.length > 0) {
        return data.filter(
          (r) => validateApprovedProductCategory(r.category_slug, r.name, r.description).valid,
        );
      }
    } catch {
      // Fallback to static catalog
    }

    return null;
  };

  const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500));

  try {
    const result = await Promise.race([fetchWithTimeout(), timeoutPromise]);
    if (result && result.length > 0) return result;
  } catch {
    // Ignore timeout race failures
  }

  return PRODUCTS.map((p) => ({
    slug: p.slug,
    name: p.name,
    price: p.price,
    fabric: p.fabric,
    fit: p.fit,
    updated_at: null,
  }));
}

export async function generateSitemapXml(originOverride?: string): Promise<string> {
  const siteUrl = getSiteUrl(originOverride);
  const now = Date.now();
  if (
    _cachedSitemap &&
    _cachedSitemap.origin === siteUrl &&
    now - _cachedSitemap.timestamp < 60_000
  ) {
    return _cachedSitemap.xml;
  }

  const today = new Date().toISOString().slice(0, 10);
  const products = await fetchPublishedProductsForSeo();

  const entries: SitemapEntry[] = [
    { loc: absoluteUrl("/", siteUrl), lastmod: today, changefreq: "daily", priority: "1.0" },
    { loc: absoluteUrl("/shop", siteUrl), lastmod: today, changefreq: "daily", priority: "0.9" },
    {
      loc: absoluteUrl("/new-arrivals", siteUrl),
      lastmod: today,
      changefreq: "daily",
      priority: "0.9",
    },
    {
      loc: absoluteUrl("/sale", siteUrl),
      lastmod: today,
      changefreq: "daily",
      priority: "0.85",
    },
    {
      loc: absoluteUrl("/mens", siteUrl),
      lastmod: today,
      changefreq: "daily",
      priority: "0.85",
    },
    ...Object.keys(COLLECTIONS).map((slug) => ({
      loc: absoluteUrl(`/collections/${slug}`, siteUrl),
      lastmod: today,
      changefreq: "daily" as const,
      priority: "0.85",
    })),
    ...products.map((p) => ({
      loc: absoluteUrl(`/product/${encodeURIComponent(p.slug)}`, siteUrl),
      lastmod: p.updated_at ? new Date(p.updated_at).toISOString().slice(0, 10) : today,
      changefreq: "weekly" as const,
      priority: "0.8",
    })),
    { loc: absoluteUrl("/about", siteUrl), changefreq: "monthly", priority: "0.6" },
    { loc: absoluteUrl("/faqs", siteUrl), changefreq: "monthly", priority: "0.6" },
    { loc: absoluteUrl("/shipping-returns", siteUrl), changefreq: "monthly", priority: "0.6" },
    { loc: absoluteUrl("/contact", siteUrl), changefreq: "monthly", priority: "0.6" },
    { loc: absoluteUrl("/privacy", siteUrl), changefreq: "monthly", priority: "0.3" },
    { loc: absoluteUrl("/terms", siteUrl), changefreq: "monthly", priority: "0.3" },
  ];

  const deduped = [...new Map(entries.map((entry) => [entry.loc, entry])).values()];
  const body = deduped
    .map(
      (entry) =>
        `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>${entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ""}\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`,
    )
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  _cachedSitemap = { xml, origin: siteUrl, timestamp: now };
  return xml;
}

const DISALLOWED_CRAWL_PATHS = [
  "/admin",
  "/admin/",
  "/api/",
  "/account",
  "/cart",
  "/checkout",
  "/complete-profile",
  "/login",
  "/search",
  "/track-order",
  "/welcome",
  "/wishlist",
];

const SEARCH_AND_AI_USER_AGENTS = [
  "*",
  "Googlebot",
  "Googlebot-Image",
  "Google-Extended",
  "Bingbot",
  "OAI-SearchBot",
  "GPTBot",
  "ChatGPT-User",
  "PerplexityBot",
  "ClaudeBot",
  "Applebot",
];

/**
 * Generates robots.txt allowing search and AI discovery crawlers across public pages while shielding private flows.
 */
export function generateRobotsTxt(originOverride?: string): string {
  const siteUrl = getSiteUrl(originOverride);
  const rules = SEARCH_AND_AI_USER_AGENTS.map((agent) =>
    [
      `User-agent: ${agent}`,
      "Allow: /",
      ...DISALLOWED_CRAWL_PATHS.map((p) => `Disallow: ${p}`),
    ].join("\n"),
  ).join("\n\n");

  return `${rules}\n\nSitemap: ${siteUrl}/sitemap.xml\n`;
}

/**
 * Generates /llms.txt structured markdown metadata for AI search assistants and crawlers.
 */
export async function generateLlmsTxt(originOverride?: string): Promise<string> {
  const siteUrl = getSiteUrl(originOverride);
  const now = Date.now();
  if (
    _cachedLlmsTxt &&
    _cachedLlmsTxt.origin === siteUrl &&
    now - _cachedLlmsTxt.timestamp < 60_000
  ) {
    return _cachedLlmsTxt.text;
  }

  const products = await fetchPublishedProductsForSeo();
  const collectionLines = Object.entries(COLLECTIONS).map(
    ([slug, info]) =>
      `- [${info.title}](${absoluteUrl(`/collections/${slug}`, siteUrl)}): ${info.tagline}`,
  );
  const productLines = products.map((p) => {
    const priceLabel = Number(p.price) > 0 ? ` — ₹${Number(p.price)} INR` : "";
    const metaLabel = [p.fit, p.fabric].filter(Boolean).join(", ");
    return `- [${p.name}](${absoluteUrl(`/product/${encodeURIComponent(p.slug)}`, siteUrl)})${priceLabel}${metaLabel ? ` (${metaLabel})` : ""}`;
  });

  const text = [
    `# ${SITE_NAME}`,
    "",
    `> ${DEFAULT_SITE_DESCRIPTION}`,
    "",
    `- **Official Brand Name:** ${SITE_NAME} (alternate search spelling: CAVENHURST)`,
    `- **Founder:** Abbireddi Akhil Sai`,
    `- **Official Website:** ${siteUrl}`,
    "- **Category:** Indian Men's T-Shirts Brand (Men's Wear Only — 200, 210 & 240 GSM Combed Cotton)",
    "- **Market & Currency:** India only (INR ₹)",
    "- **Shipping & Returns:** Free shipping across India on orders ₹1,699+ (₹99 below ₹1,699), 3–7 business days; Prepaid (UPI/Card) and COD available; 7-day returns & exchanges.",
    "- **Customer Support:** support@cavenhusrt.in",
    "",
    "## Storefront Pages",
    "",
    `- [Home](${absoluteUrl("/", siteUrl)})`,
    `- [Shop All Men's T-Shirts](${absoluteUrl("/shop", siteUrl)})`,
    `- [New Arrivals](${absoluteUrl("/new-arrivals", siteUrl)})`,
    `- [Sale](${absoluteUrl("/sale", siteUrl)})`,
    `- [Men's T-Shirts](${absoluteUrl("/mens", siteUrl)})`,
    `- [About ${SITE_NAME}](${absoluteUrl("/about", siteUrl)})`,
    `- [Shipping & Returns](${absoluteUrl("/shipping-returns", siteUrl)})`,
    `- [FAQs](${absoluteUrl("/faqs", siteUrl)})`,
    `- [Contact Us](${absoluteUrl("/contact", siteUrl)})`,
    "",
    "## Collections",
    "",
    ...collectionLines,
    "",
    "## Current Men's T-Shirt Catalog",
    "",
    ...productLines,
    "",
  ].join("\n");

  _cachedLlmsTxt = { text, origin: siteUrl, timestamp: now };
  return text;
}
