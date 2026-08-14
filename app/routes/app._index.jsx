import { useLoaderData, useNavigate } from "@remix-run/react";
import {
  Page,
  Text,
  BlockStack,
  InlineGrid,
  Badge,
  Button,
  Banner,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  getDashboardStats,
  getActiveBundleOptions,
} from "../models/bundle.server";
import {
  ensureBundleMetafieldDefinition,
  scheduleStorefrontCatalogPublish,
} from "../services/metafields.server";
import { ensureAutomaticBundleDiscount } from "../services/discount.server";
import { resolveShopAccess } from "../services/billing.server";
import { formatPrice } from "../billing/plans";

const ASSETS = {
  gift: "/dashboard/gift-diamond.png",
  statsBag: "/dashboard/stats-bag.png",
  heroBag: "/dashboard/hero-bag-s.png",
  growth: "/dashboard/icon-growth.png",
  settings: "/dashboard/icon-settings.png",
  pie: "/dashboard/icon-pie.png",
  cube: "/dashboard/icon-cube.png",
  tag: "/dashboard/icon-tag.png",
};

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);

  const [access, stats] = await Promise.all([
    resolveShopAccess(session.shop, admin).catch((error) => {
      console.error("Failed to resolve subscription", error);
      return null;
    }),
    getDashboardStats(session.shop),
  ]);

  if (access?.subscription?.hasAccess) {
    void (async () => {
      try {
        const choices = await getActiveBundleOptions(session.shop);
        await ensureBundleMetafieldDefinition(admin, choices);
      } catch (error) {
        console.error("Background metafield ensure failed", error);
      }
      scheduleStorefrontCatalogPublish(admin, session.shop);
      try {
        await ensureAutomaticBundleDiscount(admin);
      } catch (error) {
        console.error(
          "Background ensureAutomaticBundleDiscount failed:",
          error?.message || String(error),
        );
      }
    })();
  }

  return {
    stats,
    shop: session.shop,
    subscription: access?.subscription || null,
    shopPlanName: access?.shopContext?.displayName || null,
    entitlements: access?.entitlements || null,
  };
};

function cycleLabel(cycle) {
  if (cycle === "ANNUAL") return "Yearly";
  if (cycle === "EVERY_30_DAYS") return "Monthly";
  return "—";
}

function formatUpdated(date) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "numeric",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(date));
  } catch {
    return new Date(date).toLocaleString();
  }
}

