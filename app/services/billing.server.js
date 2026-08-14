import {
  PLAN_CODES,
  PAID_BILLING_PLANS,
  BILLING_INTERVAL,
  PLANS,
  NO_CHARGE_PLAN_CODES,
  parseBillingPlanName,
  classifyShopTier,
  isPlanEligible,
  ineligibilityMessage,
  billingNameFor,
  getPlanFeatures,
  defaultNoChargePlan,
  planDisplayName,
  getRestrictedFeatures,
  resolveMaxProductsPerBundle,
} from "../billing/plans";
import {
  getShopSubscription,
  upsertShopSubscription,
  activateNoChargePlan,
  applyPostCancelState,
  toSubscriptionSummary,
} from "../models/subscription.server";
import prisma from "../db.server";

/**
 * Fetch merchant Shopify plan flags from Admin API.
 * Soft-fails with empty context if GraphQL is unavailable.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 */
export async function fetchShopPlan(admin) {
  try {
    const response = await admin.graphql(
      `#graphql
      query ShopBillingContext {
        shop {
          name
          plan {
            displayName
            partnerDevelopment
            shopifyPlus
          }
        }
        currentAppInstallation {
          activeSubscriptions {
            id
            name
            status
            test
            createdAt
            currentPeriodEnd
            lineItems {
              id
              plan {
                pricingDetails {
                  __typename
                  ... on AppRecurringPricing {
                    interval
                    price {
                      amount
                      currencyCode
                    }
                  }
                }
              }
            }
          }
        }
      }`,
    );

    const json = await response.json();
    if (json?.errors?.length) {
      console.error("ShopBillingContext GraphQL errors", json.errors);
    }

    const shop = json?.data?.shop;
    const plan = shop?.plan || {};
    const activeSubscriptions =
      json?.data?.currentAppInstallation?.activeSubscriptions || [];

    return {
      shopName: shop?.name || null,
      displayName: plan.displayName || null,
      partnerDevelopment: Boolean(plan.partnerDevelopment),
      shopifyPlus: Boolean(plan.shopifyPlus),
      tier: classifyShopTier({
        partnerDevelopment: plan.partnerDevelopment,
        shopifyPlus: plan.shopifyPlus,
        displayName: plan.displayName,
      }),
      activeSubscriptions,
      fetchOk: Boolean(json?.data?.shop),
    };
  } catch (error) {
    console.error("fetchShopPlan failed", error);
    return {
      shopName: null,
      displayName: null,
      partnerDevelopment: false,
      shopifyPlus: false,
      tier: "standard",
      activeSubscriptions: [],
      fetchOk: false,
    };
  }
}

/**
 * Free Plan is available to every Shopify store; Developer to development stores.
 * Always auto-grant a no-charge plan when there is no paid subscription.
 */
function autoGrantPlanCode(shopContext) {
  return defaultNoChargePlan(shopContext?.tier || "standard");
}

/**
 * Map Shopify app subscription status to local enum.
 * @param {string} status
 */
function mapShopifyStatus(status) {
  const s = String(status || "").toUpperCase();
  switch (s) {
    case "ACTIVE":
      return "ACTIVE";
    case "CANCELLED":
    case "CANCELED":
      return "CANCELLED";
    case "DECLINED":
      return "DECLINED";
    case "EXPIRED":
      return "EXPIRED";
    case "FROZEN":
      return "FROZEN";
    case "PENDING":
      return "PENDING";
    default:
      return "RESTRICTED";
  }
}

/**
 * Persist DB state from Shopify active subscriptions + shop tier.
 * @param {string} shop
 * @param {Awaited<ReturnType<typeof fetchShopPlan>>} shopContext
 */
