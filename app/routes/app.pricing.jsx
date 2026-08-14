import { useCallback, useEffect, useState } from "react";
import {
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
  useSearchParams,
} from "@remix-run/react";
import { json } from "@remix-run/node";
import {
  Page,
  Card,
  Text,
  BlockStack,
  InlineStack,
  InlineGrid,
  Badge,
  Button,
  Banner,
  Divider,
  Box,
  List,
  Modal,
  ButtonGroup,
} from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  resolveShopAccess,
  invalidateShopAccessCache,
  buildPlanCards,
  fetchShopPlan,
  syncSubscriptionFromShopify,
  cancelPaidSubscription,
} from "../services/billing.server";
import {
  PLAN_CODES,
  BILLING_INTERVAL,
  NO_CHARGE_PLAN_CODES,
  formatPrice,
  isPlanEligible,
  billingNameFor,
} from "../billing/plans";
import { activateNoChargePlan } from "../models/subscription.server";

/**
 * Build embedded-friendly return URL after charge approval.
 * Must use the Admin app launch URL (not the tunnel / SHOPIFY_APP_URL),
 * otherwise Shopify lands on /auth/session-token and shows a blank iframe.
 * @param {import("@shopify/shopify-app-remix/server").AdminApiContext["admin"]} admin
 * @param {{ shop: string }} session
 */
async function pricingReturnUrl(admin, session) {
  const pathSuffix = "/app/pricing";
  const query = "billing=complete";

  try {
    const response = await admin.graphql(
      `#graphql
      query AppLaunchUrl {
        currentAppInstallation {
          launchUrl
        }
      }`,
    );
    const json = await response.json();
    const launchUrl = json?.data?.currentAppInstallation?.launchUrl;
    if (launchUrl) {
      const base = String(launchUrl).replace(/\/$/, "");
      return `${base}${pathSuffix}?${query}`;
    }
  } catch (error) {
    console.error("pricingReturnUrl launchUrl failed", error?.message || error);
  }

  // Fallback: Admin embedded app URL
  const storeHandle = String(session.shop || "")
    .replace(/\.myshopify\.com$/i, "")
    .trim();
  const appHandle =
    process.env.SHOPIFY_APP_HANDLE ||
    process.env.SHOPIFY_API_KEY ||
    "smart-bundle";
  return `https://admin.shopify.com/store/${storeHandle}/apps/${appHandle}${pathSuffix}?${query}`;
}

function isBillingReturn(url) {
  return (
    url.searchParams.get("billing") === "complete" ||
    url.searchParams.has("charge_id")
  );
}

export const loader = async ({ request }) => {
  const { session, admin, billing } = await authenticate.admin(request);
  const url = new URL(request.url);

  // After merchant approves charge, re-sync active subscriptions
  if (isBillingReturn(url)) {
    invalidateShopAccessCache(session.shop);
    const shopContext = await fetchShopPlan(admin);
    await syncSubscriptionFromShopify(session.shop, shopContext);
  }

  // Optional: also check SDK active payments
  let billingCheck = null;
  try {
    billingCheck = await billing.check({
      plans: [
        "Growth Plan Monthly",
        "Growth Plan Yearly",
        "Professional Plan Monthly",
        "Professional Plan Yearly",
      ],
      isTest: process.env.NODE_ENV !== "production",
    });
  } catch (error) {
    console.error("billing.check failed", error);
  }

  const access = await resolveShopAccess(session.shop, admin, {
    force: isBillingReturn(url),
  });
  const planCards = buildPlanCards(access.shopTier, access.subscription);

  return json({
    shop: session.shop,
    shopTier: access.shopTier,
    shopPlanName: access.shopContext.displayName,
    subscription: access.subscription,
    planCards,
    billingComplete: isBillingReturn(url),
    hasActivePayment: Boolean(billingCheck?.hasActivePayment),
  });
};

