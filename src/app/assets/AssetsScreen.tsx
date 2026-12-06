import { useI18n } from "../editor/i18n.tsx";
import { UiText } from "../editor/i18n.tsx";
import { useEffect, useState } from "react";
import type { Asset } from "../../core/document/model.ts";
import { useEditor } from "../editor/EditorContext.tsx";
import { assetUsage, editImage, importImages, type ImageEdit } from "../projectFiles/assetManagement.ts";
import { importProjectImage } from "../projectFiles/projectImages.ts";
import { verifyBrowserImage } from "../projectFiles/browserProjectFiles.ts";

////////////////////
// 素材一覧・複数取込・参照管理を正式画面へ接続し、編集結果は派生素材として追加する。
export function AssetsScreen({ disabled }: { disabled: boolean }) {
    const uiTranslate = useI18n().t; // 静的なUI属性だけを表示言語に接続

    const editor = useEditor(), flow = editor.flow, assets = flow.history.preview.assets;
    const [selected,setSelected] = useState(""), [query,setQuery] = useState(""), [urls,setUrls] = useState<ReadonlyMap<string,string>>(new Map());
    const [busy,setBusy] = useState(false), [results,setResults] = useState<Awaited<ReturnType<typeof importImages>>>([]), [editing,setEditing] = useState<ImageEdit | null>(null), [draft,setDraft] = useState<File | null>(null), [draftUrl,setDraftUrl] = useState("");
    const active = assets.find((asset) => asset.id === selected) ?? assets[0];
    useEffect(() => {
        const next = new Map<string,string>(); for (const asset of assets) { const blob = flow.getImage(asset.id); if (blob) next.set(asset.id,URL.createObjectURL(blob)); }
        setUrls(next); return () => { for (const url of next.values()) URL.revokeObjectURL(url); };
    },[flow,assets]);
    useEffect(() => { if (!draft) { setDraftUrl(""); return; } const url = URL.createObjectURL(draft); setDraftUrl(url); return () => URL.revokeObjectURL(url); },[draft]);
    ////////////////////
    // 一括取込は各結果を明示する。入力中の通常貼り付けや実クリップボードの権限を回避しない。
    async function take(files: readonly File[]) {
        if (disabled || busy) return;
        setBusy(true);
        try { setResults(await importImages(flow,files,verifyBrowserImage)); editor.refresh(); } // 名前と結果コードを保持し、表示言語は描画時に決める
        finally { setBusy(false); }
    }
    ////////////////////
    // 削除・参照解除は一つのコマンドにし、コマンド側でも祖先ロックを検証する。
    async function remove(asset: Asset) {
        const usage = assetUsage(flow.history.preview,asset.id);
        if (await editor.confirm(editor.language === "en" ? `Delete ${asset.name}? ${usage.length ? "Used by: " + usage.join(", ") : "This asset is unused."} Unlinking can also be undone.`
            : `${asset.name}を削除しますか。${usage.length ? "使用箇所: " + usage.join("、") : "未使用の素材です。"} 参照解除もUndoで復元できます。`,["関連する参照を解除して削除"]) !== 0) return;
        editor.execute({ kind: "asset.remove",assetId: asset.id });
    }
    ////////////////////
    // 元の画像を使用するマテリアルは書き換えず、選択中レイヤーへ明示適用したときだけ変更する。
    function apply(asset: Asset) {
        const layer = flow.history.preview.layers.find((item) => item.id === editor.selection.active);
        const emitterId = layer?.content.kind === "emitter" ? layer.content.emitterId : undefined;
        const emitter = flow.history.preview.emitters.find((item) => item.id === emitterId);
        if (!emitter) { editor.report("適用先のパーティクルレイヤーを選択してください。"); return; }
        editor.execute({ kind: "material.setTexture",materialId: emitter.materialId,assetId: asset.id });
    }
    ////////////////////
    // 編集プレビューでは文書へ追加しない。確定時にも通常の画像検証・ハッシュ判定を通す。
    async function previewEdit() {
        if (!active || !editing || busy) return;
        setBusy(true);
        try { const image = flow.getImage(active.id); if (!image) throw new Error("元画像がありません。"); setDraft(await editImage(image,editing)); }
        catch (error) { editor.report(error); }
        finally { setBusy(false); }
    }
    return <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void take([...event.dataTransfer.files]); }} onPaste={(event) => {
        if ((event.target as HTMLElement).closest("input,textarea,[contenteditable=true]")) return;
        const files = [...event.clipboardData.files]; if (files.length) { event.preventDefault(); void take(files); }
    }} tabIndex={0} aria-label={uiTranslate("素材管理領域")}><h1><UiText text="素材管理" /></h1><p><UiText text="PNG / JPEG / WebP。複数ファイル選択・この領域へのドロップ・Ctrl+Vで画像を取り込めます。同じバイナリはSHA-256で再利用します。" /></p>
        <label><UiText text="画像をインポート" /><input aria-label={uiTranslate("画像をインポート")} type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={disabled || busy} onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ""; void take(files); }} /></label>
        <label><UiText text="素材検索" /><input aria-label={uiTranslate("素材検索")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {results.length > 0 && <ul aria-label={uiTranslate("素材取込結果")}>{results.map((result,index) => <li key={index}>{result.name}: {editor.language==="en"?{imported:"Imported",reused:"Existing image reused",failed:"Failed"}[result.status]:{imported:"追加",reused:"既存画像を再利用",failed:"失敗"}[result.status]} — {result.status==="failed"&&editor.language==="en"?"Unable to import this image. Check its format, dimensions and integrity.":result.message}</li>)}</ul>}
        <div className="auxiliary-columns"><section><h2><UiText text="素材一覧（" />{assets.length}）</h2><div className="asset-grid">{assets.filter((asset) => asset.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map((asset) => <button key={asset.id} aria-label={asset.name} aria-pressed={active?.id === asset.id} onClick={() => { setSelected(asset.id); setEditing(null); setDraft(null); }}>
            {urls.has(asset.id) && <img src={urls.get(asset.id)} alt={asset.name} />}<span>{asset.name}</span><small>{asset.width}×{asset.height}／{flow.getImage(asset.id)?.size ?? 0} bytes</small></button>)}</div></section>
            <aside><h2><UiText text="素材の詳細" /></h2>{active ? <><img className="asset-detail" src={urls.get(active.id)} alt={active.name + (editor.language==="en"?" details":" 詳細")} /><p>{active.mediaType}／{active.width}×{active.height}／{flow.getImage(active.id)?.size} bytes</p>
                <label><UiText text="素材名" /><input aria-label={uiTranslate("素材名")} key={active.id + active.name} defaultValue={active.name} onBlur={(event) => { if (event.target.value !== active.name) editor.execute({ kind: "asset.rename",assetId: active.id,name: event.target.value }); }} /></label>
                <p><UiText text="使用箇所:" /> {assetUsage(flow.history.preview,active.id).map(value=>editor.language==="en"?value.replace(/^レイヤー: /u,"Layer: ").replace(/^プリセット: /u,"Preset: "):value).join(" / ") || (editor.language==="en"?"Unused":"未使用")}</p>
                <button disabled={disabled || busy} onClick={() => apply(active)}><UiText text="選択レイヤーへ素材を適用" /></button><button disabled={disabled || busy} onClick={() => void remove(active)}><UiText text="素材を削除" /></button>
                <button disabled={disabled || busy} onClick={() => { setEditing({ x: 0,y: 0,width: active.width,height: active.height,flipX: false,flipY: false,turns: 0 }); setDraft(null); }}><UiText text="素材を編集" /></button>
                {editing && <fieldset><legend><UiText text="基本画像編集（元画像を保持）" /></legend>{(["x","y","width","height"] as const).map((key) => <label key={key}>{key}<input aria-label={(editor.language==="en"?"Crop ":"トリミング ") + key} type="number" min={key === "x" || key === "y" ? 0 : 1} value={Number.isFinite(editing[key]) ? editing[key] : ""} onChange={(event) => { setEditing({ ...editing,[key]: event.target.valueAsNumber }); setDraft(null); }} /></label>)}
                    <label><input type="checkbox" checked={editing.flipX} onChange={(event) => { setEditing({ ...editing,flipX: event.target.checked }); setDraft(null); }} /><UiText text="水平反転" /></label>
                    <label><input type="checkbox" checked={editing.flipY} onChange={(event) => { setEditing({ ...editing,flipY: event.target.checked }); setDraft(null); }} /><UiText text="垂直反転" /></label>
                    <label><UiText text="回転" /><select aria-label={uiTranslate("画像回転")} value={editing.turns} onChange={(event) => { setEditing({ ...editing,turns: Number(event.target.value) }); setDraft(null); }}>{[0,1,2,3].map((turns) => <option value={turns} key={turns}>{turns * 90}<UiText text="度" /></option>)}</select></label>
                    <button disabled={busy} onClick={() => void previewEdit()}><UiText text="編集をプレビュー" /></button>{draftUrl && <img className="asset-detail" src={draftUrl} alt="画像編集プレビュー" />}
                    <button disabled={busy || !draft} onClick={() => { if (!draft) return; setBusy(true); void importProjectImage(flow,new File([draft],active.name + ".編集.png",{ type: "image/png" }),verifyBrowserImage).then((asset) => { setSelected(asset.id); setEditing(null); setDraft(null); editor.refresh(); }).catch(editor.report).finally(() => setBusy(false)); }}><UiText text="派生素材として確定" /></button>
                    <button onClick={() => { setEditing(null); setDraft(null); }}><UiText text="画像編集を取消" /></button><p><UiText text="確定後、選択レイヤーへの適用は別操作です。元画像の利用者は変わりません。" /></p></fieldset>}
            </> : <p><UiText text="素材はありません。" /></p>}</aside></div></div>;
}
