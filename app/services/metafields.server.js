import {
  getActiveStorefrontCatalog,
  getStorefrontDisplayMap,
  getHomepageBundles,
  getCustomPageBundleOptions,
} from "../models/bundle.server";
import {
  getShopSubscription,
  toSubscriptionSummary,
} from "../models/subscription.server";
import { getPlanFeatures, getRestrictedFeatures } from "../billing/plans";
import prisma from "../db.server";

/**
 * Ensures the product metafield definition smart_bundle.bundle_group exists
 * so merchants can assign a Bundle Group from Product Admin.
 * Optionally syncs choices from active bundle groups for a native dropdown.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {Array<{label: string, value: string}>} [choices]
 */
export async function ensureBundleMetafieldDefinition(admin, choices = []) {
  const existing = await admin.graphql(
    `#graphql
    query BundleMetafieldDefinition {
      metafieldDefinitions(
        first: 1
        ownerType: PRODUCT
        namespace: "smart_bundle"
        key: "bundle_group"
      ) {
        nodes {
          id
          name
          namespace
          key
        }
      }
    }`,
  );

  const existingJson = await existing.json();
  const definition = existingJson?.data?.metafieldDefinitions?.nodes?.[0];

  const validations =
    choices.length > 0
      ? [
          {
            name: "choices",
            value: JSON.stringify(choices.map((c) => c.value)),
          },
        ]
      : undefined;

  if (!definition) {
    const response = await admin.graphql(
      `#graphql
      mutation CreateBundleMetafieldDefinition($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition {
            id
            name
            namespace
            key
          }
          userErrors {
            field
            message
          }
        }
      }`,
      {
        variables: {
          definition: {
            name: "Smart Bundle Group",
            namespace: "smart_bundle",
            key: "bundle_group",
            description:
              "Select a Smart Bundle Group for this product. The storefront widget loads the matching active bundle.",
            type: "single_line_text_field",
            ownerType: "PRODUCT",
            pin: true,
            access: {
              storefront: "PUBLIC_READ",
            },
            ...(validations ? { validations } : {}),
          },
        },
      },
    );

    const json = await response.json();
    const errors = json?.data?.metafieldDefinitionCreate?.userErrors;
    if (errors?.length) {
      console.error("Metafield definition errors:", errors);
    }
    return json?.data?.metafieldDefinitionCreate?.createdDefinition || null;
  }

  // Keep product-admin choices + storefront access in sync
  if (definition.id) {
    try {
      await admin.graphql(
        `#graphql
        mutation UpdateBundleMetafieldDefinition($definition: MetafieldDefinitionUpdateInput!) {
          metafieldDefinitionUpdate(definition: $definition) {
            updatedDefinition { id }
            userErrors { field message }
          }
        }`,
        {
          variables: {
            definition: {
              id: definition.id,
              access: { storefront: "PUBLIC_READ" },
              ...(validations ? { validations } : {}),
            },
          },
        },
      );
    } catch (error) {
      console.error("Failed to update metafield definition", error);
    }
  }

  return definition;
}

/**
 * Assign bundle group id to a product via metafield.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} productGid
 * @param {string} bundleGroupId
 */
export async function setProductBundleMetafield(admin, productGid, bundleGroupId) {
  const response = await admin.graphql(
    `#graphql
    mutation SetProductBundleMetafield($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields {
          id
          namespace
          key
          value
        }
        userErrors {
          field
          message
        }
      }
    }`,
    {
      variables: {
        metafields: [
          {
            ownerId: productGid,
            namespace: "smart_bundle",
            key: "bundle_group",
            type: "single_line_text_field",
            value: String(bundleGroupId),
          },
        ],
      },
    },
  );

  return response.json();
}

/**
 * Ensure shop-level JSON catalog metafield exists (storefront readable).
 * Used so product pages can render bundles without depending on the app proxy/tunnel.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 */