export const action = async ({ request }) => {
  const { session, admin, billing } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");
  const shopContext = await fetchShopPlan(admin);
  const access = await resolveShopAccess(session.shop, admin);
  const returnUrl = await pricingReturnUrl(admin, session);

  try {
    if (intent === "activate_free" || intent === "activate_no_charge") {
      const requestedCode = String(
        formData.get("planCode") || PLAN_CODES.FREE,
      );
      const planCode =
        requestedCode === PLAN_CODES.DEVELOPER
          ? PLAN_CODES.DEVELOPER
          : PLAN_CODES.FREE;

      if (
        !isPlanEligible(planCode, shopContext.tier, {
          allowPaidTestOnDev: true,
        })
      ) {
        return json(
          {
            ok: false,
            message:
              planCode === PLAN_CODES.DEVELOPER
                ? "The Developer Plan is available only on Shopify Development Stores."
                : "This plan is not available for your store.",
          },
          { status: 400 },
        );
      }

      // Cancel any active paid subscription before switching to a no-charge plan
      if (access.subscription.shopifySubscriptionId) {
        try {
          await billing.cancel({
            subscriptionId: access.subscription.shopifySubscriptionId,
            prorate: true,
          });
        } catch (error) {
          console.error("Failed to cancel paid plan before free", error);
        }
      }

      await activateNoChargePlan(session.shop, planCode, {
        shopPlanName: shopContext.displayName,
        isDevelopmentStore: shopContext.tier === "development",
        isShopifyPlus: shopContext.tier === "plus",
      });
      invalidateShopAccessCache(session.shop);
      return json({
        ok: true,
        message:
          planCode === PLAN_CODES.DEVELOPER
            ? "Developer Plan activated"
            : "Free Plan activated",
      });
    }

    if (intent === "subscribe") {
      const planCode = String(formData.get("planCode") || "");
      const cycle = String(formData.get("cycle") || BILLING_INTERVAL.EVERY_30_DAYS);

      if (
        planCode !== PLAN_CODES.GROWTH &&
        planCode !== PLAN_CODES.PROFESSIONAL
      ) {
        return json(
          { ok: false, message: "Select Growth or Professional plan" },
          { status: 400 },
        );
      }

      if (
        !isPlanEligible(planCode, shopContext.tier, {
          allowPaidTestOnDev: true,
        })
      ) {
        return json(
          {
            ok: false,
            message: "This plan is not available for your store.",
          },
          { status: 400 },
        );
      }

      const billingPlanName = billingNameFor(
        planCode,
        cycle === BILLING_INTERVAL.ANNUAL
          ? BILLING_INTERVAL.ANNUAL
          : BILLING_INTERVAL.EVERY_30_DAYS,
      );

      if (!billingPlanName) {
        return json({ ok: false, message: "Invalid plan configuration" }, { status: 400 });
      }

      // Dev stores and non-production use test charges
      const isTest =
        shopContext.tier === "development" ||
        process.env.NODE_ENV !== "production" ||
        process.env.BILLING_TEST_MODE === "true";

      // billing.request throws a redirect Response to the confirmation URL
      await billing.request({
        plan: billingPlanName,
        isTest,
        returnUrl,
      });
      // Unreachable — billing.request never resolves
      return json({ ok: false, message: "Billing redirect failed" }, { status: 500 });
    }

    if (intent === "cancel") {
      const subscriptionId = access.subscription.shopifySubscriptionId;
      if (!subscriptionId) {
        await activateNoChargePlan(
          session.shop,
          shopContext.tier === "development"
            ? PLAN_CODES.DEVELOPER
            : PLAN_CODES.FREE,
          {
            shopPlanName: shopContext.displayName,
            isDevelopmentStore: shopContext.tier === "development",
            isShopifyPlus: shopContext.tier === "plus",
          },
        );
        invalidateShopAccessCache(session.shop);
        return json({
          ok: true,
          message:
            shopContext.tier === "development"
              ? "Already on Developer Plan"
              : "Already on Free Plan",
        });
      }

      await cancelPaidSubscription(
        billing,
        session.shop,
        subscriptionId,
        shopContext,
      );
      invalidateShopAccessCache(session.shop);
      return json({
        ok: true,
        message:
          shopContext.tier === "development"
            ? "Subscription cancelled. You are on the Developer Plan."
            : "Subscription cancelled. You are on the Free Plan.",
      });
    }

    return json({ ok: false, message: "Unknown action" }, { status: 400 });
  } catch (error) {
    // Remix / Shopify may throw Response for redirects (charge approval)
    if (error instanceof Response) {
      throw error;
    }
    console.error("Pricing action failed", error);
    return json(
      { ok: false, message: error.message || "Billing action failed" },
      { status: 400 },
    );
  }
};

