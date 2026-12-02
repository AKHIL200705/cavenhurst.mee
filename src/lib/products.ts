import teeNavy from "@/assets/tee-navy.webp";
import teeNavySm from "@/assets/tee-navy-sm.webp";
import teeCream from "@/assets/tee-cream.webp";
import teeCreamSm from "@/assets/tee-cream-sm.webp";
import teeGraphic from "@/assets/tee-graphic.webp";
import teeGraphicSm from "@/assets/tee-graphic-sm.webp";
import hoodieNavy from "@/assets/hoodie-navy.webp";
import { resolveEstimatedGarmentWeightGrams, resolveProductGsm } from "./weights";
import hoodieNavySm from "@/assets/hoodie-navy-sm.webp";
import jacketNavy from "@/assets/jacket-navy.webp";
import jacketNavySm from "@/assets/jacket-navy-sm.webp";
import { validateCatalogProductPricing } from "@/lib/pricing";
import hero from "@/assets/hero-urban-motion.webp";
import heroSm from "@/assets/hero-urban-motion-sm.webp";
import fabricNavy from "@/assets/fabric-navy.webp";
import fabricNavySm from "@/assets/fabric-navy-sm.webp";
import teeSilver from "@/assets/tee-silver.webp";
import teeSilverSm from "@/assets/tee-silver-sm.webp";
import teeWhite from "@/assets/tee-white.webp";
import teeWhiteSm from "@/assets/tee-white-sm.webp";
import teeBlack from "@/assets/tee-black.webp";
import teeBlackSm from "@/assets/tee-black-sm.webp";
import teeSky from "@/assets/tee-sky.webp";
import teeSkySm from "@/assets/tee-sky-sm.webp";
import hoodieBlack from "@/assets/hoodie-black.webp";
import hoodieBlackSm from "@/assets/hoodie-black-sm.webp";
import hoodieSilver from "@/assets/hoodie-silver.webp";
import hoodieSilverSm from "@/assets/hoodie-silver-sm.webp";
import graphicNavy from "@/assets/tee-graphic-navy.webp";
import graphicNavySm from "@/assets/tee-graphic-navy-sm.webp";
import fanBlack from "@/assets/tee-fan-black.webp";
import fanBlackSm from "@/assets/tee-fan-black-sm.webp";
import fanWhite from "@/assets/tee-fan-white.webp";
import fanWhiteSm from "@/assets/tee-fan-white-sm.webp";

const PRODUCT_ASSET_BY_FILENAME: Record<string, string> = {
  "fabric-navy.jpg": fabricNavy,
  "fabric-navy.webp": fabricNavy,
  "hero-urban-motion.jpg": hero,
  "hero-urban-motion.webp": hero,
  "hoodie-black.jpg": hoodieBlack,
  "hoodie-black.webp": hoodieBlack,
  "hoodie-navy.jpg": hoodieNavy,
  "hoodie-navy.webp": hoodieNavy,
  "hoodie-silver.jpg": hoodieSilver,
  "hoodie-silver.webp": hoodieSilver,
  "jacket-navy.jpg": jacketNavy,
  "jacket-navy.webp": jacketNavy,
  "tee-black.jpg": teeBlack,
  "tee-black.webp": teeBlack,
  "tee-cream.jpg": teeCream,
  "tee-cream.webp": teeCream,
  "tee-fan-black.jpg": fanBlack,
  "tee-fan-black.webp": fanBlack,
  "tee-fan-white.jpg": fanWhite,
  "tee-fan-white.webp": fanWhite,
  "tee-graphic-navy.jpg": graphicNavy,
  "tee-graphic-navy.webp": graphicNavy,
  "tee-graphic.jpg": teeGraphic,
  "tee-graphic.webp": teeGraphic,
  "tee-navy.jpg": teeNavy,
  "tee-navy.webp": teeNavy,
  "tee-silver.jpg": teeSilver,
  "tee-silver.webp": teeSilver,
  "tee-sky.jpg": teeSky,
  "tee-sky.webp": teeSky,
  "tee-white.jpg": teeWhite,
  "tee-white.webp": teeWhite,
};

