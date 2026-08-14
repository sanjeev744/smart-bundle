import { useCallback, useEffect, useState } from "react";
import {
  useLoaderData,
  useNavigate,
  useSearchParams,
  useSubmit,
  useNavigation,
  useActionData,
} from "@remix-run/react";
import {
  Page,
  Card,
  IndexTable,
  Text,
  Badge,
  TextField,
  Select,
  InlineStack,
  BlockStack,
  Button,
  EmptyState,
  useIndexResourceState,
  Pagination,
  Banner,
  Modal,
} from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  listBundleGroups,
  deleteBundleGroups,
  setBundleGroupsStatus,
} from "../models/bundle.server";
import {
  resolveShopAccess,
  assertHasAccess,
  assertCanUseBulk,
} from "../services/billing.server";
import { publishStorefrontCatalog } from "../services/metafields.server";

function formatDiscountLabel(group) {
  if (!group?.discountEnabled) return "—";
  const value = Number(group.discountValue || 0);
  if (!(value > 0)) return "Off";
  if (group.discountType === "fixed") {
    return `$${value.toFixed(value % 1 === 0 ? 0 : 2)} off`;
  }
  return `${value % 1 === 0 ? value : value.toFixed(1)}% off`;
}

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const url = new URL(request.url);
  const search = url.searchParams.get("search") || "";
  const status = url.searchParams.get("status") || "all";
  const page = Number(url.searchParams.get("page") || "1");

  const access = await resolveShopAccess(session.shop, admin);
  const result = await listBundleGroups(session.shop, {
    search,
    status: status === "all" ? undefined : status,
    page,
    pageSize: 10,
  });

  return {
    ...result,
    search,
    status,
    subscription: access.subscription,
    entitlements: access.entitlements,
  };
};

export const action = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent");
  const ids = formData.getAll("ids").map(String).filter(Boolean);

  try {
    const access = await resolveShopAccess(session.shop, admin);

    if (intent === "delete") {
      if (ids.length > 1) {
        assertCanUseBulk(access.subscription);
      } else {
        assertHasAccess(access.subscription, "delete bundle groups");
      }
      await deleteBundleGroups(session.shop, ids);
      try {
        await publishStorefrontCatalog(admin, session.shop);
      } catch (error) {
        console.error("publishStorefrontCatalog after bulk delete failed", error);
      }
      return { ok: true, message: `Deleted ${ids.length} bundle group(s)` };
    }
    if (intent === "enable" || intent === "disable") {
      assertCanUseBulk(access.subscription);
      await setBundleGroupsStatus(
        session.shop,
        ids,
        intent === "enable" ? "Active" : "Disabled",
      );
      try {
        await publishStorefrontCatalog(admin, session.shop);
      } catch (error) {
        console.error("publishStorefrontCatalog after bulk status failed", error);
      }
      return {
        ok: true,
        message: `${intent === "enable" ? "Enabled" : "Disabled"} ${ids.length} bundle group(s)`,
      };
    }
    return { ok: false, message: "Unknown action" };
  } catch (error) {
    return { ok: false, message: error.message || "Action failed" };
  }
};

