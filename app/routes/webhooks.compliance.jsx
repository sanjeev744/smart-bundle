import { authenticate } from "../shopify.server";
import db from "../db.server";
import { deleteShopSubscription } from "../models/subscription.server";

/**
 * Mandatory App Store compliance webhooks.
 * URI in shopify.app.toml: /webhooks/compliance
 *
 * Automated Partner checks require:
 * - Endpoint registered via compliance_topics in TOML + `shopify app deploy`
 * - Invalid HMAC → HTTP 401
 * - Valid webhook → HTTP 200
 * - application_url must be a live HTTPS host (not example.com)
 */
export const action = async ({ request }) => {
  try {
    const { topic, shop, payload } = await authenticate.webhook(request);

    console.log(`Received compliance webhook ${topic} for ${shop}`);

    switch (String(topic || "").toUpperCase()) {
      case "CUSTOMERS_DATA_REQUEST":
        console.log("customers/data_request acknowledged", {
          shop,
          shop_id: payload?.shop_id,
          customer_id: payload?.customer?.id,
        });
        break;

      case "CUSTOMERS_REDACT":
        console.log("customers/redact acknowledged", {
          shop,
          shop_id: payload?.shop_id,
          customer_id: payload?.customer?.id,
        });
        break;

      case "SHOP_REDACT":
        await eraseShopData(shop || payload?.shop_domain);
        break;

      default:
        console.warn("Unhandled compliance webhook topic", topic);
        break;
    }

    return new Response(null, { status: 200 });
  } catch (error) {
    // authenticate.webhook throws Response(401) for invalid HMAC — must rethrow
    if (error instanceof Response) {
      throw error;
    }
    console.error("Compliance webhook handler error", error);
    // Still acknowledge so Shopify does not keep retrying on app bugs
    return new Response(null, { status: 200 });
  }
};

/** Reject non-POST probes cleanly */
export const loader = async () =>
  new Response("Method not allowed", { status: 405 });

async function eraseShopData(shop) {
  const domain = String(shop || "").trim();
  if (!domain) return;

  try {
    await deleteShopSubscription(domain);
  } catch (error) {
    console.error("shop/redact subscription cleanup failed", error);
  }

  try {
    await db.shopWidgetSettings.deleteMany({ where: { shop: domain } });
  } catch (error) {
    console.error("shop/redact widget settings cleanup failed", error);
  }

  try {
    await db.bundleDisplayProduct.deleteMany({ where: { shop: domain } });
    await db.bundleGroup.deleteMany({ where: { shop: domain } });
  } catch (error) {
    console.error("shop/redact bundle cleanup failed", error);
  }

  try {
    await db.session.deleteMany({ where: { shop: domain } });
  } catch (error) {
    console.error("shop/redact session cleanup failed", error);
  }

  console.log(`shop/redact completed for ${domain}`);
}
