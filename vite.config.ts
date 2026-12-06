import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
    plugins: [react()],
    server: { watch: { ignored: ["**/test-results*/**", "**/.local-backups/**", "**/.codex-tmp/**"] }, proxy: { "/api/ai": { target: "http://127.0.0.1:8787", changeOrigin: false } }, warmup: { clientFiles: ["./src/main.tsx", "./src/app/editor/EditorApp.tsx", "./src/app/editor/PreviewPanel.tsx", "./src/app/timeline/TimelineReview.tsx", "./src/app/presets/PresetsScreen.tsx", "./src/app/assets/AssetsScreen.tsx", "./src/app/App.tsx"] } }, // API中継は別のローカルNodeプロセス。本番もserver/index.mjsで配信できる
    optimizeDeps: { include: ["react", "react-dom/client", "react/jsx-runtime", "three", "@zip.js/zip.js"] }, // 既存依存のみを事前最適化する
});