export async function ensureCatalogMetafieldDefinition(admin) {
  const existing = await admin.graphql(
    `#graphql
    query CatalogMetafieldDefinition {
      metafieldDefinitions(
        first: 1
        ownerType: SHOP
        namespace: "smart_bundle"
        key: "catalog"
      ) {
        nodes { id }
      }
    }`,
  );
  const existingJson = await existing.json();
  const definition = existingJson?.data?.metafieldDefinitions?.nodes?.[0];
  if (definition?.id) {
    // Ensure storefront can read catalog (definitions may predate PUBLIC_READ)
    try {
      await admin.graphql(
        `#graphql
        mutation UpdateCatalogMetafieldAccess($definition: MetafieldDefinitionUpdateInput!) {
          metafieldDefinitionUpdate(definition: $definition) {
            userErrors { field message }
          }
        }`,
        {
          variables: {
            definition: {
              id: definition.id,
              access: { storefront: "PUBLIC_READ" },
            },
          },
        },
      );
    } catch (error) {
      console.error("Catalog metafield access update failed", error);
    }
    return definition;
  }

  const response = await admin.graphql(
    `#graphql
    mutation CreateCatalogMetafieldDefinition($definition: MetafieldDefinitionInput!) {
      metafieldDefinitionCreate(definition: $definition) {
        createdDefinition { id }
        userErrors { field message }
      }
    }`,
    {
      variables: {
        definition: {
          name: "Smart Bundle Catalog",
          namespace: "smart_bundle",
          key: "catalog",
          description:
            "JSON map of active bundle groups for the storefront widget (works without app proxy).",
          type: "json",
          ownerType: "SHOP",
          access: {
            storefront: "PUBLIC_READ",
          },
        },
      },
    },
  );
  const json = await response.json();
  if (json?.data?.metafieldDefinitionCreate?.userErrors?.length) {
    console.error(
      "Catalog metafield definition errors",
      json.data.metafieldDefinitionCreate.userErrors,
    );
  }
  return json?.data?.metafieldDefinitionCreate?.createdDefinition || null;
}

/**
 * Ensure product-level snapshot definition for liquid-first loads.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 */
export async function ensureBundleDataMetafieldDefinition(admin) {
  const existing = await admin.graphql(
    `#graphql
    query BundleDataMetafieldDefinition {
      metafieldDefinitions(
        first: 1
        ownerType: PRODUCT
        namespace: "smart_bundle"
        key: "bundle_data"
      ) {
        nodes { id }
      }
    }`,
  );
  const existingJson = await existing.json();
  const definition = existingJson?.data?.metafieldDefinitions?.nodes?.[0];
  if (definition?.id) {
    try {
      await admin.graphql(
        `#graphql
        mutation UpdateBundleDataMetafieldAccess($definition: MetafieldDefinitionUpdateInput!) {
          metafieldDefinitionUpdate(definition: $definition) {
            userErrors { field message }
          }
        }`,
        {
          variables: {
            definition: {
              id: definition.id,
              access: { storefront: "PUBLIC_READ" },
            },
          },
        },
      );
    } catch (error) {
      console.error("Bundle data metafield access update failed", error);
    }
    return definition;
  }

  const response = await admin.graphql(
    `#graphql
    mutation CreateBundleDataMetafieldDefinition($definition: MetafieldDefinitionInput!) {
      metafieldDefinitionCreate(definition: $definition) {
        createdDefinition { id }
        userErrors { field message }
      }
    }`,
    {
      variables: {
        definition: {
          name: "Smart Bundle Data",
          namespace: "smart_bundle",
          key: "bundle_data",
          description:
            "JSON snapshot of the assigned Smart Bundle for storefront rendering.",
          type: "json",
          ownerType: "PRODUCT",
          access: {
            storefront: "PUBLIC_READ",
          },
        },
      },
    },
  );
  const json = await response.json();
  if (json?.data?.metafieldDefinitionCreate?.userErrors?.length) {
    console.error(
      "Bundle data metafield definition errors",
      json.data.metafieldDefinitionCreate.userErrors,
    );
  }
  return json?.data?.metafieldDefinitionCreate?.createdDefinition || null;
}

/**
 * Ensure shop-level display_map metafield (product id → winning bundle id).
 * Used for manual product assignment without product metafields.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 */