const SRCSET_BY_ASSET_URL: Record<string, string> = {
  [fabricNavy]: `${fabricNavySm} 800w, ${fabricNavy} 1600w`,
  [hero]: `${heroSm} 800w, ${hero} 1600w`,
  [hoodieBlack]: `${hoodieBlackSm} 480w, ${hoodieBlack} 800w`,
  [hoodieNavy]: `${hoodieNavySm} 480w, ${hoodieNavy} 800w`,
  [hoodieSilver]: `${hoodieSilverSm} 480w, ${hoodieSilver} 800w`,
  [jacketNavy]: `${jacketNavySm} 480w, ${jacketNavy} 800w`,
  [teeBlack]: `${teeBlackSm} 480w, ${teeBlack} 800w`,
  [teeCream]: `${teeCreamSm} 480w, ${teeCream} 800w`,
  [fanBlack]: `${fanBlackSm} 480w, ${fanBlack} 800w`,
  [fanWhite]: `${fanWhiteSm} 480w, ${fanWhite} 800w`,
  [graphicNavy]: `${graphicNavySm} 480w, ${graphicNavy} 800w`,
  [teeGraphic]: `${teeGraphicSm} 480w, ${teeGraphic} 800w`,
  [teeNavy]: `${teeNavySm} 480w, ${teeNavy} 800w`,
  [teeSilver]: `${teeSilverSm} 480w, ${teeSilver} 800w`,
  [teeSky]: `${teeSkySm} 480w, ${teeSky} 800w`,
  [teeWhite]: `${teeWhiteSm} 480w, ${teeWhite} 800w`,
};

/**
 * Resolves raw `/src/assets/...` paths persisted in Supabase into Vite-bundled asset URLs
 * so images load cleanly in both dev mode and production builds.
 */
export function resolveProductAsset(src?: string | null): string {
  if (!src) return "";
  const trimmed = src.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }
  if (trimmed.includes("/assets/") && !trimmed.includes("/src/assets/")) {
    return trimmed;
  }
  const cleanPath = trimmed.split("?")[0] || trimmed;
  const filename = cleanPath.split("/").pop() || cleanPath;
  return PRODUCT_ASSET_BY_FILENAME[filename] || trimmed;
}

export function resolveProductSrcSet(src?: string | null): string | undefined {
  const resolved = resolveProductAsset(src);
  if (!resolved) return undefined;
  return SRCSET_BY_ASSET_URL[resolved];
}

export type Color = { name: string; hex: string };
export const SIZES = ["S", "M", "L", "XL"] as const;
export type StandardSize = (typeof SIZES)[number];
export type Size = StandardSize | (string & {});

export type GarmentMeasurement = {
  chest?: string;
  length?: string;
  shoulder?: string;
  sleeve?: string;
};

const DISCONTINUED_SIZES = new Set(["XS", "XXL", "XXS", "XXXL"]);

const DEFAULT_GARMENT_MEASUREMENTS: Record<StandardSize, GarmentMeasurement> = {
  S: { chest: "40in", length: "28in", shoulder: "19in" },
  M: { chest: "42in", length: "29in", shoulder: "20in" },
  L: { chest: "44in", length: "30in", shoulder: "21in" },
  XL: { chest: "46in", length: "31in", shoulder: "22in" },
};

export function isAllowedSize(size: string): size is StandardSize {
  return (SIZES as readonly string[]).includes(size);
}

export function isNumericGarmentSize(size: string): boolean {
  return /^(2[6-9]|3[0-9]|4[0-9]|5[0-6])$/.test(size.trim());
}

export function isSupportedCatalogSize(size: string): boolean {
  const clean = size.trim();
  if (!clean || DISCONTINUED_SIZES.has(clean.toUpperCase())) return false;
  return isAllowedSize(clean) || isNumericGarmentSize(clean);
}

