import { useEffect, useState, useRef } from "react";
import {
  useActionData,
  useLoaderData,
  useNavigate,
  useNavigation,
  useSubmit,
  useFetcher,
} from "@remix-run/react";
import { json, redirect } from "@remix-run/node";
import {
  Page,
  Card,
  FormLayout,
  TextField,
  Select,
  Button,
  BlockStack,
  InlineStack,
  Text,
  Banner,
  Modal,
  Thumbnail,
  EmptyState,
  Divider,
  Checkbox,
  InlineGrid,
  Badge,
  Tabs,
  IndexTable,
  useIndexResourceState,
  Box,
  Pagination,
} from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  getBundleGroup,
  updateBundleGroup,
  deleteBundleGroups,
  addBundleProduct,
  removeBundleProduct,
  updateBundleProduct,
  reorderBundleProducts,
  addDisplayProducts,
  removeDisplayProducts,
  updateDisplayProduct,
  MAX_PRODUCTS_PER_BUNDLE,
} from "../models/bundle.server";
import {
  searchShopifyProducts,
  publishStorefrontCatalog,
  scheduleStorefrontCatalogPublish,
} from "../services/metafields.server";
import {
  resolveShopAccess,
  assertHasAccess,
  assertCanAddProduct,
} from "../services/billing.server";
import { resolveMaxProductsPerBundle } from "../billing/plans";

/**
 * After product-list mutations: respond quickly and publish storefront in background.
 * Full-await publish (used for update/delete) can take several seconds via GraphQL.
 */
function afterBundleChangeFast(admin, shop) {
  scheduleStorefrontCatalogPublish(admin, shop, {
    force: true,
    minIntervalMs: 0,
  });
}

async function afterBundleChange(admin, shop) {
  try {
    await publishStorefrontCatalog(admin, shop);
  } catch (error) {
    console.error("publishStorefrontCatalog failed", error);
  }
}

export const loader = async ({ request, params }) => {
  const { session, admin } = await authenticate.admin(request);
  const [access, group] = await Promise.all([
    resolveShopAccess(session.shop, admin),
    getBundleGroup(session.shop, params.id),
  ]);
  if (!group) {
    throw new Response("Not found", { status: 404 });
  }
  // Soft refresh in background only (throttled) — do not slow this page
  scheduleStorefrontCatalogPublish(admin, session.shop);
  return {
    group,
    maxProducts: resolveMaxProductsPerBundle(
      access.entitlements,
      MAX_PRODUCTS_PER_BUNDLE,
    ),
    subscription: access.subscription,
    entitlements: access.entitlements,
  };
};