export async function ensureDisplayMapMetafieldDefinition(admin) {
  const existing = await admin.graphql(
    `#graphql
    query DisplayMapMetafieldDefinition {
      metafieldDefinitions(
        first: 1
        ownerType: SHOP
        namespace: "smart_bundle"
        key: "display_map"
      ) {
        nodes { id }
      }
    }`,
  );
  const existingJson = await existing.json();
  const definition = existingJson?.data?.metafieldDefinitions?.nodes?.[0];
  if (definition?.id) {
    try {
      await admin.graphql(
        `#graphql
        mutation UpdateDisplayMapMetafieldAccess($definition: MetafieldDefinitionUpdateInput!) {
          metafieldDefinitionUpdate(definition: $definition) {
            userErrors { field message }
          }
        }`,
        {
          variables: {
            definition: {
              id: definition.id,
              access: { storefront: "PUBLIC_READ" },
            },
          },
        },
      );
    } catch (error) {
      console.error("Display map metafield access update failed", error);
    }
    return definition;
  }

  const response = await admin.graphql(
    `#graphql
    mutation CreateDisplayMapMetafieldDefinition($definition: MetafieldDefinitionInput!) {
      metafieldDefinitionCreate(definition: $definition) {
        createdDefinition { id }
        userErrors { field message }
      }
    }`,
    {
      variables: {
        definition: {
          name: "Smart Bundle Display Map",
          namespace: "smart_bundle",
          key: "display_map",
          description:
            "JSON map of Shopify product IDs to Bundle Group IDs for manual display assignment (no product metafields required).",
          type: "json",
          ownerType: "SHOP",
          access: {
            storefront: "PUBLIC_READ",
          },
        },
      },
    },
  );
  const json = await response.json();
  if (json?.data?.metafieldDefinitionCreate?.userErrors?.length) {
    console.error(
      "Display map metafield definition errors",
      json.data.metafieldDefinitionCreate.userErrors,
    );
  }
  return json?.data?.metafieldDefinitionCreate?.createdDefinition || null;
}

/**
 * Throttled non-blocking catalog publish (dashboard / open-bundle).
 * Mutations still call publishStorefrontCatalog directly so saves stay fresh.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} shop
 * @param {{ force?: boolean, minIntervalMs?: number }} [options]
 */
const lastBackgroundPublishAt = new Map();

export function scheduleStorefrontCatalogPublish(admin, shop, options = {}) {
  const key = String(shop || "").toLowerCase();
  if (!admin || !key) return;
  const minInterval = options.minIntervalMs ?? 3 * 60 * 1000;
  const last = lastBackgroundPublishAt.get(key) || 0;
  if (!options.force && Date.now() - last < minInterval) return;

  void publishStorefrontCatalog(admin, shop)
    .then(() => {
      lastBackgroundPublishAt.set(key, Date.now());
    })
    .catch((error) => {
      // Allow retry soon after failure
      lastBackgroundPublishAt.delete(key);
      console.error("scheduleStorefrontCatalogPublish failed", error);
    });
}

/**
 * Publish all active bundles to shop.metafields.smart_bundle.catalog,
 * display map for manual assignments, and product snapshots for metafield mode.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} shop
 */
