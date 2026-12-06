import { defineConfig } from "@playwright/test";
import base from "./playwright.t14.config";
export default defineConfig({ ...base, testMatch: ["t14-production.spec.ts"],
    use: { ...base.use, baseURL: "http://127.0.0.1:5185", locale: "en-US", colorScheme: "light" },
    webServer: { command: "pnpm exec node scripts/t14-mock-server.mjs", url: "http://127.0.0.1:5185", reuseExistingServer: false } });