export const action = async ({ request, params }) => {
  const { session, admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");
  const bundleId = params.id;

  try {
    const access = await resolveShopAccess(session.shop, admin);

    if (intent === "update") {
      assertHasAccess(access.subscription, "edit bundle groups");
      await updateBundleGroup(session.shop, bundleId, {
        title: String(formData.get("title") || ""),
        description: String(formData.get("description") || ""),
        status: String(formData.get("status") || "Active"),
        discountEnabled: formData.get("discountEnabled"),
        discountType: formData.get("discountType"),
        discountValue: formData.get("discountValue"),
        discountMinProducts: formData.get("discountMinProducts"),
        discountMaxAmount: formData.get("discountMaxAmount"),
        showSavingsBadge: formData.get("showSavingsBadge"),
        assignmentMethod: formData.get("assignmentMethod"),
        displayEnabled: formData.get("displayEnabled"),
        displayPriority: formData.get("displayPriority"),
        showOnProductPage: formData.get("showOnProductPage"),
        showOnHomepage: formData.get("showOnHomepage"),
        showOnCustomPage: formData.get("showOnCustomPage"),
        homepageSortOrder: formData.get("homepageSortOrder"),
      });
      await afterBundleChange(admin, session.shop);
      return json({ ok: true, message: "Bundle group saved" });
    }

    if (intent === "delete") {
      assertHasAccess(access.subscription, "delete bundle groups");
      await deleteBundleGroups(session.shop, [bundleId]);
      await afterBundleChange(admin, session.shop);
      return redirect("/app/bundles");
    }

    if (intent === "search_products") {
      assertHasAccess(access.subscription, "search products");
      const q = String(formData.get("query") || "");
      const products = await searchShopifyProducts(admin, q);
      return json({ ok: true, intent: "search_products", products });
    }

    if (intent === "add_product") {
      const group = await getBundleGroup(session.shop, bundleId);
      assertCanAddProduct(group?.products?.length || 0, access.subscription);
      await addBundleProduct(
        session.shop,
        bundleId,
        {
          shopifyProductId: String(formData.get("shopifyProductId") || ""),
          shopifyVariantId: String(formData.get("shopifyVariantId") || ""),
          productTitle: String(formData.get("productTitle") || ""),
          variantTitle: String(formData.get("variantTitle") || ""),
          productImage: String(formData.get("productImage") || ""),
          price: String(formData.get("price") || ""),
          compareAtPrice: String(formData.get("compareAtPrice") || ""),
          inventoryQuantity: formData.get("inventoryQuantity"),
          defaultQuantity: formData.get("defaultQuantity") || 1,
        },
        {
          maxProductsPerBundle: resolveMaxProductsPerBundle(
            access.entitlements,
            MAX_PRODUCTS_PER_BUNDLE,
          ),
        },
      );
      afterBundleChangeFast(admin, session.shop);
      return json({ ok: true, message: "Product added to bundle" });
    }

    if (intent === "remove_product") {
      assertHasAccess(access.subscription, "remove products");
      await removeBundleProduct(
        session.shop,
        bundleId,
        String(formData.get("productId") || ""),
      );
      afterBundleChangeFast(admin, session.shop);
      return json({ ok: true, message: "Product removed" });
    }

    if (intent === "update_product") {
      assertHasAccess(access.subscription, "update products");
      await updateBundleProduct(
        session.shop,
        bundleId,
        String(formData.get("productId") || ""),
        { defaultQuantity: formData.get("defaultQuantity") },
      );
      afterBundleChangeFast(admin, session.shop);
      return json({ ok: true, message: "Product updated" });
    }

    if (intent === "reorder") {
      assertHasAccess(access.subscription, "reorder products");
      const orderedIds = JSON.parse(String(formData.get("orderedIds") || "[]"));
      await reorderBundleProducts(session.shop, bundleId, orderedIds);
      afterBundleChangeFast(admin, session.shop);
      return json({ ok: true, message: "Order saved" });
    }

    if (intent === "add_display_products") {
      assertHasAccess(access.subscription, "assign display products");
      let products = [];
      try {
        products = JSON.parse(String(formData.get("products") || "[]"));
      } catch {
        throw new Error("Invalid product list");
      }
      if (!Array.isArray(products) || !products.length) {
        throw new Error("Select at least one product");
      }
      const result = await addDisplayProducts(session.shop, bundleId, products, {
        priority: formData.get("priority"),
      });
      afterBundleChangeFast(admin, session.shop);
      return json({
        ok: true,
        message:
          result.added > 0
            ? `Assigned ${result.added} product${result.added === 1 ? "" : "s"}`
            : "No new products assigned (duplicates skipped)",
      });
    }

    if (intent === "remove_display_products") {
      assertHasAccess(access.subscription, "remove display products");
      let ids = [];
      try {
        ids = JSON.parse(String(formData.get("ids") || "[]"));
      } catch {
        ids = [String(formData.get("id") || "")].filter(Boolean);
      }
      await removeDisplayProducts(session.shop, bundleId, ids);
      afterBundleChangeFast(admin, session.shop);
      return json({ ok: true, message: "Assignment removed" });
    }

    if (intent === "update_display_product") {
      assertHasAccess(access.subscription, "update display products");
      await updateDisplayProduct(
        session.shop,
        bundleId,
        String(formData.get("id") || ""),
        { priority: formData.get("priority") },
      );
      afterBundleChangeFast(admin, session.shop);
      return json({ ok: true, message: "Priority updated" });
    }

    return json({ ok: false, message: "Unknown action" }, { status: 400 });
  } catch (error) {
    return json(
      { ok: false, message: error.message || "Action failed" },
      { status: 400 },
    );
  }
};

function formatMoney(value) {
  if (value == null || value === "") return "—";
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  return `$${num.toFixed(2)}`;
}

function productStatusMeta(product) {
  const status = String(product?.status || "ACTIVE").toUpperCase();
  const statusLabel =
    product?.statusLabel ||
    (status === "ACTIVE"
      ? "Active"
      : status === "DRAFT"
        ? "Draft"
        : status === "ARCHIVED"
          ? "Archived"
          : status);
  const inStock = product?.inStock !== false;
  const stockLabel =
    product?.stockLabel || (inStock ? "In stock" : "Out of stock");
  const qty =
    product?.totalInventory != null && product.tracksInventory !== false
      ? Number(product.totalInventory)
      : null;
  return { status, statusLabel, inStock, stockLabel, qty };
}

function ProductStatusBadges({ product }) {
  const { status, statusLabel, inStock, stockLabel, qty } =
    productStatusMeta(product);

  return (
    <span className="sb-picker-meta">
      <span
        className={`sb-picker-chip sb-picker-chip--status is-${status.toLowerCase()}`}
      >
        <span className="sb-picker-chip__dot" aria-hidden />
        {statusLabel}
      </span>
      <span
        className={`sb-picker-chip sb-picker-chip--stock ${
          inStock ? "is-in" : "is-out"
        }`}
      >
        {stockLabel}
        {inStock && qty != null && Number.isFinite(qty) ? ` · ${qty}` : ""}
      </span>
    </span>
  );
}

function DisplayProductPickerRow({
  product,
  already,
  selected,
  onToggle,
}) {
  const rowClass = [
    "sb-picker-row",
    selected ? "is-selected" : "",
    already ? "is-assigned" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={rowClass}
      role="button"
      tabIndex={already ? -1 : 0}
      onClick={() => {
        if (!already) onToggle(product);
      }}
      onKeyDown={(event) => {
        if (already) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onToggle(product);
        }
      }}
    >
      <div className="sb-picker-row__media">
        <img
          src={
            product.image ||
            "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-image_large.png"
          }
          alt=""
        />
      </div>
      <div className="sb-picker-row__body">
        <p className="sb-picker-row__title">{product.title}</p>
        <ProductStatusBadges product={product} />
      </div>
      <div className="sb-picker-row__action">
        {already ? (
          <span className="sb-picker-row__assigned">Assigned</span>
        ) : (
          <Button
            size="slim"
            variant={selected ? "primary" : "secondary"}
            pressed={selected}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(product);
            }}
          >
            {selected ? "Selected" : "Select"}
          </Button>
        )}
      </div>
    </div>
  );
}