export function getProductSizes(
  product?: Pick<Product, "sizes" | "stock" | "colorStock"> | null,
): string[] {
  if (!product) return [...SIZES];
  if (Array.isArray(product.sizes) && product.sizes.length > 0) {
    const filtered = product.sizes.filter((s) => isSupportedCatalogSize(s));
    if (filtered.length > 0) return filtered;
  }

  const keys = new Set<string>();
  if (product.stock) {
    for (const k of Object.keys(product.stock)) {
      if (isSupportedCatalogSize(k)) keys.add(k);
    }
  }
  if (product.colorStock) {
    for (const map of Object.values(product.colorStock)) {
      for (const k of Object.keys(map || {})) {
        if (isSupportedCatalogSize(k)) keys.add(k);
      }
    }
  }

  if (keys.size > 0) {
    const onlyStandard = [...keys].every((k) => isAllowedSize(k)) && SIZES.some((s) => keys.has(s));
    if (onlyStandard) {
      return [...SIZES];
    }
    return [...keys].sort((a, b) => {
      const ai = (SIZES as readonly string[]).indexOf(a);
      const bi = (SIZES as readonly string[]).indexOf(b);
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      const an = Number(a);
      const bn = Number(b);
      if (!Number.isNaN(an) && !Number.isNaN(bn)) return an - bn;
      return a.localeCompare(b);
    });
  }

  return [...SIZES];
}

export function isAllowedSizeForProduct(
  size: string,
  product?: Pick<Product, "sizes" | "stock" | "colorStock"> | null,
): boolean {
  const clean = size.trim();
  if (!clean || DISCONTINUED_SIZES.has(clean.toUpperCase())) return false;
  if (product) {
    return getProductSizes(product).includes(clean);
  }
  return isSupportedCatalogSize(clean);
}

export function getProductSizeStock(
  product: Pick<Product, "stock" | "colorStock">,
  size: string,
  color?: string,
): number {
  if (color && product.colorStock?.[color]) {
    const byColor = product.colorStock[color]!;
    if (size in byColor) {
      return Math.max(0, Number(byColor[size]) || 0);
    }
  }
  return Math.max(0, Number(product.stock?.[size]) || 0);
}

export function getProductMeasurement(
  product: Pick<Product, "measurements" | "sizes" | "stock" | "colorStock">,
  size: string,
): GarmentMeasurement | null {
  if (product.measurements?.[size]) {
    return product.measurements[size]!;
  }
  if (isAllowedSize(size)) {
    return DEFAULT_GARMENT_MEASUREMENTS[size];
  }
  return null;
}

