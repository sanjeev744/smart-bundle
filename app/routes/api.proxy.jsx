import { json } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import {
  getActiveBundleForStorefront,
  toStorefrontBundlePayload,
  getActiveStorefrontCatalog,
} from "../models/bundle.server";
import {
  getShopSubscription,
  toSubscriptionSummary,
} from "../models/subscription.server";
import { getPublicWidgetSettings } from "../models/widgetSettings.server";
import { getPlanFeatures } from "../billing/plans";

/**
 * Flexible app proxy root – handles /apps/smart-bundle/*
 * Shopify app proxy maps prefix/subpath to this base URL path.
 */
export const loader = async ({ request }) => {
  const url = new URL(request.url);
  const path = url.searchParams.get("path") || "";
  const segments = path.split("/").filter(Boolean);
  const resource = segments[0] || url.pathname.split("/").pop();

  if (resource === "bundle" || url.searchParams.get("id")) {
    return handleBundle(request, url);
  }

  return json(
    {
      ok: true,
      app: "Smart Bundle",
      endpoints: {
        bundle: "/apps/smart-bundle/bundle?id=BUNDLE_GROUP_ID",
      },
    },
    { headers: corsHeaders(request) },
  );
};

async function handleBundle(request, url) {
  const bundleId =
    url.searchParams.get("id") || url.searchParams.get("bundle_id");
  let shop = url.searchParams.get("shop") || "";

  try {
    const { session } = await authenticate.public.appProxy(request);
    if (session?.shop) shop = session.shop;
  } catch {
    // allow graceful degradation
  }

  if (!shop || !bundleId) {
    return json(
      { error: "Missing shop or bundle id" },
      { status: 400, headers: corsHeaders(request) },
    );
  }

  let subRecord = null;
  try {
    subRecord = await getShopSubscription(shop);
  } catch (error) {
    console.error("subscription lookup failed", error);
  }
  const subscription = toSubscriptionSummary(subRecord);
  if (!subscription.hasAccess) {
    return json(
      { error: "Subscription inactive", bundle: null },
      { status: 403, headers: corsHeaders(request) },
    );
  }

  const features = getPlanFeatures(subscription.planCode);

  const bundle = await getActiveBundleForStorefront(shop, bundleId);
  if (!bundle) {
    return json(
      { error: "Bundle not found or inactive", bundle: null },
      { status: 404, headers: corsHeaders(request) },
    );
  }

  if (features.maxBundleGroups != null) {
    const allowed = await getActiveStorefrontCatalog(shop, features);
    if (!allowed[bundle.id]) {
      return json(
        {
          error: "Bundle exceeds your plan limit",
          bundle: null,
        },
        { status: 403, headers: corsHeaders(request) },
      );
    }
  }

  let widgetSettings = null;
  try {
    widgetSettings = await getPublicWidgetSettings(shop);
  } catch (error) {
    console.error("widget settings load failed", error);
  }

  if (widgetSettings && widgetSettings.enabled === false) {
    return json(
      { error: "Widget disabled", bundle: null },
      { status: 403, headers: corsHeaders(request) },
    );
  }

  return json(
    {
      bundle: toStorefrontBundlePayload(bundle, {
        maxProductsPerBundle: features.maxProductsPerBundle,
      }),
      widgetSettings,
    },
    {
      headers: {
        ...corsHeaders(request),
        "Cache-Control": "public, max-age=30",
      },
    },
  );
}

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

export const options = async ({ request }) =>
  new Response(null, { status: 204, headers: corsHeaders(request) });
