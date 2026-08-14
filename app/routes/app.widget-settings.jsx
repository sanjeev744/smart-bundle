import { useEffect, useState } from "react";
import {
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
} from "@remix-run/react";
import { json } from "@remix-run/node";
import {
  Page,
  Card,
  FormLayout,
  TextField,
  Select,
  Checkbox,
  Button,
  BlockStack,
  InlineGrid,
  Banner,
  Text,
  Divider,
  InlineStack,
  Badge,
  RangeSlider,
} from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  getWidgetSettings,
  saveWidgetSettings,
} from "../models/widgetSettings.server";
import {
  resolveShopAccess,
  assertHasAccess,
} from "../services/billing.server";

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const access = await resolveShopAccess(session.shop, admin);
  const settings = await getWidgetSettings(session.shop);
  return json({
    settings,
    shop: session.shop,
    subscription: access.subscription,
  });
};

export const action = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const formData = await request.formData();

  try {
    const access = await resolveShopAccess(session.shop, admin);
    assertHasAccess(access.subscription, "update widget settings");

    await saveWidgetSettings(session.shop, {
      layout: formData.get("layout"),
      enabled: formData.get("enabled"),
      position: formData.get("position"),
      bundleTitle: formData.get("bundleTitle"),
      bundleDescription: formData.get("bundleDescription"),
      buttonText: formData.get("buttonText"),
      addToBundleText: formData.get("addToBundleText"),
      addedToBundleText: formData.get("addedToBundleText"),
      outOfStockText: formData.get("outOfStockText"),
      showImages: formData.get("showImages"),
      showPrices: formData.get("showPrices"),
      showCompare: formData.get("showCompare"),
      showSavings: formData.get("showSavings"),
      showQty: formData.get("showQty"),
      showVariants: formData.get("showVariants"),
      showStock: formData.get("showStock"),
      showSummary: formData.get("showSummary"),
      showBundleTitle: formData.get("showBundleTitle"),
      showProgress: formData.get("showProgress"),
      progressMinItems: formData.get("progressMinItems"),
      progressMessage: formData.get("progressMessage"),
      buttonColor: formData.get("buttonColor"),
      buttonTextColor: formData.get("buttonTextColor"),
      backgroundColor: formData.get("backgroundColor"),
      textColor: formData.get("textColor"),
      accentColor: formData.get("accentColor"),
      borderRadius: formData.get("borderRadius"),
      fontSize: formData.get("fontSize"),
      spacing: formData.get("spacing"),
      customCss: formData.get("customCss"),
    });
    return json({ ok: true, message: "Widget settings saved" });
  } catch (error) {
    return json(
      { ok: false, message: error.message || "Could not save settings" },
      { status: 400 },
    );
  }
};