export async function publishStorefrontCatalog(admin, shop) {
  let features = getRestrictedFeatures();
  try {
    const sub = await getShopSubscription(shop);
    const summary = toSubscriptionSummary(sub);
    features = summary.hasAccess
      ? getPlanFeatures(summary.planCode)
      : getRestrictedFeatures();
  } catch (error) {
    console.error("publishStorefrontCatalog plan lookup failed", error);
  }

  let catalog = {};
  let displayMap = {};
  let homepage = [];
  let bundleOptions = [];

  if (features.planCode) {
    const [cat, map, home, opts] = await Promise.all([
      getActiveStorefrontCatalog(shop, features),
      getStorefrontDisplayMap(shop),
      getHomepageBundles(shop, features),
      getCustomPageBundleOptions(shop),
    ]);
    catalog = cat || {};
    const allowedIds = new Set(Object.keys(catalog));
    displayMap = {};
    for (const [pid, entry] of Object.entries(map || {})) {
      if (entry?.bundleId && allowedIds.has(entry.bundleId)) {
        displayMap[pid] = entry;
      }
    }
    homepage = (home || []).filter((b) => b?.id && allowedIds.has(b.id));
    bundleOptions = (opts || []).filter((o) => o?.id && allowedIds.has(o.id));
  }

  try {
    await ensureCatalogMetafieldDefinition(admin);
    await ensureBundleDataMetafieldDefinition(admin);
    await ensureDisplayMapMetafieldDefinition(admin);
    await ensureHomepageMetafieldDefinition(admin);
    await ensureBundleOptionsMetafieldDefinition(admin);
    await ensureJsonShopMetafield(
      admin,
      "published_products",
      "Smart Bundle Published Products",
      "Product GIDs that currently have Smart Bundle product metafields (for cleanup).",
    );
  } catch (error) {
    console.error("Failed ensuring catalog metafield definitions", error);
  }

  // Resolve shop GID
  const shopRes = await admin.graphql(
    `#graphql
    query ShopId {
      shop { id }
    }`,
  );
  const shopJson = await shopRes.json();
  const shopGid = shopJson?.data?.shop?.id;
  if (!shopGid) {
    console.error("Could not resolve shop GID for catalog publish");
    return { ok: false, catalog, displayMap, homepage };
  }

  const setShop = await admin.graphql(
    `#graphql
    mutation SetShopBundleCatalogAndMap($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors { field message }
      }
    }`,
    {
      variables: {
        metafields: [
          {
            ownerId: shopGid,
            namespace: "smart_bundle",
            key: "catalog",
            type: "json",
            value: JSON.stringify(catalog || {}),
          },
          {
            ownerId: shopGid,
            namespace: "smart_bundle",
            key: "display_map",
            type: "json",
            value: JSON.stringify(displayMap || {}),
          },
          {
            ownerId: shopGid,
            namespace: "smart_bundle",
            key: "homepage",
            type: "json",
            value: JSON.stringify(homepage || []),
          },
          {
            ownerId: shopGid,
            namespace: "smart_bundle",
            key: "bundle_options",
            type: "json",
            value: JSON.stringify(bundleOptions || []),
          },
        ],
      },
    },
  );
  const setShopJson = await setShop.json();
  if (setShopJson?.data?.metafieldsSet?.userErrors?.length) {
    console.error(
      "Failed to set shop catalog/display map metafields",
      setShopJson.data.metafieldsSet.userErrors,
    );
  }

  // Write product snapshots for product-page eligible groups only
  let metafieldGroups = await prisma.bundleGroup.findMany({
    where: {
      shop,
      status: "Active",
      displayEnabled: true,
      showOnProductPage: true,
      assignmentMethod: "metafield",
    },
    include: { products: { orderBy: { sortOrder: "asc" } } },
  });
  const allowedCatalogIds = new Set(Object.keys(catalog || {}));
  metafieldGroups = metafieldGroups.filter((g) => allowedCatalogIds.has(g.id));
  if (features.maxProductsPerBundle != null) {
    const maxP = Number(features.maxProductsPerBundle);
    metafieldGroups = metafieldGroups.map((g) => ({
      ...g,
      products: (g.products || []).slice(0, maxP),
    }));
  }

  const metafields = [];
  /** @type {Set<string>} product GIDs that should keep smart_bundle metafields after this publish */
  const targetProductGids = new Set();
  const seenProductKeys = new Set();

  const toProductGid = (productGid) => {
    if (!productGid) return "";
    return String(productGid).startsWith("gid://")
      ? String(productGid)
      : `gid://shopify/Product/${String(productGid).split("/").pop()}`;
  };

  const pushProductSnapshot = (productGid, bundleId, payload) => {
    if (!productGid || !payload || !bundleId) return;
    const gid = toProductGid(productGid);
    if (!gid) return;
    const key = `${gid}:${bundleId}`;
    if (seenProductKeys.has(key)) return;
    seenProductKeys.add(key);
    targetProductGids.add(gid);
    const snapshot = JSON.stringify(payload);
    metafields.push({
      ownerId: gid,
      namespace: "smart_bundle",
      key: "bundle_group",
      type: "single_line_text_field",
      value: String(bundleId),
    });
    metafields.push({
      ownerId: gid,
      namespace: "smart_bundle",
      key: "bundle_data",
      type: "json",
      value: snapshot,
    });
  };

  for (const group of metafieldGroups) {
    const payload = catalog[group.id];
    if (!payload) continue;
    for (const p of group.products || []) {
      pushProductSnapshot(p.shopifyProductId, group.id, payload);
    }
  }

  const displayRows = await prisma.bundleDisplayProduct.findMany({
    where: {
      shop,
      bundleGroup: {
        shop,
        status: "Active",
        displayEnabled: true,
        assignmentMethod: "manual",
        showOnProductPage: true,
      },
    },
    select: {
      shopifyProductId: true,
      bundleGroupId: true,
    },
  });

  for (const row of displayRows) {
    const payload = catalog[row.bundleGroupId];
    if (!payload?.products?.length) continue;
    const numericId = String(row.shopifyProductId).includes("/")
      ? String(row.shopifyProductId).split("/").pop()
      : String(row.shopifyProductId);
    const winner = displayMap?.[numericId];
    if (winner && winner.bundleId !== row.bundleGroupId) continue;
    pushProductSnapshot(row.shopifyProductId, row.bundleGroupId, payload);
  }

  // Remove stale product metafields so widgets stop showing on unassigned PDPs
  try {
    await clearStaleProductBundleMetafields(
      admin,
      shopGid,
      Array.from(targetProductGids),
    );
  } catch (error) {
    console.error("Failed clearing stale product bundle metafields", error);
  }

  for (let i = 0; i < metafields.length; i += 20) {
    const chunk = metafields.slice(i, i + 20);
    try {
      const res = await admin.graphql(
        `#graphql
        mutation SetProductBundleSnapshots($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            userErrors { field message }
          }
        }`,
        { variables: { metafields: chunk } },
      );
      const json = await res.json();
      if (json?.data?.metafieldsSet?.userErrors?.length) {
        console.error(
          "Product snapshot publish errors",
          json.data.metafieldsSet.userErrors,
        );
      }
    } catch (error) {
      console.error("Product snapshot batch failed", error);
    }
  }

  return {
    ok: true,
    catalog,
    displayMap,
    homepage,
    bundleOptions,
    productWrites: metafields.length,
    productTargets: targetProductGids.size,
  };
}

