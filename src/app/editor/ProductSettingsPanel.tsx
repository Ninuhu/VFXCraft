import { useEffect, useRef, useState } from "react";
import { defaultProductSettings, validateProductSettings, type ProductSettings } from "./productSettings.ts";
import { defaultSettingsBundle, exportSettingsBundle, importSettingsBundle, settingsChanges, type SettingsBundle } from "./settingsBundle.ts";

////////////////////
// 文書・履歴と独立した設定のみを編集し、外部JSONは差分確認後に適用する。
export function ProductSettingsPanel({ settings, change, confirm, report, getBundle, applyBundle }: {
    settings: ProductSettings; change: (value: ProductSettings) => void;
    confirm: (title: string, choices: readonly string[]) => Promise<number>; report: (error: unknown) => void;
    getBundle: () => SettingsBundle; applyBundle: (value: SettingsBundle) => void;
}) {
    const file = useRef<HTMLInputElement>(null); // 設定ファイル専用の選択欄
    const [json, setJson] = useState(""); // 書出し結果は利用者が確認してコピーできる
    const downloadUrl = useRef<string | null>(null); // このパネルが所有する一つの設定ダウンロードURL
    useEffect(() => () => { if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current); }, []);
    const en = settings.language === "en"; // 新規パネルの表示言語
    ////////////////////
    // 不完全な数値入力は確定値へ流さず、既存の有効な設定を保持する。
    function update(patch: Partial<ProductSettings>) {
        try { change(validateProductSettings({ ...settings, ...patch })); } catch (error) { report(error); }
    }
    return <fieldset id="general-preferences"><legend>{en ? "General settings" : "一般設定"}</legend>
        <label>{en ? "Language" : "言語"}<select value={settings.language} onChange={(event) => update({ language: event.target.value as ProductSettings["language"] })}>
            <option value="ja">日本語</option><option value="en">English</option></select></label>
        <label>{en ? "Theme" : "テーマ"}<select value={settings.theme} onChange={(event) => update({ theme: event.target.value as ProductSettings["theme"] })}>
            <option value="dark">{en ? "Dark" : "ダーク"}</option><option value="light">{en ? "Light" : "ライト"}</option><option value="system">{en ? "System" : "システムに従う"}</option></select></label>
        <label><input type="checkbox" checked={settings.autosaveEnabled} onChange={(event) => update({ autosaveEnabled: event.target.checked })} />{en ? "Autosave" : "自動保存"}</label>
        <label>{en ? "Autosave delay (seconds)" : "操作確定後の保存間隔（秒）"}<input type="number" key={settings.autosaveDelayMs} min={0.25} max={3600} step={0.25} defaultValue={settings.autosaveDelayMs / 1000}
            onBlur={(event) => { update({ autosaveDelayMs: event.target.valueAsNumber * 1000 }); event.currentTarget.value = String(settings.autosaveDelayMs / 1000); }} /></label>
        <label>{en ? "Recovery warning threshold per project" : "プロジェクトごとの復元候補警告件数"}<input type="number" key={settings.recoveryLimit} min={1} max={10000} defaultValue={settings.recoveryLimit}
            onBlur={(event) => { update({ recoveryLimit: event.target.valueAsNumber }); event.currentTarget.value = String(settings.recoveryLimit); }} /></label>
        <p>{en ? "Turning autosave off does not delete recovery data. Recovery is browser storage, not a permanent backup. Save a .vcr file explicitly." : "自動保存をOFFにしても復元データは削除しません。ブラウザ内の復元データは恒久的なバックアップではありません。.vcrにも明示的に保存してください。"}</p>
        <label><input type="checkbox" checked={settings.statistics} onChange={(event) => update({ statistics: event.target.checked })} />{en ? "Preview statistics" : "プレビュー統計"}</label>
        <label><input type="checkbox" checked={settings.lightPreview} onChange={(event) => update({ lightPreview: event.target.checked })} />{en ? "Light preview (does not change project or final output)" : "軽量プレビュー（プロジェクト・最終出力は変更しない）"}</label>
        <label><input type="checkbox" checked={settings.adaptiveQuality} onChange={event=>update({adaptiveQuality:event.target.checked})}/>{en?"Adaptive preview quality (default off)":"プレビュー品質の自動調整（初期OFF）"}</label>
        <div id="data-preferences"><h3>{en ? "Settings data" : "設定データ管理"}</h3>
        <button onClick={() => { try { setJson(exportSettingsBundle(getBundle())); } catch (error) { report(error); } }}>{en ? "Show settings JSON" : "設定JSONを表示"}</button>
        <button onClick={() => { try {
            const text = exportSettingsBundle(getBundle()); // 秘密を含まない許可済み項目だけを書き出す
            if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
            downloadUrl.current = URL.createObjectURL(new Blob([text], { type: "application/json" }));
            const anchor = document.createElement("a"); anchor.href = downloadUrl.current; anchor.download = "vfxcraft-settings.json"; anchor.click();
        } catch (error) { report(error); } }}>{en ? "Download settings JSON" : "設定JSONをダウンロード"}</button>
        <button onClick={() => file.current?.click()}>{en ? "Import settings JSON" : "設定JSONを読み込む"}</button>
        <input ref={file} hidden type="file" accept="application/json,.json" onChange={(event) => {
            const selected = event.target.files?.[0]; event.currentTarget.value = "";
            if (!selected) return;
            void (async () => { try {
                if (selected.size > 65536) throw new Error(en ? "Settings file is too large." : "設定ファイルが大きすぎます。");
                const next = importSettingsBundle(await selected.text()); // 適用せず差分だけを先に提示
                const changes = settingsChanges(getBundle(), next);
                if (await confirm((en ? "Apply settings?\n" : "次の設定変更を適用しますか。\n") + changes.join("\n"), [en ? "Apply" : "適用"]) === 0) applyBundle(next);
            } catch (error) { report(error); } })();
        }} />
        {json && <textarea aria-label={en ? "Settings JSON" : "設定JSON"} readOnly value={json} rows={12} style={{ width: "100%" }} />}
        <button onClick={() => void (async () => {
            if (await confirm(en ? "Reset general settings? Project data, recovery data, panel layout and shortcuts will be kept." : "一般設定を初期化しますか。文書・復元データ・パネル配置・ショートカットは保持します。", [en ? "Reset" : "初期化"]) === 0) change(defaultProductSettings(navigator.language));
        })()}>{en ? "Reset general settings" : "一般設定を初期化"}</button>
        <button onClick={() => void (async () => {
            if (await confirm(en ? "Reset all common settings, layout, shortcuts, background and snap intervals? Project, presets, recovery and assets are retained. The session API key is retained; clear it separately in AI proposals." : "共通設定・配置・ショートカット・背景・スナップ間隔を初期化しますか。文書・プリセット・復元候補・素材は保持します。セッションAPIキーも保持するため、消去はAI提案から別途操作してください。", [en ? "Reset common settings" : "共通設定を初期化"]) === 0) applyBundle(defaultSettingsBundle(navigator.language));
        })()}>{en ? "Reset all common settings" : "共通設定をすべて初期化"}</button>
        </div></fieldset>;
}
