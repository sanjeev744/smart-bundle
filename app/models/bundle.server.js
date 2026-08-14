import prisma from "../db.server";

const MAX_PRODUCTS_PER_BUNDLE = 5;

export { MAX_PRODUCTS_PER_BUNDLE };

/**
 * Normalize & validate bundle discount fields from form / API input.
 * @param {Record<string, unknown>} data
 */
export function parseDiscountInput(data = {}) {
  const rawType = String(data.discountType || "percentage").toLowerCase();
  const discountType = rawType === "fixed" ? "fixed" : "percentage";

  let discountValue = Number(data.discountValue);
  if (!Number.isFinite(discountValue) || discountValue < 0) discountValue = 0;
  if (discountType === "percentage") {
    discountValue = Math.min(100, discountValue);
  }

  let discountMinProducts = null;
  if (
    data.discountMinProducts !== undefined &&
    data.discountMinProducts !== null &&
    String(data.discountMinProducts).trim() !== ""
  ) {
    const n = Math.floor(Number(data.discountMinProducts));
    if (Number.isFinite(n) && n > 0) discountMinProducts = n;
  }

  let discountMaxAmount = null;
  if (
    data.discountMaxAmount !== undefined &&
    data.discountMaxAmount !== null &&
    String(data.discountMaxAmount).trim() !== ""
  ) {
    const n = Number(data.discountMaxAmount);
    if (Number.isFinite(n) && n > 0) discountMaxAmount = n;
  }

  const discountEnabled =
    data.discountEnabled === true ||
    data.discountEnabled === "true" ||
    data.discountEnabled === "1" ||
    data.discountEnabled === "on";

  const showSavingsBadge =
    data.showSavingsBadge === undefined
      ? true
      : data.showSavingsBadge === true ||
        data.showSavingsBadge === "true" ||
        data.showSavingsBadge === "1" ||
        data.showSavingsBadge === "on";

  return {
    discountEnabled: Boolean(discountEnabled),
    discountType,
    discountValue,
    discountMinProducts,
    discountMaxAmount,
    showSavingsBadge: Boolean(showSavingsBadge),
  };
}

/**
 * Display assignment settings for a bundle group.
 * @param {Record<string, unknown>} data
 */
export function parseDisplayAssignmentInput(data = {}) {
  const methodRaw = String(data.assignmentMethod || "metafield").toLowerCase();
  const assignmentMethod = methodRaw === "manual" ? "manual" : "metafield";

  const displayEnabled =
    data.displayEnabled === undefined
      ? true
      : data.displayEnabled === true ||
        data.displayEnabled === "true" ||
        data.displayEnabled === "1" ||
        data.displayEnabled === "on";

  let displayPriority = 100;
  if (data.displayPriority !== undefined && data.displayPriority !== null && String(data.displayPriority).trim() !== "") {
    const n = Math.floor(Number(data.displayPriority));
    if (Number.isFinite(n)) {
      displayPriority = Math.min(9999, Math.max(1, n));
    }
  }

  const bool = (v, fallback) => {
    if (v === undefined || v === null || v === "") return fallback;
    return v === true || v === "true" || v === "1" || v === "on";
  };

  let homepageSortOrder = 100;
  if (
    data.homepageSortOrder !== undefined &&
    data.homepageSortOrder !== null &&
    String(data.homepageSortOrder).trim() !== ""
  ) {
    const n = Math.floor(Number(data.homepageSortOrder));
    if (Number.isFinite(n)) {
      homepageSortOrder = Math.min(9999, Math.max(1, n));
    }
  }

  return {
    assignmentMethod,
    displayEnabled: Boolean(displayEnabled),
    displayPriority,
    showOnProductPage: bool(data.showOnProductPage, true),
    showOnHomepage: bool(data.showOnHomepage, false),
    showOnCustomPage: bool(data.showOnCustomPage, true),
    homepageSortOrder,
  };
}

/**
 * Compact label for admin listings.
 * @param {{ discountEnabled?: boolean, discountType?: string, discountValue?: unknown }} group
 */
