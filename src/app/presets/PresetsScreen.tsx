import { useI18n } from "../editor/i18n.tsx";
import { UiText } from "../editor/i18n.tsx";
import { useMemo, useState, useEffect } from "react";
import { standardPresets, searchPresets, PRESET_CATEGORIES } from "../../core/presets/standardCatalog.ts";
import { capturePreset } from "../../core/presets/presetEditing.ts";
import { readPreset, writePreset, type PresetBundle } from "../../core/presets/presetArchive.ts";
import type { Preset } from "../../core/document/model.ts";
import { useEditor } from "../editor/EditorContext.tsx";
import { bundleFor, loadLibrary, saveLibrary, removeLibrary, preparePreset, storeProjectPreset } from "./presetLibrary.ts";
import { PresetPreview, usePresetThumbnails } from "./PresetPreview.tsx";
import { verifyBrowserImage } from "../projectFiles/browserProjectFiles.ts";
import { downloadArtifact } from "../projectFiles/downloads.ts";
import { categoryLabel, presetLabels } from "./catalogLabels.ts";

////////////////////
// お気に入りは利用者共通設定。プロジェクト内IDはプロジェクトIDを含めて衝突を避ける。
function storedFavorites(): string[] { try { const value: unknown = JSON.parse(localStorage.getItem("vfxcraft.preset.favorites") ?? "[]"); return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; } catch { return []; } }