export default function BundlesIndex() {
  const {
    groups,
    total,
    page,
    totalPages,
    search,
    status,
    subscription,
    entitlements,
  } = useLoaderData();
  const actionData = useActionData();
  const navigate = useNavigate();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(search);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const hasAccess = Boolean(subscription?.hasAccess);
  const canBulk = Boolean(entitlements?.canUseBulkActions);

  const resourceName = { singular: "bundle group", plural: "bundle groups" };
  const { selectedResources, allResourcesSelected, handleSelectionChange, clearSelection } =
    useIndexResourceState(groups);

  useEffect(() => {
    if (actionData?.message) {
      shopify.toast.show(actionData.message, {
        isError: !actionData.ok,
      });
      if (actionData.ok) {
        clearSelection();
        setDeleteOpen(false);
      }
    }
  }, [actionData, shopify, clearSelection]);

  const updateFilters = useCallback(
    (next) => {
      const params = new URLSearchParams(searchParams);
      Object.entries(next).forEach(([key, value]) => {
        if (!value || value === "all" || (key === "page" && value === "1")) {
          params.delete(key);
        } else {
          params.set(key, String(value));
        }
      });
      setSearchParams(params);
    },
    [searchParams, setSearchParams],
  );

  const runBulk = (intent) => {
    const formData = new FormData();
    formData.set("intent", intent);
    selectedResources.forEach((id) => formData.append("ids", id));
    submit(formData, { method: "post" });
  };

  const rowMarkup = groups.map((group, index) => (
    <IndexTable.Row
      id={group.id}
      key={group.id}
      selected={selectedResources.includes(group.id)}
      position={index}
      onClick={() => navigate(`/app/bundles/${group.id}`)}
    >
      <IndexTable.Cell>
        <BlockStack gap="050">
          <Text as="span" fontWeight="semibold">
            {group.title}
          </Text>
          <Text as="span" tone="subdued" variant="bodySm" breakWord>
            ID: {group.id}
          </Text>
        </BlockStack>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" tone="subdued">
          {(group.description || "").slice(0, 80) || "—"}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Badge tone={group.status === "Active" ? "success" : "attention"}>
          {group.status}
        </Badge>
      </IndexTable.Cell>
      <IndexTable.Cell>
        {group.discountEnabled ? (
          <Badge tone="success">{formatDiscountLabel(group)}</Badge>
        ) : (
          <Text as="span" tone="subdued">
            —
          </Text>
        )}
      </IndexTable.Cell>
      <IndexTable.Cell>{group._count.products}</IndexTable.Cell>
      <IndexTable.Cell>
        {new Date(group.createdAt).toLocaleDateString()}
      </IndexTable.Cell>
      <IndexTable.Cell>
        {new Date(group.updatedAt).toLocaleDateString()}
      </IndexTable.Cell>
    </IndexTable.Row>
  ));

  const promotedBulkActions = canBulk
    ? [
        {
          content: "Enable",
          onAction: () => runBulk("enable"),
        },
        {
          content: "Disable",
          onAction: () => runBulk("disable"),
        },
      ]
    : [];

  const bulkActions = canBulk
    ? [
        {
          content: "Delete",
          destructive: true,
          onAction: () => setDeleteOpen(true),
        },
      ]
    : [];

  return (
    <Page
      title="Bundle groups"
      primaryAction={{
        content: "Create bundle group",
        onAction: () =>
          navigate(hasAccess ? "/app/bundles/new" : "/app/pricing"),
      }}
    >
      <TitleBar title="Bundle Groups" />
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
            <p>
              Activate a plan to create and manage bundle groups. Viewing
              existing groups may still work, but changes are locked.
            </p>
          </Banner>
        ) : null}

        {hasAccess && !canBulk ? (
          <Banner tone="info">
            <p>
              Bulk enable / disable / delete requires Developer, Growth, or
              Professional. Free Plan supports single-bundle edits only.
            </p>
          </Banner>
        ) : null}

        <Banner tone="info">
          Assign a bundle to products via the product metafield{" "}
          <strong>smart_bundle.bundle_group</strong> (stores the Bundle Group ID).
        </Banner>

        <Card padding="0">
          <BlockStack gap="0">
            <div style={{ padding: "16px" }}>
              <InlineStack gap="300" wrap>
                <div style={{ minWidth: 240, flex: 1 }}>
                  <TextField
                    label="Search"
                    labelHidden
                    value={query}
                    onChange={setQuery}
                    placeholder="Search bundle groups"
                    autoComplete="off"
                    clearButton
                    onClearButtonClick={() => {
                      setQuery("");
                      updateFilters({ search: "", page: "1" });
                    }}
                    connectedRight={
                      <Button
                        onClick={() =>
                          updateFilters({ search: query, page: "1" })
                        }
                      >
                        Search
                      </Button>
                    }
                  />
                </div>
                <div style={{ minWidth: 180 }}>
                  <Select
                    label="Status"
                    labelHidden
                    options={[
                      { label: "All statuses", value: "all" },
                      { label: "Active", value: "Active" },
                      { label: "Disabled", value: "Disabled" },
                    ]}
                    value={status}
                    onChange={(value) =>
                      updateFilters({ status: value, page: "1" })
                    }
                  />
                </div>
              </InlineStack>
            </div>

            {groups.length === 0 ? (
              <EmptyState
                heading="No bundle groups found"
                action={{
                  content: "Create bundle group",
                  onAction: () => navigate("/app/bundles/new"),
                }}
                image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
              >
                <p>
                  Build product bundles and surface them on product pages with the
                  Smart Bundle widget.
                </p>
              </EmptyState>
            ) : (
              <IndexTable
                resourceName={resourceName}
                itemCount={groups.length}
                selectedItemsCount={
                  allResourcesSelected ? "All" : selectedResources.length
                }
                onSelectionChange={handleSelectionChange}
                headings={[
                  { title: "Bundle name" },
                  { title: "Description" },
                  { title: "Status" },
                  { title: "Discount" },
                  { title: "Products" },
                  { title: "Created" },
                  { title: "Updated" },
                ]}
                promotedBulkActions={promotedBulkActions}
                bulkActions={bulkActions}
                loading={navigation.state !== "idle"}
                selectable
              >
                {rowMarkup}
              </IndexTable>
            )}

            {totalPages > 1 && (
              <div style={{ padding: "16px", display: "flex", justifyContent: "center" }}>
                <Pagination
                  hasPrevious={page > 1}
                  onPrevious={() => updateFilters({ page: String(page - 1) })}
                  hasNext={page < totalPages}
                  onNext={() => updateFilters({ page: String(page + 1) })}
                  label={`Page ${page} of ${totalPages} (${total} total)`}
                />
              </div>
            )}
          </BlockStack>
        </Card>
      </BlockStack>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete bundle groups?"
        primaryAction={{
          content: "Delete",
          destructive: true,
          onAction: () => runBulk("delete"),
        }}
        secondaryActions={[
          { content: "Cancel", onAction: () => setDeleteOpen(false) },
        ]}
      >
        <Modal.Section>
          <Text as="p">
            This will permanently delete {selectedResources.length} bundle
            group(s) and their products. This cannot be undone.
          </Text>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
