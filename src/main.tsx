import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./app/verification.css";
import { defaultProductSettings, readProductSettings, resolveTheme } from "./app/editor/productSettings.ts";

const startupSettings = (() => { try { return readProductSettings(localStorage, navigator.language); } catch { return defaultProductSettings(navigator.language); } })(); // 重い画面の読込前も明示設定を優先
document.documentElement.lang = startupSettings.language;
document.documentElement.dataset.theme = resolveTheme(startupSettings.theme, matchMedia("(prefers-color-scheme: dark)").matches);

const App = lazy(() => import("./app/App").then((module) => ({ default: module.App }))); // T01のGPU検証は必要時だけ読み込む
const EditorApp = lazy(() => import("./app/editor/EditorApp").then((module) => ({ default: module.EditorApp }))); // 正式画面を独立した境界で読み込む

const VcrReview = lazy(() => import("./app/projectFiles/VcrReview").then((module) => ({ default: module.VcrReview }))); // 保存検証だけを別に読み込む
const ParticleReview = lazy(() => import("./app/particles/ParticleReview").then((module) => ({ default: module.ParticleReview }))); // T05の検証画面
const Particle3DReview = lazy(() => import("./app/particles3d/Particle3DReview").then((module) => ({ default: module.Particle3DReview }))); // T06の検証画面
const MaterialsReview = lazy(() => import("./app/materials/MaterialsReview").then((module) => ({ default: module.MaterialsReview }))); // T07の検証画面
const TimelineReview = lazy(() => import("./app/timeline/TimelineReview").then((module) => ({ default: module.TimelineReview }))); // T08の検証画面
const HierarchyReview = lazy(() => import("./app/hierarchy/HierarchyReview").then((module) => ({ default: module.HierarchyReview }))); // T09の検証画面
const rootElement = document.getElementById("root"); // Reactの描画先

if (rootElement === null) {
    throw new Error("アプリの表示先が見つかりません。");
}

createRoot(rootElement, { onCaughtError: () => { /* 境界のcomponentDidCatchが安全なUI通知を行う。React標準の生例外ログは出さない。 */ } }).render(
    <StrictMode>
        <Suspense fallback={<p>{startupSettings.language === "ja" ? "読込中…" : "Loading…"}</p>}>
            {new URLSearchParams(location.search).has("hierarchy-review") ? <HierarchyReview />
                : new URLSearchParams(location.search).has("timeline-review") ? <TimelineReview />
                : new URLSearchParams(location.search).has("materials-review") ? <MaterialsReview />
                : new URLSearchParams(location.search).has("particles3d-review") ? <Particle3DReview />
                : new URLSearchParams(location.search).has("particles-review") ? <ParticleReview />
                : new URLSearchParams(location.search).has("vcr-review") ? <VcrReview />
                : new URLSearchParams(location.search).has("technical-review") ? <App /> : <EditorApp />}
        </Suspense>
    </StrictMode>,
);
