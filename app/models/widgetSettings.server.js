import prisma from "../db.server";

const DEFAULTS = {
  layout: "compact",
  enabled: true,
  position: "below_atc",
  bundleTitle: null,
  bundleDescription: null,
  buttonText: "Add to Cart",
  addToBundleText: "Add to Bundle",
  addedToBundleText: "Added to Bundle",
  outOfStockText: "Out of Stock",
  showImages: true,
  showPrices: true,
  showCompare: true,
  showSavings: true,
  showQty: true,
  showVariants: false,
  showStock: true,
  showSummary: true,
  showBundleTitle: true,
  showProgress: true,
  progressMinItems: 3,
  progressMessage: "Add at least {count} products and {save}.",
  buttonColor: "#121212",
  buttonTextColor: "#FFFFFF",
  backgroundColor: "#FFFFFF",
  textColor: "#121212",
  accentColor: "#0A7B45",
  borderRadius: 12,
  fontSize: 14,
  spacing: 16,
  customCss: null,
};

/**
 * @param {string} shop
 */
export async function getWidgetSettings(shop) {
  try {
    const row = await prisma.shopWidgetSettings.findUnique({ where: { shop } });
    if (!row) {
      return { ...DEFAULTS, shop, isDefault: true };
    }
    return {
      shop,
      isDefault: false,
      layout: row.layout === "full" ? "full" : "compact",
      enabled: row.enabled,
      position: row.position,
      bundleTitle: row.bundleTitle,
      bundleDescription: row.bundleDescription,
      buttonText: row.buttonText,
      addToBundleText: row.addToBundleText,
      addedToBundleText: row.addedToBundleText,
      outOfStockText: row.outOfStockText,
      showImages: row.showImages,
      showPrices: row.showPrices,
      showCompare: row.showCompare,
      showSavings: row.showSavings,
      showQty: row.showQty,
      showVariants: row.showVariants,
      showStock: row.showStock,
      showSummary: row.showSummary,
      showBundleTitle: row.showBundleTitle !== false,
      showProgress: row.showProgress,
      progressMinItems: row.progressMinItems,
      progressMessage: row.progressMessage,
      buttonColor: row.buttonColor,
      buttonTextColor: row.buttonTextColor,
      backgroundColor: row.backgroundColor,
      textColor: row.textColor,
      accentColor: row.accentColor,
      borderRadius: row.borderRadius,
      fontSize: row.fontSize,
      spacing: row.spacing,
      customCss: row.customCss,
    };
  } catch (error) {
    console.error("getWidgetSettings failed", error);
    return { ...DEFAULTS, shop, isDefault: true };
  }
}

/**
 * Public payload for storefront app proxy / widget JS.
 * @param {string} shop
 */
export async function getPublicWidgetSettings(shop) {
  const s = await getWidgetSettings(shop);
  return {
    layout: s.layout,
    enabled: s.enabled,
    position: s.position,
    bundleTitle: s.bundleTitle || "",
    bundleDescription: s.bundleDescription || "",
    buttonText: s.buttonText,
    addToBundleText: s.addToBundleText,
    addedToBundleText: s.addedToBundleText,
    outOfStockText: s.outOfStockText,
    showImages: s.showImages,
    showPrices: s.showPrices,
    showCompare: s.showCompare,
    showSavings: s.showSavings,
    showQty: s.showQty,
    showVariants: s.showVariants,
    showStock: s.showStock,
    showSummary: s.showSummary,
    showBundleTitle: s.showBundleTitle !== false,
    showProgress: s.showProgress,
    progressMinItems: s.progressMinItems,
    progressMessage: s.progressMessage,
    buttonColor: s.buttonColor,
    buttonTextColor: s.buttonTextColor,
    backgroundColor: s.backgroundColor,
    textColor: s.textColor,
    accentColor: s.accentColor,
    borderRadius: s.borderRadius,
    fontSize: s.fontSize,
    spacing: s.spacing,
    customCss: s.customCss || "",
  };
}

/**
 * @param {string} shop
 * @param {Record<string, unknown>} input
 */
export async function saveWidgetSettings(shop, input) {
  const layout = input.layout === "full" ? "full" : "compact";
  const position = ["above_atc", "below_atc", "app_block"].includes(
    String(input.position),
  )
    ? String(input.position)
    : "below_atc";

  const data = {
    layout,
    enabled: bool(input.enabled, true),
    position,
    bundleTitle: strOrNull(input.bundleTitle, 255),
    bundleDescription: strOrNull(input.bundleDescription, 5000),
    buttonText: str(input.buttonText, DEFAULTS.buttonText, 120),
    addToBundleText: str(input.addToBundleText, DEFAULTS.addToBundleText, 120),
    addedToBundleText: str(
      input.addedToBundleText,
      DEFAULTS.addedToBundleText,
      120,
    ),
    outOfStockText: str(input.outOfStockText, DEFAULTS.outOfStockText, 80),
    showImages: bool(input.showImages, true),
    showPrices: bool(input.showPrices, true),
    showCompare: bool(input.showCompare, true),
    showSavings: bool(input.showSavings, true),
    showQty: bool(input.showQty, true),
    showVariants: bool(input.showVariants, false),
    showStock: bool(input.showStock, true),
    showSummary: bool(input.showSummary, true),
    showBundleTitle: bool(input.showBundleTitle, true),
    showProgress: bool(input.showProgress, true),
    progressMinItems: clampInt(input.progressMinItems, 2, 5, 3),
    progressMessage: str(
      input.progressMessage,
      DEFAULTS.progressMessage,
      255,
    ),
    buttonColor: color(input.buttonColor, DEFAULTS.buttonColor),
    buttonTextColor: color(input.buttonTextColor, DEFAULTS.buttonTextColor),
    backgroundColor: color(input.backgroundColor, DEFAULTS.backgroundColor),
    textColor: color(input.textColor, DEFAULTS.textColor),
    accentColor: color(input.accentColor, DEFAULTS.accentColor),
    borderRadius: clampInt(input.borderRadius, 0, 28, 12),
    fontSize: clampInt(input.fontSize, 12, 20, 14),
    spacing: clampInt(input.spacing, 8, 40, 16),
    customCss: strOrNull(input.customCss, 20000),
  };

  return prisma.shopWidgetSettings.upsert({
    where: { shop },
    create: { shop, ...data },
    update: data,
  });
}

function bool(v, fallback) {
  if (v === true || v === "true" || v === "1" || v === "on") return true;
  if (v === false || v === "false" || v === "0") return false;
  return fallback;
}

function str(v, fallback, max) {
  const s = String(v ?? fallback ?? "").trim() || fallback;
  return s.slice(0, max);
}

function strOrNull(v, max) {
  if (v == null || String(v).trim() === "") return null;
  return String(v).trim().slice(0, max);
}

function clampInt(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function color(v, fallback) {
  const s = String(v || "").trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s)) return s;
  return fallback;
}