export async function syncSubscriptionFromShopify(shop, shopContext) {
  const paidActive = (shopContext.activeSubscriptions || []).find((sub) => {
    const status = String(sub.status || "").toUpperCase();
    return status === "ACTIVE" && parseBillingPlanName(sub.name);
  });

  if (paidActive) {
    const parsed = parseBillingPlanName(paidActive.name);
    const line = paidActive.lineItems?.[0];
    const pricing = line?.plan?.pricingDetails;
    const amount =
      pricing?.price?.amount != null
        ? Number(pricing.price.amount)
        : parsed.priceAmount;
    const currency = pricing?.price?.currencyCode || "USD";
    const interval = pricing?.interval || parsed.billingCycle;

    return upsertShopSubscription(shop, {
      planCode: parsed.planCode,
      status: mapShopifyStatus(paidActive.status),
      billingCycle:
        interval === "ANNUAL"
          ? BILLING_INTERVAL.ANNUAL
          : BILLING_INTERVAL.EVERY_30_DAYS,
      priceAmount: amount,
      currencyCode: currency,
      shopifySubscriptionId: paidActive.id,
      subscriptionName: paidActive.name,
      isTest: Boolean(paidActive.test),
      currentPeriodEnd: paidActive.currentPeriodEnd
        ? new Date(paidActive.currentPeriodEnd)
        : null,
      cancelledAt: null,
      shopPlanName: shopContext.displayName,
      isDevelopmentStore: shopContext.tier === "development",
      isShopifyPlus: shopContext.tier === "plus",
    });
  }

  const existing = await getShopSubscription(shop);
  const preferred = autoGrantPlanCode(shopContext);
  const isDev = shopContext.tier === "development";
  const isPlus = shopContext.tier === "plus";

  // Keep an existing active no-charge plan (Free or Developer).
  // Developer is invalid off development stores → fall back to Free.
  if (
    existing?.status === "ACTIVE" &&
    NO_CHARGE_PLAN_CODES.has(existing.planCode)
  ) {
    const planCode =
      !isDev && existing.planCode === PLAN_CODES.DEVELOPER
        ? PLAN_CODES.FREE
        : existing.planCode;

    return upsertShopSubscription(shop, {
      planCode,
      status: "ACTIVE",
      billingCycle: BILLING_INTERVAL.NONE,
      priceAmount: 0,
      shopifySubscriptionId: null,
      subscriptionName: planDisplayName(planCode),
      isTest: false,
      shopPlanName: shopContext.displayName || existing.shopPlanName,
      isDevelopmentStore: isDev,
      isShopifyPlus: isPlus,
    });
  }

  // Every store gets Free (or Developer on development) with no Billing charge
  return activateNoChargePlan(shop, preferred, {
    shopPlanName: shopContext.displayName,
    isDevelopmentStore: isDev,
    isShopifyPlus: isPlus,
  });
}

/**
 * Full access context for a shop (sync + entitlements).
 * Never throws — fails open with free-tier access when possible.
 * Short in-process cache so nested route loaders don't re-hit Admin GraphQL every time.
 * @param {string} shop
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {{ force?: boolean }} [options]
 */
const ACCESS_CACHE_TTL_MS = 45_000;
/** @type {Map<string, { at: number, value: any }>} */
const accessCache = new Map();

