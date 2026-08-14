/**
 * Smart Bundle subscription plan catalog and entitlements.
 * Paid plan names must match keys in shopify.server.js billing config.
 */

export const PLAN_CODES = {
  FREE: "FREE",
  DEVELOPER: "DEVELOPER",
  GROWTH: "GROWTH",
  PROFESSIONAL: "PROFESSIONAL",
};

/** Shopify Billing plan names (Billing API / appSubscriptionCreate name) */
export const BILLING_PLAN_NAMES = {
  GROWTH_MONTHLY: "Growth Plan Monthly",
  GROWTH_YEARLY: "Growth Plan Yearly",
  PROFESSIONAL_MONTHLY: "Professional Plan Monthly",
  PROFESSIONAL_YEARLY: "Professional Plan Yearly",
};

export const PAID_BILLING_PLANS = Object.values(BILLING_PLAN_NAMES);

export const BILLING_INTERVAL = {
  EVERY_30_DAYS: "EVERY_30_DAYS",
  ANNUAL: "ANNUAL",
  NONE: "NONE",
};

/** Plans that never create a Shopify Billing API charge */
export const NO_CHARGE_PLAN_CODES = new Set([
  PLAN_CODES.FREE,
  PLAN_CODES.DEVELOPER,
]);

/**
 * @typedef {Object} PlanDefinition
 * @property {string} code
 * @property {string} name
 * @property {string} description
 * @property {number|null} monthlyPrice
 * @property {number|null} yearlyPrice
 * @property {string} currency
 * @property {string[]} features
 * @property {number|null} maxBundleGroups
 * @property {number|null} maxProductsPerBundle
 * @property {boolean} canUseBulkActions
 * @property {('development'|'standard'|'plus')[]} eligibleShopTiers
 */

/** @type {Record<string, PlanDefinition>} */
export const PLANS = {
  [PLAN_CODES.FREE]: {
    code: PLAN_CODES.FREE,
    name: "Free Plan",
    description:
      "Free for every Shopify store — Development, Basic, Shopify, Advanced, and Plus. Basic widget with starter limits.",
    monthlyPrice: 0,
    yearlyPrice: null,
    currency: "USD",
    features: [
      "1 bundle group",
      "Up to 2 products per bundle",
      "Basic storefront widget",
      "No Shopify Billing charge",
      "Available on all Shopify plans",
    ],
    maxBundleGroups: 1,
    maxProductsPerBundle: 2,
    canUseBulkActions: false,
    eligibleShopTiers: ["development", "standard", "plus"],
  },
  [PLAN_CODES.DEVELOPER]: {
    code: PLAN_CODES.DEVELOPER,
    name: "Developer Plan",
    description:
      "Full Smart Bundle features free on Shopify development stores. Ideal for building and testing before launch.",
    monthlyPrice: 0,
    yearlyPrice: null,
    currency: "USD",
    features: [
      "Unlimited bundle groups",
      "Up to 5 products per bundle",
      "Full Smart Bundle features",
      "Bulk enable / disable / delete",
      "Development stores only",
      "No billing required",
    ],
    maxBundleGroups: null,
    maxProductsPerBundle: 5,
    canUseBulkActions: true,
    eligibleShopTiers: ["development"],
  },
  [PLAN_CODES.GROWTH]: {
    code: PLAN_CODES.GROWTH,
    name: "Growth Plan",
    description:
      "Full Smart Bundle features for growing stores — up to 10 bundle groups.",
    monthlyPrice: 9.99,
    yearlyPrice: 99.99,
    currency: "USD",
    features: [
      "Up to 10 bundle groups",
      "Up to 5 products per bundle",
      "Full Smart Bundle features",
      "Bulk enable / disable / delete",
      "Monthly or yearly billing",
    ],
    maxBundleGroups: 10,
    maxProductsPerBundle: 5,
    canUseBulkActions: true,
    eligibleShopTiers: ["standard", "plus"],
  },
  [PLAN_CODES.PROFESSIONAL]: {
    code: PLAN_CODES.PROFESSIONAL,
    name: "Professional Plan",
    description:
      "Unlimited scale with full premium features for high-volume merchants.",
    monthlyPrice: 19.99,
    yearlyPrice: 199.99,
    currency: "USD",
    features: [
      "Unlimited bundle groups",
      "Unlimited products per bundle",
      "Full premium features",
      "Bulk actions",
      "Monthly or yearly billing",
    ],
    maxBundleGroups: null,
    maxProductsPerBundle: null,
    canUseBulkActions: true,
    eligibleShopTiers: ["standard", "plus"],
  },
};

/**
 * Display name for a plan code.
 * @param {string|null|undefined} planCode
 * @param {string|null|undefined} [fallback]
 */
export function planDisplayName(planCode, fallback = null) {
  if (planCode && PLANS[planCode]) return PLANS[planCode].name;
  return fallback || "—";
}

/**
 * Map billing plan display name → app plan code + cycle
 * @param {string|null|undefined} name
 */
export function parseBillingPlanName(name) {
  switch (name) {
    case BILLING_PLAN_NAMES.GROWTH_MONTHLY:
      return {
        planCode: PLAN_CODES.GROWTH,
        billingCycle: BILLING_INTERVAL.EVERY_30_DAYS,
        priceAmount: 9.99,
      };
    case BILLING_PLAN_NAMES.GROWTH_YEARLY:
      return {
        planCode: PLAN_CODES.GROWTH,
        billingCycle: BILLING_INTERVAL.ANNUAL,
        priceAmount: 99.99,
      };
    case BILLING_PLAN_NAMES.PROFESSIONAL_MONTHLY:
      return {
        planCode: PLAN_CODES.PROFESSIONAL,
        billingCycle: BILLING_INTERVAL.EVERY_30_DAYS,
        priceAmount: 19.99,
      };
    case BILLING_PLAN_NAMES.PROFESSIONAL_YEARLY:
      return {
        planCode: PLAN_CODES.PROFESSIONAL,
        billingCycle: BILLING_INTERVAL.ANNUAL,
        priceAmount: 199.99,
      };
    default:
      return null;
  }
}

