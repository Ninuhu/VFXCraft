import { DEFAULT_LAYOUT, PANEL_IDS, parseLayout, type PanelLayout } from "./preferences.ts";
import { DEFAULT_SHORTCUTS, canAssignShortcut, type Shortcuts } from "./shortcuts.ts";
import { validateBackground } from "../../core/document/validateDocument.ts";
import { DEFAULT_BACKGROUND, resolveBackground } from "../../core/materials/materialEvaluation.ts";
import type { BackgroundSettings } from "../../core/document/model.ts";
import { defaultProductSettings, validateProductSettings, type ProductSettings } from "./productSettings.ts";

export type SettingsBundle = { settings: ProductSettings; layout: PanelLayout; shortcuts: Shortcuts; background: BackgroundSettings; snap: { "2d": number; "3d": number } };
////////////////////
// 全体初期化も文書・素材・復元履歴・APIキーを操作しない。
export function defaultSettingsBundle(language: string): SettingsBundle {
    return { settings: defaultProductSettings(language), layout: structuredClone(DEFAULT_LAYOUT), shortcuts: structuredClone(DEFAULT_SHORTCUTS),
        background: structuredClone(DEFAULT_BACKGROUND), snap: { "2d": 16, "3d": 0.5 } };
}
////////////////////
// 設定交換では復旧用の寛容なparseに頼らず、未知項目・競合・切り詰めを拒否する。
export function validateSettingsBundle(input: unknown): SettingsBundle {
    function object(value: unknown, fields: readonly string[]): Record<string, unknown> {
        if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length
            || Object.keys(value).some((key) => !fields.includes(key))) throw new Error("設定の項目が不正です。");
        return value as Record<string, unknown>;
    }
    const data = object(input, ["settings", "layout", "shortcuts", "background", "snap"]); // 秘密情報の追加を拒否
    const layout = object(data.layout, [...PANEL_IDS, "leftWidth", "rightWidth", "bottomHeight"]);
    for (const id of PANEL_IDS) {
        const panel = object(layout[id], ["visible", "region"]);
        if (typeof panel.visible !== "boolean" || !["left", "right", "center", "bottom"].includes(String(panel.region))) throw new Error("パネル設定が不正です。");
    }
    const parsedLayout = parseLayout(layout); // 現行の範囲と一致させる
    for (const key of ["leftWidth", "rightWidth", "bottomHeight"] as const) if (layout[key] !== parsedLayout[key]) throw new Error("パネル寸法が範囲外です。");
    const shortcuts = object(data.shortcuts, Object.keys(DEFAULT_SHORTCUTS)), used = new Set<string>(); // 重複を勝手に解除しない
    for (const keys of Object.values(shortcuts)) {
        if (!Array.isArray(keys) || keys.length > 4) throw new Error("ショートカット設定が不正です。");
        for (const key of keys) { if (typeof key !== "string" || !canAssignShortcut(key) || used.has(key)) throw new Error("ショートカットが無効、または競合しています。"); used.add(key); }
    }
    const background = object(data.background, ["color", "checker", "grid", "gridOpacity"]); // 共通設定にプロジェクト上書きを混ぜない
    const snap = object(data.snap, ["2d", "3d"]);
    for (const value of Object.values(snap)) if (typeof value !== "number" || !Number.isFinite(value) || value < 1e-6 || value > 1e9) throw new Error("スナップ間隔が範囲外です。");
    return { settings: validateProductSettings(data.settings), layout: parsedLayout, shortcuts: structuredClone(shortcuts) as Shortcuts,
        background: resolveBackground(DEFAULT_BACKGROUND, validateBackground(background)), snap: { "2d": snap["2d"] as number, "3d": snap["3d"] as number } };
}
////////////////////
// 外部ファイルは版付き、上限64KiB。利用者データやキーを含む形式を受け入れない。
export function importSettingsBundle(text: string): SettingsBundle {
    if (new TextEncoder().encode(text).byteLength > 65536) throw new Error("設定JSONが大きすぎます。");
    const input: unknown = JSON.parse(text); // 形式識別子を先に検証
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("設定ファイルが不正です。");
    const data = input as Record<string, unknown>;
    if (data.format !== "vfxcraft-user-settings-bundle" || data.version !== 1 || Object.keys(data).sort().join() !== "bundle,format,version") throw new Error("未対応の設定形式です。");
    return validateSettingsBundle(data.bundle);
}
////////////////////
// 明示的な許可リストを検証してから書き出す。
export function exportSettingsBundle(bundle: SettingsBundle): string {
    return JSON.stringify({ format: "vfxcraft-user-settings-bundle", version: 1, bundle: validateSettingsBundle(bundle) }, null, 2);
}
////////////////////
// 既存キーを削除せず共通設定のエクスポートへ取り込む。
export function readCommonBackground(storage: Pick<Storage, "getItem">): BackgroundSettings {
    try { return resolveBackground(DEFAULT_BACKGROUND, validateBackground(JSON.parse(storage.getItem("vfxcraft.preview.background") ?? "{}"))); }
    catch { return structuredClone(DEFAULT_BACKGROUND); }
}
////////////////////
// 詳細な差分表示用に設定の各葉を安定した名前で比較する。値に秘密情報は存在しない。
export function settingsChanges(before: SettingsBundle, after: SettingsBundle): string[] {
    const changes: string[] = []; // 適用せず差分だけを構築
    function visit(left: unknown, right: unknown, name: string) {
        if (left && right && typeof left === "object" && typeof right === "object" && !Array.isArray(left) && !Array.isArray(right)) {
            for (const key of Object.keys(right)) visit((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key], name ? `${name}.${key}` : key);
        } else if (JSON.stringify(left) !== JSON.stringify(right)) changes.push(`${name}: ${JSON.stringify(left)} → ${JSON.stringify(right)}`);
    }
    visit(before, after, ""); return changes;
}
