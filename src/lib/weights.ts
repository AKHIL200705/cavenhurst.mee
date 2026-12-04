export const DEFAULT_PACKAGING_WEIGHT_GRAMS = 20;
export const VOLUMETRIC_DIVISOR_CM3_PER_KG = 5000;
export const DEFAULT_PARCEL_DIMENSIONS_CM = {
  lengthCm: 30,
  breadthCm: 25,
  heightCm: 4,
} as const;

export type GarmentWeightSize = "S" | "M" | "L" | "XL";

/**
 * Initial estimated garment-only weights (grams) for 200 GSM T-shirts.
 * Used cleanly until verified manufacturer measurements override specific variants in DB.
 */
export const WEIGHT_ESTIMATES_200_GSM_GRAMS: Readonly<Record<GarmentWeightSize, number>> = {
  S: 220,
  M: 250,
  L: 280,
  XL: 310,
};

/**
 * Initial estimated garment-only weights (grams) for 210 GSM Men's T-shirts.
 * Kept strictly independent from 200 GSM and 240 GSM until verified manufacturer weights override.
 */
export const WEIGHT_ESTIMATES_210_GSM_GRAMS: Readonly<Record<GarmentWeightSize, number>> = {
  S: 235,
  M: 265,
  L: 295,
  XL: 325,
};

/**
 * Initial estimated garment-only weights (grams) for 240 GSM oversized T-shirts.
 * Kept strictly independent from 200 GSM weights.
 */
export const WEIGHT_ESTIMATES_240_GSM_GRAMS: Readonly<Record<GarmentWeightSize, number>> = {
  S: 280,
  M: 310,
  L: 340,
  XL: 370,
};

const WEIGHT_TABLE_BY_GSM: Readonly<Record<number, Readonly<Record<GarmentWeightSize, number>>>> = {
  200: WEIGHT_ESTIMATES_200_GSM_GRAMS,
  210: WEIGHT_ESTIMATES_210_GSM_GRAMS,
  220: { S: 250, M: 280, L: 310, XL: 340 },
  230: { S: 265, M: 295, L: 325, XL: 355 },
  240: WEIGHT_ESTIMATES_240_GSM_GRAMS,
};

const SIZE_ORDINAL_SCALE: Readonly<Record<GarmentWeightSize, number>> = {
  S: -1,
  M: 0,
  L: 1,
  XL: 2,
};

export type GarmentWeightSource =
  "variant_override" | "gsm_table" | "gsm_scaled" | "category_fallback" | "default_fallback";

export function normalizeWeightSize(size?: string | null): GarmentWeightSize | null {
  const clean = (size || "").trim().toUpperCase();
  if (clean === "S" || clean === "M" || clean === "L" || clean === "XL") {
    return clean;
  }
  return null;
}

/**
 * Extracts explicit fabric GSM (e.g. "100% combed cotton, 240 GSM" -> 240).
 */
export function extractGsmFromFabric(fabric?: string | null): number | null {
  if (!fabric) return null;
  const match = /(\d{2,3})\s*GSM\b/i.exec(fabric);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 50 && parsed <= 1000 ? parsed : null;
}

/**
 * Resolves numeric fabric GSM from explicit DB value or fabric text without conflating 200/240 GSM.
 */
export function resolveProductGsm(input: {
  gsm?: number | null | undefined;
  fabric?: string | null | undefined;
  category?: string | null | undefined;
  fit?: string | null | undefined;
}): number | null {
  if (
    typeof input.gsm === "number" &&
    Number.isFinite(input.gsm) &&
    input.gsm >= 50 &&
    input.gsm <= 1000
  ) {
    return Math.round(input.gsm);
  }
  const parsedFromFabric = extractGsmFromFabric(input.fabric);
  if (parsedFromFabric !== null) {
    return parsedFromFabric;
  }
  const cat = (input.category || "").trim().toLowerCase();
  const fit = (input.fit || "").trim().toLowerCase();
  if (cat === "t-shirts" || cat.includes("tee") || cat.includes("t-shirt")) {
    if (fit.includes("oversized")) return 240;
    if (fit.includes("heavyweight")) return 240;
    if (fit.includes("relaxed") || fit.includes("regular")) return 200;
  }
  return null;
}

/**
 * Resolves an individual garment's weight in grams cleanly.
 * Priority: explicit admin-configured variant weight > exact GSM + size table > scaled GSM > category fallback.
 */
