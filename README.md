# Smart Bundle

Premium Shopify embedded app for product bundles with Online Store 2.0 app blocks.

## Stack

- Shopify Remix App template
- Node.js · React · TypeScript tooling · Polaris
- Prisma ORM + MySQL
- Theme App Extension + App Block
- Shopify Admin GraphQL API

## Features

- Bundle Group CRUD (search, filter, pagination, bulk actions)
- Up to 5 products per bundle with variant selection, quantities, drag-and-drop order
- Product metafield `smart_bundle.bundle_group` for assignment in Product Admin
- Dynamic storefront widget (prices, savings, include/exclude, AJAX cart)
- Theme editor settings (colors, radius, typography, spacing, display toggles)
- Admin dashboard with bundle statistics
- Subscription & Pricing (Free / Growth / Professional) via Shopify Billing API
- Plan eligibility by Shopify plan (Development, Basic/Shopify/Advanced, Plus)
- Feature limits enforced per active subscription
- Storefront widgets: Full Width premium + Compact list layouts
- Widget Settings in admin + Theme App Extension customizations

## Setup

1. Create MySQL database:

```sql
CREATE DATABASE bundle CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

2. Configure `.env`:

```env
SHOPIFY_API_KEY=your_client_id
SHOPIFY_API_SECRET=your_secret
SCOPES=read_products,write_products
DATABASE_URL=mysql://root@localhost:3306/bundle
SHOPIFY_APP_URL=https://your-tunnel-url
```

3. Install & migrate:

```bash
npm install
npx prisma migrate dev --name init
```

4. Run the app:

```bash
# Local / tunnel preview (no webhook URI registration — required for localhost)
npm run dev

# Optional pure localhost TLS
npm run dev:localhost
```

When you deploy to a **public HTTPS host**, register webhooks + app proxy:

```bash
# 1) Set a real HTTPS Application URL (not example.com) in shopify.app.cloud.toml
#    and in Partner Dashboard → App setup → URLs
# 2) Deploy config + compliance webhooks:
npm run deploy:cloud
```

**App Store automated checks** require:

1. **Mandatory compliance webhooks** — configured in TOML (`customers/data_request`, `customers/redact`, `shop/redact`) → `/webhooks/compliance`
2. **HMAC verification** — handled by `authenticate.webhook` (invalid signatures → 400/401)
3. **Valid TLS** — `application_url` must be a live HTTPS host with a valid certificate (replace `https://example.com`)

**If the app is installed but blank / missing in Admin:**

1. Keep `npm run dev` running (it rewrites Application URL + redirects away from `example.com`).
2. Open the app via the **CLI Preview URL**, not only historical bookmarks.
3. Deploy the theme extension so it appears in Theme Editor:

```bash
npm run deploy
```

4. In Admin: **Settings → Apps and sales channels → Smart Bundle**, or search **Apps**.

5. In Theme Editor → App embeds / App blocks, enable **Smart Bundle Widget**.

6. Assign a bundle: set product metafield **Smart Bundle Group** (`smart_bundle.bundle_group`) to the Bundle Group ID shown in the admin.

7. Open **Pricing** in the app nav to activate Free (dev stores) or subscribe to Growth / Professional. Set `BILLING_TEST_MODE=true` in `.env` to force test charges outside production.

## Security note

Rotate your Shopify Client Secret if it was shared in chat or committed. Never commit `.env`.
