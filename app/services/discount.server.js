/**
 * Ensure the automatic app discount for Smart Bundle is registered on the shop.
 * Uses Shopify Discount Functions (`smart-bundle-discount` extension handle).
 * Idempotent: safe if the titled discount already exists.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 */

/** Avoid dumping full Fetch Response objects into the Remix terminal. */
function logShopifyError(label, error) {
  const message =
    error?.message ||
    error?.response?.statusText ||
    (typeof error === "string" ? error : "unknown error");
  const status = error?.response?.status ?? error?.status;
  const graphQLErrors =
    error?.body?.errors ||
    error?.graphQLErrors ||
    error?.response?.body?.errors;
  console.error(
    label,
    status ? `(HTTP ${status})` : "",
    message,
    Array.isArray(graphQLErrors) && graphQLErrors.length
      ? graphQLErrors.map((e) => e.message || e).join("; ")
      : "",
  );
}

export async function ensureAutomaticBundleDiscount(admin) {
  if (!admin) return { ok: false, reason: "no-admin" };

  try {
    const existing = await findExistingAutomaticDiscount(admin);
    if (existing) {
      return { ok: true, discountId: existing, created: false };
    }

    const startsAt = new Date().toISOString();
    const response = await admin.graphql(
      `#graphql
      mutation CreateSmartBundleAutomaticDiscount($discount: DiscountAutomaticAppInput!) {
        discountAutomaticAppCreate(automaticAppDiscount: $discount) {
          automaticAppDiscount {
            discountId
            title
            status
          }
          userErrors {
            field
            message
            code
          }
        }
      }`,
      {
        variables: {
          discount: {
            title: SMART_BUNDLE_DISCOUNT_TITLE,
            functionHandle: FUNCTION_HANDLE,
            discountClasses: ["PRODUCT"],
            startsAt,
            combinesWith: {
              orderDiscounts: true,
              productDiscounts: true,
              shippingDiscounts: true,
            },
          },
        },
      },
    );

    const json = await response.json();

    // functionHandle may not exist on older Admin API — fall back to functionId
    if (json?.errors?.length) {
      console.warn(
        "discountAutomaticAppCreate GraphQL errors; trying functionId fallback",
        json.errors.map((e) => e.message || e).join("; "),
      );
      return createWithFunctionId(admin, startsAt);
    }

    const payload = json?.data?.discountAutomaticAppCreate;
    const errors = payload?.userErrors || [];
    if (errors.length) {
      if (isAlreadyExistsError(errors)) {
        return resolveExistingDiscount(admin, "already-exists");
      }
      // Missing handle / unknown field → try functionId path
      if (
        errors.some((e) =>
          /function|handle|id/i.test(String(e.message || "")),
        )
      ) {
        return createWithFunctionId(admin, startsAt);
      }
      console.error(
        "discountAutomaticAppCreate errors",
        errors.map((e) => `${e.code || ""} ${e.message || ""}`.trim()).join("; "),
      );
      return { ok: false, reason: "create-failed", errors };
    }

    return {
      ok: true,
      created: true,
      discountId: payload?.automaticAppDiscount?.discountId || null,
    };
  } catch (error) {
    logShopifyError("ensureAutomaticBundleDiscount failed", error);
    return { ok: false, reason: "exception", error: String(error?.message || error) };
  }
}

const SMART_BUNDLE_DISCOUNT_TITLE = "Smart Bundle Discount";
const FUNCTION_HANDLE = "smart-bundle-discount";

/**
 * When create says title is taken, treat as success and return existing id if found.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} reason
 */
async function resolveExistingDiscount(admin, reason) {
  const discountId = await findExistingAutomaticDiscount(admin);
  return {
    ok: true,
    created: false,
    reason,
    discountId,
  };
}

/**
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} startsAt
 */
async function createWithFunctionId(admin, startsAt) {
  const functionId = await findSmartBundleFunctionId(admin);
  if (!functionId) {
    return {
      ok: false,
      reason: "function-not-found",
      message:
        "Discount function not deployed yet. Run `shopify app deploy` (or `shopify app dev`) then re-open the app.",
    };
  }

  const response = await admin.graphql(
    `#graphql
    mutation CreateSmartBundleAutomaticDiscountById($discount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $discount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
          code
        }
      }
    }`,
    {
      variables: {
        discount: {
          title: SMART_BUNDLE_DISCOUNT_TITLE,
          functionId,
          discountClasses: ["PRODUCT"],
          startsAt,
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: true,
            shippingDiscounts: true,
          },
        },
      },
    },
  );

  const json = await response.json();
  if (json?.errors?.length) {
    // Older API without discountClasses
    return createLegacy(admin, functionId, startsAt);
  }

  const payload = json?.data?.discountAutomaticAppCreate;
  const errors = payload?.userErrors || [];
  if (errors.length) {
    if (isAlreadyExistsError(errors)) {
      return resolveExistingDiscount(admin, "already-exists");
    }
    if (errors.some((e) => /discountClasses|class/i.test(String(e.message || "")))) {
      return createLegacy(admin, functionId, startsAt);
    }
    console.error(
      "discountAutomaticAppCreate (id) errors",
      errors.map((e) => `${e.code || ""} ${e.message || ""}`.trim()).join("; "),
    );
    return { ok: false, reason: "create-failed", errors };
  }

  return {
    ok: true,
    created: true,
    discountId: payload?.automaticAppDiscount?.discountId || null,
  };
}

/**
 * Minimal creation for Admin API versions without discountClasses.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {string} functionId
 * @param {string} startsAt
 */
