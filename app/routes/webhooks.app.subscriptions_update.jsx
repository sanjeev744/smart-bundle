import { authenticate } from "../shopify.server";
import {
  applyPostCancelState,
  getShopSubscription,
  upsertShopSubscription,
} from "../models/subscription.server";
import { parseBillingPlanName } from "../billing/plans";
import { BILLING_INTERVAL } from "../billing/plans";
import { invalidateShopAccessCache } from "../services/billing.server";

/**
 * Keep local subscription state in sync when Shopify billing changes
 * (approve, decline, cancel, expire, etc.).
 *
 * Payload shape (REST): { app_subscription: { admin_graphql_api_id, name, status, ... } }
 */
export const action = async ({ request }) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  try {
    const appSubscription = payload?.app_subscription || payload || {};
    const status = String(appSubscription.status || "").toUpperCase();
    const name = appSubscription.name || null;
    const id =
      appSubscription.admin_graphql_api_id ||
      appSubscription.admin_graphql_api_subscription_id ||
      appSubscription.id ||
      null;
    const existing = await getShopSubscription(shop);

    if (status === "ACTIVE") {
      const parsed = parseBillingPlanName(name);
      if (parsed) {
        await upsertShopSubscription(shop, {
          planCode: parsed.planCode,
          status: "ACTIVE",
          billingCycle: parsed.billingCycle,
          priceAmount: parsed.priceAmount,
          currencyCode: "USD",
          shopifySubscriptionId: id ? String(id) : null,
          subscriptionName: name,
          isTest: Boolean(appSubscription.test),
          currentPeriodEnd: appSubscription.current_period_end
            ? new Date(appSubscription.current_period_end)
            : null,
          cancelledAt: null,
          shopPlanName: existing?.shopPlanName || null,
          isDevelopmentStore: Boolean(existing?.isDevelopmentStore),
          isShopifyPlus: Boolean(existing?.isShopifyPlus),
        });
      }
      invalidateShopAccessCache(shop);
      return new Response();
    }

    // Cancelled / declined / expired / frozen — drop paid access
    if (
      ["CANCELLED", "CANCELED", "DECLINED", "EXPIRED", "FROZEN"].includes(status)
    ) {
      await applyPostCancelState(shop, {
        isDevelopmentStore: Boolean(existing?.isDevelopmentStore),
        shopPlanName: existing?.shopPlanName,
        isShopifyPlus: Boolean(existing?.isShopifyPlus),
      });
      invalidateShopAccessCache(shop);
      return new Response();
    }

    if (status === "PENDING") {
      await upsertShopSubscription(shop, {
        planCode: existing?.planCode || "FREE",
        status: "PENDING",
        billingCycle: existing?.billingCycle || BILLING_INTERVAL.NONE,
        shopifySubscriptionId: id ? String(id) : existing?.shopifySubscriptionId,
        subscriptionName: name || existing?.subscriptionName,
        shopPlanName: existing?.shopPlanName,
        isDevelopmentStore: Boolean(existing?.isDevelopmentStore),
        isShopifyPlus: Boolean(existing?.isShopifyPlus),
      });
      invalidateShopAccessCache(shop);
    }
  } catch (error) {
    console.error("app_subscriptions/update handler failed", error);
  }

  return new Response();
};
