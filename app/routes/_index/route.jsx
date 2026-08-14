import { redirect } from "@remix-run/node";
import { Form, useLoaderData } from "@remix-run/react";
import { login } from "../../shopify.server";
import styles from "./styles.module.css";

export const loader = async ({ request }) => {
  const url = new URL(request.url);

  // Standard Shopify install / open app entry
  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return {
    showForm: Boolean(login),
    appName: "Smart Bundle",
  };
};

export default function AppLanding() {
  const { showForm, appName } = useLoaderData();

  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>{appName}</h1>
        <p className={styles.text}>
          Create product bundles, set group discounts, and show a smart widget on
          your product pages.
        </p>
        {showForm && (
          <Form className={styles.form} method="post" action="/auth/login">
            <label className={styles.label}>
              <span>Shop domain</span>
              <input
                className={styles.input}
                type="text"
                name="shop"
                placeholder="your-store.myshopify.com"
              />
              <span>e.g. your-store.myshopify.com</span>
            </label>
            <button className={styles.button} type="submit">
              Log in to Shopify
            </button>
          </Form>
        )}
        <ul className={styles.list}>
          <li>
            <strong>Bundle groups</strong>. Group up to 5 products and assign a
            Smart Bundle Group metafield on any product page.
          </li>
          <li>
            <strong>Discounts</strong>. Percentage or fixed savings calculated
            live in the storefront widget.
          </li>
          <li>
            <strong>Theme widget</strong>. Compact list or full-width layout via
            Theme Editor app blocks.
          </li>
        </ul>
        <p className={styles.text}>
          Developers: start the app with <code>npm run dev</code>, then open the
          CLI <strong>Preview URL</strong> so Shopify can register the live app
          URL. Without that, Admin may show a blank app after install.
        </p>
        <p className={styles.text}>
          Install on a <strong>different store</strong>: keep the tunnel running,
          then{" "}
          <code>npx shopify app dev --store=other-store.myshopify.com</code> (or{" "}
          <code>--reset</code> to pick a store). The store must be a development
          store you can access, and the app must allow install on that store
          (distribution / staff access).
        </p>
      </div>
    </div>
  );
}