/**
 * Resolve Shopify Billing plan name from plan code + cycle.
 * @param {string} planCode
 * @param {'EVERY_30_DAYS'|'ANNUAL'} cycle
 */
export function billingNameFor(planCode, cycle) {
  if (planCode === PLAN_CODES.GROWTH) {
    return cycle === BILLING_INTERVAL.ANNUAL
      ? BILLING_PLAN_NAMES.GROWTH_YEARLY
      : BILLING_PLAN_NAMES.GROWTH_MONTHLY;
  }
  if (planCode === PLAN_CODES.PROFESSIONAL) {
    return cycle === BILLING_INTERVAL.ANNUAL
      ? BILLING_PLAN_NAMES.PROFESSIONAL_YEARLY
      : BILLING_PLAN_NAMES.PROFESSIONAL_MONTHLY;
  }
  return null;
}

/**
 * Classify merchant Shopify plan into eligibility tiers.
 * @param {{ partnerDevelopment?: boolean, shopifyPlus?: boolean, displayName?: string|null }} shopPlan
 * @returns {'development'|'plus'|'standard'}
 */
export function classifyShopTier(shopPlan = {}) {
  if (shopPlan.partnerDevelopment) return "development";
  if (shopPlan.shopifyPlus) return "plus";

  const name = String(shopPlan.displayName || "").toLowerCase();
  if (name.includes("plus")) return "plus";
  if (
    name.includes("development") ||
    name.includes("partner test") ||
    name.includes("developer preview") ||
    name.includes("staff") ||
    (name.includes("trial") && name.includes("partner"))
  ) {
    return "development";
  }
  return "standard";
}

/**
 * Default no-charge plan for a shop tier (auto-grant when no paid sub).
 * @param {'development'|'plus'|'standard'} shopTier
 */
export function defaultNoChargePlan(shopTier) {
  return shopTier === "development" ? PLAN_CODES.DEVELOPER : PLAN_CODES.FREE;
}

/**
 * @param {keyof typeof PLANS} planCode
 * @param {'development'|'plus'|'standard'} shopTier
 * @param {{ allowPaidTestOnDev?: boolean }} [options]
 */
export function isPlanEligible(planCode, shopTier, options = {}) {
  const plan = PLANS[planCode];
  if (!plan) return false;

  if (plan.eligibleShopTiers.includes(shopTier)) return true;

  // Development stores can subscribe to paid plans with test charges for QA
  if (
    shopTier === "development" &&
    (planCode === PLAN_CODES.GROWTH || planCode === PLAN_CODES.PROFESSIONAL) &&
    options.allowPaidTestOnDev !== false
  ) {
    return true;
  }

  return false;
}

/**
 * Human-readable reason when a plan is locked.
 * @param {string} planCode
 * @param {'development'|'plus'|'standard'} shopTier
 */
export function ineligibilityMessage(planCode, shopTier) {
  if (planCode === PLAN_CODES.DEVELOPER && shopTier !== "development") {
    return "The Developer Plan is available only on Shopify Development Stores.";
  }
  if (
    (planCode === PLAN_CODES.GROWTH || planCode === PLAN_CODES.PROFESSIONAL) &&
    shopTier === "development"
  ) {
    return "Paid plans create test charges on development stores.";
  }
  return "This plan is not available for your Shopify plan.";
}

/**
 * @param {string|null|undefined} planCode
 */
export function getPlanFeatures(planCode) {
  const plan =
    planCode && PLANS[planCode] ? PLANS[planCode] : PLANS[PLAN_CODES.FREE];
  return {
    planCode: plan.code,
    maxBundleGroups: plan.maxBundleGroups,
    maxProductsPerBundle: plan.maxProductsPerBundle,
    canUseBulkActions: plan.canUseBulkActions,
  };
}

/** Zeroed entitlements when the shop has no active subscription. */
export function getRestrictedFeatures() {
  return {
    planCode: null,
    maxBundleGroups: 0,
    maxProductsPerBundle: 0,
    canUseBulkActions: false,
  };
}

/**
 * Read max products from entitlements (null = unlimited).
 * @param {{ maxProductsPerBundle?: number|null }|null|undefined} entitlements
 * @param {number} [fallback]
 */
export function resolveMaxProductsPerBundle(entitlements, fallback = 5) {
  if (!entitlements) return fallback;
  if (
    Object.prototype.hasOwnProperty.call(entitlements, "maxProductsPerBundle")
  ) {
    return entitlements.maxProductsPerBundle;
  }
  return fallback;
}

/**
 * Whether the shop has usable app access (not restricted).
 * @param {{ status?: string, planCode?: string, isDevelopmentStore?: boolean }} sub
 */
export function hasAppAccess(sub) {
  if (!sub) return false;
  if (sub.status === "ACTIVE") return true;
  return false;
}

/**
 * Format price for display.
 * @param {number|null|undefined} amount
 * @param {string} [currency]
 */
export function formatPrice(amount, currency = "USD") {
  if (amount == null || amount === 0) return "Free";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    return `$${Number(amount).toFixed(2)}`;
  }
}

/**
 * Format a numeric entitlement that may be unlimited (null).
 * @param {number|null|undefined} value
 * @param {string} [unlimitedLabel]
 */
export function formatLimit(value, unlimitedLabel = "Unlimited") {
  if (value == null) return unlimitedLabel;
  return String(value);
}
