/**
 * Smart Bundle storefront widgets
 * - Layout: full (builder grid + sticky Bundle Contents) | compact (checkbox list)
 * - Dynamic price / savings, stock states, AJAX cart
 * Theme data-* attrs override shop defaults from the app proxy payload.
 */
(function () {
  "use strict";

  const PLACEHOLDER =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Crect fill='%23f0f0f0' width='240' height='240'/%3E%3C/svg%3E";

  const ICONS = {
    trash:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m2 0v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7h12z" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  function money(amount, currency) {
    const value = Number(amount) || 0;
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: currency || "USD",
      }).format(value);
    } catch {
      return "$" + value.toFixed(2);
    }
  }

  function boolAttr(el, name, fallback) {
    const raw = el.getAttribute(name);
    if (raw == null || raw === "") return fallback;
    return raw === "true" || raw === "1";
  }

  function numAttr(el, name, fallback) {
    const raw = el.getAttribute(name);
    if (raw == null || raw === "") return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  function readOptions(root, serverSettings) {
    const s = serverSettings || {};
    const layoutAttr = root.getAttribute("data-layout");
    const layout =
      layoutAttr ||
      s.layout ||
      "compact";

    return {
      layout: layout === "full" ? "full" : "compact",
      showImages: boolAttr(root, "data-show-images", s.showImages !== false),
      showPrices: boolAttr(root, "data-show-prices", s.showPrices !== false),
      showCompare: boolAttr(root, "data-show-compare", s.showCompare !== false),
      showSavings: boolAttr(root, "data-show-savings", s.showSavings !== false),
      showQty: boolAttr(root, "data-show-qty", s.showQty !== false),
      showVariants: boolAttr(root, "data-show-variants", s.showVariants === true),
      showStock: boolAttr(root, "data-show-stock", s.showStock !== false),
      showSummary: boolAttr(root, "data-show-summary", s.showSummary !== false),
      showBundleTitle: boolAttr(
        root,
        "data-show-bundle-title",
        s.showBundleTitle !== false,
      ),
      showDescription: boolAttr(
        root,
        "data-show-description",
        s.showDescription !== false,
      ),
      showProgress: boolAttr(root, "data-show-progress", s.showProgress !== false),
      buttonText:
        root.dataset.buttonText ||
        s.buttonText ||
        "Add to Cart",
      addToBundleText:
        root.dataset.addToBundleText || s.addToBundleText || "Add to Bundle",
      addedToBundleText:
        root.dataset.addedToBundleText || s.addedToBundleText || "Added to Bundle",
      outOfStockText:
        root.dataset.outOfStockText || s.outOfStockText || "Out of Stock",
      overlayTitle:
        root.dataset.bundleTitle || s.bundleTitle || "",
      overlayDescription:
        root.dataset.bundleDescription || s.bundleDescription || "",
      progressMin: numAttr(root, "data-progress-min", s.progressMinItems || 3),
      progressMessage:
        root.dataset.progressMessage ||
        s.progressMessage ||
        "",
      currency: root.dataset.currency || "USD",
      customCss: root.dataset.customCss || s.customCss || "",
    };
  }

  async function fetchBundle(root) {
    const ctx =
      root.dataset.displayContext ||
      root.getAttribute("data-display-context") ||
      "product";
    const embedded = readEmbeddedBundle(root);
    const rawData = embedded?.raw || embedded || null;

    // Product pages: only show when this product is actually assigned
    // (manual display_map and/or product metafield for metafield-mode groups).
    let allowedBundleId = "";
    if (ctx === "product") {
      allowedBundleId = resolveProductBundleId(root, rawData, embedded?.catalog);
      if (!allowedBundleId) {
        const err = new Error("NOT_ASSIGNED");
        err.code = "NOT_ASSIGNED";
        throw err;
      }
      root.dataset.bundleId = allowedBundleId;
    } else {
      allowedBundleId = resolveBundleId(root, rawData);
      if (allowedBundleId) root.dataset.bundleId = allowedBundleId;
    }

    // Prefer embedded / catalog payload that matches the allowed id
    if (
      embedded?.bundle &&
      Array.isArray(embedded.bundle.products) &&
      embedded.bundle.products.length > 0 &&
      (!allowedBundleId || String(embedded.bundle.id) === String(allowedBundleId))
    ) {
      assertLocationAllowed(root, embedded.bundle);
      return {
        bundle: embedded.bundle,
        widgetSettings: embedded.widgetSettings || null,
      };
    }

    const bundleId =
      allowedBundleId ||
      resolveBundleId(root, rawData);
    if (!bundleId) {
      const err = new Error("NOT_ASSIGNED");
      err.code = "NOT_ASSIGNED";
      throw err;
    }
    root.dataset.bundleId = bundleId;

    // Shop catalog (includes full Bundle products for the group)
    const catalog =
      embedded?.catalog ||
      coerceJsonValue(rawData?.catalog) ||
      null;
    if (catalog) {
      const fromCatalog = pickFromCatalog(catalog, bundleId);
      if (fromCatalog?.products?.length) {
        assertLocationAllowed(root, fromCatalog);
        return {
          bundle: fromCatalog,
          widgetSettings: embedded?.widgetSettings || null,
        };
      }
    }

    // App proxy (needs public app URL / tunnel)
    const proxyBase = root.dataset.proxyUrl || "/apps/smart-bundle/bundle";
    let url;
    try {
      url = new URL(proxyBase, window.location.origin);
    } catch {
      url = new URL("/apps/smart-bundle/bundle", window.location.origin);
    }
    url.searchParams.set("id", bundleId);
    if (!url.searchParams.get("shop") && window.Shopify?.shop) {
      url.searchParams.set("shop", window.Shopify.shop);
    }

    let res;
    try {
      res = await fetch(url.toString(), {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
    } catch (networkError) {
      throw new Error(
        "Unable to reach Smart Bundle. Open the app admin once (publishes catalog), then hard-refresh this page.",
      );
    }

    const contentType = res.headers.get("content-type") || "";
    if (!res.ok) {
      let err = {};
      if (contentType.includes("application/json")) {
        err = await res.json().catch(() => ({}));
      }
      throw new Error(
        err.error ||
          (res.status === 404
            ? "Bundle not found or inactive"
            : "Unable to load bundle"),
      );
    }

    if (!contentType.includes("application/json")) {
      throw new Error(
        "App proxy did not return JSON. Open Smart Bundle admin to publish the storefront catalog, then refresh.",
      );
    }

    const data = await res.json();
    const bundle = coerceJsonValue(data.bundle);
    if (!bundle || !Array.isArray(bundle.products) || !bundle.products.length) {
      throw new Error(
        data.error ||
          "This bundle has no products yet. Add products under Bundle products in the app.",
      );
    }
    assertLocationAllowed(root, bundle);
    return {
      bundle,
      widgetSettings: data.widgetSettings || null,
    };
  }

  /**
   * Enforce display location flags from catalog payload.
   * Priority contexts: product > homepage > custom
   */
  function assertLocationAllowed(root, bundle) {
    const ctx =
      root.dataset.displayContext ||
      root.getAttribute("data-display-context") ||
      "product";
    const loc = bundle?.locations;
    if (!loc) return;
    if (ctx === "product" && loc.productPage === false) {
      const err = new Error("NOT_ASSIGNED");
      err.code = "NOT_ASSIGNED";
      throw err;
    }
    if (ctx === "homepage" && loc.homepage === false) {
      const err = new Error("NOT_ASSIGNED");
      err.code = "NOT_ASSIGNED";
      throw err;
    }
    if (ctx === "custom" && loc.customPage === false) {
      const err = new Error("NOT_ASSIGNED");
      err.code = "NOT_ASSIGNED";
      throw err;
    }
  }

  function lookupDisplayMap(mapRaw, productId) {
    const map = coerceJsonValue(mapRaw);
    if (!map || typeof map !== "object" || Array.isArray(map)) return "";
    const pid = String(productId || "").trim();
    if (!pid) return "";
    const entry =
      map[pid] ||
      map[String(pid)] ||
      map[`gid://shopify/Product/${pid}`] ||
      map[Number(pid)];
    if (!entry) return "";
    if (typeof entry === "string") return entry.trim();
    if (typeof entry === "object") {
      if (entry.bundleId) return String(entry.bundleId).trim();
      if (entry.bundle_id) return String(entry.bundle_id).trim();
    }
    return "";
  }

  /**
   * Product-page assignment — only these products show the widget:
   * 1) Manual display_map (authoritative for Manual product assignment)
   * 2) Product metafield when that bundle is metafield-mode (and shop is not using manual maps)
   *
   * Unassigned product pages hide the widget (NOT_ASSIGNED).
   */
  function resolveProductBundleId(root, embeddedData, catalogHint) {
    const data =
      embeddedData && typeof embeddedData === "object" ? embeddedData : {};
    const productId = String(
      root.dataset.productId || data.productId || "",
    ).trim();
    if (!productId) return "";

    const mapRaw = data.displayMap;
    const mapId = lookupDisplayMap(mapRaw, productId);
    if (mapId) return mapId;

    const catalog =
      coerceJsonValue(catalogHint) ||
      coerceJsonValue(data.catalog) ||
      null;

    const mapObj = coerceJsonValue(mapRaw);
    const mapHasEntries =
      mapObj &&
      typeof mapObj === "object" &&
      !Array.isArray(mapObj) &&
      Object.keys(mapObj).length > 0;

    const catalogHasManual =
      catalog &&
      typeof catalog === "object" &&
      Object.values(catalog).some(
        (b) =>
          b &&
          b.assignmentMethod === "manual" &&
          b.locations?.productPage !== false,
      );

    // Shop uses manual "Display on products" lists → only mapped product pages show a widget.
    // Never fall back to leftover product metafields on other PDPs.
    if (mapHasEntries || catalogHasManual) {
      return "";
    }

    // No shop catalog/map published yet: ignore product metafields for safety when
    // the embedded snapshot is already tagged as manual assignment.
    const metafieldId = String(
      data.bundleId || root.dataset.bundleId || "",
    ).trim();
    if (!metafieldId) return "";

    const fromCatalog = catalog
      ? pickFromCatalog(catalog, metafieldId)
      : null;
    const snap = coerceJsonValue(data.bundle);
    const method =
      fromCatalog?.assignmentMethod ||
      (snap && String(snap.id || "") === String(metafieldId)
        ? snap.assignmentMethod
        : null) ||
      null;

    if (method === "manual") return "";

    // Without catalog, only allow metafield if snapshot method is explicitly metafield
    // or assignmentMethod is completely missing (legacy metafield-mode shops).
    if (!catalog && snap && method == null && snap.assignmentMethod === undefined) {
      // Treat as legacy metafield mode
      return metafieldId;
    }
    if (!catalog && method == null) {
      // Prefer hide when we cannot verify assignment mode
      return "";
    }

    return metafieldId;
  }

  /**
   * Resolve which Bundle Group applies (homepage/custom: explicit id).
   * Product pages should use resolveProductBundleId instead.
   */
  function resolveBundleId(root, embeddedData) {
    let id = String(root.dataset.bundleId || "").trim();
    if (id) return id;

    const data =
      embeddedData && typeof embeddedData === "object" ? embeddedData : {};
    id = String(data.bundleId || "").trim();
    if (id) return id;

    const productId = String(
      root.dataset.productId || data.productId || "",
    ).trim();
    if (!productId) return "";

    return lookupDisplayMap(data.displayMap, productId);
  }

  function pickFromCatalog(catalog, bundleId) {
    if (!catalog || !bundleId) return null;
    let fromCatalog = coerceJsonValue(catalog[bundleId]);
    if (!fromCatalog) {
      const matchKey = Object.keys(catalog).find(
        (k) => String(k).trim() === String(bundleId).trim(),
      );
      if (matchKey) fromCatalog = coerceJsonValue(catalog[matchKey]);
    }
    if (
      fromCatalog &&
      typeof fromCatalog === "object" &&
      Array.isArray(fromCatalog.products)
    ) {
      return fromCatalog;
    }
    return null;
  }

  /**
   * Liquid sometimes double-encodes JSON metafields as strings.
   * Coerce nested string → object.
   */
  function coerceJsonValue(value, depth) {
    const d = depth || 0;
    if (d > 4 || value == null) return value;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (
        !trimmed ||
        (trimmed[0] !== "{" && trimmed[0] !== "[" && trimmed[0] !== '"')
      ) {
        return value;
      }
      try {
        return coerceJsonValue(JSON.parse(trimmed), d + 1);
      } catch {
        return value;
      }
    }
    return value;
  }

  /**
   * Read liquid-injected payload:
   *  - {"bundle": {...}}
   *  - {"catalog": {...}, "bundleId": "...", "displayMap": {...}}
   *  - bare bundle object
   */
  function readEmbeddedBundle(root) {
    const el = root.querySelector("[data-sb-embedded]");
    if (!el) return null;
    const raw = (el.textContent || el.innerText || "").trim();
    if (!raw || raw === "{}" || raw === "null") return null;

    let data;
    try {
      data = coerceJsonValue(JSON.parse(raw));
    } catch (error) {
      console.warn("[Smart Bundle] embedded JSON parse failed", error, raw.slice(0, 200));
      return null;
    }
    if (!data || typeof data !== "object") return null;

    let bundle = coerceJsonValue(data.bundle);

    let catalog = coerceJsonValue(data.catalog);
    const ctx =
      root.dataset.displayContext ||
      root.getAttribute("data-display-context") ||
      data.context ||
      "product";
    const productId = String(
      root.dataset.productId || data.productId || "",
    ).trim();

    // On product pages never trust liquid metafield alone; use map-first rules
    const resolvedId =
      ctx === "product" && productId
        ? resolveProductBundleId(root, data, catalog)
        : resolveBundleId(root, data);

    if (resolvedId) {
      root.dataset.bundleId = resolvedId;
    } else if (ctx === "product" && productId) {
      // Clear stale liquid data-bundle-id so later resolve stays clean
      root.dataset.bundleId = "";
    }

    // Prefer shop catalog matching the allowed id
    if (
      resolvedId &&
      catalog &&
      typeof catalog === "object" &&
      !Array.isArray(catalog)
    ) {
      const fromCatalog = pickFromCatalog(catalog, resolvedId);
      if (
        fromCatalog &&
        Array.isArray(fromCatalog.products) &&
        fromCatalog.products.length > 0
      ) {
        return {
          bundle: fromCatalog,
          widgetSettings: data.widgetSettings || null,
          catalog,
          displayMap: coerceJsonValue(data.displayMap) || null,
          raw: data,
        };
      }
    }

    // Product-level snapshot only when it matches the allowed assignment
    if (
      resolvedId &&
      bundle &&
      typeof bundle === "object" &&
      Array.isArray(bundle.products) &&
      bundle.products.length > 0 &&
      String(bundle.id || "") === String(resolvedId)
    ) {
      return {
        bundle,
        widgetSettings: data.widgetSettings || null,
        catalog: catalog || null,
        displayMap: coerceJsonValue(data.displayMap) || null,
        raw: data,
      };
    }

    // Bare bundle object (non-product contexts)
    if (
      ctx !== "product" &&
      Array.isArray(data.products) &&
      data.products.length > 0
    ) {
      return {
        bundle: data,
        widgetSettings: data.widgetSettings || null,
        raw: data,
      };
    }

    // Carry maps for fetchBundle id resolution / catalog retry
    return {
      bundle: null,
      widgetSettings: data.widgetSettings || null,
      catalog: catalog || null,
      displayMap: coerceJsonValue(data.displayMap) || null,
      raw: data,
    };
  }

  function isInStock(item) {
    if (item.availableForSale === false) return false;
    if (item.inventoryQuantity == null) return true;
    return Number(item.inventoryQuantity) > 0;
  }

  function createState(bundle) {
    const discount = normalizeDiscount(bundle.discount);
    return {
      id: bundle.id,
      title: bundle.title,
      description: bundle.description || "",
      discount,
      items: (bundle.products || []).slice(0, 5).map((p) => {
        const inStock = isInStock(p);
        return {
          ...p,
          selected: false,
          quantity: Math.max(1, Number(p.defaultQuantity) || 1),
          inStock,
        };
      }),
    };
  }

  function normalizeDiscount(raw) {
    const d = raw || {};
    return {
      enabled: Boolean(d.enabled),
      type: d.type === "fixed" ? "fixed" : "percentage",
      value: Math.max(0, Number(d.value) || 0),
      minProducts:
        d.minProducts != null && Number(d.minProducts) > 0
          ? Math.floor(Number(d.minProducts))
          : null,
      maxAmount:
        d.maxAmount != null && Number(d.maxAmount) > 0
          ? Number(d.maxAmount)
          : null,
      showBadge: d.showBadge !== false,
    };
  }

  /**
   * Live pricing engine — original, discount (with min/max), final, savings.
   */
  function totals(state) {
    let originalTotal = 0;
    let compareTotal = 0;
    let selectedCount = 0;
    let selectedUnits = 0;

    state.items.forEach((item) => {
      if (!item.selected || !item.inStock) return;
      const qty = Math.max(1, Number(item.quantity) || 1);
      const price = Number(item.price) || 0;
      const cmp =
        item.compareAtPrice && Number(item.compareAtPrice) > price
          ? Number(item.compareAtPrice)
          : price;
      originalTotal += price * qty;
      compareTotal += cmp * qty;
      selectedCount += 1;
      selectedUnits += qty;
    });

    originalTotal = roundMoney(originalTotal);
    compareTotal = roundMoney(compareTotal);

    const discount = state.discount || normalizeDiscount(null);
    const minProducts = discount.minProducts;
    const meetsMin =
      !discount.enabled ||
      minProducts == null ||
      selectedCount >= minProducts;

    let discountAmount = 0;
    let discountApplied = false;
    if (discount.enabled && discount.value > 0 && meetsMin && originalTotal > 0) {
      if (discount.type === "fixed") {
        discountAmount = discount.value;
      } else {
        discountAmount = (originalTotal * discount.value) / 100;
      }
      if (discount.maxAmount != null) {
        discountAmount = Math.min(discountAmount, discount.maxAmount);
      }
      discountAmount = Math.min(discountAmount, originalTotal);
      discountAmount = Math.max(0, roundMoney(discountAmount));
      discountApplied = discountAmount > 0;
    }

    const finalTotal = Math.max(0, roundMoney(originalTotal - discountAmount));
    const compareSavings = Math.max(0, roundMoney(compareTotal - originalTotal));
    const totalSavings = roundMoney(discountAmount + compareSavings);

    return {
      // legacy aliases (kept for callers)
      total: finalTotal,
      compare: compareTotal,
      savings: totalSavings,
      // explicit pricing summary
      originalTotal,
      discountAmount,
      finalTotal,
      totalSavings,
      compareSavings,
      discountApplied,
      meetsMin,
      minProducts,
      selectedCount,
      selectedUnits,
      discount,
    };
  }

  function roundMoney(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function badgeLabel(t) {
    const d = t.discount;
    if (!d?.enabled || !d.showBadge || !t.discountApplied) return "";
    if (d.type === "fixed") {
      return `Save $${(d.value || 0).toFixed(d.value % 1 === 0 ? 0 : 2)}`;
    }
    const pct = d.value % 1 === 0 ? d.value : Number(d.value).toFixed(1);
    return `Save ${pct}%`;
  }

  function discountLabel(t) {
    const d = t.discount;
    if (!d?.enabled || !t.discountApplied) return "";
    if (d.type === "fixed") {
      return `Discount ($${Number(d.value || 0).toFixed(2)})`;
    }
    const pct = d.value % 1 === 0 ? d.value : Number(d.value).toFixed(1);
    return `Discount (${pct}%)`;
  }

  function pricingSummaryHtml(t, options) {
    if (!options.showSummary || !options.showPrices) return "";

    const badge = options.showSavings !== false ? badgeLabel(t) : "";
    const minHint =
      t.discount?.enabled &&
      t.minProducts != null &&
      !t.meetsMin &&
      t.selectedCount > 0
        ? `<p class="smart-bundle__min-hint">Add ${t.minProducts - t.selectedCount} more product${
            t.minProducts - t.selectedCount === 1 ? "" : "s"
          } to unlock the discount.</p>`
        : "";

    const totalLabel = options.fullPricing ? "Subtotal" : "Bundle total";

    return `
      <div class="smart-bundle__summary${options.fullPricing ? " sb-full__totals" : ""}">
        ${
          badge
            ? `<div class="smart-bundle__badge" data-sb-badge>${escapeHtml(badge)}</div>`
            : ""
        }
        ${
          !options.fullPricing && (t.discountApplied || t.originalTotal > 0)
            ? `<div class="smart-bundle__row">
                <span>Original price</span>
                <span data-sb-original class="${t.discountApplied ? "smart-bundle__compare-price" : ""}">${money(
                  t.originalTotal,
                  options.currency,
                )}</span>
              </div>`
            : ""
        }
        ${
          t.discountApplied
            ? `<div class="smart-bundle__row smart-bundle__row--discount">
                <span>${escapeHtml(discountLabel(t))}</span>
                <span data-sb-discount>−${money(t.discountAmount, options.currency)}</span>
              </div>`
            : ""
        }
        ${
          options.showSavings !== false && t.discountApplied
            ? `<div class="smart-bundle__row">
                <span>You save</span>
                <span class="smart-bundle__savings" data-sb-savings>${money(
                  t.discountAmount,
                  options.currency,
                )}</span>
              </div>`
            : ""
        }
        ${
          options.showSavings !== false &&
          !t.discountApplied &&
          t.compareSavings > 0
            ? `<div class="smart-bundle__row">
                <span>You save</span>
                <span class="smart-bundle__savings" data-sb-savings>${money(
                  t.compareSavings,
                  options.currency,
                )}</span>
              </div>`
            : ""
        }
        <div class="smart-bundle__row smart-bundle__row--total">
          <span>${totalLabel}</span>
          <span data-sb-total>${money(t.finalTotal, options.currency)}</span>
        </div>
        ${minHint}
      </div>`;
  }

  function savingsPercent(state) {
    const t = totals(state);
    // Prefer configured group % even when nothing is selected yet
    if (t.discount?.enabled && t.discount.type === "percentage") {
      return Math.round(Number(t.discount.value) || 0);
    }
    if (t.discountApplied && t.discount?.type === "percentage") {
      return Math.round(Number(t.discount.value) || 0);
    }
    if (!t.originalTotal || t.originalTotal <= 0) return 0;
    if (t.discountApplied) {
      return Math.round((t.discountAmount / t.originalTotal) * 100);
    }
    if (!t.compare || t.compare <= 0) return 0;
    return Math.round((t.compareSavings / t.compare) * 100);
  }

  /**
   * Discount copy for progress banner / badges — from group rules, not live total.
   * percentage → "Save 10%" | fixed → "Save $5.00"
   */
  function discountSaveLabel(state, options) {
    const d = state?.discount || {};
    if (!d.enabled || !(Number(d.value) > 0)) return "";
    if (d.type === "fixed") {
      return `Save ${money(d.value, options?.currency)}`;
    }
    const v = Number(d.value) || 0;
    const pct = v % 1 === 0 ? String(v) : v.toFixed(1);
    return `Save ${pct}%`;
  }

  function progressMinProducts(state, options) {
    const fromDiscount = Number(state?.discount?.minProducts);
    if (Number.isFinite(fromDiscount) && fromDiscount > 0) {
      return Math.floor(fromDiscount);
    }
    return Math.max(1, options.progressMin || 3);
  }

  function buildProgressMessageHtml(state, options) {
    const min = progressMinProducts(state, options);
    const saveLabel = discountSaveLabel(state, options);
    const pct = savingsPercent(state);
    const amount =
      state?.discount?.type === "fixed"
        ? money(state.discount.value, options.currency)
        : money(0, options.currency);

    const raw = String(options.progressMessage || "").trim();
    const generic =
      !raw ||
      /save more\.?$/i.test(raw) ||
      /^add at least \{count\} products and save more\.?$/i.test(raw);

    if (generic) {
      if (saveLabel) {
        return `Add at least <strong>${min} products</strong> and <strong>${escapeHtml(
          saveLabel,
        )}</strong>.`;
      }
      return `Add at least <strong>${min} products</strong> to build your bundle.`;
    }

    return escapeHtml(raw)
      .replace(/\{count\}/gi, String(min))
      .replace(/\{percent\}/gi, String(pct || 0))
      .replace(/\{amount\}/gi, escapeHtml(amount))
      .replace(/\{save\}/gi, escapeHtml(saveLabel || "save more"))
      .replace(/\{save_label\}/gi, escapeHtml(saveLabel || "save more"));
  }

  function applyCustomCss(root, css) {
    let styleEl = root.querySelector("[data-sb-custom-css]");
    if (!css) {
      if (styleEl) styleEl.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.setAttribute("data-sb-custom-css", "1");
      root.prepend(styleEl);
    }
    // Scope roughly to this widget id if present
    const id = root.id ? `#${root.id}` : ".smart-bundle";
    styleEl.textContent = String(css).replace(/:root/g, id);
  }

  function hideLoading(root) {
    root.querySelectorAll("[data-sb-loading]").forEach((el) => {
      el.hidden = true;
      el.setAttribute("hidden", "");
      el.style.display = "none";
      el.classList.add("is-hidden");
    });
  }

  function showLoading(root) {
    root.querySelectorAll("[data-sb-loading]").forEach((el) => {
      el.hidden = false;
      el.removeAttribute("hidden");
      el.style.display = "";
      el.classList.remove("is-hidden");
    });
  }

  function render(root, state, options) {
    hideLoading(root);
    applyCustomCss(root, options.customCss);
    root.dataset.layout = options.layout;
    root.classList.toggle("smart-bundle--full", options.layout === "full");
    root.classList.toggle("smart-bundle--compact", options.layout !== "full");
    root.classList.toggle("smart-bundle--builder", options.layout === "full");

    if (options.layout === "full") {
      renderFull(root, state, options);
    } else {
      renderCompact(root, state, options);
    }
    bindEvents(root, state, options);
  }

  /* ---------- Compact list (before ATC style) ---------- */
  function resolveDisplayTitle(state, options) {
    return String(options.overlayTitle || state.title || "").trim();
  }

  function renderCompact(root, state, options) {
    const content = root.querySelector("[data-sb-content]");
    const t = totals(state);
    const title = resolveDisplayTitle(state, options);
    const description =
      options.showDescription === false
        ? ""
        : options.overlayDescription || state.description || "";
    const showTitle = options.showBundleTitle !== false && title;

    content.hidden = false;
    content.innerHTML = `
      ${
        showTitle || description
          ? `<div class="smart-bundle__header">
              ${
                showTitle
                  ? `<h3 class="smart-bundle__title">${escapeHtml(title)}</h3>`
                  : ""
              }
              ${
                description
                  ? `<p class="smart-bundle__description">${escapeHtml(description)}</p>`
                  : ""
              }
            </div>`
          : ""
      }
      <ul class="smart-bundle__list" role="list">
        ${state.items.map((item, index) => compactItem(item, index, options, t)).join("")}
      </ul>
      ${pricingSummaryHtml(t, options)}
      <button type="button" class="smart-bundle__cta" data-action="add" ${t.selectedCount === 0 ? "disabled" : ""}>
        ${escapeHtml(options.buttonText)}
      </button>
    `;
  }

  function compactItem(item, index, options, pricing) {
    const price = Number(item.price) || 0;
    const cmp = item.compareAtPrice ? Number(item.compareAtPrice) : null;
    const disabled = !item.inStock;
    // Unit sale price when this line participates in an active bundle discount
    const selected = item.selected && !disabled;
    const line = selected ? linePricing(item, pricing) : null;
    const unitSale =
      line?.discounted && line.qty > 0
        ? roundMoney(line.lineFinal / line.qty)
        : null;
    const showSale = unitSale != null && unitSale < price;

    let priceHtml = "";
    if (options.showPrices) {
      if (showSale) {
        priceHtml = `
          <span class="smart-bundle__price is-sale">${money(unitSale, options.currency)}</span>
          <span class="smart-bundle__compare is-bundle-was">${money(price, options.currency)}</span>
          ${itemBadgeHtml(pricing, options, line)}`;
      } else {
        priceHtml = `<span class="smart-bundle__price">${money(price, options.currency)}</span>`;
        if (options.showCompare && cmp && cmp > price) {
          priceHtml += `<span class="smart-bundle__compare">${money(cmp, options.currency)}</span>`;
        }
      }
    }

    return `
      <li class="smart-bundle__item ${item.selected ? "" : "is-excluded"} ${disabled ? "is-oos" : ""}" data-index="${index}">
        <div class="smart-bundle__check">
          <input
            type="checkbox"
            data-action="toggle"
            data-index="${index}"
            ${item.selected && !disabled ? "checked" : ""}
            ${disabled ? "disabled" : ""}
            aria-label="Include ${escapeHtml(item.title || "product")}"
          />
        </div>
        ${
          options.showImages
            ? `<div class="smart-bundle__image">
                <img src="${escapeAttr(item.image || PLACEHOLDER)}" alt="${escapeAttr(item.title || "")}" loading="lazy" width="72" height="72" />
              </div>`
            : ""
        }
        <div class="smart-bundle__body">
          <p class="smart-bundle__name">${escapeHtml(item.title || "Product")}</p>
          ${variantControl(item, index, options, "compact")}
          <div class="smart-bundle__meta">
            ${priceHtml}
            ${
              options.showStock
                ? `<span class="smart-bundle__stock ${item.inStock ? "is-in" : "is-out"}">${
                    item.inStock ? "In stock" : escapeHtml(options.outOfStockText)
                  }</span>`
                : ""
            }
          </div>
          ${
            options.showQty && item.inStock
              ? qtyControl(index, item.quantity)
              : ""
          }
        </div>
      </li>`;
  }

  /* ---------- Full-width builder (ref design: grid left + sticky sidebar) ---------- */
  function renderFull(root, state, options) {
    const content = root.querySelector("[data-sb-content]");
    const t = totals(state);
    const selected = state.items.filter((i) => i.selected && i.inStock);
    const centerTitle = resolveDisplayTitle(state, options);
    const showCenterTitle = options.showBundleTitle !== false && centerTitle;
    // Sidebar keeps the reference "Bundle Contents" label
    const sidebarTitle = "Bundle Contents";
    const description =
      options.showDescription === false
        ? ""
        : options.overlayDescription || state.description || "";
    const min = progressMinProducts(state, options);
    const progress = Math.min(1, selected.length / min);
    const progressMsgHtml = buildProgressMessageHtml(state, options);

    const fullOpts = { ...options, fullPricing: true };
    // Normalize legacy theme / app defaults to the current CTA label
    const rawCta = String(options.buttonText || "").trim();
    const legacyCtas = new Set([
      "Add all to Cart",
      "Add All to Cart",
      "Add all to cart",
      "Add Bundle to Cart",
      "Add Selected Products to Cart",
    ]);
    const ctaLabel =
      rawCta && !legacyCtas.has(rawCta) ? rawCta : "Add to Cart";

    content.hidden = false;
    content.innerHTML = `
      <div class="sb-full" data-sb-builder>
        ${
          showCenterTitle
            ? `<h2 class="sb-full__heading">${escapeHtml(centerTitle)}</h2>`
            : ""
        }
        <div class="sb-full__row">
          <div class="sb-full__main">
            <div class="sb-full__grid" role="list">
              ${state.items.map((item, index) => fullCard(item, index, options, t)).join("")}
            </div>
          </div>
          <aside class="sb-full__summary" aria-label="Bundle contents">
            <div class="sb-full__summary-inner">
              <h3 class="sb-full__summary-title">${escapeHtml(sidebarTitle)}</h3>
              ${
                description
                  ? `<p class="sb-full__summary-desc">${escapeHtml(description)}</p>`
                  : ""
              }
              ${
                options.showProgress
                  ? `<div class="sb-full__progress">
                    <p class="sb-full__progress-msg">${progressMsgHtml}</p>
                    <div class="sb-full__progress-track" role="progressbar" aria-valuenow="${selected.length}" aria-valuemin="0" aria-valuemax="${min}" aria-label="Bundle progress">
                      <div class="sb-full__progress-bar" style="width:${Math.round(progress * 100)}%"></div>
                    </div>
                  </div>`
                  : ""
              }
              <ul class="sb-full__picked" role="list">
                ${selected
                  .map((item) => {
                    const index = state.items.indexOf(item);
                    return fullPickedRow(item, index, options, t);
                  })
                  .join("")}
                ${
                  selected.length === 0
                    ? `<li class="sb-full__empty">Select products to add them here.</li>`
                    : options.showProgress
                      ? Array.from({
                          length: Math.max(0, min - selected.length),
                        })
                          .map(
                            () => `
                      <li class="sb-full__picked-item is-placeholder" aria-hidden="true">
                        <div class="sb-full__thumb is-skeleton"></div>
                        <div class="sb-full__picked-meta">
                          <div class="sb-full__skeleton-line"></div>
                          <div class="sb-full__skeleton-line short"></div>
                        </div>
                      </li>`,
                          )
                          .join("")
                      : ""
                }
              </ul>
              <div class="sb-full__footer">
                ${pricingSummaryHtml(t, fullOpts)}
                <button type="button" class="smart-bundle__cta sb-full__cta" data-action="add" ${t.selectedCount === 0 ? "disabled" : ""}>
                  ${escapeHtml(ctaLabel)}
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    `;
  }

  function fullCard(item, index, options, pricing) {
    const price = Number(item.price) || 0;
    const cmp = item.compareAtPrice ? Number(item.compareAtPrice) : null;
    const oos = !item.inStock;
    const selected = item.selected && !oos;
    const line = selected ? linePricing(item, pricing) : null;
    const unitSale =
      line?.discounted && line.qty > 0
        ? roundMoney(line.lineFinal / line.qty)
        : null;
    const showSale = unitSale != null && unitSale < price;

    let actionHtml;
    if (oos) {
      actionHtml = `<button type="button" class="sb-card__btn sb-card__btn--oos" disabled>${escapeHtml(options.outOfStockText)}</button>`;
    } else if (selected) {
      actionHtml = `<button type="button" class="sb-card__btn sb-card__btn--added" data-action="toggle" data-index="${index}">${escapeHtml(options.addedToBundleText)}</button>`;
    } else {
      actionHtml = `<button type="button" class="sb-card__btn sb-card__btn--add" data-action="toggle" data-index="${index}">${escapeHtml(options.addToBundleText)}</button>`;
    }

    let pricesHtml = "";
    if (options.showPrices) {
      if (showSale) {
        pricesHtml = `
          <span class="smart-bundle__price is-sale">${money(unitSale, options.currency)}</span>
          <span class="smart-bundle__compare">${money(price, options.currency)}</span>
          ${itemBadgeHtml(pricing, options, line)}`;
      } else {
        pricesHtml = `<span class="smart-bundle__price">${money(price, options.currency)}</span>`;
        if (options.showCompare && cmp && cmp > price) {
          pricesHtml += `<span class="smart-bundle__compare">${money(cmp, options.currency)}</span>`;
        }
      }
    }

    // Reference design: cards show image, title, price, CTA only (qty lives in sidebar)
    return `
      <article class="sb-card ${selected ? "is-selected" : ""} ${oos ? "is-oos" : ""}" data-index="${index}" role="listitem">
        ${
          options.showImages
            ? `<div class="sb-card__media">
                <img src="${escapeAttr(item.image || PLACEHOLDER)}" alt="${escapeAttr(item.title || "")}" loading="lazy" width="280" height="280" />
              </div>`
            : ""
        }
        <div class="sb-card__body">
          <h4 class="sb-card__title">${escapeHtml(item.title || "Product")}</h4>
          ${
            options.showVariants &&
            item.variantTitle &&
            item.variantTitle !== "Default Title"
              ? `<p class="sb-card__variant-label">${escapeHtml(item.variantTitle)}</p>`
              : ""
          }
          <div class="sb-card__prices">
            ${pricesHtml}
          </div>
          ${actionHtml}
        </div>
      </article>`;
  }

  function linePricing(item, t) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unit = Number(item.price) || 0;
    const lineOriginal = roundMoney(unit * qty);
    let lineDiscount = 0;
    let lineFinal = lineOriginal;

    if (t?.discountApplied && t.originalTotal > 0 && lineOriginal > 0) {
      // Allocate bundle discount proportionally across line subtotals
      lineDiscount = roundMoney((t.discountAmount * lineOriginal) / t.originalTotal);
      lineFinal = Math.max(0, roundMoney(lineOriginal - lineDiscount));
    }

    return {
      qty,
      unit,
      lineOriginal,
      lineDiscount,
      lineFinal,
      discounted: lineDiscount > 0,
    };
  }

  function itemBadgeHtml(pricing, options, line) {
    if (options.showSavings === false) return "";
    const d = pricing?.discount;
    if (!d?.enabled || !d.showBadge || !pricing?.discountApplied) return "";

    // Per-line badge: savings from this product's regular total vs sale total
    if (line?.discounted && line.lineDiscount > 0) {
      if (d.type === "fixed") {
        return `<span class="sb-full__item-badge">Save ${money(
          line.lineDiscount,
          options.currency,
        )}</span>`;
      }
      const pct = d.value % 1 === 0 ? d.value : Number(d.value).toFixed(1);
      return `<span class="sb-full__item-badge">Save ${pct}%</span>`;
    }

    const label = badgeLabel(pricing);
    if (!label) return "";
    return `<span class="sb-full__item-badge">${escapeHtml(label)}</span>`;
  }

  function fullPickedRow(item, index, options, pricing) {
    const line = linePricing(item, pricing);
    let priceHtml = "";
    if (options.showPrices) {
      if (line.discounted) {
        priceHtml = `
          <div class="sb-full__picked-prices">
            <span class="sb-full__picked-price is-sale">${money(line.lineFinal, options.currency)}</span>
            <span class="sb-full__picked-price is-compare">${money(line.lineOriginal, options.currency)}</span>
            ${itemBadgeHtml(pricing, options, line)}
          </div>`;
      } else {
        priceHtml = `<span class="sb-full__picked-price">${money(line.lineOriginal, options.currency)}</span>`;
      }
    }

    return `
      <li class="sb-full__picked-item" data-index="${index}">
        ${
          options.showImages
            ? `<div class="sb-full__thumb">
                <img src="${escapeAttr(item.image || PLACEHOLDER)}" alt="" loading="lazy" width="48" height="48" />
              </div>`
            : ""
        }
        <div class="sb-full__picked-meta">
          <p class="sb-full__picked-name">${escapeHtml(item.title || "Product")}</p>
          ${priceHtml}
          ${
            options.showQty
              ? qtyControl(index, item.quantity, "sb-full__qty")
              : ""
          }
        </div>
        <button type="button" class="sb-full__remove" data-action="remove" data-index="${index}" aria-label="Remove ${escapeHtml(item.title || "product")}">
          ${ICONS.trash}
        </button>
      </li>`;
  }

  function variantControl(item, index, options, mode) {
    // Hide variant dropdown (bundle stores a fixed variant; selector is not useful)
    return "";
  }

  function qtyControl(index, quantity, extraClass) {
    return `
      <div class="smart-bundle__qty ${extraClass || ""}" role="group" aria-label="Quantity">
        <button type="button" data-action="qty-dec" data-index="${index}" aria-label="Decrease quantity">−</button>
        <input type="number" min="1" value="${quantity}" data-action="qty" data-index="${index}" />
        <button type="button" data-action="qty-inc" data-index="${index}" aria-label="Increase quantity">+</button>
      </div>`;
  }

  function bindEvents(root, state, options) {
    const content = root.querySelector("[data-sb-content]");
    if (!content) return;

    content.querySelectorAll("[data-action='toggle']").forEach((el) => {
      el.addEventListener(el.tagName === "INPUT" ? "change" : "click", () => {
        const i = Number(el.dataset.index);
        const item = state.items[i];
        if (!item || !item.inStock) return;
        if (el.tagName === "INPUT") {
          item.selected = el.checked;
        } else {
          item.selected = !item.selected;
        }
        render(root, state, options);
      });
    });

    content.querySelectorAll("[data-action='remove']").forEach((el) => {
      el.addEventListener("click", () => {
        const i = Number(el.dataset.index);
        if (!state.items[i]) return;
        state.items[i].selected = false;
        render(root, state, options);
      });
    });

    content.querySelectorAll("[data-action='qty-dec']").forEach((el) => {
      el.addEventListener("click", () => {
        const i = Number(el.dataset.index);
        state.items[i].quantity = Math.max(1, state.items[i].quantity - 1);
        render(root, state, options);
      });
    });

    content.querySelectorAll("[data-action='qty-inc']").forEach((el) => {
      el.addEventListener("click", () => {
        const i = Number(el.dataset.index);
        state.items[i].quantity = Math.max(1, state.items[i].quantity + 1);
        render(root, state, options);
      });
    });

    content.querySelectorAll("[data-action='qty']").forEach((el) => {
      el.addEventListener("change", () => {
        const i = Number(el.dataset.index);
        state.items[i].quantity = Math.max(1, parseInt(el.value, 10) || 1);
        render(root, state, options);
      });
    });

    const addBtn = content.querySelector("[data-action='add']");
    if (addBtn) {
      addBtn.addEventListener("click", () => addToCart(root, state, addBtn, options));
    }
  }

  async function addToCart(root, state, button, options) {
    const pricing = totals(state);
    const items = state.items
      .filter((i) => i.selected && i.inStock && i.variantId)
      .map((i) => {
        const line = {
          id: Number(i.variantId),
          quantity: i.quantity,
          properties: {
            _sb_bundle_id: state.id || root.dataset.bundleId || "",
            _sb_bundle_title: state.title || "",
          },
        };
        // Discount Function reads these line attributes for cart/checkout pricing
        const d = state.discount || pricing.discount;
        if (d?.enabled && Number(d.value) > 0) {
          line.properties._sb_discount_type = d.type || "percentage";
          line.properties._sb_discount_value = String(d.value || 0);
          if (d.minProducts != null) {
            line.properties._sb_min_products = String(d.minProducts);
          }
          if (d.maxAmount != null) {
            line.properties._sb_max_discount = String(d.maxAmount);
          }
        }
        if (pricing.discountApplied) {
          line.properties._sb_bundle_discount = String(pricing.discountAmount);
          line.properties._sb_original_total = String(pricing.originalTotal);
          line.properties._sb_final_total = String(pricing.finalTotal);
        }
        return line;
      });

    if (!items.length) {
      showToast(root, "Select at least one available product", true);
      return;
    }

    button.disabled = true;
    const original = button.textContent;
    button.textContent = "Adding…";

    try {
      const cartAdd = window.Shopify?.routes?.root
        ? `${window.Shopify.routes.root}cart/add.js`
        : "/cart/add.js";

      const res = await fetch(cartAdd, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ items }),
        credentials: "same-origin",
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.description || err.message || "Could not add to cart");
      }

      showToast(root, "Bundle added to cart");
      document.dispatchEvent(
        new CustomEvent("smart-bundle:added", { detail: { items } }),
      );

      if (window.theme?.cart?.refresh) {
        try {
          window.theme.cart.refresh();
        } catch (_) {}
      }
      fetch(
        window.Shopify?.routes?.root
          ? `${window.Shopify.routes.root}cart.js`
          : "/cart.js",
      )
        .then((r) => r.json())
        .then((cart) => {
          document.dispatchEvent(new CustomEvent("cart:updated", { detail: cart }));
          document.dispatchEvent(new CustomEvent("cart:refresh"));
        })
        .catch(() => {});
    } catch (error) {
      showToast(root, error.message || "Add to cart failed", true);
    } finally {
      button.disabled = totals(state).selectedCount === 0;
      button.textContent = original;
    }
  }

  function showToast(root, message, isError) {
    const toast = root.querySelector("[data-sb-toast]");
    if (!toast) return;
    toast.hidden = false;
    toast.textContent = message;
    toast.classList.toggle("is-error", Boolean(isError));
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.hidden = true;
    }, 3500);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, "&#39;");
  }

  async function initRoot(root) {
    if (root.dataset.sbInitialized === "1") return;
    root.dataset.sbInitialized = "1";

    const errorEl = root.querySelector("[data-sb-error]");
    const content = root.querySelector("[data-sb-content]");

    try {
      const data = await fetchBundle(root);
      const bundle = data.bundle;
      hideLoading(root);
      if (!bundle?.products?.length) {
        // Allow retry after catalog publish
        delete root.dataset.sbInitialized;
        if (errorEl) {
          errorEl.hidden = false;
          errorEl.textContent =
            "This bundle has no products yet. Add products in the Smart Bundle app, Save, then refresh.";
        }
        return;
      }
      const options = readOptions(root, data.widgetSettings || null);
      const state = createState(bundle);
      // Never pre-select products — customer opts in via checkbox / Add to Bundle
      state.items.forEach((item) => {
        item.selected = false;
      });
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = "";
      }
      root.hidden = false;
      render(root, state, options);
    } catch (error) {
      // Allow delayed re-init after embed reposition / catalog publish
      delete root.dataset.sbInitialized;
      hideLoading(root);
      if (content) content.hidden = true;
      // No assignment for this product — hide widget quietly
      if (
        error?.code === "NOT_ASSIGNED" ||
        String(error.message || "") === "NOT_ASSIGNED"
      ) {
        root.hidden = true;
        root.dataset.sbInitialized = "1";
        return;
      }
      const msg = String(error.message || "").toLowerCase();
      if (
        msg.includes("subscription inactive") ||
        msg.includes("widget disabled")
      ) {
        root.hidden = true;
        root.dataset.sbInitialized = "1";
        return;
      }
      if (errorEl) {
        errorEl.hidden = false;
        errorEl.textContent =
          error.message ||
          "Unable to load bundle. Open the Smart Bundle app to publish catalog, then refresh this page.";
      }
    }
  }

  function boot() {
    expandHomepageHosts();
    document.querySelectorAll("[data-smart-bundle]").forEach((root) => {
      if (root.dataset.sbBooting) return;
      if (root.dataset.sbInitialized === "1" && !root.dataset.sbForceReset) return;
      root.dataset.sbBooting = "1";
      if (root.dataset.sbForceReset === "1") {
        delete root.dataset.sbInitialized;
        delete root.dataset.sbForceReset;
      }
      initRoot(root).finally(() => {
        delete root.dataset.sbBooting;
      });
    });
  }

  /**
   * Homepage Bundles host: expand published homepage list into widget roots.
   */
  function expandHomepageHosts() {
    document.querySelectorAll("[data-sb-home-host]").forEach((host) => {
      if (host.dataset.sbHomeExpanded === "1" && !host.dataset.sbForceReset) {
        return;
      }
      const mount = host.querySelector("[data-sb-home-mount]");
      if (!mount) return;

      const payloadScript = host.querySelector(
        'script[type="application/json"][data-sb-home-payload]',
      );
      let payload = null;
      if (payloadScript) {
        try {
          payload = JSON.parse(payloadScript.textContent || "null");
        } catch {
          payload = null;
        }
      }

      let list = coerceJsonValue(payload?.homepage);
      if (!Array.isArray(list)) list = [];

      // Catalog fallback only when homepage metafield was never set (null payload).
      // Empty array [] means merchant has no homepage bundles published — do not resurrect.
      const homepageFieldMissing =
        payload == null ||
        payload.homepage == null ||
        payload.homepage === undefined;
      if (!list.length && homepageFieldMissing && payload?.catalog) {
        const catalog = coerceJsonValue(payload.catalog);
        if (catalog && typeof catalog === "object") {
          list = Object.values(catalog)
            .filter(
              (b) =>
                b &&
                (b.locations?.homepage === true || b.showOnHomepage === true),
            )
            .sort(
              (a, b) =>
                Number(a.homepageSortOrder || 100) -
                Number(b.homepageSortOrder || 100),
            );
        }
      }

      const emptyEl = host.querySelector("[data-sb-home-empty]");
      mount.innerHTML = "";

      if (!list.length) {
        if (emptyEl) emptyEl.hidden = false;
        host.dataset.sbHomeExpanded = "1";
        return;
      }
      if (emptyEl) emptyEl.hidden = true;

      const gap = host.getAttribute("data-bundle-gap") || "32";
      const layout = host.getAttribute("data-layout") || "full";
      if (!host.id) {
        host.id = `sb-home-host-${Math.random().toString(36).slice(2, 9)}`;
      }
      const attrNames = [
        "data-proxy-url",
        "data-currency",
        "data-money-format",
        "data-layout",
        "data-show-images",
        "data-show-prices",
        "data-show-compare",
        "data-show-savings",
        "data-show-qty",
        "data-show-variants",
        "data-show-stock",
        "data-show-summary",
        "data-show-bundle-title",
        "data-show-description",
        "data-show-progress",
        "data-progress-min",
        "data-button-text",
        "data-add-to-bundle-text",
        "data-added-to-bundle-text",
        "data-out-of-stock-text",
      ];

      // Copy CSS variables only (not padding/margin that would stack per bundle)
      const cssVars = {};
      [
        "--sb-btn-bg",
        "--sb-btn-text",
        "--sb-bg",
        "--sb-radius",
        "--sb-font-size",
        "--sb-spacing",
        "--sb-text",
        "--sb-accent",
      ].forEach((k) => {
        const v = host.style.getPropertyValue(k);
        if (v) cssVars[k] = v;
      });

      list.forEach((entry, index) => {
        const bundle = coerceJsonValue(entry);
        if (!bundle || !bundle.id) return;
        if (
          bundle.locations &&
          bundle.locations.homepage === false
        ) {
          return;
        }

        const root = document.createElement("div");
        root.id = `smart-bundle-home-${host.id}-${index + 1}`;
        root.className = `smart-bundle smart-bundle--${layout} smart-bundle--page`;
        root.setAttribute("data-smart-bundle", "");
        root.setAttribute("data-bundle-id", String(bundle.id));
        root.setAttribute("data-display-context", "homepage");
        root.style.marginBottom = `${gap}px`;
        Object.keys(cssVars).forEach((k) =>
          root.style.setProperty(k, cssVars[k]),
        );

        attrNames.forEach((name) => {
          const val = host.getAttribute(name);
          if (val != null) root.setAttribute(name, val);
        });

        const emb = document.createElement("script");
        emb.type = "application/json";
        emb.setAttribute("data-sb-embedded", "");
        emb.textContent = JSON.stringify({
          bundleId: bundle.id,
          context: "homepage",
          bundle,
          catalog: payload?.catalog || null,
          homepage: list,
        });
        root.appendChild(emb);

        const loading = document.createElement("div");
        loading.className = "smart-bundle__loading";
        loading.setAttribute("data-sb-loading", "");
        loading.innerHTML =
          '<div class="smart-bundle__spinner" aria-hidden="true"></div><span>Loading bundle…</span>';
        root.appendChild(loading);

        const content = document.createElement("div");
        content.className = "smart-bundle__content";
        content.setAttribute("data-sb-content", "");
        content.hidden = true;
        root.appendChild(content);

        const errorEl = document.createElement("div");
        errorEl.className = "smart-bundle__error";
        errorEl.setAttribute("data-sb-error", "");
        errorEl.hidden = true;
        root.appendChild(errorEl);

        const toast = document.createElement("div");
        toast.className = "smart-bundle__toast";
        toast.setAttribute("data-sb-toast", "");
        toast.hidden = true;
        toast.setAttribute("role", "status");
        root.appendChild(toast);

        mount.appendChild(root);
      });

      host.dataset.sbHomeExpanded = "1";
      delete host.dataset.sbForceReset;
    });
  }

  // Expose for app-embed reposition script
  window.SmartBundleBoot = boot;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  // Re-try after theme/app-embed repositions DOM
  setTimeout(boot, 250);
  setTimeout(boot, 1200);

  document.addEventListener("shopify:section:load", () => {
    document.querySelectorAll("[data-sb-home-host]").forEach((el) => {
      el.dataset.sbForceReset = "1";
      delete el.dataset.sbHomeExpanded;
    });
    document.querySelectorAll("[data-smart-bundle]").forEach((el) => {
      el.dataset.sbForceReset = "1";
      delete el.dataset.sbInitialized;
    });
    boot();
  });
})();
