import { defineConfig } from "@playwright/test";

// Viteの開発時モジュール変換と区別し、配布用ビルドの画面を隔離ブラウザで検証する。
export default defineConfig({
    testDir: "./tests/e2e", workers: 1, timeout: 120000,
    use: { baseURL: "http://127.0.0.1:5180", actionTimeout: 15000 },
    projects: [ { name: "Chrome",use: { channel: "chrome" } }, { name: "Edge",use: { channel: "msedge" } } ],
    webServer: { command: "pnpm exec vite preview --host 127.0.0.1 --port 5180 --strictPort",url: "http://127.0.0.1:5180/",reuseExistingServer: false },
});
