import prisma from "../db.server";
import {
  PLAN_CODES,
  BILLING_INTERVAL,
  getPlanFeatures,
  planDisplayName,
  defaultNoChargePlan,
  PLANS,
} from "../billing/plans";

/**
 * @param {string} shop
 */
export async function getShopSubscription(shop) {
  try {
    return await prisma.shopSubscription.findUnique({ where: { shop } });
  } catch (error) {
    console.error("getShopSubscription failed", error);
    return null;
  }
}

/**
 * Upsert shop subscription row.
 * @param {string} shop
 * @param {object} data
 */
export async function upsertShopSubscription(shop, data) {
  return prisma.shopSubscription.upsert({
    where: { shop },
    create: {
      shop,
      planCode: data.planCode || PLAN_CODES.FREE,
      status: data.status || "RESTRICTED",
      billingCycle: data.billingCycle || BILLING_INTERVAL.NONE,
      priceAmount: data.priceAmount ?? null,
      currencyCode: data.currencyCode || "USD",
      shopifySubscriptionId: data.shopifySubscriptionId || null,
      subscriptionName: data.subscriptionName || null,
      isTest: Boolean(data.isTest),
      currentPeriodEnd: data.currentPeriodEnd || null,
      cancelledAt: data.cancelledAt || null,
      shopPlanName: data.shopPlanName || null,
      isDevelopmentStore: Boolean(data.isDevelopmentStore),
      isShopifyPlus: Boolean(data.isShopifyPlus),
    },
    update: {
      planCode: data.planCode ?? undefined,
      status: data.status ?? undefined,
      billingCycle: data.billingCycle ?? undefined,
      priceAmount: data.priceAmount !== undefined ? data.priceAmount : undefined,
      currencyCode: data.currencyCode ?? undefined,
      shopifySubscriptionId:
        data.shopifySubscriptionId !== undefined
          ? data.shopifySubscriptionId
          : undefined,
      subscriptionName:
        data.subscriptionName !== undefined ? data.subscriptionName : undefined,
      isTest: data.isTest !== undefined ? Boolean(data.isTest) : undefined,
      currentPeriodEnd:
        data.currentPeriodEnd !== undefined ? data.currentPeriodEnd : undefined,
      cancelledAt: data.cancelledAt !== undefined ? data.cancelledAt : undefined,
      shopPlanName: data.shopPlanName ?? undefined,
      isDevelopmentStore:
        data.isDevelopmentStore !== undefined
          ? Boolean(data.isDevelopmentStore)
          : undefined,
      isShopifyPlus:
        data.isShopifyPlus !== undefined
          ? Boolean(data.isShopifyPlus)
          : undefined,
    },
  });
}

/**
 * Activate a no-charge plan (Free or Developer). No Shopify Billing API call.
 * @param {string} shop
 * @param {string} planCode
 * @param {{ shopPlanName?: string|null, isDevelopmentStore?: boolean, isShopifyPlus?: boolean }} [meta]
 */
export async function activateNoChargePlan(shop, planCode, meta = {}) {
  const code =
    planCode === PLAN_CODES.DEVELOPER
      ? PLAN_CODES.DEVELOPER
      : PLAN_CODES.FREE;
  const plan = PLANS[code];

  return upsertShopSubscription(shop, {
    planCode: code,
    status: "ACTIVE",
    billingCycle: BILLING_INTERVAL.NONE,
    priceAmount: 0,
    currencyCode: "USD",
    shopifySubscriptionId: null,
    subscriptionName: plan.name,
    isTest: false,
    currentPeriodEnd: null,
    cancelledAt: null,
    shopPlanName: meta.shopPlanName || null,
    isDevelopmentStore: Boolean(meta.isDevelopmentStore),
    isShopifyPlus: Boolean(meta.isShopifyPlus),
  });
}

/**
 * Activate Free plan for any Shopify store (no Billing API charge).
 * @param {string} shop
 * @param {{ shopPlanName?: string|null, isDevelopmentStore?: boolean, isShopifyPlus?: boolean }} [meta]
 */
export async function activateFreePlan(shop, meta = {}) {
  return activateNoChargePlan(shop, PLAN_CODES.FREE, meta);
}

/**
 * Activate Developer plan for development stores (no Billing API charge).
 * @param {string} shop
 * @param {{ shopPlanName?: string|null, isDevelopmentStore?: boolean, isShopifyPlus?: boolean }} [meta]
 */
export async function activateDeveloperPlan(shop, meta = {}) {
  return activateNoChargePlan(shop, PLAN_CODES.DEVELOPER, {
    ...meta,
    isDevelopmentStore: true,
  });
}

/**
 * After paid cancel: development → Developer, all other stores → Free (ACTIVE).
 * @param {string} shop
 * @param {{ isDevelopmentStore?: boolean, shopPlanName?: string, isShopifyPlus?: boolean }} context
 */
export async function applyPostCancelState(shop, context = {}) {
  const tier = context.isDevelopmentStore
    ? "development"
    : context.isShopifyPlus
      ? "plus"
      : "standard";
  const planCode = defaultNoChargePlan(tier);

  return activateNoChargePlan(shop, planCode, {
    shopPlanName: context.shopPlanName,
    isDevelopmentStore: Boolean(context.isDevelopmentStore),
    isShopifyPlus: Boolean(context.isShopifyPlus),
  });
}

/**
 * Clear subscription data on app uninstall.
 * @param {string} shop
 */
export async function deleteShopSubscription(shop) {
  return prisma.shopSubscription.deleteMany({ where: { shop } });
}

/**
 * Public serializable subscription summary for loaders.
 * @param {import("@prisma/client").ShopSubscription|null} record
 */
export function toSubscriptionSummary(record) {
  if (!record) {
    return {
      planCode: null,
      planName: null,
      status: "RESTRICTED",
      billingCycle: "NONE",
      priceAmount: null,
      currencyCode: "USD",
      isTest: false,
      currentPeriodEnd: null,
      cancelledAt: null,
      shopifySubscriptionId: null,
      subscriptionName: null,
      features: getPlanFeatures(null),
      hasAccess: false,
    };
  }

  const planCode = record.planCode;
  const plan = getPlanFeatures(planCode);
  const hasAccess = record.status === "ACTIVE";

  return {
    planCode,
    planName: planDisplayName(planCode, record.subscriptionName),
    status: record.status,
    billingCycle: record.billingCycle,
    priceAmount:
      record.priceAmount != null ? Number(record.priceAmount) : null,
    currencyCode: record.currencyCode || "USD",
    isTest: record.isTest,
    currentPeriodEnd: record.currentPeriodEnd
      ? record.currentPeriodEnd.toISOString()
      : null,
    cancelledAt: record.cancelledAt ? record.cancelledAt.toISOString() : null,
    shopifySubscriptionId: record.shopifySubscriptionId,
    subscriptionName: record.subscriptionName,
    shopPlanName: record.shopPlanName,
    isDevelopmentStore: record.isDevelopmentStore,
    isShopifyPlus: record.isShopifyPlus,
    features: plan,
    hasAccess,
  };
}
