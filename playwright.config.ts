import { defineConfig } from "@playwright/test";
import { standOrigin } from "./tests/support/account-web-stand.ts";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/setup.ts",
  workers: 1,
  reporter: "line",
  use: {
    baseURL: standOrigin,
    browserName: "chromium",
    ignoreHTTPSErrors: true,
  },
});
