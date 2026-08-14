import "@shopify/shopify-app-remix/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  BillingInterval,
  shopifyApp,
} from "@shopify/shopify-app-remix/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import prisma from "./db.server";
import { BILLING_PLAN_NAMES } from "./billing/plans";
import { ensureAutomaticBundleDiscount } from "./services/discount.server";

/**
 * Prefer a real app URL. `example.com` placeholders break the Shopify Admin
 * embedded iframe (app "installed" but blank / not loading).
 */
function resolveAppUrl() {
  const candidates = [
    process.env.SHOPIFY_APP_URL,
    process.env.HOST,
    process.env.APP_URL,
  ].filter(Boolean);

  for (const candidate of candidates) {
    const url = String(candidate).trim().replace(/\/$/, "");
    if (!url) continue;
    if (/example\.com/i.test(url)) continue;
    return url;
  }
  return "";
}

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.January25,
  scopes: process.env.SCOPES?.split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  appUrl: resolveAppUrl(),
  authPathPrefix: "/auth",
  sessionStorage: new PrismaSessionStorage(prisma, {
    tableName: "session",
    // Fail faster if MySQL is down (was ~9s of retries before)
    connectionRetries: 2,
    connectionRetryIntervalMs: 500,
  }),
  // Public / multi-store installs (Custom distribution in Partners still allows install links)
  distribution: AppDistribution.AppStore,
  billing: {
    [BILLING_PLAN_NAMES.GROWTH_MONTHLY]: {
      lineItems: [
        {
          amount: 9.99,
          currencyCode: "USD",
          interval: BillingInterval.Every30Days,
        },
      ],
    },
    [BILLING_PLAN_NAMES.GROWTH_YEARLY]: {
      lineItems: [
        {
          amount: 99.99,
          currencyCode: "USD",
          interval: BillingInterval.Annual,
        },
      ],
    },
    [BILLING_PLAN_NAMES.PROFESSIONAL_MONTHLY]: {
      lineItems: [
        {
          amount: 19.99,
          currencyCode: "USD",
          interval: BillingInterval.Every30Days,
        },
      ],
    },
    [BILLING_PLAN_NAMES.PROFESSIONAL_YEARLY]: {
      lineItems: [
        {
          amount: 199.99,
          currencyCode: "USD",
          interval: BillingInterval.Annual,
        },
      ],
    },
  },
  future: {
    unstable_newEmbeddedAuthStrategy: true,
    expiringOfflineAccessTokens: true,
  },
  hooks: {
    afterAuth: async ({ session, admin }) => {
      const shop = session?.shop || "unknown";
      // Per-shop webhooks (uninstall, scopes, billing) — required every install
      try {
        await shopify.registerWebhooks({ session });
      } catch (error) {
        console.error(
          `afterAuth: registerWebhooks failed for ${shop}:`,
          error?.message || String(error),
        );
      }
      try {
        await ensureAutomaticBundleDiscount(admin);
      } catch (error) {
        console.error(
          `afterAuth: ensureAutomaticBundleDiscount failed for ${shop}:`,
          error?.message || String(error),
        );
      }
    },
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

export default shopify;
export const apiVersion = ApiVersion.January25;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
export { BILLING_PLAN_NAMES };