export function formatDiscountLabel(group) {
  if (!group?.discountEnabled) return "—";
  const value = Number(group.discountValue || 0);
  if (!(value > 0)) return "Off";
  if (group.discountType === "fixed") {
    return `$${value.toFixed(value % 1 === 0 ? 0 : 2)} off`;
  }
  return `${value % 1 === 0 ? value : value.toFixed(1)}% off`;
}


/**
 * @param {string} shop
 * @param {{ search?: string, status?: string, page?: number, pageSize?: number }} options
 */
export async function listBundleGroups(shop, options = {}) {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(options.pageSize) || 10));
  const where = { shop };

  if (options.status === "Active" || options.status === "Disabled") {
    where.status = options.status;
  }

  if (options.search?.trim()) {
    where.title = { contains: options.search.trim() };
  }

  const [total, groups] = await Promise.all([
    prisma.bundleGroup.count({ where }),
    prisma.bundleGroup.findMany({
      where,
      include: {
        _count: { select: { products: true } },
      },
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    groups,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/**
 * @param {string} shop
 * @param {string} id
 */
export async function getBundleGroup(shop, id) {
  return prisma.bundleGroup.findFirst({
    where: { id, shop },
    include: {
      products: { orderBy: { sortOrder: "asc" } },
      displayProducts: { orderBy: [{ priority: "asc" }, { productTitle: "asc" }] },
    },
  });
}

/**
 * @param {string} shop
 * @param {{ title: string, description?: string, status?: "Active"|"Disabled" } & Record<string, unknown>} data
 */
export async function createBundleGroup(shop, data) {
  const title = String(data.title || "").trim();
  if (!title) {
    throw new Error("Bundle name is required");
  }

  const discount = parseDiscountInput(data);
  const display = parseDisplayAssignmentInput(data);

  return prisma.bundleGroup.create({
    data: {
      shop,
      title: title.slice(0, 255),
      description: data.description?.trim()?.slice(0, 5000) || null,
      status: data.status === "Disabled" ? "Disabled" : "Active",
      ...discount,
      ...display,
    },
  });
}

/**
 * @param {string} shop
 * @param {string} id
 * @param {{ title?: string, description?: string, status?: "Active"|"Disabled" } & Record<string, unknown>} data
 */
export async function updateBundleGroup(shop, id, data) {
  const existing = await getBundleGroup(shop, id);
  if (!existing) throw new Error("Bundle group not found");

  const update = {};
  if (data.title !== undefined) {
    const title = String(data.title).trim();
    if (!title) throw new Error("Bundle name is required");
    update.title = title.slice(0, 255);
  }
  if (data.description !== undefined) {
    update.description = data.description?.trim()?.slice(0, 5000) || null;
  }
  if (data.status === "Active" || data.status === "Disabled") {
    update.status = data.status;
  }

  // Only rewrite discount fields when any discount key is present in the payload
  const hasDiscountKeys = [
    "discountEnabled",
    "discountType",
    "discountValue",
    "discountMinProducts",
    "discountMaxAmount",
    "showSavingsBadge",
  ].some((key) => Object.prototype.hasOwnProperty.call(data, key));

  if (hasDiscountKeys) {
    Object.assign(update, parseDiscountInput(data));
  }

  const hasDisplayKeys = [
    "assignmentMethod",
    "displayEnabled",
    "displayPriority",
    "showOnProductPage",
    "showOnHomepage",
    "showOnCustomPage",
    "homepageSortOrder",
  ].some((key) => Object.prototype.hasOwnProperty.call(data, key));

  if (hasDisplayKeys) {
    Object.assign(update, parseDisplayAssignmentInput(data));
  }

  return prisma.bundleGroup.update({
    where: { id },
    data: update,
    include: {
      products: { orderBy: { sortOrder: "asc" } },
      displayProducts: { orderBy: [{ priority: "asc" }, { productTitle: "asc" }] },
    },
  });
}

/**
 * @param {string} shop
 * @param {string[]} ids
 */
export async function deleteBundleGroups(shop, ids) {
  if (!ids?.length) return { count: 0 };
  return prisma.bundleGroup.deleteMany({
    where: { shop, id: { in: ids } },
  });
}

/**
 * @param {string} shop
 * @param {string[]} ids
 * @param {"Active"|"Disabled"} status
 */
export async function setBundleGroupsStatus(shop, ids, status) {
  if (!ids?.length) return { count: 0 };
  if (status !== "Active" && status !== "Disabled") {
    throw new Error("Invalid status");
  }
  return prisma.bundleGroup.updateMany({
    where: { shop, id: { in: ids } },
    data: { status },
  });
}

/**
 * @param {string} shop
 * @param {string} bundleGroupId
 * @param {object} product
 */
export async function addBundleProduct(shop, bundleGroupId, product, options = {}) {
  const group = await getBundleGroup(shop, bundleGroupId);
  if (!group) throw new Error("Bundle group not found");
  const maxProducts =
    options.maxProductsPerBundle === null
      ? null
      : options.maxProductsPerBundle != null
        ? Number(options.maxProductsPerBundle)
        : MAX_PRODUCTS_PER_BUNDLE;
  if (
    maxProducts != null &&
    Number.isFinite(maxProducts) &&
    group.products.length >= maxProducts
  ) {
    throw new Error(`Maximum ${maxProducts} products per bundle on your plan`);
  }

  const productId = String(product.shopifyProductId || "");
  const variantId = String(product.shopifyVariantId || "");
  if (!productId || !variantId) {
    throw new Error("Product and variant are required");
  }

  const duplicate = group.products.find(
    (p) =>
      p.shopifyProductId === productId && p.shopifyVariantId === variantId,
  );
  if (duplicate) {
    throw new Error("This product variant is already in the bundle");
  }

  const maxSort = group.products.reduce(
    (max, p) => Math.max(max, p.sortOrder),
    -1,
  );

  return prisma.bundleProduct.create({
    data: {
      bundleGroupId,
      shopifyProductId: productId,
      shopifyVariantId: variantId,
      productTitle: product.productTitle?.slice(0, 255) || null,
      variantTitle: product.variantTitle?.slice(0, 255) || null,
      productImage: product.productImage || null,
      price: product.price || null,
      compareAtPrice: product.compareAtPrice || null,
      inventoryQuantity:
        product.inventoryQuantity != null
          ? Number(product.inventoryQuantity)
          : null,
      defaultQuantity: Math.max(1, Number(product.defaultQuantity) || 1),
      sortOrder: maxSort + 1,
    },
  });
}

/**
 * @param {string} shop
 * @param {string} bundleGroupId
 * @param {string} productId
 */
export async function removeBundleProduct(shop, bundleGroupId, productId) {
  const group = await getBundleGroup(shop, bundleGroupId);
  if (!group) throw new Error("Bundle group not found");

  return prisma.bundleProduct.deleteMany({
    where: { id: productId, bundleGroupId },
  });
}

/**
 * @param {string} shop
 * @param {string} bundleGroupId
 * @param {string} productId
 * @param {{ defaultQuantity?: number }} data
 */
export async function updateBundleProduct(shop, bundleGroupId, productId, data) {
  const group = await getBundleGroup(shop, bundleGroupId);
  if (!group) throw new Error("Bundle group not found");

  const update = {};
  if (data.defaultQuantity !== undefined) {
    update.defaultQuantity = Math.max(1, Number(data.defaultQuantity) || 1);
  }

  return prisma.bundleProduct.updateMany({
    where: { id: productId, bundleGroupId },
    data: update,
  });
}

/**
 * @param {string} shop
 * @param {string} bundleGroupId
 * @param {string[]} orderedIds
 */
export async function reorderBundleProducts(shop, bundleGroupId, orderedIds) {
  const group = await getBundleGroup(shop, bundleGroupId);
  if (!group) throw new Error("Bundle group not found");

  const existingIds = new Set(group.products.map((p) => p.id));
  const validIds = (orderedIds || []).filter((id) => existingIds.has(id));

  await prisma.$transaction(
    validIds.map((id, index) =>
      prisma.bundleProduct.update({
        where: { id },
        data: { sortOrder: index },
      }),
    ),
  );

  return getBundleGroup(shop, bundleGroupId);
}

/**
 * @param {string} shop
 */
export async function getDashboardStats(shop) {
  const [total, active, disabled, productCount, recent] = await Promise.all([
    prisma.bundleGroup.count({ where: { shop } }),
    prisma.bundleGroup.count({ where: { shop, status: "Active" } }),
    prisma.bundleGroup.count({ where: { shop, status: "Disabled" } }),
    prisma.bundleProduct.count({
      where: { bundleGroup: { shop } },
    }),
    prisma.bundleGroup.findMany({
      where: { shop },
      orderBy: { updatedAt: "desc" },
      take: 5,
      include: { _count: { select: { products: true } } },
    }),
  ]);

  const avgProducts = total > 0 ? Math.round((productCount / total) * 10) / 10 : 0;

  return {
    total,
    active,
    disabled,
    productCount,
    avgProducts,
    recent,
  };
}

/**
 * Active bundle by id for a shop (storefront/public).
 * @param {string} shop
 * @param {string} id
 */
export async function getActiveBundleForStorefront(shop, id) {
  return prisma.bundleGroup.findFirst({
    where: { id, shop, status: "Active", displayEnabled: true },
    include: {
      products: { orderBy: { sortOrder: "asc" } },
    },
  });
}

/**
 * Storefront-facing discount config (JSON-safe numbers).
 * @param {import("@prisma/client").BundleGroup} bundle
 */
export function toStorefrontDiscount(bundle) {
  if (!bundle) {
    return {
      enabled: false,
      type: "percentage",
      value: 0,
      minProducts: null,
      maxAmount: null,
      showBadge: true,
    };
  }
  return {
    enabled: Boolean(bundle.discountEnabled),
    type: bundle.discountType === "fixed" ? "fixed" : "percentage",
    value: Number(bundle.discountValue || 0),
    minProducts:
      bundle.discountMinProducts != null
        ? Number(bundle.discountMinProducts)
        : null,
    maxAmount:
      bundle.discountMaxAmount != null
        ? Number(bundle.discountMaxAmount)
        : null,
    showBadge: bundle.showSavingsBadge !== false,
  };
}

/**
 * Normalize a bundle group for storefront widget JSON.
 * @param {import("@prisma/client").BundleGroup & { products: import("@prisma/client").BundleProduct[] }} bundle
 * @param {{ maxProductsPerBundle?: number|null }} [options]
 */
export function toStorefrontBundlePayload(bundle, options = {}) {
  if (!bundle) return null;
  let products = (bundle.products || []).map((p) => ({
    id: p.id,
    productId: numericId(p.shopifyProductId),
    productGid: p.shopifyProductId,
    variantId: numericId(p.shopifyVariantId),
    variantGid: p.shopifyVariantId,
    title: p.productTitle,
    variantTitle: p.variantTitle,
    image: p.productImage,
    price: Number(p.price || 0),
    compareAtPrice: p.compareAtPrice ? Number(p.compareAtPrice) : null,
    inventoryQuantity: p.inventoryQuantity,
    defaultQuantity: p.defaultQuantity,
    sortOrder: p.sortOrder,
    availableForSale:
      p.inventoryQuantity == null ? true : Number(p.inventoryQuantity) > 0,
  }));

  const max = options.maxProductsPerBundle;
  if (max != null && Number.isFinite(Number(max))) {
    products = products.slice(0, Number(max));
  }

  return {
    id: bundle.id,
    title: bundle.title,
    description: bundle.description,
    status: bundle.status,
    discount: toStorefrontDiscount(bundle),
    locations: {
      productPage: bundle.showOnProductPage !== false,
      homepage: Boolean(bundle.showOnHomepage),
      customPage: bundle.showOnCustomPage !== false,
    },
    assignmentMethod:
      bundle.assignmentMethod === "manual" ? "manual" : "metafield",
    homepageSortOrder: Number(bundle.homepageSortOrder || 100),
    products,
  };
}

function numericId(gidOrId) {
  if (!gidOrId) return null;
  const str = String(gidOrId);
  if (str.includes("/")) return str.split("/").pop();
  return str;
}

/**
 * @param {string} shop
 * @returns {Promise<Array<{label: string, value: string}>>}
 */
export async function getActiveBundleOptions(shop) {
  const groups = await prisma.bundleGroup.findMany({
    where: { shop, status: "Active" },
    orderBy: { title: "asc" },
    select: { id: true, title: true },
  });
  return groups.map((g) => ({ label: g.title, value: g.id }));
}

/**
 * Normalize Shopify product id to GID form for storage consistency.
 * @param {string} idOrGid
 */
export function toProductGid(idOrGid) {
  const s = String(idOrGid || "").trim();
  if (!s) return "";
  if (s.startsWith("gid://")) return s;
  return `gid://shopify/Product/${s}`;
}

/**
 * Numeric product id for storefront display map keys.
 * @param {string} idOrGid
 */
export function toNumericProductId(idOrGid) {
  const s = String(idOrGid || "").trim();
  if (!s) return "";
  if (s.includes("/")) return s.split("/").pop() || "";
  return s;
}

/**
 * Add a product page assignment (manual). Product-level only (not variants).
 * Prevents duplicates within the same bundle.
 * Note: plan product limits apply to Bundle products (contents), not display
 * assignments (product pages where the widget appears).
 */
export async function addDisplayProducts(shop, bundleGroupId, products = [], options = {}) {
  const group = await getBundleGroup(shop, bundleGroupId);
  if (!group) throw new Error("Bundle group not found");

  const defaultPriority =
    options.priority != null
      ? Math.min(9999, Math.max(1, Math.floor(Number(options.priority)) || group.displayPriority || 100))
      : group.displayPriority || 100;

  const existing = new Set(
    (group.displayProducts || []).map((p) => toProductGid(p.shopifyProductId)),
  );

  const toCreate = [];
  const seen = new Set();
  for (const raw of products) {
    const gid = toProductGid(raw.shopifyProductId || raw.id);
    if (!gid || existing.has(gid) || seen.has(gid)) continue;
    seen.add(gid);
    toCreate.push({
      shop,
      bundleGroupId,
      shopifyProductId: gid,
      productTitle: String(raw.productTitle || raw.title || "").slice(0, 255) || null,
      productHandle: raw.productHandle || raw.handle || null,
      productImage: raw.productImage || raw.image || null,
      priority:
        raw.priority != null
          ? Math.min(9999, Math.max(1, Math.floor(Number(raw.priority)) || defaultPriority))
          : defaultPriority,
    });
  }

  if (!toCreate.length) {
    return { added: 0, skipped: products.length };
  }

  await prisma.bundleDisplayProduct.createMany({ data: toCreate });
  return { added: toCreate.length, skipped: products.length - toCreate.length };
}

/**
 * @param {string} shop
 * @param {string} bundleGroupId
 * @param {string[]} ids Display assignment row ids
 */
export async function removeDisplayProducts(shop, bundleGroupId, ids = []) {
  const group = await getBundleGroup(shop, bundleGroupId);
  if (!group) throw new Error("Bundle group not found");
  if (!ids?.length) return { count: 0 };

  const result = await prisma.bundleDisplayProduct.deleteMany({
    where: { bundleGroupId, id: { in: ids.map(String) } },
  });
  return result;
}

/**
 * Update a single display assignment (priority).
 */
export async function updateDisplayProduct(shop, bundleGroupId, id, data = {}) {
  const existing = await prisma.bundleDisplayProduct.findFirst({
    where: { id, bundleGroupId, shop },
  });
  if (!existing) throw new Error("Assigned product not found");

  const update = {};
  if (data.priority !== undefined) {
    const n = Math.floor(Number(data.priority));
    if (!Number.isFinite(n)) throw new Error("Priority must be a number");
    update.priority = Math.min(9999, Math.max(1, n));
  }

  return prisma.bundleDisplayProduct.update({
    where: { id },
    data: update,
  });
}

/**
 * Build storefront product-id → winning bundle map for manual assignment.
 * Priority: lower number wins. If tied, most recently updated group wins.
 * Only Active + displayEnabled + assignmentMethod=manual groups.
 * @param {string} shop
 * @returns {Promise<Record<string, { bundleId: string, priority: number, title: string }>>}
 */
export async function getStorefrontDisplayMap(shop) {
  const rows = await prisma.bundleDisplayProduct.findMany({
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
    include: {
      bundleGroup: {
        select: {
          id: true,
          title: true,
          displayPriority: true,
          updatedAt: true,
          displayEnabled: true,
        },
      },
    },
  });

  /** @type {Map<string, Array<{ bundleId: string, priority: number, title: string, updatedAt: Date }>>} */
  const byProduct = new Map();

  for (const row of rows) {
    const pid = toNumericProductId(row.shopifyProductId);
    if (!pid || !row.bundleGroup?.id) continue;
    // Per-assignment priority; fall back to group default
    const priority =
      row.priority != null
        ? Number(row.priority)
        : Number(row.bundleGroup.displayPriority || 100);
    if (!byProduct.has(pid)) byProduct.set(pid, []);
    byProduct.get(pid).push({
      bundleId: row.bundleGroup.id,
      priority,
      title: row.bundleGroup.title,
      updatedAt: row.bundleGroup.updatedAt,
    });
  }

  /** @type {Record<string, { bundleId: string, priority: number, title: string }>} */
  const map = {};
  for (const [pid, candidates] of byProduct.entries()) {
    candidates.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    const winner = candidates[0];
    const entry = {
      bundleId: winner.bundleId,
      priority: winner.priority,
      title: winner.title,
    };
    // Always string numeric id (Liquid product.id JSON may be number or string)
    map[String(pid)] = entry;
  }
  return map;
}

/**
 * Active catalog limited by displayEnabled (disabled display still in DB but not shown).
 * @param {string} shop
 * @param {{ maxBundleGroups?: number|null, maxProductsPerBundle?: number|null }|null} [features]
 */
export async function getActiveStorefrontCatalog(shop, features = null) {
  let groups = await prisma.bundleGroup.findMany({
    where: {
      shop,
      status: "Active",
      displayEnabled: true,
    },
    include: { products: { orderBy: { sortOrder: "asc" } } },
    orderBy: { updatedAt: "desc" },
  });

  if (features?.maxBundleGroups != null) {
    groups = groups.slice(0, Number(features.maxBundleGroups));
  }

  /** @type {Record<string, ReturnType<typeof toStorefrontBundlePayload>>} */
  const catalog = {};
  for (const g of groups) {
    catalog[g.id] = toStorefrontBundlePayload(g, {
      maxProductsPerBundle: features?.maxProductsPerBundle,
    });
  }
  return catalog;
}

/**
 * Ordered list of bundles enabled for the homepage theme block.
 * @param {string} shop
 * @param {{ maxBundleGroups?: number|null, maxProductsPerBundle?: number|null }|null} [features]
 */
export async function getHomepageBundles(shop, features = null) {
  let groups = await prisma.bundleGroup.findMany({
    where: {
      shop,
      status: "Active",
      displayEnabled: true,
      showOnHomepage: true,
    },
    include: { products: { orderBy: { sortOrder: "asc" } } },
    orderBy: [{ homepageSortOrder: "asc" }, { updatedAt: "desc" }],
  });

  if (features?.maxBundleGroups != null) {
    groups = groups.slice(0, Number(features.maxBundleGroups));
  }

  return groups
    .map((g) =>
      toStorefrontBundlePayload(g, {
        maxProductsPerBundle: features?.maxProductsPerBundle,
      }),
    )
    .filter(Boolean);
}

/**
 * Options list for Custom Page / Theme Editor (active + custom-page-enabled).
 * @param {string} shop
 */
export async function getCustomPageBundleOptions(shop) {
  const groups = await prisma.bundleGroup.findMany({
    where: {
      shop,
      status: "Active",
      displayEnabled: true,
      showOnCustomPage: true,
    },
    orderBy: { title: "asc" },
    select: { id: true, title: true },
  });
  return groups.map((g) => ({ id: g.id, title: g.title, label: g.title, value: g.id }));
}