export function resolveEstimatedGarmentWeightGrams(input: {
  gsm?: number | null | undefined;
  size?: string | null | undefined;
  fabric?: string | null | undefined;
  category?: string | null | undefined;
  fit?: string | null | undefined;
  explicitWeightGrams?: number | null | undefined;
  fallbackWeightGrams?: number | undefined;
}): {
  weightGrams: number;
  gsm: number | null;
  source: GarmentWeightSource;
} {
  const resolvedGsm = resolveProductGsm({
    gsm: input.gsm,
    fabric: input.fabric,
    category: input.category,
    fit: input.fit,
  });

  if (
    typeof input.explicitWeightGrams === "number" &&
    Number.isFinite(input.explicitWeightGrams) &&
    input.explicitWeightGrams > 0
  ) {
    return {
      weightGrams: Math.round(input.explicitWeightGrams),
      gsm: resolvedGsm,
      source: "variant_override",
    };
  }

  const sizeKey = normalizeWeightSize(input.size);

  if (resolvedGsm !== null) {
    const exactTable = WEIGHT_TABLE_BY_GSM[resolvedGsm];
    if (exactTable) {
      return {
        weightGrams: exactTable[sizeKey ?? "M"],
        gsm: resolvedGsm,
        source: "gsm_table",
      };
    }

    // Scale linearly relative to GSM anchor while keeping 200 GSM and 240 GSM strictly distinct
    const stepIndex = SIZE_ORDINAL_SCALE[sizeKey ?? "M"];
    const baseM = Math.round(resolvedGsm * 1.25);
    const deltaPerSize = resolvedGsm >= 320 ? 45 : 30;
    return {
      weightGrams: Math.max(80, baseM + stepIndex * deltaPerSize),
      gsm: resolvedGsm,
      source: "gsm_scaled",
    };
  }

  const cat = (input.category || "").trim().toLowerCase();
  if (cat === "t-shirts" || cat.includes("tee") || cat.includes("t-shirt")) {
    const inferredGsm = (input.fit || "").toLowerCase().includes("oversized") ? 240 : 200;
    return {
      weightGrams: WEIGHT_TABLE_BY_GSM[inferredGsm]![sizeKey ?? "M"],
      gsm: inferredGsm,
      source: "category_fallback",
    };
  }

  return {
    weightGrams: Math.max(10, Math.round(input.fallbackWeightGrams || 250)),
    gsm: null,
    source: "default_fallback",
  };
}

/**
 * Converts grams into exact kilograms rounded to 3 decimal places without forcing a 1 kg minimum.
 */
export function gramsToKilograms(grams: number): number {
  const safeGrams = Math.max(1, Number.isFinite(grams) ? grams : 0);
  return Number((safeGrams / 1000).toFixed(3));
}

/**
 * Computes courier volumetric weight cleanly from parcel dimensions in cm: (L × B × H) / 5000.
 */
export function calculateVolumetricWeightKg(dims: {
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
}): number {
  const length = Math.max(1, Number(dims.lengthCm) || DEFAULT_PARCEL_DIMENSIONS_CM.lengthCm);
  const breadth = Math.max(1, Number(dims.breadthCm) || DEFAULT_PARCEL_DIMENSIONS_CM.breadthCm);
  const height = Math.max(1, Number(dims.heightCm) || DEFAULT_PARCEL_DIMENSIONS_CM.heightCm);
  return Number(((length * breadth * height) / VOLUMETRIC_DIVISOR_CM3_PER_KG).toFixed(3));
}

/**
 * Applies a courier-specific minimum chargeable weight slab ONLY when required by that courier
 * or when volumetric weight exceeds dead weight, while keeping dead & volumetric weights separate.
 */
export function applyCourierMinimumSlab(params: {
  actualWeightKg: number;
  volumetricWeightKg?: number | null | undefined;
  courierMinSlabKg?: number | null | undefined;
}): {
  actualWeightKg: number;
  volumetricWeightKg: number | null;
  courierMinSlabKg: number | null;
  chargeableWeightKg: number;
  slabApplied: boolean;
} {
  const actualWeightKg = Number(Math.max(0.01, Number(params.actualWeightKg) || 0).toFixed(3));
  const volumetricWeightKg =
    params.volumetricWeightKg != null && Number.isFinite(params.volumetricWeightKg)
      ? Number(Math.max(0.01, params.volumetricWeightKg).toFixed(3))
      : null;
  const courierMinSlabKg =
    params.courierMinSlabKg != null &&
    Number.isFinite(params.courierMinSlabKg) &&
    params.courierMinSlabKg > 0
      ? Number(params.courierMinSlabKg.toFixed(3))
      : null;

  const weightBasis = Math.max(actualWeightKg, volumetricWeightKg ?? 0);
  const chargeableWeightKg = Number(Math.max(weightBasis, courierMinSlabKg ?? 0).toFixed(3));
  const slabApplied = Boolean(courierMinSlabKg !== null && courierMinSlabKg > weightBasis);

  return {
    actualWeightKg,
    volumetricWeightKg,
    courierMinSlabKg,
    chargeableWeightKg,
    slabApplied,
  };
}