async function createLegacy(admin, functionId, startsAt) {
  const response = await admin.graphql(
    `#graphql
    mutation CreateSmartBundleAutomaticDiscountLegacy($discount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $discount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
          code
        }
      }
    }`,
    {
      variables: {
        discount: {
          title: SMART_BUNDLE_DISCOUNT_TITLE,
          functionId,
          startsAt,
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: true,
            shippingDiscounts: true,
          },
        },
      },
    },
  );

  const json = await response.json();
  const payload = json?.data?.discountAutomaticAppCreate;
  const errors = payload?.userErrors || [];
  if (json?.errors?.length || errors.length) {
    if (isAlreadyExistsError(errors)) {
      return resolveExistingDiscount(admin, "already-exists");
    }
    console.error(
      "discountAutomaticAppCreate legacy errors",
      (json?.errors || errors)
        .map((e) => e?.message || String(e))
        .join("; "),
    );
    return { ok: false, reason: "create-failed", errors: json?.errors || errors };
  }

  return {
    ok: true,
    created: true,
    discountId: payload?.automaticAppDiscount?.discountId || null,
  };
}

/**
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 */
async function findSmartBundleFunctionId(admin) {
  const response = await admin.graphql(
    `#graphql
    query SmartBundleShopifyFunctions {
      shopifyFunctions(first: 50) {
        nodes {
          id
          title
          apiType
          appKey
        }
      }
    }`,
  );
  const json = await response.json();
  const nodes = json?.data?.shopifyFunctions?.nodes || [];
  const clientId = process.env.SHOPIFY_API_KEY || "";

  if (clientId) {
    const ours = nodes.filter((n) => {
      const api = String(n.apiType || "").toLowerCase();
      return (
        String(n.appKey || "") === clientId &&
        (api.includes("discount") || api.includes("cart"))
      );
    });
    if (ours.length === 1) return ours[0].id;
    if (ours.length > 1) {
      const named = ours.find((n) =>
        String(n.title || "")
          .toLowerCase()
          .includes("smart"),
      );
      return (named || ours[0]).id;
    }
  }

  const match =
    nodes.find((n) =>
      String(n.title || "")
        .toLowerCase()
        .includes("smart bundle"),
    ) ||
    nodes.find((n) =>
      String(n.id || "")
        .toLowerCase()
        .includes("smart-bundle"),
    );

  return match?.id || null;
}

/**
 * True when title matches Smart Bundle (case / whitespace insensitive).
 * @param {string|null|undefined} title
 */
function isOurDiscountTitle(title) {
  const normalized = String(title || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const expected = SMART_BUNDLE_DISCOUNT_TITLE.toLowerCase();
  return (
    normalized === expected ||
    normalized.includes("smart bundle discount") ||
    normalized === "smart bundle"
  );
}

/**
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @returns {Promise<string|null>}
 */
async function findExistingAutomaticDiscount(admin) {
  // Walk pages until found or no next page (title collisions often after reinstalls)
  let cursor = null;
  let hasNextPage = true;
  let pages = 0;
  const maxPages = 5;

  while (hasNextPage && pages < maxPages) {
    pages += 1;
    const response = await admin.graphql(
      `#graphql
      query ExistingSmartBundleDiscounts($cursor: String) {
        automaticDiscountNodes(first: 50, after: $cursor) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            id
            automaticDiscount {
              ... on DiscountAutomaticApp {
                discountId
                title
                status
              }
              ... on DiscountAutomaticBasic {
                title
                status
              }
              ... on DiscountAutomaticBxgy {
                title
                status
              }
              ... on DiscountAutomaticFreeShipping {
                title
                status
              }
            }
          }
        }
      }`,
      { variables: { cursor } },
    );

    const json = await response.json();
    if (json?.errors?.length) {
      console.warn(
        "automaticDiscountNodes query errors; trying compact query",
        json.errors,
      );
      return findExistingAutomaticDiscountCompact(admin);
    }

    const connection = json?.data?.automaticDiscountNodes;
    const nodes = connection?.nodes || [];

    for (const node of nodes) {
      const ad = node.automaticDiscount;
      if (!ad || !isOurDiscountTitle(ad.title)) continue;
      // Prefer the discount GID used by mutations when present
      return ad.discountId || node.id || null;
    }

    hasNextPage = Boolean(connection?.pageInfo?.hasNextPage);
    cursor = connection?.pageInfo?.endCursor || null;
    if (!hasNextPage) break;
  }

  return null;
}

/**
 * Fallback if richer fragment fields are unsupported.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 */
async function findExistingAutomaticDiscountCompact(admin) {
  const response = await admin.graphql(
    `#graphql
    query ExistingSmartBundleDiscountsCompact {
      automaticDiscountNodes(first: 50) {
        nodes {
          id
          automaticDiscount {
            ... on DiscountAutomaticApp {
              title
            }
          }
        }
      }
    }`,
  );
  const json = await response.json();
  const nodes = json?.data?.automaticDiscountNodes?.nodes || [];
  for (const node of nodes) {
    const ad = node.automaticDiscount;
    if (ad && isOurDiscountTitle(ad.title)) {
      return node.id;
    }
  }
  return null;
}

/**
 * Title uniqueness and reinstall create paths return different codes/messages.
 * @param {Array<{ message?: string, code?: string }>} errors
 */
function isAlreadyExistsError(errors) {
  return errors.some((e) => {
    const code = String(e.code || "").toUpperCase();
    const msg = String(e.message || "").toLowerCase();
    return (
      code === "TAKEN" ||
      code === "ALREADY_EXISTS" ||
      msg.includes("already") ||
      msg.includes("must be unique") ||
      msg.includes("title must be unique") ||
      (msg.includes("unique") && msg.includes("title"))
    );
  });
}