export default function WidgetSettingsPage() {
  const { settings, subscription } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();
  const busy = navigation.state !== "idle";
  const hasAccess = Boolean(subscription?.hasAccess);

  const [form, setForm] = useState(settings);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    if (actionData?.message) {
      shopify.toast.show(actionData.message, { isError: !actionData.ok });
    }
  }, [actionData, shopify]);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const onSave = () => {
    if (!hasAccess) return;
    const fd = new FormData();
    Object.entries(form).forEach(([key, value]) => {
      if (key === "shop" || key === "isDefault") return;
      if (value == null) {
        fd.set(key, "");
      } else if (typeof value === "boolean") {
        fd.set(key, value ? "true" : "false");
      } else {
        fd.set(key, String(value));
      }
    });
    submit(fd, { method: "post" });
  };

  return (
    <Page
      title="Widget settings"
      subtitle="Choose layout and customization defaults for your storefront widgets."
      primaryAction={{
        content: "Save settings",
        onAction: onSave,
        loading: busy,
        disabled: !hasAccess,
      }}
    >
      <TitleBar title="Widget Settings" />
      <BlockStack gap="500">
        {!hasAccess ? (
          <Banner tone="warning" title="Subscription required">
            <p>Activate a plan to change widget settings.</p>
          </Banner>
        ) : null}
        <Banner tone="info">
          <p>
            Theme App Extension settings can further customize each block in the
            theme editor. Store-level defaults below are returned with the
            bundle API so the storefront can fall back when a theme setting is
            not set. Use either the product App Block or the auto embed—not
            both—so only one widget is shown.
          </p>
        </Banner>

        <Card>
          <BlockStack gap="400">
            <InlineStack align="space-between" blockAlign="center">
              <Text as="h2" variant="headingMd">
                Widget layout
              </Text>
              <Badge tone={form.layout === "full" ? "success" : "info"}>
                {form.layout === "full"
                  ? "Full Width Builder"
                  : "Compact list"}
              </Badge>
            </InlineStack>
            <Text as="p" tone="subdued">
              Full Width Builder: product grid on the left, sticky Bundle
              Contents sidebar on the right. Compact: checkbox list. Prefer a
              full-width product section for the builder layout.
            </Text>
            <Select
              label="Layout"
              options={[
                {
                  label: "Full Width Bundle Builder (grid + sidebar)",
                  value: "full",
                },
                {
                  label: "Compact Bundle List",
                  value: "compact",
                },
              ]}
              value={form.layout}
              onChange={(v) => set("layout", v)}
            />
            <Select
              label="Recommended position"
              options={[
                { label: "Before Add to Cart", value: "above_atc" },
                { label: "After Add to Cart", value: "below_atc" },
                { label: "App Block (drag and drop)", value: "app_block" },
              ]}
              value={form.position}
              onChange={(v) => set("position", v)}
              helpText="Used by the auto-embed. For the App Block, drag it in the theme editor."
            />
            <Checkbox
              label="Widget enabled (store default)"
              checked={form.enabled}
              onChange={(v) => set("enabled", v)}
            />
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              Copy
            </Text>
            <FormLayout>
              <TextField
                label="Bundle title"
                value={form.bundleTitle || ""}
                onChange={(v) => set("bundleTitle", v)}
                autoComplete="off"
                helpText="Centered above the product grid in Full Builder (and list header in Compact). Leave blank to use each bundle group’s name."
              />
              <TextField
                label="Description override"
                value={form.bundleDescription || ""}
                onChange={(v) => set("bundleDescription", v)}
                multiline={3}
                autoComplete="off"
              />
              <TextField
                label="Add to cart button"
                value={form.buttonText}
                onChange={(v) => set("buttonText", v)}
                autoComplete="off"
              />
              <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                <TextField
                  label="Add to Bundle (cards)"
                  value={form.addToBundleText}
                  onChange={(v) => set("addToBundleText", v)}
                  autoComplete="off"
                />
                <TextField
                  label="Added to Bundle (cards)"
                  value={form.addedToBundleText}
                  onChange={(v) => set("addedToBundleText", v)}
                  autoComplete="off"
                />
              </InlineGrid>
              <TextField
                label="Out of stock label"
                value={form.outOfStockText}
                onChange={(v) => set("outOfStockText", v)}
                autoComplete="off"
              />
            </FormLayout>
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              Display options
            </Text>
            <InlineGrid columns={{ xs: 1, sm: 2 }} gap="200">
              {[
                ["showImages", "Show product images"],
                ["showPrices", "Show product prices"],
                ["showCompare", "Show compare-at prices"],
                ["showSavings", "Show total savings"],
                ["showQty", "Show quantity selector (sidebar)"],
                ["showVariants", "Show variant labels"],
                ["showStock", "Show stock status (compact)"],
                ["showSummary", "Show bundle summary"],
                ["showBundleTitle", "Show bundle title (centered)"],
                ["showProgress", "Show progress (full builder)"],
              ].map(([key, label]) => (
                <Checkbox
                  key={key}
                  label={label}
                  checked={Boolean(form[key])}
                  onChange={(v) => set(key, v)}
                />
              ))}
            </InlineGrid>
            <Divider />
            <RangeSlider
              label="Progress: products needed"
              value={form.progressMinItems}
              min={2}
              max={5}
              step={1}
              onChange={(v) => set("progressMinItems", v)}
              output
            />
            <TextField
              label="Progress message"
              value={form.progressMessage}
              onChange={(v) => set("progressMessage", v)}
              autoComplete="off"
              helpText="Placeholders: {count}, {percent}. Leave empty for highlighted default."
            />
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              Style
            </Text>
            <InlineGrid columns={{ xs: 1, sm: 2, md: 3 }} gap="400">
              <TextField
                label="Button color"
                value={form.buttonColor}
                onChange={(v) => set("buttonColor", v)}
                autoComplete="off"
              />
              <TextField
                label="Button text color"
                value={form.buttonTextColor}
                onChange={(v) => set("buttonTextColor", v)}
                autoComplete="off"
              />
              <TextField
                label="Background color"
                value={form.backgroundColor}
                onChange={(v) => set("backgroundColor", v)}
                autoComplete="off"
              />
              <TextField
                label="Text color"
                value={form.textColor}
                onChange={(v) => set("textColor", v)}
                autoComplete="off"
              />
              <TextField
                label="Accent (savings) color"
                value={form.accentColor}
                onChange={(v) => set("accentColor", v)}
                autoComplete="off"
              />
            </InlineGrid>
            <RangeSlider
              label={`Border radius (${form.borderRadius}px)`}
              value={form.borderRadius}
              min={0}
              max={28}
              onChange={(v) => set("borderRadius", v)}
              output
            />
            <RangeSlider
              label={`Typography (${form.fontSize}px)`}
              value={form.fontSize}
              min={12}
              max={20}
              onChange={(v) => set("fontSize", v)}
              output
            />
            <RangeSlider
              label={`Spacing (${form.spacing}px)`}
              value={form.spacing}
              min={8}
              max={40}
              step={2}
              onChange={(v) => set("spacing", v)}
              output
            />
            <TextField
              label="Custom CSS (optional)"
              value={form.customCss || ""}
              onChange={(v) => set("customCss", v)}
              multiline={6}
              autoComplete="off"
              monospaced
            />
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="200">
            <Text as="h2" variant="headingMd">
              Theme setup
            </Text>
            <Text as="p" tone="subdued">
              1. Theme editor → Product template → Add block → Smart Bundle
              Widget (or enable Smart Bundle (Auto) under App embeds).
            </Text>
            <Text as="p" tone="subdued">
              2. Set layout to <strong>Full Width Bundle Builder</strong> or
              Compact. Place the block in a full-width section for the builder.
            </Text>
            <Text as="p" tone="subdued">
              3. Assign a bundle group via product metafield{" "}
              <strong>smart_bundle.bundle_group</strong>.
            </Text>
            <Button onClick={onSave} variant="primary" loading={busy}>
              Save settings
            </Button>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
