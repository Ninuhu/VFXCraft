import { useI18n } from "../editor/i18n.tsx";
import { useEffect, useRef, useState } from "react";
import type { PresetBundle } from "../../core/presets/presetArchive.ts";
import { MaterialPreview } from "../../rendering/MaterialPreview.ts";
import { DEFAULT_BACKGROUND } from "../../core/materials/materialEvaluation.ts";

////////////////////
// 一覧の静止画は一つのレンダラーを順次再利用する。選択プレビューと現在文書から独立する。
export function usePresetThumbnails(bundles: readonly PresetBundle[]) {
    const [thumbnails,setThumbnails] = useState<ReadonlyMap<PresetBundle,string>>(new Map());
    useEffect(() => {
        let cancelled = false; const bitmaps = new Map<string,ImageBitmap>();
        const canvas = document.createElement("canvas"), thumbnail = document.createElement("canvas");
        thumbnail.width = 160; thumbnail.height = 90;
        let renderer: MaterialPreview | undefined;
        void (async () => {
            try {
                renderer = new MaterialPreview(canvas);
                const result = new Map<PresetBundle,string>();
                for (const bundle of bundles) {
                    if (cancelled) break;
                    try {
                        for (const image of bitmaps.values()) image.close(); bitmaps.clear(); // 別プリセットの同じIDの画像を流用しない
                        for (const [id,blob] of bundle.images) if (!bitmaps.has(id)) bitmaps.set(id,await createImageBitmap(blob));
                        if (cancelled) break;
                        renderer.draw(bundle.preset.template,bundle.preset.previewUs ?? 1000000,{ light: false,images: bitmaps, background: { ...DEFAULT_BACKGROUND,checker: false,grid: false } });
                        if (bundle.preset.template.mode === "3d") { renderer.frame(); renderer.draw(bundle.preset.template,bundle.preset.previewUs ?? 1000000,{ light: false,images: bitmaps,background: { ...DEFAULT_BACKGROUND,checker: false,grid: false } }); }
                        const context = thumbnail.getContext("2d")!; context.clearRect(0,0,160,90); context.imageSmoothingEnabled = false;
                        context.drawImage(canvas,0,0,160,90); result.set(bundle,thumbnail.toDataURL("image/png"));
                    } catch { /* 読込失敗は画像なしの代替表示。残る候補は継続 */ }
                    if (!cancelled) setThumbnails(new Map(result));
                    await new Promise<void>((resolve) => setTimeout(resolve,0)); // 一覧操作へ制御を返す
                }
            } finally { renderer?.dispose(); for (const image of bitmaps.values()) image.close(); canvas.width = canvas.height = thumbnail.width = thumbnail.height = 0; }
        })().catch(() => {});
        return () => { cancelled = true; };
    },[bundles]);
    return thumbnails;
}

////////////////////
// 選択された一件だけをアニメーション再生する。アンマウントでRAF・画像・GPUを解放する。
export function PresetPreview({ bundle }: { bundle: PresetBundle | undefined }) {
    const uiTranslate = useI18n().t; // 静的なUI属性だけを表示言語に接続

    const canvas = useRef<HTMLCanvasElement>(null), [error,setError] = useState("");
    useEffect(() => {
        if (!bundle) return;
        let cancelled = false, handle = 0; const bitmaps = new Map<string,ImageBitmap>(); let renderer: MaterialPreview | undefined;
        setError("");
        void (async () => {
            try {
                for (const [id,blob] of bundle.images) bitmaps.set(id,await createImageBitmap(blob));
                if (cancelled) return;
                renderer = new MaterialPreview(canvas.current!); const start = performance.now();
                if (bundle.preset.template.mode === "3d") { renderer.draw(bundle.preset.template,bundle.preset.previewUs ?? 1000000,{ light: false,images: bitmaps }); renderer.frame(); }
                const update = (now: number) => {
                    if (cancelled) return;
                    const time = Math.round(Math.max(0,now - start) * 1000) % bundle.preset.template.durationUs; // RAFのフレーム先頭時刻がeffect開始より前でも負にしない
                    try { renderer!.draw(bundle.preset.template,time,{ light: false,images: bitmaps,background: { ...DEFAULT_BACKGROUND,grid: false,checker: false } }); }
                    catch (reason) { setError(reason instanceof Error ? reason.message : "プレビュー失敗"); return; }
                    canvas.current?.setAttribute("data-time-us",String(time)); // Reactの毎フレーム再描画を避けて検証可能な評価時刻を示す
                    handle = requestAnimationFrame(update);
                }; handle = requestAnimationFrame(update);
            } catch (reason) { if (!cancelled) setError(reason instanceof Error ? reason.message : "プレビュー失敗"); }
            finally { if (cancelled) for (const image of bitmaps.values()) image.close(); }
        })();
        return () => { cancelled = true; cancelAnimationFrame(handle); renderer?.dispose(); for (const image of bitmaps.values()) image.close(); bitmaps.clear(); };
    },[bundle]);
    return <><canvas ref={canvas} aria-label={uiTranslate("選択プリセットのプレビュー")} style={{ width: "100%",height: "auto" }} />{error && <p role="alert">{error}</p>}</>;
}
