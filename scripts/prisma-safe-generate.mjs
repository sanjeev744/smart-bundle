/**
 * Best-effort prisma generate so Windows file locks (EPERM) don't block `shopify app dev`.
 */
import { spawnSync } from "node:child_process";

const result = spawnSync("npx", ["prisma", "generate"], {
  stdio: "inherit",
  shell: true,
  env: process.env,
});

if (result.status !== 0) {
  console.warn(
    "[smart-bundle] prisma generate failed (often a Windows file lock). Continuing with existing client.",
  );
}

process.exit(0);