export default function BundleDetail() {
  const { group, maxProducts, subscription } = useLoaderData();
  const hasAccess = Boolean(subscription?.hasAccess);
  const actionData = useActionData();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const submit = useSubmit();
  const searchFetcher = useFetcher();
  const shopify = useAppBridge();

  const [selectedTab, setSelectedTab] = useState(0);
  const [title, setTitle] = useState(group.title);
  const [description, setDescription] = useState(group.description || "");
  const [status, setStatus] = useState(group.status);
  const [discountEnabled, setDiscountEnabled] = useState(
    Boolean(group.discountEnabled),
  );
  const [discountType, setDiscountType] = useState(
    group.discountType === "fixed" ? "fixed" : "percentage",
  );
  const [discountValue, setDiscountValue] = useState(
    String(Number(group.discountValue || 0)),
  );
  const [discountMinProducts, setDiscountMinProducts] = useState(
    group.discountMinProducts != null ? String(group.discountMinProducts) : "",
  );
  const [discountMaxAmount, setDiscountMaxAmount] = useState(
    group.discountMaxAmount != null ? String(Number(group.discountMaxAmount)) : "",
  );
  const [showSavingsBadge, setShowSavingsBadge] = useState(
    group.showSavingsBadge !== false,
  );
  const [assignmentMethod, setAssignmentMethod] = useState(
    group.assignmentMethod === "manual" ? "manual" : "metafield",
  );
  const [displayEnabled, setDisplayEnabled] = useState(
    group.displayEnabled !== false,
  );
  const [displayPriority, setDisplayPriority] = useState(
    String(group.displayPriority != null ? group.displayPriority : 100),
  );
  const [showOnProductPage, setShowOnProductPage] = useState(
    group.showOnProductPage !== false,
  );
  const [showOnHomepage, setShowOnHomepage] = useState(
    Boolean(group.showOnHomepage),
  );
  const [showOnCustomPage, setShowOnCustomPage] = useState(
    group.showOnCustomPage !== false,
  );
  // Homepage order kept for existing data; UI field removed (default 100)
  const homepageSortOrder =
    group.homepageSortOrder != null ? String(group.homepageSortOrder) : "100";
  const [displayProductsPage, setDisplayProductsPage] = useState(0);
  const DISPLAY_PRODUCTS_PAGE_SIZE = 5;
  const [assignedProductSearch, setAssignedProductSearch] = useState("");
  const [bundleProductSearch, setBundleProductSearch] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [displayPickerOpen, setDisplayPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [displaySearchQuery, setDisplaySearchQuery] = useState("");
  const [products, setProducts] = useState(group.products);
  const [displayProducts, setDisplayProducts] = useState(
    group.displayProducts || [],
  );
  const [dragId, setDragId] = useState(null);
  const [pendingDisplayIds, setPendingDisplayIds] = useState({});

  useEffect(() => {
    setProducts(group.products);
    setDisplayProducts(group.displayProducts || []);
    setTitle(group.title);
    setDescription(group.description || "");
    setStatus(group.status);
    setDiscountEnabled(Boolean(group.discountEnabled));
    setDiscountType(group.discountType === "fixed" ? "fixed" : "percentage");
    setDiscountValue(String(Number(group.discountValue || 0)));
    setDiscountMinProducts(
      group.discountMinProducts != null
        ? String(group.discountMinProducts)
        : "",
    );
    setDiscountMaxAmount(
      group.discountMaxAmount != null
        ? String(Number(group.discountMaxAmount))
        : "",
    );
    setShowSavingsBadge(group.showSavingsBadge !== false);
    setAssignmentMethod(
      group.assignmentMethod === "manual" ? "manual" : "metafield",
    );
    setDisplayEnabled(group.displayEnabled !== false);
    setDisplayPriority(
      String(group.displayPriority != null ? group.displayPriority : 100),
    );
    setShowOnProductPage(group.showOnProductPage !== false);
    setShowOnHomepage(Boolean(group.showOnHomepage));
    setShowOnCustomPage(group.showOnCustomPage !== false);
    setDisplayProductsPage(0);
  }, [group]);

  useEffect(() => {
    if (actionData?.message && actionData.intent !== "search_products") {
      shopify.toast.show(actionData.message, { isError: !actionData.ok });
    }
  }, [actionData, shopify]);

  const searchResults = searchFetcher.data?.products || [];
  const canAdd =
    hasAccess && (maxProducts == null || products.length < maxProducts);
  const productsOverLimit =
    maxProducts != null && products.length > maxProducts;
  const isBusy = navigation.state !== "idle";

  const {
    selectedResources,
    allResourcesSelected,
    handleSelectionChange,
    clearSelection,
  } = useIndexResourceState(displayProducts);

  const assignedSearchQ = assignedProductSearch.trim().toLowerCase();
  const filteredDisplayProducts = assignedSearchQ
    ? displayProducts.filter((row) =>
        String(row.productTitle || "")
          .toLowerCase()
          .includes(assignedSearchQ),
      )
    : displayProducts;

  const displayProductsPageCount = Math.max(
    1,
    Math.ceil(filteredDisplayProducts.length / DISPLAY_PRODUCTS_PAGE_SIZE),
  );
  const safeDisplayPage = Math.min(
    displayProductsPage,
    displayProductsPageCount - 1,
  );
  const pagedDisplayProducts = filteredDisplayProducts.slice(
    safeDisplayPage * DISPLAY_PRODUCTS_PAGE_SIZE,
    safeDisplayPage * DISPLAY_PRODUCTS_PAGE_SIZE + DISPLAY_PRODUCTS_PAGE_SIZE,
  );
  const displayPageFrom =
    filteredDisplayProducts.length === 0
      ? 0
      : safeDisplayPage * DISPLAY_PRODUCTS_PAGE_SIZE + 1;
  const displayPageTo = Math.min(
    filteredDisplayProducts.length,
    (safeDisplayPage + 1) * DISPLAY_PRODUCTS_PAGE_SIZE,
  );

  const bundleSearchQ = bundleProductSearch.trim().toLowerCase();
  const filteredBundleProducts = bundleSearchQ
    ? products.filter(
        (p) =>
          String(p.productTitle || "")
            .toLowerCase()
            .includes(bundleSearchQ) ||
          String(p.variantTitle || "")
            .toLowerCase()
            .includes(bundleSearchQ),
      )
    : products;

  const tabs = [
    { id: "settings", content: "Settings" },
    { id: "products", content: "Bundle products" },
    {
      id: "display",
      content: `Display (${(displayProducts || []).length})`,
    },
  ];

  const appendDiscountFields = (formData) => {
    formData.set("discountEnabled", discountEnabled ? "true" : "false");
    formData.set("discountType", discountType);
    formData.set("discountValue", discountValue);
    formData.set("discountMinProducts", discountMinProducts);
    formData.set("discountMaxAmount", discountMaxAmount);
    formData.set("showSavingsBadge", showSavingsBadge ? "true" : "false");
  };

  const appendDisplayFields = (formData) => {
    formData.set("assignmentMethod", assignmentMethod);
    formData.set("displayEnabled", displayEnabled ? "true" : "false");
    formData.set("displayPriority", displayPriority);
    formData.set("showOnProductPage", showOnProductPage ? "true" : "false");
    formData.set("showOnHomepage", showOnHomepage ? "true" : "false");
    formData.set("showOnCustomPage", showOnCustomPage ? "true" : "false");
    formData.set("homepageSortOrder", homepageSortOrder);
  };

  const saveGroup = () => {
    const formData = new FormData();
    formData.set("intent", "update");
    formData.set("title", title);
    formData.set("description", description);
    formData.set("status", status);
    appendDiscountFields(formData);
    appendDisplayFields(formData);
    submit(formData, { method: "post" });
  };

  const runSearch = (query) => {
    const formData = new FormData();
    formData.set("intent", "search_products");
    formData.set("query", query || "");
    searchFetcher.submit(formData, { method: "post" });
  };

  const addVariant = (product, variant) => {
    const formData = new FormData();
    formData.set("intent", "add_product");
    formData.set("shopifyProductId", product.id);
    formData.set("shopifyVariantId", variant.id);
    formData.set("productTitle", product.title);
    formData.set("variantTitle", variant.title);
    formData.set("productImage", variant.image || product.image || "");
    formData.set("price", variant.price || "");
    formData.set("compareAtPrice", variant.compareAtPrice || "");
    formData.set(
      "inventoryQuantity",
      variant.inventoryQuantity != null ? String(variant.inventoryQuantity) : "",
    );
    formData.set("defaultQuantity", "1");
    submit(formData, { method: "post" });
    // Keep modal open so multiple products can be added without reopening
  };

  const togglePendingDisplay = (product) => {
    setPendingDisplayIds((prev) => {
      const next = { ...prev };
      if (next[product.id]) {
        delete next[product.id];
      } else {
        next[product.id] = {
          id: product.id,
          title: product.title,
          image: product.image || "",
        };
      }
      return next;
    });
  };

  const assignSelectedDisplayProducts = () => {
    const list = Object.values(pendingDisplayIds);
    if (!list.length) return;
    const formData = new FormData();
    formData.set("intent", "add_display_products");
    formData.set(
      "products",
      JSON.stringify(
        list.map((p) => ({
          shopifyProductId: p.id,
          productTitle: p.title,
          productImage: p.image,
        })),
      ),
    );
    formData.set("priority", displayPriority);
    submit(formData, { method: "post" });
    setPendingDisplayIds({});
    setDisplayPickerOpen(false);
  };

  const dragIdRef = useRef(null);
  const productsOrderRef = useRef(products);
  useEffect(() => {
    productsOrderRef.current = products;
  }, [products]);

  const qtyTimers = useRef({});
  const priorityTimers = useRef({});

  const updateDisplayPriority = (id, priority) => {
    if (priorityTimers.current[id]) clearTimeout(priorityTimers.current[id]);
    priorityTimers.current[id] = setTimeout(() => {
      const formData = new FormData();
      formData.set("intent", "update_display_product");
      formData.set("id", id);
      formData.set("priority", String(priority));
      submit(formData, { method: "post" });
    }, 400);
  };

  const removeProduct = (productId) => {
    // Optimistic UI — remove instantly, server + storefront publish in background
    setProducts((prev) => prev.filter((p) => p.id !== productId));
    const formData = new FormData();
    formData.set("intent", "remove_product");
    formData.set("productId", productId);
    submit(formData, { method: "post" });
  };

  const removeDisplay = (ids) => {
    const idSet = new Set(ids.map(String));
    setDisplayProducts((prev) => prev.filter((p) => !idSet.has(String(p.id))));
    const formData = new FormData();
    formData.set("intent", "remove_display_products");
    formData.set("ids", JSON.stringify(ids));
    submit(formData, { method: "post" });
    clearSelection();
  };

  const changeQuantity = (productId, qty) => {
    if (qtyTimers.current[productId]) clearTimeout(qtyTimers.current[productId]);
    // Optimistically update UI list
    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId
          ? { ...p, defaultQuantity: Math.max(1, Number(qty) || 1) }
          : p,
      ),
    );
    qtyTimers.current[productId] = setTimeout(() => {
      const formData = new FormData();
      formData.set("intent", "update_product");
      formData.set("productId", productId);
      formData.set("defaultQuantity", String(Math.max(1, Number(qty) || 1)));
      submit(formData, { method: "post" });
    }, 400);
  };

  const onDragStart = (id) => {
    dragIdRef.current = id;
    setDragId(id);
  };
  const onDragOver = (e, overId) => {
    e.preventDefault();
    const currentDrag = dragIdRef.current;
    if (!currentDrag || currentDrag === overId) return;
    setProducts((prev) => {
      const next = [...prev];
      const from = next.findIndex((p) => p.id === currentDrag);
      const to = next.findIndex((p) => p.id === overId);
      if (from < 0 || to < 0) return prev;
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      productsOrderRef.current = next;
      return next;
    });
  };
  const onDragEnd = () => {
    if (!dragIdRef.current) return;
    dragIdRef.current = null;
    setDragId(null);
    const ordered = productsOrderRef.current || products;
    const formData = new FormData();
    formData.set("intent", "reorder");
    formData.set("orderedIds", JSON.stringify(ordered.map((p) => p.id)));
    submit(formData, { method: "post" });
  };

  const assignedGids = new Set(
    (displayProducts || []).map((p) => p.shopifyProductId),
  );

  return (
    <Page
      fullWidth
      title={group.title}
      backAction={{ content: "Bundle groups", onAction: () => navigate("/app/bundles") }}
      primaryAction={{
        content: "Save",
        onAction: saveGroup,
        loading: isBusy,
        disabled: !hasAccess,
      }}
      secondaryActions={[
        {
          content: status === "Active" ? "Disable" : "Enable",
          disabled: !hasAccess,
          onAction: () => {
            const next = status === "Active" ? "Disabled" : "Active";
            setStatus(next);
            const formData = new FormData();
            formData.set("intent", "update");
            formData.set("title", title);
            formData.set("description", description);
            formData.set("status", next);
            formData.set("discountEnabled", discountEnabled ? "true" : "false");
            formData.set("discountType", discountType);
            formData.set("discountValue", discountValue);
            formData.set("discountMinProducts", discountMinProducts);
            formData.set("discountMaxAmount", discountMaxAmount);
            formData.set(
              "showSavingsBadge",
              showSavingsBadge ? "true" : "false",
            );
            formData.set("assignmentMethod", assignmentMethod);
            formData.set("displayEnabled", displayEnabled ? "true" : "false");
            formData.set("displayPriority", displayPriority);
            formData.set(
              "showOnProductPage",
              showOnProductPage ? "true" : "false",
            );
            formData.set("showOnHomepage", showOnHomepage ? "true" : "false");
            formData.set(
              "showOnCustomPage",
              showOnCustomPage ? "true" : "false",
            );
            formData.set("homepageSortOrder", homepageSortOrder);
            submit(formData, { method: "post" });
          },
        },
        {
          content: "Delete",
          destructive: true,
          disabled: !hasAccess,
          onAction: () => setDeleteOpen(true),
        },
      ]}
    >
      <TitleBar title={group.title} />
      <div className="sb-bundle-edit">
      <BlockStack gap="400">
        {!hasAccess ? (
          <Banner
            tone="warning"
            title="Subscription required"
            action={{
              content: "View pricing",
              onAction: () => navigate("/app/pricing"),
            }}
          >
            <p>Editing is locked until an active plan is selected.</p>
          </Banner>
        ) : null}
        {actionData?.message && !actionData.ok ? (
          <Banner tone="critical">{actionData.message}</Banner>
        ) : null}

        <Tabs tabs={tabs} selected={selectedTab} onSelect={setSelectedTab} />

        {selectedTab === 0 ? (
          <BlockStack gap="400">
            <div className="sb-bundle-details">
              <div className="sb-bundle-details__head">
                <div className="sb-bundle-details__head-main">
                  <span className="sb-bundle-details__icon" aria-hidden="true">
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                      <path d="m3.3 7 8.7 5 8.7-5" />
                      <path d="M12 22V12" />
                    </svg>
                  </span>
                  <div>
                    <h2 className="sb-bundle-details__title">Bundle details</h2>
                    <p className="sb-bundle-details__desc">
                      Name and status shown in admin and used as the storefront
                      widget title.
                    </p>
                  </div>
                </div>
                <span
                  className={`sb-bundle-details__status ${
                    status === "Active" ? "is-active" : "is-disabled"
                  }`}
                >
                  {status}
                </span>
              </div>

              <div className="sb-bundle-details__body">
                <div className="sb-bundle-details__row">
                  <TextField
                    label="Bundle name"
                    value={title}
                    onChange={setTitle}
                    autoComplete="off"
                    requiredIndicator
                    placeholder="e.g. Complete snowboard kit"
                    disabled={!hasAccess}
                  />
                  <Select
                    label="Status"
                    options={[
                      { label: "Active", value: "Active" },
                      { label: "Disabled", value: "Disabled" },
                    ]}
                    value={status}
                    onChange={setStatus}
                    disabled={!hasAccess}
                  />
                </div>
                <TextField
                  label="Description"
                  value={description}
                  onChange={setDescription}
                  multiline={4}
                  autoComplete="off"
                  placeholder="Optional notes for your team about this bundle group…"
                  disabled={!hasAccess}
                  helpText="Internal only — not shown on the storefront by default."
                />
              </div>

              <div className="sb-bundle-details__meta">
                <div className="sb-bundle-details__meta-item">
                  <span className="sb-bundle-details__meta-label">Created</span>
                  <span className="sb-bundle-details__meta-value">
                    {new Date(group.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="sb-bundle-details__meta-item">
                  <span className="sb-bundle-details__meta-label">Updated</span>
                  <span className="sb-bundle-details__meta-value">
                    {new Date(group.updatedAt).toLocaleString()}
                  </span>
                </div>
                <div className="sb-bundle-details__meta-item">
                  <span className="sb-bundle-details__meta-label">Bundle ID</span>
                  <code className="sb-bundle-details__meta-code">{group.id}</code>
                </div>
              </div>
            </div>

            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    Discount settings
                  </Text>
                  {discountEnabled ? (
                    <Badge tone="success">
                      {discountType === "fixed"
                        ? `$${Number(discountValue || 0).toFixed(2)} off`
                        : `${Number(discountValue || 0)}% off`}
                    </Badge>
                  ) : (
                    <Badge>Off</Badge>
                  )}
                </InlineStack>
                <Text as="p" tone="subdued">
                  Discount is calculated on the storefront from selected products
                  and updates live when quantity or selection changes.
                </Text>
                <Checkbox
                  label="Enable discount"
                  checked={discountEnabled}
                  onChange={setDiscountEnabled}
                  disabled={!hasAccess}
                />
                {discountEnabled ? (
                  <FormLayout>
                    <InlineGrid columns={{ xs: 1, sm: 2 }} gap="400">
                      <Select
                        label="Discount type"
                        options={[
                          { label: "Percentage (%)", value: "percentage" },
                          { label: "Fixed amount ($)", value: "fixed" },
                        ]}
                        value={discountType}
                        onChange={setDiscountType}
                        disabled={!hasAccess}
                      />
                      <TextField
                        label={
                          discountType === "fixed"
                            ? "Discount value ($)"
                            : "Discount value (%)"
                        }
                        type="number"
                        min={0}
                        max={discountType === "percentage" ? 100 : undefined}
                        step={discountType === "fixed" ? "0.01" : "1"}
                        value={discountValue}
                        onChange={setDiscountValue}
                        autoComplete="off"
                        disabled={!hasAccess}
                      />
                    </InlineGrid>
                    <InlineGrid columns={{ xs: 1, sm: 2 }} gap="400">
                      <TextField
                        label="Minimum products required"
                        type="number"
                        min={1}
                        value={discountMinProducts}
                        onChange={setDiscountMinProducts}
                        autoComplete="off"
                        disabled={!hasAccess}
                        helpText="Optional. Discount applies only when this many products are selected."
                      />
                      <TextField
                        label="Maximum discount limit ($)"
                        type="number"
                        min={0}
                        step="0.01"
                        value={discountMaxAmount}
                        onChange={setDiscountMaxAmount}
                        autoComplete="off"
                        disabled={!hasAccess}
                        helpText="Optional. Caps percentage discounts."
                      />
                    </InlineGrid>
                    <Checkbox
                      label="Show savings badge"
                      checked={showSavingsBadge}
                      onChange={setShowSavingsBadge}
                      disabled={!hasAccess}
                    />
                  </FormLayout>
                ) : null}
              </BlockStack>
            </Card>
          </BlockStack>
        ) : null}

        {selectedTab === 1 ? (
        <Card>
          <BlockStack gap="400">
            <InlineStack align="space-between" blockAlign="center">
              <BlockStack gap="100">
                <Text as="h2" variant="headingMd">
                  Bundle products
                </Text>
                <Text as="p" tone="subdued">
                  {maxProducts == null
                    ? `${products.length} products · drag to reorder`
                    : `${products.length} of ${maxProducts} products · drag to reorder`}
                  · items shown inside the widget
                </Text>
              </BlockStack>
              <Button
                variant="primary"
                onClick={() => {
                  setPickerOpen(true);
                  if (!searchFetcher.data) {
                    runSearch("");
                  }
                }}
                disabled={!canAdd}
              >
                Add product
              </Button>
            </InlineStack>

            {!canAdd && maxProducts != null ? (
              <Banner tone="warning">
                Maximum of {maxProducts} products per bundle reached on your
                plan.
              </Banner>
            ) : null}
            {productsOverLimit ? (
              <Banner tone="warning">
                Your plan allows {maxProducts} products per bundle. This bundle
                has {products.length} — remove {products.length - maxProducts}{" "}
                to match your plan. Extra products are hidden on the storefront.
              </Banner>
            ) : null}

            {products.length === 0 ? (
              <EmptyState
                heading="No products in this bundle"
                action={{
                  content: "Add product",
                  onAction: () => setPickerOpen(true),
                  disabled: !canAdd,
                }}
                image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
              >
                <p>
                  Search your catalog and add{" "}
                  {maxProducts == null
                    ? "products"
                    : `up to ${maxProducts} products`}
                  .
                </p>
              </EmptyState>
            ) : (
              <BlockStack gap="300">
                <TextField
                  label="Search products"
                  labelHidden
                  value={bundleProductSearch}
                  onChange={setBundleProductSearch}
                  autoComplete="off"
                  placeholder="Search products in this bundle…"
                  clearButton
                  onClearButtonClick={() => setBundleProductSearch("")}
                />
                {filteredBundleProducts.length === 0 ? (
                  <Banner tone="info">
                    <p>No products match “{bundleProductSearch.trim()}”.</p>
                  </Banner>
                ) : (
                  <BlockStack gap="200">
                    {filteredBundleProducts.map((product) => (
                      <div
                        key={product.id}
                        draggable
                        onDragStart={() => onDragStart(product.id)}
                        onDragOver={(e) => onDragOver(e, product.id)}
                        onDragEnd={onDragEnd}
                        style={{
                          border: "1px solid #e1e3e5",
                          borderRadius: 12,
                          padding: 12,
                          background:
                            dragId === product.id ? "#f6f6f7" : "#fff",
                          cursor: "grab",
                        }}
                      >
                        <InlineStack
                          gap="300"
                          align="space-between"
                          blockAlign="center"
                          wrap={false}
                        >
                          <InlineStack gap="300" blockAlign="center">
                            <Thumbnail
                              source={
                                product.productImage ||
                                "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-image_large.png"
                              }
                              alt={product.productTitle || "Product"}
                              size="medium"
                            />
                            <BlockStack gap="050">
                              <Text as="span" fontWeight="semibold">
                                {product.productTitle || "Product"}
                              </Text>
                              <Text as="span" tone="subdued" variant="bodySm">
                                Variant: {product.variantTitle || "Default"}
                              </Text>
                              <InlineStack gap="200">
                                <Text as="span" variant="bodySm">
                                  {formatMoney(product.price)}
                                </Text>
                                {product.compareAtPrice ? (
                                  <Text
                                    as="span"
                                    tone="subdued"
                                    variant="bodySm"
                                  >
                                    <s>
                                      {formatMoney(product.compareAtPrice)}
                                    </s>
                                  </Text>
                                ) : null}
                                <Text as="span" tone="subdued" variant="bodySm">
                                  Inv:{" "}
                                  {product.inventoryQuantity != null
                                    ? product.inventoryQuantity
                                    : "—"}
                                </Text>
                              </InlineStack>
                            </BlockStack>
                          </InlineStack>
                          <InlineStack gap="200" blockAlign="center">
                            <div style={{ width: 100 }}>
                              <TextField
                                label="Qty"
                                labelHidden
                                type="number"
                                min={1}
                                value={String(product.defaultQuantity)}
                                onChange={(value) =>
                                  changeQuantity(product.id, value)
                                }
                                autoComplete="off"
                              />
                            </div>
                            <Button
                              tone="critical"
                              variant="plain"
                              onClick={() => removeProduct(product.id)}
                            >
                              Remove
                            </Button>
                          </InlineStack>
                        </InlineStack>
                      </div>
                    ))}
                  </BlockStack>
                )}
              </BlockStack>
            )}
          </BlockStack>
        </Card>
        ) : null}

        {selectedTab === 2 ? (
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Display location
                </Text>
                <Text as="p" tone="subdued">
                  Choose where this Bundle Group can appear. Product widgets stay
                  on product pages; homepage and custom page use Theme App Blocks
                  (no metafields required).
                </Text>
                <Checkbox
                  label="Product page"
                  checked={showOnProductPage}
                  onChange={setShowOnProductPage}
                  disabled={!hasAccess}
                  helpText="Smart Bundle product block + product assignments / metafields."
                />
                <Checkbox
                  label="Show on Homepage"
                  checked={showOnHomepage}
                  onChange={setShowOnHomepage}
                  disabled={!hasAccess}
                  helpText="Appears in the Homepage Bundles theme block."
                />
                <Checkbox
                  label="Custom page / landing pages"
                  checked={showOnCustomPage}
                  onChange={setShowOnCustomPage}
                  disabled={!hasAccess}
                  helpText="Allows the Custom Page Bundle theme block to load this group by ID."
                />
                <Banner tone="info">
                  <p>
                    Bundle ID for theme blocks: <code>{group.id}</code>
                  </p>
                  <p>
                    Theme editor: add <strong>Homepage Bundles</strong> or{" "}
                    <strong>Custom Page Bundle</strong>, then open this app once
                    after saving so catalog / homepage lists publish.
                  </p>
                </Banner>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    Display on products
                  </Text>
                  <Badge
                    tone={
                      assignmentMethod === "manual" && displayEnabled
                        ? "success"
                        : "info"
                    }
                  >
                    {assignmentMethod === "manual"
                      ? "Manual assignment"
                      : "Product metafield"}
                  </Badge>
                </InlineStack>
                <Text as="p" tone="subdued">
                  With <strong>Manual product assignment</strong>, this group only
                  appears on the product pages listed under{" "}
                  <strong>Assigned products</strong> below — never on other product
                  pages. Save settings after changing the list so the storefront map
                  updates.
                </Text>
                <InlineGrid columns={{ xs: 1, sm: 2 }} gap="400">
                  <Select
                    label="Assignment method"
                    options={[
                      {
                        label: "Product metafield assignment (existing)",
                        value: "metafield",
                      },
                      {
                        label: "Manual product assignment (new)",
                        value: "manual",
                      },
                    ]}
                    value={assignmentMethod}
                    onChange={setAssignmentMethod}
                    disabled={!hasAccess}
                  />
                  <TextField
                    label="Assignment priority"
                    type="number"
                    min={1}
                    max={9999}
                    value={displayPriority}
                    onChange={setDisplayPriority}
                    autoComplete="off"
                    disabled={!hasAccess}
                    helpText="Lower number wins when the same product is assigned to multiple groups (1 = highest). Default for newly assigned products."
                  />
                </InlineGrid>
                <Checkbox
                  label="Enable bundle display on storefront"
                  checked={displayEnabled}
                  onChange={setDisplayEnabled}
                  disabled={!hasAccess}
                  helpText="When off, this group never appears even if products are assigned."
                />
                <InlineStack align="start">
                  <button
                    type="button"
                    className="sb-display-save-btn"
                    onClick={saveGroup}
                    disabled={!hasAccess || isBusy}
                    aria-busy={isBusy}
                  >
                    {isBusy ? "Saving…" : "Save display settings"}
                  </button>
                </InlineStack>
              </BlockStack>
            </Card>

            {assignmentMethod === "metafield" ? (
              <Card>
                <BlockStack gap="300">
                  <Text as="h2" variant="headingMd">
                    Metafield assignment
                  </Text>
                  <Banner tone="info">
                    Set the product metafield{" "}
                    <strong>smart_bundle.bundle_group</strong> to:{" "}
                    <code>{group.id}</code>
                    . Products that are members of this bundle (Bundle products
                    tab) are also linked automatically on publish.
                  </Banner>
                </BlockStack>
              </Card>
            ) : (
              <Card>
                <BlockStack gap="400">
                  <InlineStack align="space-between" blockAlign="center">
                    <BlockStack gap="100">
                      <Text as="h2" variant="headingMd">
                        Assigned products
                      </Text>
                      <Text as="p" tone="subdued">
                        Total assigned:{" "}
                        <strong>{displayProducts.length}</strong>
                        {displayProducts.length === 0
                          ? " · Bundle will not appear until products are assigned"
                          : " · Product pages that show this widget (not limited by plan product count)"}
                      </Text>
                    </BlockStack>
                    <InlineStack gap="200">
                      {selectedResources.length > 0 ? (
                        <Button
                          tone="critical"
                          onClick={() => removeDisplay(selectedResources)}
                          disabled={!hasAccess}
                        >
                          Remove selected ({selectedResources.length})
                        </Button>
                      ) : null}
                      <Button
                        variant="primary"
                        disabled={!hasAccess}
                        onClick={() => {
                          setDisplayPickerOpen(true);
                          setPendingDisplayIds({});
                          runSearch(displaySearchQuery);
                        }}
                      >
                        Assign products
                      </Button>
                    </InlineStack>
                  </InlineStack>

                  {displayProducts.length === 0 ? (
                    <EmptyState
                      heading="No products assigned"
                      action={{
                        content: "Assign products",
                        onAction: () => {
                          setDisplayPickerOpen(true);
                          runSearch("");
                        },
                        disabled: !hasAccess,
                      }}
                      image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
                    >
                      <p>
                        Search and select products where this bundle should
                        appear. No metafield setup is required.
                      </p>
                    </EmptyState>
                  ) : (
                    <BlockStack gap="300">
                      <TextField
                        label="Search assigned products"
                        labelHidden
                        value={assignedProductSearch}
                        onChange={(value) => {
                          setAssignedProductSearch(value);
                          setDisplayProductsPage(0);
                        }}
                        autoComplete="off"
                        placeholder="Search assigned products…"
                        clearButton
                        onClearButtonClick={() => {
                          setAssignedProductSearch("");
                          setDisplayProductsPage(0);
                        }}
                      />
                      {filteredDisplayProducts.length === 0 ? (
                        <Banner tone="info">
                          <p>
                            No assigned products match “
                            {assignedProductSearch.trim()}”.
                          </p>
                        </Banner>
                      ) : (
                        <>
                          <IndexTable
                            resourceName={{
                              singular: "product",
                              plural: "products",
                            }}
                            itemCount={filteredDisplayProducts.length}
                            selectedItemsCount={
                              allResourcesSelected
                                ? "All"
                                : selectedResources.length
                            }
                            onSelectionChange={handleSelectionChange}
                            headings={[
                              { title: "Product" },
                              { title: "Priority" },
                              { title: "" },
                            ]}
                            selectable
                          >
                            {pagedDisplayProducts.map((row, index) => (
                              <IndexTable.Row
                                id={row.id}
                                key={row.id}
                                selected={selectedResources.includes(row.id)}
                                position={
                                  safeDisplayPage * DISPLAY_PRODUCTS_PAGE_SIZE +
                                  index
                                }
                              >
                                <IndexTable.Cell>
                                  <InlineStack gap="300" blockAlign="center">
                                    <Thumbnail
                                      source={
                                        row.productImage ||
                                        "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-image_large.png"
                                      }
                                      alt={row.productTitle || "Product"}
                                      size="small"
                                    />
                                    <Text as="span" fontWeight="semibold">
                                      {row.productTitle || "Product"}
                                    </Text>
                                  </InlineStack>
                                </IndexTable.Cell>
                                <IndexTable.Cell>
                                  <div style={{ width: 88 }}>
                                    <TextField
                                      label="Priority"
                                      labelHidden
                                      type="number"
                                      min={1}
                                      value={String(row.priority ?? 100)}
                                      onChange={(v) =>
                                        updateDisplayPriority(row.id, v)
                                      }
                                      autoComplete="off"
                                      disabled={!hasAccess}
                                    />
                                  </div>
                                </IndexTable.Cell>
                                <IndexTable.Cell>
                                  <Button
                                    tone="critical"
                                    variant="plain"
                                    onClick={() => removeDisplay([row.id])}
                                    disabled={!hasAccess}
                                  >
                                    Remove
                                  </Button>
                                </IndexTable.Cell>
                              </IndexTable.Row>
                            ))}
                          </IndexTable>
                          {filteredDisplayProducts.length >
                          DISPLAY_PRODUCTS_PAGE_SIZE ? (
                            <InlineStack
                              align="center"
                              blockAlign="center"
                              gap="300"
                            >
                              <Pagination
                                hasPrevious={safeDisplayPage > 0}
                                onPrevious={() =>
                                  setDisplayProductsPage((p) =>
                                    Math.max(0, p - 1),
                                  )
                                }
                                hasNext={
                                  safeDisplayPage <
                                  displayProductsPageCount - 1
                                }
                                onNext={() =>
                                  setDisplayProductsPage((p) =>
                                    Math.min(
                                      displayProductsPageCount - 1,
                                      p + 1,
                                    ),
                                  )
                                }
                                label={`${displayPageFrom}–${displayPageTo} of ${filteredDisplayProducts.length}`}
                              />
                            </InlineStack>
                          ) : null}
                        </>
                      )}
                    </BlockStack>
                  )}
                </BlockStack>
              </Card>
            )}
          </BlockStack>
        ) : null}
      </BlockStack>
      </div>

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Add product to bundle"
        size="large"
      >
        <Modal.Section>
          <BlockStack gap="400">
            <TextField
              label="Search products"
              value={searchQuery}
              onChange={setSearchQuery}
              autoComplete="off"
              placeholder="Search by product title"
              connectedRight={
                <Button
                  onClick={() => runSearch(searchQuery)}
                  loading={searchFetcher.state !== "idle"}
                >
                  Search
                </Button>
              }
            />
            {searchResults.length === 0 ? (
              <Text as="p" tone="subdued">
                Search your Shopify catalog to add products and variants.
              </Text>
            ) : (
              <BlockStack gap="300">
                {searchResults.map((product) => (
                  <Card key={product.id}>
                    <BlockStack gap="200">
                      <InlineStack gap="300" blockAlign="center">
                        <Thumbnail
                          source={
                            product.image ||
                            "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-image_large.png"
                          }
                          alt={product.title}
                          size="medium"
                        />
                        <BlockStack gap="100">
                          <Text as="h3" variant="headingSm">
                            {product.title}
                          </Text>
                          <ProductStatusBadges product={product} />
                        </BlockStack>
                      </InlineStack>
                      <Divider />
                      <BlockStack gap="200">
                        {product.variants.map((variant) => {
                          const already = products.some(
                            (p) =>
                              p.shopifyProductId === product.id &&
                              p.shopifyVariantId === variant.id,
                          );
                          return (
                            <InlineStack
                              key={variant.id}
                              align="space-between"
                              blockAlign="center"
                            >
                              <BlockStack gap="050">
                                <Text as="span">{variant.title}</Text>
                                <Text as="span" tone="subdued" variant="bodySm">
                                  {formatMoney(variant.price)}
                                  {variant.compareAtPrice
                                    ? ` · Compare ${formatMoney(variant.compareAtPrice)}`
                                    : ""}
                                  {` · Inv ${variant.inventoryQuantity ?? "—"}`}
                                </Text>
                              </BlockStack>
                              <Button
                                size="slim"
                                disabled={already || !canAdd}
                                onClick={() => addVariant(product, variant)}
                              >
                                {already ? "Added" : "Add"}
                              </Button>
                            </InlineStack>
                          );
                        })}
                      </BlockStack>
                    </BlockStack>
                  </Card>
                ))}
              </BlockStack>
            )}
          </BlockStack>
        </Modal.Section>
      </Modal>

      <Modal
        open={displayPickerOpen}
        onClose={() => setDisplayPickerOpen(false)}
        title="Assign products to show this bundle"
        size="large"
        primaryAction={{
          content: `Assign selected (${Object.keys(pendingDisplayIds).length})`,
          onAction: assignSelectedDisplayProducts,
          disabled: !Object.keys(pendingDisplayIds).length || !hasAccess,
          loading: isBusy,
        }}
        secondaryActions={[
          {
            content: "Cancel",
            onAction: () => setDisplayPickerOpen(false),
          },
        ]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            <Text as="p" tone="subdued">
              Choose product pages that should show this bundle. Click a row to
              select — already assigned products stay locked.
            </Text>
            <TextField
              label="Search products"
              value={displaySearchQuery}
              onChange={setDisplaySearchQuery}
              autoComplete="off"
              placeholder="Search by product title"
              connectedRight={
                <Button
                  onClick={() => runSearch(displaySearchQuery)}
                  loading={searchFetcher.state !== "idle"}
                >
                  Search
                </Button>
              }
            />
            {searchResults.length === 0 ? (
              <div className="sb-picker-empty">
                <p>Search your Shopify catalog, then select products to assign.</p>
              </div>
            ) : (
              <div className="sb-picker-list">
                {searchResults.map((product) => {
                  const already =
                    assignedGids.has(product.id) ||
                    assignedGids.has(
                      product.id?.startsWith?.("gid://")
                        ? product.id
                        : `gid://shopify/Product/${product.id}`,
                    );
                  const selected = Boolean(pendingDisplayIds[product.id]);
                  return (
                    <DisplayProductPickerRow
                      key={product.id}
                      product={product}
                      already={already}
                      selected={selected}
                      onToggle={togglePendingDisplay}
                    />
                  );
                })}
              </div>
            )}
          </BlockStack>
        </Modal.Section>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete this bundle group?"
        primaryAction={{
          content: "Delete",
          destructive: true,
          onAction: () => {
            const formData = new FormData();
            formData.set("intent", "delete");
            submit(formData, { method: "post" });
          },
        }}
        secondaryActions={[
          { content: "Cancel", onAction: () => setDeleteOpen(false) },
        ]}
      >
        <Modal.Section>
          <Text as="p">
            This permanently removes the bundle group, its products, and display
            assignments.
          </Text>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