////////////////////
// 正式Libraryの検索・独立プレビュー・適用・自作保存を既存の編集と保存APIへ接続する。
export function PresetsScreen({ canApply, create }: { canApply: boolean; create: () => void }) {
    const uiTranslate = useI18n().t; // 静的なUI属性だけを表示言語に接続

    const editor = useEditor(), flow = editor.flow, project = flow.history.preview;
    const [library,setLibrary] = useState<PresetBundle[]>([]), [selected,setSelected] = useState("");
    const [query,setQuery] = useState(""), [category,setCategory] = useState(""), [tag,setTag] = useState(""), [mode,setMode] = useState(""), [source,setSource] = useState("");
    const [favorites,setFavorites] = useState(storedFavorites), [onlyFavorites,setOnlyFavorites] = useState(false), [busy,setBusy] = useState(false);
    const [name,setName] = useState("自作エフェクト"), [description,setDescription] = useState(""), [editCategory,setEditCategory] = useState("自作"), [editTags,setEditTags] = useState("");
    const [descendants,setDescendants] = useState(true), [destination,setDestination] = useState("project");
    const standards = useMemo(() => standardPresets().map((preset) => ({ preset,images: new Map<string,Blob>() })),[]);
    const projectBundles = useMemo(() => (project.presets ?? []).map((preset) => bundleFor(flow,preset)),[flow,project.presets]);
    const all = useMemo(() => [...standards,...library,...projectBundles],[standards,library,projectBundles]);
    const origin = (preset: Preset) => standards.some((bundle) => bundle.preset === preset) ? "standard" : projectBundles.some((bundle) => bundle.preset === preset) ? "project" : "common";
    const labels = (preset: Preset) => presetLabels(preset, editor.language, origin(preset) === "standard"); // 表示だけを翻訳する
    const favoriteId = (preset: Preset) => (origin(preset) === "project" ? project.id.toLowerCase() : origin(preset)) + ":" + preset.id.toLowerCase();
    const active = all.find((bundle) => favoriteId(bundle.preset) === selected) ?? all[0];
    const thumbnails = usePresetThumbnails(all);
    const thumbnail = (preset: Preset) => thumbnails.get(all.find((bundle) => bundle.preset === preset)!); // 保存先が異なる同じIDの画像を混同しない
    const aliases = all.map(({ preset }) => { const english = presetLabels(preset, "en", origin(preset) === "standard"); return { original: preset,
        searchable: { ...preset, name: preset.name + " " + english.name, description: (preset.description ?? "") + " " + english.description,
            tags: [...(preset.tags ?? []), ...english.tags] } }; }); // 英語表示中も日本語の検索語を利用可能にする
    const matching = new Set(searchPresets(aliases.map((item) => item.searchable),query,category,tag,mode));
    const filtered = aliases.filter((item) => matching.has(item.searchable)).map((item) => item.original).filter((preset) => (!source || origin(preset) === source) && (!onlyFavorites || favorites.includes(favoriteId(preset))));
    useEffect(() => { void reload(); },[]);
    ////////////////////
    // 共通Libraryは破損した一件を除外して正常候補を残す。
    async function reload() { try { const result = await loadLibrary(); setLibrary(result.bundles); if (result.errors.length) editor.report(result.errors.join(" / ")); } catch (error) { editor.report(error); } }
    ////////////////////
    // UI操作を直列化し、失敗では既存文書・Libraryを保持する。
    async function run(operation: () => Promise<void>) { if (busy) return; setBusy(true); try { await operation(); } catch (error) { editor.report(error); } finally { setBusy(false); editor.refresh(); } }
    ////////////////////
    // お気に入り保存失敗でも現在文書の履歴・設定を変更しない。
    function favorite(preset: Preset) { const id = favoriteId(preset), next = favorites.includes(id) ? favorites.filter((value) => value !== id) : [...favorites,id]; try { localStorage.setItem("vfxcraft.preset.favorites",JSON.stringify(next)); setFavorites(next); } catch (error) { editor.report(error); } }
    ////////////////////
    // 出力先ごとの保存経路を使う。共通保存は文書履歴へ混入させない。
    async function persist(bundle: PresetBundle, target = destination) {
        if (target === "project" && !canApply) throw new Error("先にプロジェクトを作成してください。");
        if (target === "common") { await saveLibrary(bundle); await reload(); }
        else { const prepared = await preparePreset(flow,bundle); storeProjectPreset(flow,prepared); }
        setSelected((target === "project" ? project.id.toLowerCase() : "common") + ":" + bundle.preset.id.toLowerCase()); editor.refresh();
    }
    ////////////////////
    // 追加・置換の全体を一履歴へ記録する。準備成功後だけ画像の所有をセッションへ移す。
    async function apply(replace: boolean) {
        if (!active || !canApply) return;
        if (replace && !editor.selection.active) throw new Error("置換するレイヤーを選択してください。");
        if (replace && await editor.confirm("選択レイヤーの設定・キーをプリセットで置換します。親・順序・基本TRSを保持しますが、プリセットのアニメーションを適用します。子孫を持つ対象は置換できません。",["置換する"]) !== 0) return;
        const bundle = await preparePreset(flow,active);
        const required = Math.max(...bundle.preset.template.layers.map((layer) => Math.max(layer.startUs + 1,layer.emissionEndUs ?? 0)),...bundle.preset.template.tracks.flatMap((track) => track.keys.map((key) => key.offsetUs + bundle.preset.template.layers.find((layer) => layer.id === track.layerId)!.startUs)));
        const command = { kind: "preset.apply" as const,preset: bundle.preset,...(replace ? { replaceLayerId: editor.selection.active! } : {}) };
        if (required > flow.history.preview.durationUs) {
            if (await editor.confirm("プリセットの開始・終了・キーを保持するため、制作尺を延長して適用しますか。",["尺を延長して適用"]) !== 0) return;
            flow.history.execute({ kind: "edit.batch",commands: [{ kind: "timeline.duration",durationUs: Math.max(required,bundle.preset.template.durationUs) },command] });
        } else flow.history.execute(command);
        for (const [id,image] of bundle.images) flow.rememberImage(id,image);
        editor.refresh();
    }
    ////////////////////
    // 単一/階層を独立保存する。外部親ローカルの値とプロジェクト絶対時刻は保存したまま。
    async function saveSelection(update: boolean) {
        if (!editor.selection.active) throw new Error("保存するレイヤーを選択してください。");
        let preset = capturePreset(project,editor.selection.active,descendants,name);
        if (update) {
            if (!active || origin(active.preset) === "standard") throw new Error("標準プリセットは更新できません。");
            if (await editor.confirm("選択中の自作プリセットを現在の選択レイヤーで更新しますか。",["更新する"]) !== 0) return;
            preset = { ...preset,id: active.preset.id };
        }
        await persist(bundleFor(flow,{ ...preset,description,category: editCategory || "自作",tags: editTags.split(",").map((tag) => tag.trim()).filter(Boolean) }),update && active ? origin(active.preset) : destination);
    }
    return <><h1><UiText text="プリセットLibrary" /></h1><p><UiText text="標準2D 50種類／3D 50種類。標準原本は読み取り専用です。現在プロジェクト：" />{canApply ? project.mode.toUpperCase() : "未作成"}</p>
        <div className="preset-filters"><label><UiText text="検索" /><input aria-label={uiTranslate("プリセット検索")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={uiTranslate("名前・説明・タグ")} /></label>
            <label><UiText text="モード" /><select aria-label={uiTranslate("プリセットモード")} value={mode} onChange={(event) => setMode(event.target.value)}><option value=""><UiText text="すべて" /></option><option value="2d">2D</option><option value="3d">3D</option></select></label>
            <label><UiText text="カテゴリ" /><select aria-label={uiTranslate("プリセットカテゴリ")} value={category} onChange={(event) => setCategory(event.target.value)}><option value=""><UiText text="すべて" /></option>{[...new Set([...PRESET_CATEGORIES,"自作",...all.map((bundle) => bundle.preset.category ?? "自作")])].map((value) => <option key={value} value={value}>{categoryLabel(value, editor.language)}</option>)}</select></label>
            <label><UiText text="タグ" /><input aria-label={uiTranslate("プリセットタグ")} value={tag} onChange={(event) => setTag(event.target.value)} /></label>
            <label><UiText text="保存元" /><select aria-label={uiTranslate("プリセット保存元")} value={source} onChange={(event) => setSource(event.target.value)}><option value=""><UiText text="すべて" /></option><option value="standard"><UiText text="標準" /></option><option value="common"><UiText text="共通Library" /></option><option value="project"><UiText text="プロジェクト内" /></option></select></label>
            <label><input type="checkbox" checked={onlyFavorites} onChange={(event) => setOnlyFavorites(event.target.checked)} /><UiText text="お気に入りのみ" /></label></div>
        <div className="preset-workspace"><section><h2><UiText text="一覧（" />{filtered.length}<UiText text="件）" /></h2><div className="preset-grid">{filtered.map((preset) => <div key={favoriteId(preset)} className="preset-card">
            <button aria-label={preset.template.mode.toUpperCase() + " " + labels(preset).name} aria-pressed={active?.preset === preset} onClick={() => { setSelected(favoriteId(preset)); setName(preset.name); setDescription(preset.description ?? ""); setEditCategory(preset.category ?? "自作"); setEditTags(preset.tags?.join(",") ?? ""); }}>
                {thumbnail(preset) ? <img src={thumbnail(preset)} alt={preset.name + " サムネイル"} loading="lazy" /> : <span className="empty-preview"><UiText text="プレビュー準備中／画像なし" /></span>}<strong>{labels(preset).name}</strong><span>{preset.template.mode.toUpperCase()}／{origin(preset)}</span></button>
            <button aria-label={preset.name + " お気に入り"} aria-pressed={favorites.includes(favoriteId(preset))} onClick={() => favorite(preset)}>{favorites.includes(favoriteId(preset)) ? "★" : "☆"}</button></div>)}</div></section>
            <aside><h2><UiText text="選択プレビュー" /></h2><PresetPreview bundle={active} />{active && <><h3>{labels(active.preset).name}</h3><p>{labels(active.preset).description}</p><p>{labels(active.preset).tags.join(" / ")}</p>
                <button disabled={busy || !canApply || active.preset.template.mode !== project.mode} onClick={() => void run(() => apply(false))}><UiText text="新規レイヤーとして追加" /></button>
                <button disabled={busy || !canApply || !editor.selection.active || active.preset.template.mode !== project.mode} onClick={() => void run(() => apply(true))}><UiText text="選択レイヤーを置換" /></button>
                {active.preset.template.mode !== project.mode && <p><UiText text="異なるモードには適用できません。" /></p>}
                <button disabled={busy} onClick={() => void run(async () => downloadArtifact(await writePreset(active,verifyBrowserImage),active.preset.name + ".vfxpreset"))}><UiText text="プリセットファイルへ出力" /></button>
                <button disabled={busy} onClick={() => void run(async () => persist({ ...active,preset: { ...active.preset,id: crypto.randomUUID(),name: active.preset.name + " コピー" } }))}><UiText text="選択先へコピー" /></button>
                {origin(active.preset) !== "standard" && <><button disabled={busy} onClick={() => void run(async () => persist({ ...active,preset: { ...active.preset,name,description,category: editCategory || "自作",tags: editTags.split(",").map((tag) => tag.trim()).filter(Boolean) } },origin(active.preset)))}><UiText text="メタデータを更新" /></button>
                    <button disabled={busy} onClick={() => void run(async () => { if (await editor.confirm("自作プリセットを削除しますか。ほかの保存先のコピーは保持します。",["削除する"]) !== 0) return; if (origin(active.preset) === "common") { await removeLibrary(active.preset.id); await reload(); } else editor.execute({ kind: "preset.remove",presetId: active.preset.id }); setSelected(""); })}><UiText text="自作プリセットを削除" /></button></>}
            </>}{!canApply && <button onClick={create}><UiText text="プロジェクトを作成" /></button>}
                <h2><UiText text="自作保存・管理" /></h2><label><UiText text="名前" /><input aria-label={uiTranslate("プリセット名")} value={name} onChange={(event) => setName(event.target.value)} /></label><label><UiText text="説明" /><textarea aria-label={uiTranslate("プリセット説明")} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
                <label><UiText text="カテゴリ" /><input aria-label={uiTranslate("保存カテゴリ")} value={editCategory} onChange={(event) => setEditCategory(event.target.value)} /></label><label><UiText text="タグ" /><input aria-label={uiTranslate("保存タグ")} value={editTags} onChange={(event) => setEditTags(event.target.value)} /></label>
                <label><UiText text="保存先" /><select aria-label={uiTranslate("プリセット保存先")} value={destination} onChange={(event) => setDestination(event.target.value)}><option value="project"><UiText text="プロジェクト内" /></option><option value="common"><UiText text="共通Library" /></option></select></label>
                <label><input type="checkbox" checked={descendants} onChange={(event) => setDescendants(event.target.checked)} /><UiText text="子孫を含む階層全体" /></label>
                <p><UiText text="外部の親は含めず、ルートの親ローカル値・既存の開始時刻とキーを保持します。親のワールド軌道を保存する機能ではありません。" /></p>
                <button disabled={busy || !canApply || !editor.selection.active} onClick={() => void run(() => saveSelection(false))}><UiText text="選択レイヤーをプリセット保存" /></button>
                <button disabled={busy || !active || origin(active.preset) === "standard" || !editor.selection.active} onClick={() => void run(() => saveSelection(true))}><UiText text="選択中の自作を明示更新" /></button>
                <label><UiText text="プリセットファイルを取込" /><input aria-label={uiTranslate("プリセットファイルを取込")} type="file" accept=".vfxpreset" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void run(async () => { const bundle = await readPreset(file,verifyBrowserImage); if (all.some((item) => item.preset.id.toLowerCase() === bundle.preset.id.toLowerCase())) bundle.preset = { ...bundle.preset,id: crypto.randomUUID(),name: bundle.preset.name + " 取込コピー" }; await persist(bundle); }); }} /></label>
            </aside></div></>;
}
