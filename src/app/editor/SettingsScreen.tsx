import { UiText, useI18n } from "./i18n.tsx";
import { useState } from "react";
import { ACTION_LABELS, assignShortcut, DEFAULT_SHORTCUTS, shortcutKey, type ShortcutAction, type Shortcuts } from "./shortcuts.ts";
import { DEFAULT_LAYOUT, PANEL_IDS, type PanelLayout } from "./preferences.ts";
import { PANEL_LABELS } from "./Workspace.tsx";
import { ProductSettingsPanel } from "./ProductSettingsPanel.tsx";
import type { ProductSettings } from "./productSettings.ts";
import { RecoverySettingsPanel } from "./RecoverySettingsPanel.tsx";
import { readCommonBackground, type SettingsBundle } from "./settingsBundle.ts";
import type { RecoveryEntry } from "./recovery.ts";
import { BackgroundControls } from "./BackgroundControls.tsx";
import { DiagnosticsPanel } from "./DiagnosticsPanel.tsx";

////////////////////
// 共通設定をプロジェクトのUndo・保存形式から独立して編集する。
export function SettingsScreen({ shortcuts, layout, setShortcuts, setLayout, confirm, report, productSettings, setProductSettings, intervals, setIntervals, restore, guide, ai }: {
    shortcuts: Shortcuts; layout: PanelLayout; setShortcuts: (value: Shortcuts) => void; setLayout: (value: PanelLayout) => void;
    confirm: (title: string, choices: readonly string[]) => Promise<number>; report: (error: unknown) => void;
    productSettings: ProductSettings; setProductSettings: (value: ProductSettings) => void;
    intervals: { "2d": number; "3d": number }; setIntervals: (value: { "2d": number; "3d": number }) => void;
    restore: (entry: RecoveryEntry) => Promise<void>;
    guide: () => void; ai: () => void;
}) {
    const { t } = useI18n(); // 設定IDは保ち、表示名だけ翻訳する
    const [capture, setCapture] = useState<ShortcutAction | null>(null); // 登録中は通常ショートカットを処理しない
    const getBundle = (): SettingsBundle => ({ settings: productSettings, layout, shortcuts, snap: intervals, background: readCommonBackground(localStorage) }); // 既存の保存先も交換に含める
    const applyBundle = (bundle: SettingsBundle) => { // 検証・確認済みの設定のみ。文書には触れない
        try { localStorage.setItem("vfxcraft.preview.background", JSON.stringify(bundle.background)); }
        catch { report("共通背景設定を保存できませんでした。設定変更は中止しました。"); return; }
        setProductSettings(bundle.settings); setLayout(bundle.layout); setShortcuts(bundle.shortcuts); setIntervals(bundle.snap);
        window.dispatchEvent(new Event("vfxcraft-background-changed"));
    };
    return <><h1><UiText text="設定" /></h1><div className="screen-columns settings-layout"><aside><nav aria-label={productSettings.language === "en" ? "Settings categories" : "設定カテゴリ"}>
        <a href="#general-preferences">{productSettings.language === "en" ? "General" : "一般"}</a>
        <a href="#recovery-preferences">{productSettings.language === "en" ? "Save / recovery" : "保存・復元"}</a>
        <a href="#editor-preferences">{productSettings.language === "en" ? "Editor" : "エディタ"}</a>
        <a href="#workspace-preferences">{t("ワークスペース")}</a><a href="#shortcut-preferences">{t("ショートカット")}</a>
        <a href="#data-preferences">{productSettings.language === "en" ? "Settings data" : "設定データ"}</a>
        <button onClick={guide}>{productSettings.language === "en" ? "Replay guide" : "ガイドを再表示"}</button>
        <button onClick={ai}>{productSettings.language === "en" ? "AI connection / key" : "AI接続・キー"}</button>
    </nav></aside><section>
        <ProductSettingsPanel settings={productSettings} change={setProductSettings} confirm={confirm} report={report} getBundle={getBundle} applyBundle={applyBundle} />
        <RecoverySettingsPanel language={productSettings.language} limit={productSettings.recoveryLimit} confirm={confirm} report={report} restore={restore} />
        <h2 id="editor-preferences">{productSettings.language === "en" ? "Editor display" : "エディタ表示"}</h2><BackgroundControls commonOnly />
        <h2 id="workspace-preferences"><UiText text="ワークスペース" /></h2><p><UiText text="ユーザー共通設定です。.vcrには含まれません。見出しのドラッグでもパネルを移動できます。" /></p>
        {PANEL_IDS.map((id) => <label key={id}><input aria-label={t(PANEL_LABELS[id])} type="checkbox" checked={layout[id].visible} onChange={(event) => setLayout({ ...layout, [id]: { ...layout[id], visible: event.target.checked } })} />{t(PANEL_LABELS[id])}
            <select aria-label={t(PANEL_LABELS[id]) + (productSettings.language === "en" ? " placement" : "配置")} value={layout[id].region} onChange={(event) => setLayout({ ...layout, [id]: { ...layout[id], region: event.target.value as typeof layout[typeof id]["region"] } })}>
                <option value="left"><UiText text="左" /></option><option value="right"><UiText text="右" /></option><option value="center"><UiText text="中央" /></option><option value="bottom"><UiText text="下" /></option></select></label>)}
        <button onClick={() => void confirm(productSettings.language === "en" ? "Reset panel layout?" : "パネル配置を初期化しますか。", [productSettings.language === "en" ? "Reset" : "初期化"]).then((answer) => { if (answer === 0) setLayout(structuredClone(DEFAULT_LAYOUT)); })}><UiText text="初期配置に戻す" /></button>
        <h2 id="shortcut-preferences"><UiText text="ショートカット" /></h2><p><UiText text="登録ボタンを押してからキーを入力します。Escapeで取消。ブラウザ・OSが優先する操作は上書きを保証しません。" /></p>
        <button onClick={() => void confirm(productSettings.language === "en" ? "Reset shortcuts?" : "ショートカットを初期化しますか。", [productSettings.language === "en" ? "Reset" : "初期化"]).then((answer) => { if (answer === 0) setShortcuts(structuredClone(DEFAULT_SHORTCUTS)); })}><UiText text="ショートカットを初期設定に戻す" /></button>
        <table><thead><tr><th><UiText text="機能" /></th><th><UiText text="現在の割当" /></th><th><UiText text="変更" /></th></tr></thead><tbody>
            {(Object.keys(ACTION_LABELS) as ShortcutAction[]).map((action) => <tr key={action}><td>{t(ACTION_LABELS[action])}</td><td>{shortcuts[action].join(" / ") || t("未割当")}</td><td>
                <button aria-label={t(ACTION_LABELS[action]) + (productSettings.language === "en" ? " Register key" : "のキー登録")} onClick={() => setCapture(action)} onKeyDown={(event) => {
                    if (capture !== action) return;
                    event.preventDefault(); event.stopPropagation();
                    if (event.key === "Escape") { setCapture(null); return; }
                    const key = shortcutKey(event.nativeEvent); // 同じ形式で登録・実行・説明する
                    if (!key) return;
                    setCapture(null);
                    const conflict = (Object.keys(shortcuts) as ShortcutAction[]).find((item) => item !== action && shortcuts[item].includes(key)); // 確認前は変更しない
                    void (async () => {
                        try {
                            if (conflict && await confirm(productSettings.language === "en" ? `${key} is assigned to ${t(ACTION_LABELS[conflict])}.` : `${key} は「${ACTION_LABELS[conflict]}」に割当済みです。`, ["既存割当を解除して登録"]) !== 0) return;
                            setShortcuts(assignShortcut(shortcuts, action, key, Boolean(conflict)));
                        } catch (error) { report(error); }
                    })();
                }}>{t(capture === action ? "キーを入力…" : "登録")}</button>
                <button aria-label={t(ACTION_LABELS[action]) + (productSettings.language === "en" ? " Unassign key" : "の割当解除")} onClick={() => setShortcuts({ ...shortcuts, [action]: [] })}><UiText text="解除" /></button>
            </td></tr>)}
        </tbody></table><DiagnosticsPanel light={productSettings.lightPreview}/>
    </section></div></>;
}
