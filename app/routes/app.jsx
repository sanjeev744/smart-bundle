import { Link, Outlet, useLoaderData, useRouteError } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import { AppProvider } from "@shopify/shopify-app-remix/react";
import { NavMenu } from "@shopify/app-bridge-react";
import { Banner, BlockStack, Card, Page, Text } from "@shopify/polaris";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
import appShellStyles from "../styles/app-shell.css?url";
import { authenticate } from "../shopify.server";

export const links = () => [
  { rel: "stylesheet", href: polarisStyles },
  { rel: "stylesheet", href: appShellStyles },
];

export const loader = async ({ request }) => {
  await authenticate.admin(request);

  const appUrl = (process.env.SHOPIFY_APP_URL || process.env.HOST || "").replace(
    /\/$/,
    "",
  );
  const apiKey = process.env.SHOPIFY_API_KEY || "";
  const isPlaceholderUrl = !appUrl || /example\.com/i.test(appUrl);

  return {
    apiKey,
    appUrl,
    isPlaceholderUrl,
    hasApiKey: Boolean(apiKey),
  };
};

export default function App() {
  const { apiKey, appUrl, isPlaceholderUrl, hasApiKey } = useLoaderData();

  if (!hasApiKey) {
    return (
      <AppProvider isEmbeddedApp apiKey="">
        <Page title="Smart Bundle">
          <Banner tone="critical" title="App API key missing">
            <p>
              Set <code>SHOPIFY_API_KEY</code> in your <code>.env</code> file to
              match the Client ID from the Shopify Partner Dashboard, then restart
              the app.
            </p>
          </Banner>
        </Page>
      </AppProvider>
    );
  }

  return (
    <AppProvider isEmbeddedApp apiKey={apiKey}>
      <NavMenu>
        <Link to="/app" rel="home">
          Dashboard
        </Link>
        <Link to="/app/bundles">Bundle Groups</Link>
        <Link to="/app/widget-settings">Widget Settings</Link>
        <Link to="/app/pricing">Pricing</Link>
      </NavMenu>
      {isPlaceholderUrl ? (
        <Page>
          <Card>
            <BlockStack gap="300">
              <Banner tone="warning" title="App URL not configured">
                <p>
                  Shopify is loading a placeholder URL (
                  <code>{appUrl || "not set"}</code>), so the embedded app
                  often appears blank outside of{" "}
                  <code>npm run dev</code>.
                </p>
                <p>
                  Run <strong>npm run dev</strong> (tunnel mode) so Shopify CLI
                  can update Application URL / redirect URLs automatically, then
                  open the app from the CLI preview link or Apps in admin.
                </p>
              </Banner>
              <Text as="p" tone="subdued">
                Permanent hosting: set your real HTTPS host in Partner Dashboard →
                App setup → URLs, and in <code>SHOPIFY_APP_URL</code>.
              </Text>
            </BlockStack>
          </Card>
        </Page>
      ) : null}
      <Outlet />
    </AppProvider>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