export async function resolveShopAccess(shop, admin, options = {}) {
  const key = String(shop || "").toLowerCase();
  if (!options.force && key) {
    const hit = accessCache.get(key);
    if (hit && Date.now() - hit.at < ACCESS_CACHE_TTL_MS) {
      return hit.value;
    }
  }

  try {
    const shopContext = await fetchShopPlan(admin);
    const record = await syncSubscriptionFromShopify(shop, shopContext);
    const summary = toSubscriptionSummary(record);
    const entitlements = summary.hasAccess
      ? getPlanFeatures(summary.planCode)
      : getRestrictedFeatures();

    const value = {
      shopContext,
      subscription: summary,
      entitlements,
      shopTier: shopContext.tier,
    };
    if (key) accessCache.set(key, { at: Date.now(), value });
    return value;
  } catch (error) {
    console.error("resolveShopAccess failed", error);

    try {
      const existing = await getShopSubscription(shop);
      if (existing?.status === "ACTIVE") {
        const summary = toSubscriptionSummary(existing);
        const value = {
          shopContext: {
            shopName: null,
            displayName: existing.shopPlanName,
            partnerDevelopment: existing.isDevelopmentStore,
            shopifyPlus: existing.isShopifyPlus,
            tier: existing.isDevelopmentStore
              ? "development"
              : existing.isShopifyPlus
                ? "plus"
                : "standard",
            activeSubscriptions: [],
            fetchOk: false,
          },
          subscription: summary,
          entitlements: getPlanFeatures(summary.planCode),
          shopTier: existing.isDevelopmentStore
            ? "development"
            : existing.isShopifyPlus
              ? "plus"
              : "standard",
        };
        if (key) accessCache.set(key, { at: Date.now(), value });
        return value;
      }

      const emergencyTier = existing?.isDevelopmentStore
        ? "development"
        : existing?.isShopifyPlus
          ? "plus"
          : "standard";
      const grantCode = autoGrantPlanCode({ tier: emergencyTier });
      const record = await activateNoChargePlan(shop, grantCode, {
        shopPlanName: existing?.shopPlanName,
        isDevelopmentStore: emergencyTier === "development",
        isShopifyPlus: emergencyTier === "plus",
      });
      const summary = toSubscriptionSummary(record);
      const value = {
        shopContext: {
          shopName: null,
          displayName: summary.shopPlanName,
          partnerDevelopment: emergencyTier === "development",
          shopifyPlus: emergencyTier === "plus",
          tier: emergencyTier,
          activeSubscriptions: [],
          fetchOk: false,
        },
        subscription: summary,
        entitlements: getPlanFeatures(grantCode),
        shopTier: emergencyTier,
      };
      if (key) accessCache.set(key, { at: Date.now(), value });
      return value;
    } catch (fallbackError) {
      console.error("resolveShopAccess fallback failed", fallbackError);
      const features = getPlanFeatures(PLAN_CODES.FREE);
      return {
        shopContext: {
          shopName: null,
          displayName: null,
          partnerDevelopment: false,
          shopifyPlus: false,
          tier: "standard",
          activeSubscriptions: [],
          fetchOk: false,
        },
        subscription: {
          planCode: PLAN_CODES.FREE,
          planName: planDisplayName(PLAN_CODES.FREE),
          status: "ACTIVE",
          billingCycle: "NONE",
          priceAmount: 0,
          currencyCode: "USD",
          isTest: false,
          currentPeriodEnd: null,
          cancelledAt: null,
          shopifySubscriptionId: null,
          subscriptionName: planDisplayName(PLAN_CODES.FREE),
          shopPlanName: null,
          isDevelopmentStore: false,
          isShopifyPlus: false,
          features,
          hasAccess: true,
        },
        entitlements: features,
        shopTier: "standard",
      };
    }
  }
}

/**
 * Clear cached access after plan changes so the next request re-syncs.
 * @param {string} [shop]
 */
export function invalidateShopAccessCache(shop) {
  if (!shop) {
    accessCache.clear();
    return;
  }
  accessCache.delete(String(shop).toLowerCase());
}

const PLAN_RANK = {
  [PLAN_CODES.FREE]: 0,
  [PLAN_CODES.DEVELOPER]: 1,
  [PLAN_CODES.GROWTH]: 2,
  [PLAN_CODES.PROFESSIONAL]: 3,
};

/**
 * Plans available to show on pricing UI.
 * @param {'development'|'plus'|'standard'} shopTier
 * @param {object} [current]
 */
export function buildPlanCards(shopTier, current) {
  return Object.values(PLANS).map((plan) => {
    const eligible = isPlanEligible(plan.code, shopTier, {
      allowPaidTestOnDev: true,
    });
    const isCurrent =
      current?.hasAccess &&
      current.planCode === plan.code &&
      (NO_CHARGE_PLAN_CODES.has(plan.code) || current.status === "ACTIVE");

    let ctaLabel = "Select plan";
    if (isCurrent) ctaLabel = "Current plan";
    else if (!eligible && plan.code === PLAN_CODES.DEVELOPER) {
      ctaLabel = "Dev stores only";
    } else if (!eligible) {
      ctaLabel = "Not available";
    } else if (current?.hasAccess && current.planCode) {
      const nextRank = PLAN_RANK[plan.code] ?? 0;
      const curRank = PLAN_RANK[current.planCode] ?? 0;
      ctaLabel =
        nextRank > curRank
          ? "Upgrade"
          : nextRank < curRank
            ? "Downgrade"
            : "Switch plan";
    }

    return {
      ...plan,
      eligible,
      isCurrent,
      disabledReason: eligible
        ? null
        : ineligibilityMessage(plan.code, shopTier),
      isTestCharge:
        (plan.code === PLAN_CODES.GROWTH ||
          plan.code === PLAN_CODES.PROFESSIONAL) &&
        shopTier === "development",
      ctaLabel,
    };
  });
}