function MetricCard({ title, value, iconSrc, tone }) {
  return (
    <div className={`sb-dash__metric-card sb-dash__metric-card--${tone}`}>
      <div className="sb-dash__metric-card-text">
        <p className="sb-dash__metric-card-title">{title}</p>
        <p className="sb-dash__metric-card-value">{value}</p>
      </div>
      <div className={`sb-dash__metric-card-icon sb-dash__metric-card-icon--${tone}`}>
        <img src={iconSrc} alt="" width={28} height={28} />
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { stats, subscription, shopPlanName, entitlements } = useLoaderData();
  const navigate = useNavigate();
  const hasAccess = Boolean(subscription?.hasAccess);
  const isActive = subscription?.status === "ACTIVE";

  const groupLimit =
    entitlements?.maxBundleGroups == null && hasAccess
      ? "Unlimited"
      : (entitlements?.maxBundleGroups ?? 0);

  const priceLabel = !hasAccess
    ? "—"
    : subscription.priceAmount === 0 || subscription.priceAmount == null
      ? "Free"
      : formatPrice(subscription.priceAmount, subscription.currencyCode);

  return (
    <Page fullWidth>
      <TitleBar title="Smart Bundle">
        <button
          variant="primary"
          onClick={() =>
            navigate(hasAccess ? "/app/bundles/new" : "/app/pricing")
          }
        >
          Create bundle
        </button>
      </TitleBar>

      <div className="sb-dash">
        <BlockStack gap="500">
          {!hasAccess ? (
            <Banner
              title="No active subscription"
              tone="warning"
              action={{
                content: "View pricing",
                onAction: () => navigate("/app/pricing"),
              }}
            >
              <p>
                Activate Free, Developer, Growth, or Professional to
                manage bundle groups.
              </p>
            </Banner>
          ) : null}

          {/* Subscription status */}
          <section className="sb-dash__sub-card">
            <div className="sb-dash__sub-top">
              <Text as="h2" variant="headingMd">
                Subscription status
              </Text>
              <span
                className={`sb-dash__status-pill ${
                  isActive ? "is-active" : "is-restricted"
                }`}
              >
                {subscription?.status || "RESTRICTED"}
              </span>
            </div>

            <div className="sb-dash__sub-body">
              <div className="sb-dash__sub-art" aria-hidden="true">
                <img src={ASSETS.gift} alt="" width={120} height={120} />
              </div>

              <div className="sb-dash__sub-fields">
                <div className="sb-dash__field">
                  <span className="sb-dash__field-label">Active plan</span>
                  <span className="sb-dash__field-value is-accent">
                    {hasAccess ? subscription.planName : "None"}
                  </span>
                </div>
                <div className="sb-dash__field">
                  <span className="sb-dash__field-label">Billing cycle</span>
                  <span className="sb-dash__field-value">
                    {cycleLabel(subscription?.billingCycle)}
                  </span>
                </div>
                <div className="sb-dash__field">
                  <span className="sb-dash__field-label">Renewal date</span>
                  <span className="sb-dash__field-value">
                    {subscription?.currentPeriodEnd
                      ? new Date(
                          subscription.currentPeriodEnd,
                        ).toLocaleDateString()
                      : "—"}
                  </span>
                </div>
                <div className="sb-dash__field">
                  <span className="sb-dash__field-label">Price</span>
                  <span className="sb-dash__field-value">
                    {priceLabel}
                    {subscription?.isTest ? " (test)" : ""}
                  </span>
                </div>
              </div>
            </div>

            <div className="sb-dash__sub-foot">
              <Text as="p" tone="subdued" variant="bodySm">
                Shopify plan: {shopPlanName || "—"}
              </Text>
              <Button onClick={() => navigate("/app/pricing")}>
                Manage subscription
              </Button>
            </div>
          </section>

          {/* Metrics */}
          <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="400">
            <MetricCard
              title="Total Bundle Groups"
              value={stats.total}
              iconSrc={ASSETS.pie}
              tone="purple"
            />
            <MetricCard
              title="Active"
              value={stats.active}
              iconSrc={ASSETS.growth}
              tone="green"
            />
            <MetricCard
              title="Deactivated"
              value={stats.disabled}
              iconSrc={ASSETS.tag}
              tone="orange"
            />
            <MetricCard
              title="Bundle Products"
              value={stats.productCount}
              iconSrc={ASSETS.cube}
              tone="blue"
            />
          </InlineGrid>

          {/* Statistics + Recent */}
          <div className="sb-dash__split">
            <section className="sb-dash__panel">
              <div className="sb-dash__panel-head">
                <img
                  className="sb-dash__panel-head-icon"
                  src={ASSETS.growth}
                  alt=""
                  width={22}
                  height={22}
                />
                <Text as="h2" variant="headingMd">
                  Bundle statistics
                </Text>
              </div>

              <div className="sb-dash__panel-content">
                <div className="sb-dash__stat-list">
                  <div className="sb-dash__stat-row">
                    <span>Average products per bundle</span>
                    <strong>{stats.avgProducts}</strong>
                  </div>
                  <div className="sb-dash__stat-row">
                    <span>Max products per bundle</span>
                    <strong>
                      {entitlements?.maxProductsPerBundle == null && hasAccess
                        ? "Unlimited"
                        : (entitlements?.maxProductsPerBundle ?? "—")}
                    </strong>
                  </div>
                  <div className="sb-dash__stat-row">
                    <span>Bundle groups limit</span>
                    <strong>{groupLimit}</strong>
                  </div>
                  <div className="sb-dash__stat-row">
                    <span>Merchant metafield</span>
                    <strong className="sb-dash__mono">
                      smart_bundle.bundle_group
                    </strong>
                  </div>
                </div>
                <div className="sb-dash__panel-art" aria-hidden="true">
                  <img src={ASSETS.statsBag} alt="" width={140} height={140} />
                </div>
              </div>

              <div className="sb-dash__panel-foot">
                <Button onClick={() => navigate("/app/bundles")} fullWidth>
                  Manage bundle groups
                </Button>
              </div>
            </section>

            <section className="sb-dash__panel">
              <div className="sb-dash__panel-head">
                <img
                  className="sb-dash__panel-head-icon"
                  src={ASSETS.tag}
                  alt=""
                  width={22}
                  height={22}
                />
                <Text as="h2" variant="headingMd">
                  Recent activity
                </Text>
                {stats.recent[0] ? (
                  <Badge
                    tone={
                      stats.recent[0].status === "Active"
                        ? "success"
                        : "attention"
                    }
                  >
                    {stats.recent[0].status === "Active"
                      ? "ACTIVE"
                      : stats.recent[0].status}
                  </Badge>
                ) : null}
              </div>

              {stats.recent.length === 0 ? (
                <div className="sb-dash__empty">
                  <img src={ASSETS.heroBag} alt="" width={160} height={160} />
                  <p>No bundles yet. Create your first group to get started.</p>
                  <Button
                    variant="primary"
                    onClick={() =>
                      navigate(hasAccess ? "/app/bundles/new" : "/app/pricing")
                    }
                  >
                    Create bundle
                  </Button>
                </div>
              ) : (
                <div className="sb-dash__recent-wrap">
                  <div className="sb-dash__recent-list">
                    {stats.recent.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="sb-dash__recent-item"
                        onClick={() => navigate(`/app/bundles/${item.id}`)}
                      >
                        <div className="sb-dash__recent-item-text">
                          <span className="sb-dash__recent-title">
                            {item.title}
                          </span>
                          <span className="sb-dash__recent-meta">
                            {item._count.products} products · Updated{" "}
                            {formatUpdated(item.updatedAt)}
                          </span>
                        </div>
                        <span className="sb-dash__recent-arrow" aria-hidden="true">
                          ›
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="sb-dash__recent-art" aria-hidden="true">
                    <img src={ASSETS.heroBag} alt="" width={180} height={180} />
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Bottom CTA */}
          <section className="sb-dash__cta-card">
            <div className="sb-dash__cta-left">
              <h2>Grow your business with bundles</h2>
              <p>
                Increase AOV with product bundles, smart discounts, and flexible
                product-page widgets — no theme coding required.
              </p>
              <button
                type="button"
                className="sb-dash__cta-btn"
                onClick={() =>
                  navigate(hasAccess ? "/app/bundles/new" : "/app/pricing")
                }
              >
                {hasAccess ? "Create your first bundle" : "View pricing plans"}
              </button>
            </div>
            <div className="sb-dash__cta-features">
              <div className="sb-dash__feature">
                <span className="sb-dash__feature-icon">
                  <img src={ASSETS.growth} alt="" width={22} height={22} />
                </span>
                <div>
                  <strong>Increase AOV</strong>
                  <span>Curated sets with clear savings badges.</span>
                </div>
              </div>
              <div className="sb-dash__feature">
                <span className="sb-dash__feature-icon is-green">
                  <img src={ASSETS.settings} alt="" width={22} height={22} />
                </span>
                <div>
                  <strong>Easy to manage</strong>
                  <span>Metafield or manual product assignment.</span>
                </div>
              </div>
              <div className="sb-dash__feature">
                <span className="sb-dash__feature-icon is-purple">
                  <img src={ASSETS.pie} alt="" width={22} height={22} />
                </span>
                <div>
                  <strong>Track performance</strong>
                  <span>Live cart discounts at checkout.</span>
                </div>
              </div>
            </div>
          </section>
        </BlockStack>
      </div>
    </Page>
  );
}