/**
 * Delete smart_bundle product metafields for products no longer assigned.
 * Tracks last published product GIDs on shop.metafields.smart_bundle.published_products.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} shopGid
 * @param {string[]} currentGids
 */
async function clearStaleProductBundleMetafields(admin, shopGid, currentGids) {
  const current = new Set((currentGids || []).filter(Boolean));

  let previous = [];
  try {
    const prevRes = await admin.graphql(
      `#graphql
      query ShopPublishedBundleProducts($id: ID!) {
        shop {
          metafield(namespace: "smart_bundle", key: "published_products") {
            value
          }
        }
      }`,
      { variables: { id: shopGid } },
    );
    const prevJson = await prevRes.json();
    const raw = prevJson?.data?.shop?.metafield?.value;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) previous = parsed.map(String);
    }
  } catch (error) {
    console.error("Could not read published_products metafield", error);
  }

  const stale = previous.filter((gid) => !current.has(gid));
  if (stale.length) {
    const identifiers = [];
    for (const ownerId of stale) {
      identifiers.push({
        ownerId,
        namespace: "smart_bundle",
        key: "bundle_group",
      });
      identifiers.push({
        ownerId,
        namespace: "smart_bundle",
        key: "bundle_data",
      });
    }
    for (let i = 0; i < identifiers.length; i += 20) {
      const chunk = identifiers.slice(i, i + 20);
      try {
        const delRes = await admin.graphql(
          `#graphql
          mutation DeleteStaleBundleMetafields($metafields: [MetafieldIdentifierInput!]!) {
            metafieldsDelete(metafields: $metafields) {
              deletedMetafields { key namespace ownerId }
              userErrors { field message }
            }
          }`,
          { variables: { metafields: chunk } },
        );
        const delJson = await delRes.json();
        if (delJson?.data?.metafieldsDelete?.userErrors?.length) {
          console.error(
            "metafieldsDelete errors",
            delJson.data.metafieldsDelete.userErrors,
          );
        }
      } catch (error) {
        console.error("metafieldsDelete batch failed", error);
      }
    }
  }

  // Persist current target list for the next publish
  try {
    await admin.graphql(
      `#graphql
      mutation SetPublishedProductsList($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors { field message }
        }
      }`,
      {
        variables: {
          metafields: [
            {
              ownerId: shopGid,
              namespace: "smart_bundle",
              key: "published_products",
              type: "json",
              value: JSON.stringify(Array.from(current)),
            },
          ],
        },
      },
    );
  } catch (error) {
    console.error("Failed saving published_products list", error);
  }
}

/**
 * Shop-level homepage bundles list.
 */
export async function ensureHomepageMetafieldDefinition(admin) {
  return ensureJsonShopMetafield(
    admin,
    "homepage",
    "Smart Bundle Homepage",
    "Ordered JSON list of bundles enabled for the homepage theme block.",
  );
}

/**
 * Shop-level custom-page bundle options (id + title).
 */