export function formatMeasurementSummary(measurement: GarmentMeasurement | null): string | null {
  if (!measurement) return null;
  const parts: string[] = [];
  if (measurement.chest) parts.push(`Chest ${measurement.chest}`);
  if (measurement.length) parts.push(`Length ${measurement.length}`);
  if (measurement.shoulder) parts.push(`Shoulder ${measurement.shoulder}`);
  if (measurement.sleeve) parts.push(`Sleeve ${measurement.sleeve}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function validateAllowedOrderSizes(items: ReadonlyArray<{ size: string }>): void {
  for (const item of items) {
    if (!isAllowedSizeForProduct(item.size)) {
      throw new Error(`Size "${item.size}" is no longer available. Please choose S, M, L, or XL.`);
    }
  }
}

export type Product = {
  slug: string;
  name: string;
  category: "t-shirts" | "hoodies";
  tags: ("oversized" | "essentials" | "graphic" | "fan-edition")[];
  /** photo per colour name */
  colorImages?: Record<string, string> | undefined;
  price: number;
  mrp: number;
  colors: Color[];
  /** Configured ordered sizes for this product (e.g. ["S","M","L","XL"] or ["38","40","42","44"]) */
  sizes?: string[] | undefined;
  stock: Record<string, number | undefined>;
  /** Optional variant stock broken down per colour -> size */
  colorStock?: Record<string, Record<string, number>> | undefined;
  /** Real garment measurements per size when available */
  measurements?: Record<string, GarmentMeasurement> | undefined;
  /** Optional genuine standard-sizing equivalent map (shown only when configured) */
  standardSizingMap?: Record<string, string> | undefined;
  images: string[];
  description: string;
  fabric: string;
  /** Fabric GSM density (e.g. 200 or 240) */
  gsm?: number | undefined;
  /** Optional per-variant or per-size weight overrides in grams (`Color|Size` or `Size` -> grams) */
  variantWeights?: Record<string, number> | undefined;
  fit: string;
  isNew: boolean;
  sold: number;
  rank: number;
};

const C = {
  navy: { name: "Midnight Navy", hex: "#0A1F3C" },
  silver: { name: "Silver Grey", hex: "#C7D1DF" },
  white: { name: "Pure White", hex: "#F5F5F2" },
  cream: { name: "Cream", hex: "#EFE9DD" },
  black: { name: "Jet Black", hex: "#0B0B0D" },
  sky: { name: "Sky Blue", hex: "#A9C8E8" },
};

const full = { S: 20, M: 25, L: 22, XL: 12 };

export const PRODUCTS: Product[] = [
  {
    slug: "signature-oversized-tee",
    name: "Signature Oversized Tee",
    category: "t-shirts",
    tags: ["oversized", "essentials"],
    price: 879,
    mrp: 1099,
    colors: [C.navy, C.silver, C.white],
    stock: full,
    images: [teeNavy, hero],
    description:
      "Our signature heavyweight tee with a dropped shoulder and a boxy, relaxed silhouette.",
    fabric: "100% combed cotton, 240 GSM",
    gsm: 240,
    fit: "Oversized",
    isNew: true,
    sold: 940,
    rank: 1,
  },
  {
    slug: "relaxed-essential-tee",
    name: "Relaxed Essential Tee",
    category: "t-shirts",
    tags: ["essentials"],
    price: 749,
    mrp: 999,
    colors: [C.cream, C.silver, C.navy],
    stock: full,
    images: [teeCream],
    description: "A soft, relaxed everyday tee designed to be worn on repeat.",
    fabric: "100% combed cotton, 200 GSM",
    gsm: 200,
    fit: "Relaxed",
    isNew: true,
    sold: 1210,
    rank: 2,
  },
  {
    slug: "mythic-graphic-tee",
    name: "Mythic Graphic Tee",
    category: "t-shirts",
    tags: ["graphic", "oversized"],
    price: 839,
    mrp: 1199,
    colors: [C.black, C.silver, C.navy],
    stock: full,
    images: [teeGraphic],
    description: "Classical sculpture artwork screen-printed on a heavyweight oversized base.",
    fabric: "100% cotton, 240 GSM, puff-print",
    gsm: 240,
    fit: "Oversized",
    isNew: true,
    sold: 780,
    rank: 3,
  },
  {
    slug: "classic-hoodie",
    name: "Classic Hoodie",
    category: "hoodies",
    tags: ["essentials"],
    price: 2299,
    mrp: 2299,
    colors: [C.navy, C.silver, C.black],
    stock: full,
    images: [hoodieNavy, hero],
    description: "Brushed-back fleece hoodie with a double-layer hood and kangaroo pocket.",
    fabric: "80% cotton / 20% polyester, 360 GSM fleece",
    gsm: 360,
    fit: "Regular",
    isNew: true,
    sold: 650,
    rank: 4,
  },
  {
    slug: "urban-motion-hoodie",
    name: "Urban Motion Hoodie",
    category: "hoodies",
    tags: ["oversized"],
    price: 2499,
    mrp: 2999,
    colors: [C.navy, C.black],
    stock: { S: 5, M: 9, L: 7, XL: 3 },
    images: [hero, hoodieNavy],
    description:
      "The campaign hoodie. Heavyweight, oversized and finished with a silver wing emblem.",
    fabric: "100% cotton French terry, 400 GSM",
    gsm: 400,
    fit: "Oversized",
    isNew: false,
    sold: 820,
    rank: 5,
  },
  {
    slug: "fan-edition-18-tee",
    name: "Fan Edition No.18 Tee",
    category: "t-shirts",
    tags: ["fan-edition", "oversized", "graphic"],
    price: 1199,
    mrp: 1499,
    colors: [C.black, C.white],
    colorImages: { "Jet Black": fanBlack, "Pure White": fanWhite },
    stock: full,
    images: [fanBlack],
    description: "Stadium-night fan edition with a bold No.18 crest. Heavyweight oversized fit.",
    fabric: "100% cotton, 240 GSM",
    gsm: 240,
    fit: "Oversized",
    isNew: true,
    sold: 870,
    rank: 6,
  },
  {
    slug: "logo-classic-tee",
    name: "Logo Classic Tee",
    category: "t-shirts",
    tags: ["essentials", "graphic"],
    price: 959,
    mrp: 1199,
    colors: [C.white, C.navy],
    stock: full,
    images: [teeCream],
    description: "Clean classic tee with the CAVENHUSRT wordmark.",
    fabric: "100% combed cotton, 220 GSM",
    gsm: 220,
    fit: "Regular",
    isNew: false,
    sold: 560,
    rank: 7,
  },
  {
    slug: "racer-panel-tee",
    name: "Racer Panel Tee",
    category: "t-shirts",
    tags: ["oversized"],
    price: 1104,
    mrp: 1299,
    colors: [C.navy, C.silver, C.white],
    stock: full,
    images: [teeNavy],
    description: "Sport-inspired panelled tee with contrast piping along the sleeves.",
    fabric: "Cotton-poly blend, 230 GSM",
    gsm: 230,
    fit: "Oversized",
    isNew: false,
    sold: 430,
    rank: 8,
  },
  {
    slug: "flow-print-tee",
    name: "Flow Print Tee",
    category: "t-shirts",
    tags: ["graphic"],
    price: 1039,
    mrp: 1299,
    colors: [C.black, C.navy],
    stock: full,
    images: [teeGraphic],
    description: "Abstract flowing-fabric print on a premium heavyweight tee.",
    fabric: "100% cotton, 240 GSM",
    gsm: 240,
    fit: "Oversized",
    isNew: false,
    sold: 390,
    rank: 9,
  },
  {
    slug: "midnight-zip-hoodie",
    name: "Midnight Zip Hoodie",
    category: "hoodies",
    tags: ["essentials"],
    price: 2599,
    mrp: 2999,
    colors: [C.navy, C.silver],
    stock: {},
    images: [hoodieNavy],
    description: "Full-zip fleece hoodie for layering through the city.",
    fabric: "80% cotton / 20% polyester fleece",
    gsm: 360,
    fit: "Regular",
    isNew: false,
    sold: 280,
    rank: 10,
  },
  {
    slug: "fan-edition-crest-tee",
    name: "Fan Edition Crest Tee",
    category: "t-shirts",
    tags: ["fan-edition", "graphic"],
    price: 1099,
    mrp: 1399,
    colors: [C.white, C.black],
    colorImages: { "Jet Black": fanBlack, "Pure White": fanWhite },
    stock: full,
    images: [fanWhite],
    description: "Matchday crest tee for the stands and the streets.",
    fabric: "100% cotton, 220 GSM",
    gsm: 220,
    fit: "Relaxed",
    isNew: false,
    sold: 410,
    rank: 11,
  },
  {
    slug: "sky-essential-tee",
    name: "Sky Essential Tee",
    category: "t-shirts",
    tags: ["essentials"],
    price: 749,
    mrp: 999,
    colors: [C.sky, C.white],
    stock: full,
    images: [teeCream],
    description: "Your everyday essential in a soft sky tone.",
    fabric: "100% combed cotton, 200 GSM",
    gsm: 200,
    fit: "Relaxed",
    isNew: true,
    sold: 340,
    rank: 12,
  },
];

export const COLLECTIONS = {
  "t-shirts": {
    title: "T-Shirts",
    tagline: "Premium tees for everyday movement.",
    filter: (p: Product) => p.category === "t-shirts",
  },
  hoodies: {
    title: "Hoodies",
    tagline: "Heavyweight comfort, built for the city.",
    filter: (p: Product) => p.category === "hoodies",
  },
  oversized: {
    title: "Oversized",
    tagline: "Boxy silhouettes. Effortless drape.",
    filter: (p: Product) => p.tags.includes("oversized"),
  },
  graphic: {
    title: "Graphics",
    tagline: "Art you can wear.",
    filter: (p: Product) => p.tags.includes("graphic"),
  },
  "fan-edition": {
    title: "Fan Edition",
    tagline: "Wear your game.",
    filter: (p: Product) => p.tags.includes("fan-edition"),
  },
} as const;
export type CollectionSlug = keyof typeof COLLECTIONS;

let liveProductsMap: Map<string, Product> | null = null;

export function setLiveProducts(list: Product[]) {
  liveProductsMap = new Map(list.map((p) => [p.slug, p]));
}

export const getProduct = (slug: string) => {
  if (liveProductsMap && liveProductsMap.has(slug)) {
    return liveProductsMap.get(slug);
  }
  return PRODUCTS.find((p) => p.slug === slug);
};

export const getAllProducts = (): Product[] => {
  if (liveProductsMap && liveProductsMap.size > 0) {
    return Array.from(liveProductsMap.values());
  }
  return PRODUCTS;
};

export const inStock = (p: Pick<Product, "stock" | "colorStock">) => {
  if (p.colorStock && Object.keys(p.colorStock).length > 0) {
    return Object.values(p.colorStock).some((sizesMap) =>
      Object.values(sizesMap || {}).some((n) => (Number(n) || 0) > 0),
    );
  }
  return Object.values(p.stock).some((n) => (Number(n) || 0) > 0);
};

export function getProductPriceIntegrity(p: { price: number; mrp?: number | null | undefined }) {
  return validateCatalogProductPricing({
    price: p.price,
    mrp: p.mrp ?? undefined,
  });
}

export function isProductPurchasable(p: {
  price: number;
  mrp?: number | null | undefined;
  stock: Product["stock"];
  colorStock?: Product["colorStock"];
}) {
  return inStock(p) && getProductPriceIntegrity(p).valid;
}

export const COLOR_PHOTOS: Record<string, Record<string, string>> = {
  "t-shirts": {
    "Midnight Navy": teeNavy,
    "Silver Grey": teeSilver,
    "Pure White": teeWhite,
    Cream: teeCream,
    "Jet Black": teeBlack,
    "Sky Blue": teeSky,
  },
  hoodies: { "Midnight Navy": hoodieNavy, "Silver Grey": hoodieSilver, "Jet Black": hoodieBlack },
  graphic: { "Jet Black": teeGraphic, "Midnight Navy": graphicNavy, "Silver Grey": teeGraphic },
};
/** The photo to show for a product in the chosen colour. */
export const imageFor = (p: Product, color?: string) => {
  const primary = resolveProductAsset(p.images[0]) || p.images[0] || "";
  if (!color) return primary;
  const map =
    p.colorImages ??
    (p.slug === "mythic-graphic-tee" || p.slug === "flow-print-tee"
      ? COLOR_PHOTOS["graphic"]
      : COLOR_PHOTOS[p.category]);
  const mapped = map?.[color];
  return (mapped ? resolveProductAsset(mapped) : "") || primary;
};

/**
 * Resolves the deduplicated gallery image list for a product and selected colour variant.
 * Places the active variant's photo first, preserves all real Supabase/product images,
 * and never pads with duplicates or placeholder imagery.
 */
export function getProductVariantWeightGrams(
  p: Pick<Product, "gsm" | "fabric" | "category" | "fit" | "variantWeights">,
  size: string,
  color?: string,
): number {
  const cleanSize = size.trim().toUpperCase();
  const cleanColor = color?.trim();
  const override =
    (cleanColor ? p.variantWeights?.[`${cleanColor}|${cleanSize}`] : undefined) ??
    p.variantWeights?.[cleanSize];
  const resolved = resolveEstimatedGarmentWeightGrams({
    gsm: p.gsm,
    fabric: p.fabric,
    category: p.category,
    fit: p.fit,
    size: cleanSize,
    explicitWeightGrams: override,
  });
  return resolved.weightGrams;
}

export function resolveProductGsmForProduct(
  p: Pick<Product, "gsm" | "fabric" | "category" | "fit">,
): number | null {
  return resolveProductGsm({
    gsm: p.gsm,
    fabric: p.fabric,
    category: p.category,
    fit: p.fit,
  });
}

export function getProductGalleryImages(p: Product, color?: string): string[] {
  const seen = new Set<string>();
  const addUnique = (raw?: string | null) => {
    const resolved = resolveProductAsset(raw);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
    }
  };

  if (color) {
    addUnique(imageFor(p, color));
  }
  for (const img of p.images) {
    addUnique(img);
  }
  if (seen.size === 0) {
    addUnique(imageFor(p));
  }
  return Array.from(seen);
}
