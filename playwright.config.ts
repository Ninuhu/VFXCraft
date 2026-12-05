import { defineConfig } from "@playwright/test";

export default defineConfig({
    testDir: "./tests/e2e",
    workers: 1,
    timeout: 90_000,
    use: { baseURL: "http://127.0.0.1:5174", channel: "chrome", locale: "ja-JP" },
    webServer: {
        command: "pnpm exec vite --host 127.0.0.1 --port 5174 --strictPort",
        url: "http://127.0.0.1:5174/",
        reuseExistingServer: false,
    },
});