export async function ensureBundleOptionsMetafieldDefinition(admin) {
  return ensureJsonShopMetafield(
    admin,
    "bundle_options",
    "Smart Bundle Options",
    "JSON list of active bundles available for Custom Page Bundle blocks.",
  );
}

/**
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} key
 * @param {string} name
 * @param {string} description
 */
async function ensureJsonShopMetafield(admin, key, name, description) {
  const existing = await admin.graphql(
    `#graphql
    query JsonShopMetafieldDefinition($namespace: String!, $key: String!) {
      metafieldDefinitions(
        first: 1
        ownerType: SHOP
        namespace: $namespace
        key: $key
      ) {
        nodes { id }
      }
    }`,
    { variables: { namespace: "smart_bundle", key } },
  );
  const existingJson = await existing.json();
  const definition = existingJson?.data?.metafieldDefinitions?.nodes?.[0];
  if (definition?.id) {
    try {
      await admin.graphql(
        `#graphql
        mutation UpdateJsonShopMetafieldAccess($definition: MetafieldDefinitionUpdateInput!) {
          metafieldDefinitionUpdate(definition: $definition) {
            userErrors { field message }
          }
        }`,
        {
          variables: {
            definition: {
              id: definition.id,
              access: { storefront: "PUBLIC_READ" },
            },
          },
        },
      );
    } catch (error) {
      console.error(`${key} metafield access update failed`, error);
    }
    return definition;
  }

  const response = await admin.graphql(
    `#graphql
    mutation CreateJsonShopMetafield($definition: MetafieldDefinitionInput!) {
      metafieldDefinitionCreate(definition: $definition) {
        createdDefinition { id }
        userErrors { field message }
      }
    }`,
    {
      variables: {
        definition: {
          name,
          namespace: "smart_bundle",
          key,
          description,
          type: "json",
          ownerType: "SHOP",
          access: { storefront: "PUBLIC_READ" },
        },
      },
    },
  );
  const json = await response.json();
  if (json?.data?.metafieldDefinitionCreate?.userErrors?.length) {
    console.error(
      `${key} metafield definition errors`,
      json.data.metafieldDefinitionCreate.userErrors,
    );
  }
  return json?.data?.metafieldDefinitionCreate?.createdDefinition || null;
}

/**
 * Search Shopify products for bundle picker.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} query
 */
export async function searchShopifyProducts(admin, query) {
  const q = (query || "").trim();
  const response = await admin.graphql(
    `#graphql
    query SearchProducts($query: String!) {
      products(first: 20, query: $query) {
        edges {
          node {
            id
            title
            status
            totalInventory
            tracksInventory
            featuredImage {
              url
              altText
            }
            variants(first: 50) {
              edges {
                node {
                  id
                  title
                  price
                  compareAtPrice
                  inventoryQuantity
                  image {
                    url
                  }
                  availableForSale
                }
              }
            }
          }
        }
      }
    }`,
    {
      variables: {
        query: q ? `title:*${q}*` : "status:active",
      },
    },
  );

  const json = await response.json();
  const products = (json?.data?.products?.edges || []).map(({ node }) => {
    const variants = (node.variants?.edges || []).map(({ node: v }) => ({
      id: v.id,
      title: v.title,
      price: v.price,
      compareAtPrice: v.compareAtPrice,
      inventoryQuantity: v.inventoryQuantity,
      image: v.image?.url || node.featuredImage?.url || null,
      availableForSale: v.availableForSale,
    }));
    const variantQty = variants.reduce(
      (sum, v) => sum + (Number(v.inventoryQuantity) || 0),
      0,
    );
    const totalInventory =
      node.totalInventory != null ? Number(node.totalInventory) : variantQty;
    const tracksInventory = node.tracksInventory !== false;
    const inStock =
      !tracksInventory ||
      variants.some((v) => v.availableForSale) ||
      totalInventory > 0;
    const status = String(node.status || "ACTIVE").toUpperCase();

    return {
      id: node.id,
      title: node.title,
      image: node.featuredImage?.url || null,
      status,
      statusLabel: status === "ACTIVE" ? "Active" : status === "DRAFT" ? "Draft" : status === "ARCHIVED" ? "Archived" : status,
      totalInventory,
      tracksInventory,
      inStock,
      stockLabel: inStock ? "In stock" : "Out of stock",
      variants,
    };
  });

  return products;
}
