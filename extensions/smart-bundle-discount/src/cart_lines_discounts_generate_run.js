import {
  DiscountClass,
  ProductDiscountSelectionStrategy,
} from "../generated/api";

/**
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * Apply Smart Bundle Group discounts to cart lines tagged with
 * `_sb_bundle_id` + discount attributes (set by the storefront widget).
 * Uses Shopify Discount Functions / Automatic App Discount pipeline.
 *
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  if (!input?.cart?.lines?.length) {
    return { operations: [] };
  }

  const hasProductDiscountClass = (input.discount?.discountClasses || []).includes(
    DiscountClass.Product,
  );
  if (!hasProductDiscountClass) {
    return { operations: [] };
  }

  /** @type {Map<string, Array<any>>} */
  const groups = new Map();

  for (const line of input.cart.lines) {
    const bundleId = line.bundleId?.value?.trim();
    if (!bundleId) continue;
    if (!groups.has(bundleId)) groups.set(bundleId, []);
    groups.get(bundleId).push(line);
  }

  if (groups.size === 0) {
    return { operations: [] };
  }

  const candidates = [];

  for (const [bundleId, lines] of groups.entries()) {
    const configLine = lines.find(
      (l) => l.discountType?.value && l.discountValue?.value,
    ) || lines[0];

    const typeRaw = (configLine.discountType?.value || "").toLowerCase();
    const isFixed = typeRaw === "fixed";
    const discountValue = parseFloat(configLine.discountValue?.value || "0");
    if (!(discountValue > 0)) continue;

    const minProductsRaw = configLine.minProducts?.value;
    const minProducts =
      minProductsRaw != null && String(minProductsRaw).trim() !== ""
        ? parseInt(minProductsRaw, 10)
        : 0;

    // Product count = distinct cart lines in this bundle (matches widget selection count)
    const productCount = lines.length;
    if (minProducts > 0 && productCount < minProducts) continue;

    let subtotal = 0;
    for (const line of lines) {
      subtotal += parseFloat(line.cost?.subtotalAmount?.amount || "0");
    }
    if (!(subtotal > 0)) continue;

    let discountAmount = 0;
    if (isFixed) {
      discountAmount = discountValue;
    } else {
      // percentage 0–100
      const pct = Math.min(100, Math.max(0, discountValue));
      discountAmount = (subtotal * pct) / 100;
    }

    const maxAmountRaw = configLine.maxAmount?.value;
    if (maxAmountRaw != null && String(maxAmountRaw).trim() !== "") {
      const maxAmount = parseFloat(maxAmountRaw);
      if (Number.isFinite(maxAmount) && maxAmount > 0) {
        discountAmount = Math.min(discountAmount, maxAmount);
      }
    }

    discountAmount = Math.min(discountAmount, subtotal);
    discountAmount = Math.round(discountAmount * 100) / 100;
    if (!(discountAmount > 0)) continue;

    const title = configLine.bundleTitle?.value || "Bundle";
    const message = isFixed
      ? `${title}: Save $${formatMoney(discountAmount)}`
      : `${title}: Save ${formatPct(discountValue)}%`;

    candidates.push({
      message,
      targets: lines.map((line) => ({
        cartLine: {
          id: line.id,
        },
      })),
      value: {
        // Fixed amount is allocated across targets proportionally by Shopify
        fixedAmount: {
          amount: discountAmount.toFixed(2),
        },
      },
    });
  }

  if (!candidates.length) {
    return { operations: [] };
  }

  return {
    operations: [
      {
        productDiscountsAdd: {
          candidates,
          selectionStrategy: ProductDiscountSelectionStrategy.All,
        },
      },
    ],
  };
}

function formatMoney(n) {
  return Number(n).toFixed(Number(n) % 1 === 0 ? 0 : 2);
}

function formatPct(n) {
  const v = Number(n);
  return v % 1 === 0 ? String(v) : v.toFixed(1);
}
