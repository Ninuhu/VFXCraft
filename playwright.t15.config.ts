import { defineConfig } from "@playwright/test";
import base from "./playwright.t14.config.ts";
export default defineConfig({ ...base, testMatch: ["t15-product.spec.ts","t15-large-export.spec.ts","t15-adaptive.spec.ts"], timeout: 600000,
    use: { ...base.use, baseURL: "http://127.0.0.1:5177" },
    webServer: { command: "pnpm exec vite --host 127.0.0.1 --port 5177 --strictPort", url:"http://127.0.0.1:5177/", reuseExistingServer:false } });
