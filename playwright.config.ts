import { defineConfig } from "@playwright/test";
import { standOrigin } from "./tests/support/account-web-stand.ts";

const browser = process.env.LAB10_BROWSER ?? "chromium";
if (browser !== "chromium" && browser !== "chrome" && browser !== "firefox" && browser !== "webkit") {
  throw new Error("LAB10_BROWSER must be chromium, chrome, firefox, or webkit");
}

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/setup.ts",
  workers: 1,
  reporter: "line",
  use: {
    baseURL: standOrigin,
    browserName: browser === "chrome" ? "chromium" : browser,
    channel: browser === "chrome" ? "chrome" : undefined,
    ignoreHTTPSErrors: true,
  },
});