function statusTone(status) {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "PENDING":
    case "PENDING_CANCELLATION":
      return "attention";
    case "RESTRICTED":
    case "CANCELLED":
    case "EXPIRED":
    case "DECLINED":
      return "critical";
    default:
      return undefined;
  }
}

function cycleLabel(cycle) {
  if (cycle === "ANNUAL") return "Yearly";
  if (cycle === "EVERY_30_DAYS") return "Monthly";
  return "—";
}

export default function PricingPage() {
  const {
    shopTier,
    shopPlanName,
    subscription,
    planCards,
    billingComplete,
  } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();
  const [searchParams, setSearchParams] = useSearchParams();
  const [billingCycle, setBillingCycle] = useState(
    subscription.billingCycle === "ANNUAL" ? "ANNUAL" : "EVERY_30_DAYS",
  );
  const [cancelOpen, setCancelOpen] = useState(false);

  const busy = navigation.state !== "idle";

  useEffect(() => {
    if (actionData?.message) {
      shopify.toast.show(actionData.message, { isError: !actionData.ok });
    }
  }, [actionData, shopify]);

  useEffect(() => {
    if (billingComplete) {
      shopify.toast.show("Subscription updated");
      const next = new URLSearchParams(searchParams);
      next.delete("billing");
      next.delete("charge_id");
      setSearchParams(next, { replace: true });
    }
  }, [billingComplete, shopify, searchParams, setSearchParams]);

  const onSelect = useCallback(
    (plan) => {
      if (!plan.eligible || plan.isCurrent) return;

      if (NO_CHARGE_PLAN_CODES.has(plan.code)) {
        submit(
          {
            intent: "activate_no_charge",
            planCode: plan.code,
          },
          { method: "post" },
        );
        return;
      }

      submit(
        {
          intent: "subscribe",
          planCode: plan.code,
          cycle: billingCycle,
        },
        { method: "post" },
      );
    },
    [submit, billingCycle],
  );

  const onCancel = () => {
    submit({ intent: "cancel" }, { method: "post" });
    setCancelOpen(false);
  };

  return (
    <Page
      title="Subscription & Pricing"
      subtitle="Choose the plan that matches your Shopify store."
    >
      <TitleBar title="Pricing" />
      <BlockStack gap="500">
        {!subscription.hasAccess ? (
          <Banner title="Subscription required" tone="warning">
            <p>
              Your store does not have an active Smart Bundle plan. Select an
              eligible plan below to unlock bundle management.
            </p>
          </Banner>
        ) : null}

        {shopTier === "development" ? (
          <Banner tone="info">
            This is a development store. Paid plans create test charges only.
          </Banner>
        ) : null}

        <Card>
          <BlockStack gap="300">
            <InlineStack align="space-between" blockAlign="center" wrap>
              <Text as="h2" variant="headingMd">
                Current subscription
              </Text>
              <Badge tone={statusTone(subscription.status)}>
                {subscription.status}
              </Badge>
            </InlineStack>
            <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="400">
              <BlockStack gap="100">
                <Text as="span" tone="subdued" variant="bodySm">
                  Active plan
                </Text>
                <Text as="span" fontWeight="semibold">
                  {subscription.hasAccess
                    ? subscription.planName || "—"
                    : "None"}
                </Text>
              </BlockStack>
              <BlockStack gap="100">
                <Text as="span" tone="subdued" variant="bodySm">
                  Billing cycle
                </Text>
                <Text as="span" fontWeight="semibold">
                  {cycleLabel(subscription.billingCycle)}
                </Text>
              </BlockStack>
              <BlockStack gap="100">
                <Text as="span" tone="subdued" variant="bodySm">
                  Renewal date
                </Text>
                <Text as="span" fontWeight="semibold">
                  {subscription.currentPeriodEnd
                    ? new Date(subscription.currentPeriodEnd).toLocaleDateString()
                    : "—"}
                </Text>
              </BlockStack>
              <BlockStack gap="100">
                <Text as="span" tone="subdued" variant="bodySm">
                  Shopify plan
                </Text>
                <Text as="span" fontWeight="semibold">
                  {shopPlanName || shopTier}
                  {subscription.isTest ? " · Test charge" : ""}
                </Text>
              </BlockStack>
            </InlineGrid>

            {subscription.hasAccess &&
            !NO_CHARGE_PLAN_CODES.has(subscription.planCode) &&
            subscription.shopifySubscriptionId ? (
              <Box paddingBlockStart="200">
                <Button tone="critical" onClick={() => setCancelOpen(true)} disabled={busy}>
                  Cancel subscription
                </Button>
              </Box>
            ) : null}
          </BlockStack>
        </Card>

        <InlineStack align="space-between" blockAlign="center" wrap>
          <Text as="h2" variant="headingMd">
            Available plans
          </Text>
          <ButtonGroup variant="segmented">
            <Button
              pressed={billingCycle === "EVERY_30_DAYS"}
              onClick={() => setBillingCycle("EVERY_30_DAYS")}
            >
              Monthly
            </Button>
            <Button
              pressed={billingCycle === "ANNUAL"}
              onClick={() => setBillingCycle("ANNUAL")}
            >
              Yearly
            </Button>
          </ButtonGroup>
        </InlineStack>

        <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="400">
          {planCards.map((plan) => {
            const price =
              NO_CHARGE_PLAN_CODES.has(plan.code)
                ? "Free"
                : billingCycle === "ANNUAL" && plan.yearlyPrice != null
                  ? `${formatPrice(plan.yearlyPrice)}/year`
                  : `${formatPrice(plan.monthlyPrice)}/month`;

            return (
              <Card key={plan.code}>
                <BlockStack gap="300">
                  <InlineStack align="space-between" blockAlign="start">
                    <Text as="h3" variant="headingMd">
                      {plan.name}
                    </Text>
                    {plan.isCurrent ? (
                      <Badge tone="success">Current</Badge>
                    ) : null}
                  </InlineStack>
                  <Text as="p" variant="headingLg">
                    {price}
                  </Text>
                  <Text as="p" tone="subdued">
                    {plan.description}
                  </Text>
                  {plan.isTestCharge ? (
                    <Badge tone="info">Test charge on dev stores</Badge>
                  ) : null}
                  <Divider />
                  <List type="bullet">
                    {plan.features.map((f) => (
                      <List.Item key={f}>{f}</List.Item>
                    ))}
                  </List>
                  {!plan.eligible && plan.disabledReason ? (
                    <Banner tone="warning">{plan.disabledReason}</Banner>
                  ) : null}
                  <Button
                    variant={plan.isCurrent ? "secondary" : "primary"}
                    fullWidth
                    disabled={!plan.eligible || plan.isCurrent || busy}
                    loading={busy && !plan.isCurrent}
                    onClick={() => onSelect(plan)}
                  >
                    {plan.ctaLabel}
                  </Button>
                </BlockStack>
              </Card>
            );
          })}
        </InlineGrid>

        <Card>
          <BlockStack gap="200">
            <Text as="h2" variant="headingMd">
              Billing notes
            </Text>
            <List type="bullet">
              <List.Item>
                Paid subscriptions are processed by the Shopify Billing API.
                Free and Developer plans create no charge.
              </List.Item>
              <List.Item>
                Free Plan is available on every Shopify store (Development,
                Basic, Shopify, Advanced, and Plus) with 1 bundle group and up
                to 2 products.
              </List.Item>
              <List.Item>
                Developer Plan is free on development stores with full features
                and unlimited bundle groups (max 5 products per bundle).
              </List.Item>
              <List.Item>
                Growth includes up to 10 bundle groups. Professional includes
                unlimited bundles and unlimited products per bundle.
              </List.Item>
              <List.Item>
                Cancelling a paid plan returns you to Developer (development
                stores) or Free (live stores) automatically.
              </List.Item>
            </List>          </BlockStack>
        </Card>
      </BlockStack>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel subscription?"
        primaryAction={{
          content: "Cancel plan",
          destructive: true,
          onAction: onCancel,
          loading: busy,
        }}
        secondaryActions={[
          { content: "Keep plan", onAction: () => setCancelOpen(false) },
        ]}
      >
        <Modal.Section>
          <Text as="p">
            Your paid subscription will be cancelled.{" "}
            {shopTier === "development"
              ? "You will return to the Developer Plan."
              : "You will return to the Free Plan (1 bundle group, 2 products)."}
          </Text>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
