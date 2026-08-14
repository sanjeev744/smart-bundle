import { useEffect, useState } from "react";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigate,
  useNavigation,
} from "@remix-run/react";
import {
  Page,
  Card,
  FormLayout,
  TextField,
  Select,
  Button,
  BlockStack,
  Banner,
  Checkbox,
  InlineGrid,
  Text,
} from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { json, redirect } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { createBundleGroup } from "../models/bundle.server";
import {
  resolveShopAccess,
  assertCanCreateBundle,
} from "../services/billing.server";
import { publishStorefrontCatalog } from "../services/metafields.server";

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const access = await resolveShopAccess(session.shop, admin);
  return json({
    subscription: access.subscription,
    entitlements: access.entitlements,
  });
};

export const action = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const formData = await request.formData();

  try {
    const access = await resolveShopAccess(session.shop, admin);
    await assertCanCreateBundle(session.shop, access.subscription);

    const group = await createBundleGroup(session.shop, {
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

    try {
      await publishStorefrontCatalog(admin, session.shop);
    } catch (error) {
      console.error("publishStorefrontCatalog failed", error);
    }

    return redirect(`/app/bundles/${group.id}`);
  } catch (error) {
    return json(
      { ok: false, message: error.message || "Could not create bundle group" },
      { status: 400 },
    );
  }
};

export default function NewBundleGroup() {
  const { subscription } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const shopify = useAppBridge();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("Active");
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountType, setDiscountType] = useState("percentage");
  const [discountValue, setDiscountValue] = useState("10");
  const [discountMinProducts, setDiscountMinProducts] = useState("");
  const [discountMaxAmount, setDiscountMaxAmount] = useState("");
  const [showSavingsBadge, setShowSavingsBadge] = useState(true);
  const [assignmentMethod, setAssignmentMethod] = useState("metafield");
  const [displayEnabled, setDisplayEnabled] = useState(true);
  const [displayPriority, setDisplayPriority] = useState("100");
  const [showOnProductPage, setShowOnProductPage] = useState(true);
  const [showOnHomepage, setShowOnHomepage] = useState(false);
  const [showOnCustomPage, setShowOnCustomPage] = useState(true);
  const isSubmitting = navigation.state === "submitting";
  const hasAccess = Boolean(subscription?.hasAccess);

  useEffect(() => {
    if (actionData?.message && !actionData.ok) {
      shopify.toast.show(actionData.message, { isError: true });
    }
  }, [actionData, shopify]);

  return (
    <Page
      title="Create bundle group"
      backAction={{ content: "Bundle groups", onAction: () => navigate("/app/bundles") }}
    >
      <TitleBar title="Create Bundle Group" />
      <BlockStack gap="400">
        {!hasAccess ? (
          <Banner
            tone="warning"
            title="Subscription required"
            action={{ content: "View pricing", onAction: () => navigate("/app/pricing") }}
          >
            <p>Choose a plan before creating bundle groups.</p>
          </Banner>
        ) : null}
        {actionData?.message && !actionData.ok ? (
          <Banner tone="critical">{actionData.message}</Banner>
        ) : null}
        <Card>
          <Form method="post">
            <FormLayout>
              <TextField
                label="Bundle name"
                name="title"
                value={title}
                onChange={setTitle}
                autoComplete="off"
                requiredIndicator
                disabled={!hasAccess}
              />
              <TextField
                label="Description"
                name="description"
                value={description}
                onChange={setDescription}
                multiline={3}
                autoComplete="off"
                disabled={!hasAccess}
              />
              <Select
                label="Status"
                name="status"
                options={[
                  { label: "Active", value: "Active" },
                  { label: "Disabled", value: "Disabled" },
                ]}
                value={status}
                onChange={setStatus}
                disabled={!hasAccess}
              />
              <input type="hidden" name="title" value={title} />
              <input type="hidden" name="description" value={description} />
              <input type="hidden" name="status" value={status} />
              <input
                type="hidden"
                name="discountEnabled"
                value={discountEnabled ? "true" : "false"}
              />
              <input type="hidden" name="discountType" value={discountType} />
              <input type="hidden" name="discountValue" value={discountValue} />
              <input
                type="hidden"
                name="discountMinProducts"
                value={discountMinProducts}
              />
              <input
                type="hidden"
                name="discountMaxAmount"
                value={discountMaxAmount}
              />
              <input
                type="hidden"
                name="showSavingsBadge"
                value={showSavingsBadge ? "true" : "false"}
              />
              <input type="hidden" name="assignmentMethod" value={assignmentMethod} />
              <input
                type="hidden"
                name="displayEnabled"
                value={displayEnabled ? "true" : "false"}
              />
              <input type="hidden" name="displayPriority" value={displayPriority} />
              <input
                type="hidden"
                name="showOnProductPage"
                value={showOnProductPage ? "true" : "false"}
              />
              <input
                type="hidden"
                name="showOnHomepage"
                value={showOnHomepage ? "true" : "false"}
              />
              <input
                type="hidden"
                name="showOnCustomPage"
                value={showOnCustomPage ? "true" : "false"}
              />
              <input type="hidden" name="homepageSortOrder" value="100" />
              <Button
                submit
                variant="primary"
                loading={isSubmitting}
                disabled={!hasAccess}
              >
                Create bundle group
              </Button>
            </FormLayout>
          </Form>
        </Card>

        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              Display location
            </Text>
            <Text as="p" tone="subdued">
              Choose where this Bundle Group can appear after you add products.
            </Text>
            <Checkbox
              label="Product page"
              checked={showOnProductPage}
              onChange={setShowOnProductPage}
              disabled={!hasAccess}
            />
            <Checkbox
              label="Show on Homepage"
              checked={showOnHomepage}
              onChange={setShowOnHomepage}
              disabled={!hasAccess}
            />
            <Checkbox
              label="Custom page / landing pages"
              checked={showOnCustomPage}
              onChange={setShowOnCustomPage}
              disabled={!hasAccess}
            />
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              Display assignment
            </Text>
            <Text as="p" tone="subdued">
              Choose how this bundle appears on product pages. You can change
              this and assign products after creating.
            </Text>
            <InlineGrid columns={{ xs: 1, sm: 2 }} gap="400">
              <Select
                label="Assignment method"
                options={[
                  {
                    label: "Product metafield assignment",
                    value: "metafield",
                  },
                  {
                    label: "Manual product assignment",
                    value: "manual",
                  },
                ]}
                value={assignmentMethod}
                onChange={setAssignmentMethod}
                disabled={!hasAccess}
              />
              <TextField
                label="Default assignment priority"
                type="number"
                min={1}
                value={displayPriority}
                onChange={setDisplayPriority}
                autoComplete="off"
                disabled={!hasAccess}
                helpText="Lower number wins when products are assigned to multiple groups."
              />
            </InlineGrid>
            <Checkbox
              label="Enable bundle display"
              checked={displayEnabled}
              onChange={setDisplayEnabled}
              disabled={!hasAccess}
            />
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              Discount settings
            </Text>
            <Text as="p" tone="subdued">
              Configure a bundle-level discount shown and calculated on the
              storefront when customers select products.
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
                    helpText={
                      discountType === "percentage"
                        ? "e.g. 20 for 20% off the selected bundle total"
                        : "e.g. 25 for $25 off the selected bundle total"
                    }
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
                    helpText="Optional. Caps percentage discounts at this amount."
                  />
                </InlineGrid>
                <Checkbox
                  label="Show savings badge"
                  checked={showSavingsBadge}
                  onChange={setShowSavingsBadge}
                  disabled={!hasAccess}
                  helpText='e.g. "Save 20%" or "Save $25" on the bundle widget'
                />
              </FormLayout>
            ) : null}
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
