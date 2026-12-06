import { UiText } from "./i18n.tsx";
import { useEffect, useState } from "react";
import { validateBackground } from "../../core/document/validateDocument.ts";
import type { BackgroundSettings } from "../../core/document/model.ts";
import { DEFAULT_BACKGROUND, DEFAULT_PREVIEW, resolveBackground } from "../../core/materials/materialEvaluation.ts";
import { colorHex, fromHex } from "../materials/GradientControls.tsx";
import { useEditor } from "./EditorContext.tsx";
import { useI18n } from "./i18n.tsx";

////////////////////
// 共通背景と項目単位のプロジェクト上書きを区別し、継承解除も編集履歴へ載せる。
export function BackgroundControls({ commonOnly = false }: { commonOnly?: boolean } = {}) {
    const { t } = useI18n(); // 背景色の保存値とプレビュー表示文を分離する
    const editor = useEditor(), project = editor.flow.history.preview; // 現在の文書
    const [scope, setScope] = useState<"common" | "project">(commonOnly ? "common" : "project"); // 一時的な編集先
    const [common, setCommon] = useState<BackgroundSettings>(() => {
        try { return resolveBackground(DEFAULT_BACKGROUND, validateBackground(JSON.parse(localStorage.getItem("vfxcraft.preview.background") ?? "{}"))); }
        catch { return DEFAULT_BACKGROUND; }
    });
    useEffect(() => {
        const reload = () => { // 同一ページの設定取込と別タブの共通設定更新を追従する
            try { setCommon(resolveBackground(DEFAULT_BACKGROUND, validateBackground(JSON.parse(localStorage.getItem("vfxcraft.preview.background") ?? "{}")))); }
            catch { setCommon(DEFAULT_BACKGROUND); }
        };
        window.addEventListener("vfxcraft-background-changed", reload); window.addEventListener("storage", reload);
        return () => { window.removeEventListener("vfxcraft-background-changed", reload); window.removeEventListener("storage", reload); };
    }, []);
    const preview = project.preview ?? DEFAULT_PREVIEW, current = scope === "common" ? common : resolveBackground(common, preview.background); // 実効値
    ////////////////////
    // 保存先に応じて更新し、falseと未設定を混同しない。
    function change(key: keyof BackgroundSettings, value?: BackgroundSettings[keyof BackgroundSettings]) {
        try {
            if (scope === "project") {
                const background = { ...preview.background }; // 未変更の項目は.vcrにコピーしない
                if (value === undefined) delete background[key]; else Object.assign(background, { [key]: value });
                editor.execute({ kind: "project.preview", preview: { ...preview, background } });
            } else {
                const next = resolveBackground(DEFAULT_BACKGROUND, validateBackground({ ...common, [key]: value })); // 保存前に外部入力と同じ検証
                localStorage.setItem("vfxcraft.preview.background", JSON.stringify(next)); setCommon(next);
                window.dispatchEvent(new Event("vfxcraft-background-changed"));
            }
        } catch (error) { editor.report(error); }
    }
    return <details><summary><UiText text="背景・チェッカー・グリッド（プレビュー補助）" /></summary>
        {!commonOnly && <label><UiText text="設定先" /><select value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}><option value="project"><UiText text="プロジェクト上書き（.vcr）" /></option><option value="common"><UiText text="利用者共通" /></option></select></label>}
        <label><UiText text="背景色" /><input type="color" value={colorHex(current.color)} onChange={(event) => change("color", fromHex(event.target.value))} /></label>
        {(["checker", "grid"] as const).map((key) => <label key={key}><input type="checkbox" checked={current[key]} onChange={(event) => change(key, event.target.checked)} />{t(key === "grid" ? "グリッド表示" : "チェッカー表示")}</label>)}
        <label><UiText text="グリッド透明度" /><input type="range" min={0} max={1} step={0.05} value={current.gridOpacity} onChange={(event) => change("gridOpacity", event.target.valueAsNumber)} /></label>
        {scope === "project" && <>{(["color", "checker", "grid", "gridOpacity"] as const).map((key) => <button key={key} disabled={preview.background[key] === undefined} onClick={() => change(key)}>{key}<UiText text="の上書きを解除" /></button>)}</>}
    </details>;
}