/**
 * Assert merchant can use premium features; throws Error with message.
 * @param {{ hasAccess: boolean, planCode?: string|null }} subscription
 * @param {string} [actionLabel]
 */
export function assertHasAccess(subscription, actionLabel = "use this feature") {
  if (!subscription?.hasAccess) {
    const err = new Error(
      `Subscribe to a plan to ${actionLabel}. Visit Pricing to choose Free, Developer, Growth, or Professional.`,
    );
    err.code = "SUBSCRIPTION_REQUIRED";
    throw err;
  }
}

/**
 * @param {string} shop
 * @param {{ hasAccess: boolean, planCode?: string|null, features?: object }} subscription
 */
export async function assertCanCreateBundle(shop, subscription) {
  assertHasAccess(subscription, "create bundle groups");
  const features = getPlanFeatures(subscription.planCode);
  if (features.maxBundleGroups == null) return;

  const count = await prisma.bundleGroup.count({ where: { shop } });
  if (count >= features.maxBundleGroups) {
    const err = new Error(
      `Your plan allows up to ${features.maxBundleGroups} bundle group(s). Upgrade on the Pricing page for more.`,
    );
    err.code = "PLAN_LIMIT";
    throw err;
  }
}

/**
 * @param {number} currentCount
 * @param {{ hasAccess: boolean, planCode?: string|null }} subscription
 * @param {number} [addingCount]
 */
export function assertCanAddProduct(currentCount, subscription, addingCount = 1) {
  assertHasAccess(subscription, "add products to bundles");
  const features = getPlanFeatures(subscription.planCode);
  if (features.maxProductsPerBundle == null) return;
  const next = Number(currentCount || 0) + Number(addingCount || 0);
  if (next > features.maxProductsPerBundle) {
    const err = new Error(
      `Your plan allows up to ${features.maxProductsPerBundle} products per bundle. Upgrade for higher limits.`,
    );
    err.code = "PLAN_LIMIT";
    throw err;
  }
}


/**
 * @param {{ hasAccess: boolean, planCode?: string|null }} subscription
 */
export function assertCanUseBulk(subscription) {
  assertHasAccess(subscription, "use bulk actions");
  const features = getPlanFeatures(subscription.planCode);
  if (!features.canUseBulkActions) {
    const err = new Error(
      "Bulk actions require the Developer, Growth, or Professional plan.",
    );
    err.code = "PLAN_LIMIT";
    throw err;
  }
}

/**
 * Request paid subscription via Shopify Billing helpers.
 * Returns redirect response from billing.request.
 * @param {object} billing
 * @param {object} options
 */
export async function requestPaidPlan(billing, options) {
  const {
    planCode,
    cycle,
    returnUrl,
    isTest = false,
    isUpgrade = false,
  } = options;

  const planName = billingNameFor(planCode, cycle);
  if (!planName || !PAID_BILLING_PLANS.includes(planName)) {
    throw new Error("Invalid paid plan selection");
  }

  await billing.request({
    plan: planName,
    isTest,
    returnUrl,
    ...(isUpgrade
      ? {
          // Prorate / replace immediately when changing plans
        }
      : {}),
  });
}

/**
 * Cancel active Shopify subscription then apply local post-cancel state.
 * @param {object} billing
 * @param {string} shop
 * @param {string} subscriptionId
 * @param {object} shopContext
 */
export async function cancelPaidSubscription(
  billing,
  shop,
  subscriptionId,
  shopContext,
) {
  await billing.cancel({
    subscriptionId,
    isTest: undefined,
    prorate: true,
  });

  return applyPostCancelState(shop, {
    isDevelopmentStore: shopContext.tier === "development",
    shopPlanName: shopContext.displayName,
    isShopifyPlus: shopContext.tier === "plus",
  });
}
