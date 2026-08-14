/**
 * Update Application URL + auth redirects + app proxy in Shopify TOML configs.
 *
 * Usage:
 *   node scripts/set-app-url.mjs https://your-real-https-host.example
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.cwd());
const raw = process.argv[2] || process.env.SHOPIFY_APP_URL || "";
const base = String(raw).trim().replace(/\/$/, "");

if (!/^https:\/\//i.test(base)) {
  console.error(
    "Usage: node scripts/set-app-url.mjs https://your-production-host\n" +
      "Must be a public HTTPS URL (not http://, not example.com).",
  );
  process.exit(1);
}

if (/example\.com/i.test(base)) {
  console.error("Refusing to set example.com — Partners TLS check will still fail.");
  process.exit(1);
}

const files = ["shopify.app.toml", "shopify.app.cloud.toml"];

for (const file of files) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) continue;
  let text = fs.readFileSync(full, "utf8");

  text = text.replace(
    /^application_url\s*=\s*".*"/m,
    `application_url = "${base}"`,
  );

  text = text.replace(
    /redirect_urls\s*=\s*\[[^\]]*\]/m,
    `redirect_urls = [
  "${base}/auth/callback",
  "${base}/auth/shopify/callback",
  "${base}/api/auth/callback"
]`,
  );

  if (/\[app_proxy\]/.test(text)) {
    text = text.replace(
      /^url\s*=\s*".*"/m,
      `url = "${base}/api/proxy"`,
    );
  }

  // Ensure deployed versions include webhook config
  if (file === "shopify.app.toml") {
    text = text.replace(
      /include_config_on_deploy\s*=\s*false/,
      "include_config_on_deploy = true",
    );
  }

  fs.writeFileSync(full, text);
  console.log(`Updated ${file}`);
}

console.log(`
Next steps:
  1. Set SHOPIFY_APP_URL=${base} in .env
  2. Host/restart the app on that HTTPS URL
  3. Run: npm run deploy:cloud
  4. Partners → Distribution → Run automated checks again
`);