export function calculateParcelDimensionsCm(
  items: ReadonlyArray<{ qty: number; category?: string | null | undefined }>,
  base: {
    lengthCm?: number | undefined;
    breadthCm?: number | undefined;
    heightCm?: number | undefined;
  } = DEFAULT_PARCEL_DIMENSIONS_CM,
): { lengthCm: number; breadthCm: number; heightCm: number } {
  const baseLength = Math.max(1, Number(base.lengthCm) || DEFAULT_PARCEL_DIMENSIONS_CM.lengthCm);
  const baseBreadth = Math.max(1, Number(base.breadthCm) || DEFAULT_PARCEL_DIMENSIONS_CM.breadthCm);
  const baseHeight = Math.max(1, Number(base.heightCm) || DEFAULT_PARCEL_DIMENSIONS_CM.heightCm);

  let stackUnits = 0;
  for (const item of items) {
    const qty = Math.max(1, Math.round(Number(item.qty) || 1));
    stackUnits += qty;
  }
  const effectiveUnits = Math.max(1, stackUnits);

  const lengthCm = effectiveUnits >= 5 ? Math.max(baseLength, 34) : baseLength;
  const breadthCm = effectiveUnits >= 5 ? Math.max(baseBreadth, 28) : baseBreadth;
  const heightCm = Math.min(28, baseHeight * Math.max(1, Math.ceil(effectiveUnits / 2)));

  return {
    lengthCm: Number(lengthCm.toFixed(2)),
    breadthCm: Number(breadthCm.toFixed(2)),
    heightCm: Number(heightCm.toFixed(2)),
  };
}

export interface ParcelLineItemInput {
  productId?: string | undefined;
  slug?: string | null | undefined;
  name?: string | null | undefined;
  size?: string | null | undefined;
  color?: string | null | undefined;
  qty: number;
  explicitWeightGrams?: number | null | undefined;
  gsm?: number | null | undefined;
  fabric?: string | null | undefined;
  category?: string | null | undefined;
  fit?: string | null | undefined;
}

export interface ParcelLineWeightBreakdown {
  slug?: string | undefined;
  name: string;
  size?: string | undefined;
  color?: string | undefined;
  qty: number;
  gsm: number | null;
  unitWeightGrams: number;
  lineWeightGrams: number;
  weightSource: GarmentWeightSource;
}

export interface ParcelWeightBreakdown {
  items: ParcelLineWeightBreakdown[];
  garmentsWeightGrams: number;
  packagingWeightGrams: number;
  actualWeightGrams: number;
  actualWeightKg: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  volumetricWeightKg: number;
  courierMinSlabKg: number | null;
  chargeableWeightKg: number;
  slabApplied: boolean;
}

/**
 * Computes full parcel weight and dimension breakdown:
 * Total actual parcel weight = Sum(GSM/variant garment weight × quantity) + actual packaging weight.
 */
export function calculateParcelWeightBreakdown(input: {
  items: ReadonlyArray<ParcelLineItemInput>;
  packagingWeightGrams?: number | null | undefined;
  baseDimensionsCm?: { lengthCm?: number; breadthCm?: number; heightCm?: number } | undefined;
  dimensionsCm?: { lengthCm: number; breadthCm: number; heightCm: number } | undefined;
  courierMinSlabKg?: number | null | undefined;
  fallbackItemWeightGrams?: number | undefined;
}): ParcelWeightBreakdown {
  const packagingWeightGrams =
    typeof input.packagingWeightGrams === "number" &&
    Number.isFinite(input.packagingWeightGrams) &&
    input.packagingWeightGrams >= 0
      ? Math.round(input.packagingWeightGrams)
      : DEFAULT_PACKAGING_WEIGHT_GRAMS;

  const items: ParcelLineWeightBreakdown[] = input.items.map((item) => {
    const qty = Math.max(1, Math.round(Number(item.qty) || 1));
    const resolved = resolveEstimatedGarmentWeightGrams({
      gsm: item.gsm,
      size: item.size,
      fabric: item.fabric,
      category: item.category,
      fit: item.fit,
      explicitWeightGrams: item.explicitWeightGrams,
      fallbackWeightGrams: input.fallbackItemWeightGrams,
    });
    return {
      ...(item.slug ? { slug: item.slug } : {}),
      name: item.name || item.slug || "Garment",
      ...(item.size ? { size: item.size } : {}),
      ...(item.color ? { color: item.color } : {}),
      qty,
      gsm: resolved.gsm,
      unitWeightGrams: resolved.weightGrams,
      lineWeightGrams: resolved.weightGrams * qty,
      weightSource: resolved.source,
    };
  });

  const garmentsWeightGrams = items.reduce((sum, line) => sum + line.lineWeightGrams, 0);
  const actualWeightGrams = Math.max(1, garmentsWeightGrams + packagingWeightGrams);
  const actualWeightKg = gramsToKilograms(actualWeightGrams);

  const dims =
    input.dimensionsCm ??
    calculateParcelDimensionsCm(
      input.items.map((i) => ({ qty: i.qty, category: i.category })),
      input.baseDimensionsCm,
    );
  const volumetricWeightKg = calculateVolumetricWeightKg(dims);
  const slab = applyCourierMinimumSlab({
    actualWeightKg,
    volumetricWeightKg,
    courierMinSlabKg: input.courierMinSlabKg,
  });

  return {
    items,
    garmentsWeightGrams,
    packagingWeightGrams,
    actualWeightGrams,
    actualWeightKg,
    lengthCm: dims.lengthCm,
    breadthCm: dims.breadthCm,
    heightCm: dims.heightCm,
    volumetricWeightKg,
    courierMinSlabKg: slab.courierMinSlabKg,
    chargeableWeightKg: slab.chargeableWeightKg,
    slabApplied: slab.slabApplied,
  };
}
