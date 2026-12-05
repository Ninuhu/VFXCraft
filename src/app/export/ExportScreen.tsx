import { useI18n } from "../editor/i18n.tsx";
import { UiText } from "../editor/i18n.tsx";
import { useEffect, useRef, useState } from "react";
import type { BackgroundSettings } from "../../core/document/model.ts";
import { validateBackground } from "../../core/document/validateDocument.ts";
import { DEFAULT_EXPORT_SETTINGS, validateExportSettings, type ExportSettings } from "../../core/export/exportSettings.ts";
import { planExport } from "../../core/export/exportPlan.ts";
import { parseTimelineTime } from "../../core/document/playback.ts";
import { exportEffect3D } from "../../core/export/export3D.ts";
import { DEFAULT_BACKGROUND, resolveBackground } from "../../core/materials/materialEvaluation.ts";
import { colorHex, fromHex } from "../materials/GradientControls.tsx";
import { useEditor } from "../editor/EditorContext.tsx";
import { downloadArtifact } from "../projectFiles/downloads.ts";
import { runExport, type ExportProgress, type ExportResult } from "./exportJob.ts";
import { safeNotice } from "../editor/notices.ts";

////////////////////
// 不完全な入力文字列を文書へ保存しない。確定した安全整数だけを設定へ渡す。
function ExportNumber({ label,value,change,min = 0,max = Number.MAX_SAFE_INTEGER }: {label: string;value: number;change: (value: number) => void;min?: number;max?: number}) {
    const { t } = useI18n(); // 入力値の整数規約は変えずラベルだけ翻訳する
    const [draft,setDraft] = useState(String(value)),[error,setError] = useState(false);
    useEffect(() => { setDraft(String(value)); setError(false); },[value]);
    return <label>{t(label)}<input aria-label={t(label)} aria-invalid={error} type="number" value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => { const number = Number(draft); if (!draft.trim() || !Number.isSafeInteger(number) || number < min || number > max) { setError(true); return; } setError(false); change(number); }} />{error && <small><UiText text="範囲内の整数を入力してください。" /></small>}</label>;
}

////////////////////
// 利用者は秒を入力し、保存時だけ既存タイムラインと同じ整数µsへ換算する。
function ExportTime({label,value,change}:{label:string;value:number;change:(value:number)=>void}) {
    const [draft,setDraft] = useState(String(value/1000000)),[error,setError] = useState(false);
    useEffect(() => {setDraft(String(value/1000000));setError(false);},[value]);
    return <label>{label}<input aria-label={label} aria-invalid={error} type="number" step="any" value={draft} onChange={event=>setDraft(event.target.value)} onBlur={()=>{try{change(parseTimelineTime(draft,"seconds",1));setError(false);}catch{setError(true);}}}/>{error&&<small><UiText text="0以上の秒を入力してください。" /></small>}</label>;
}

////////////////////
// 正式UIで保存設定と出力ジョブを分離する。ジョブは開始時スナップショットのみを参照し保存済み判定を触らない。
export function ExportScreen({ canExport }: {canExport: boolean}) {
    const uiTranslate = useI18n().t; // 静的なUI属性だけを表示言語に接続

    const editor = useEditor(), project = editor.flow.history.preview;
    const settings: ExportSettings = { ...DEFAULT_EXPORT_SETTINGS,...project.exportSettings,format: project.exportSettings?.format ?? (project.mode === "2d" ? "png" : "package") };
    const [filename,setFilename] = useState(project.name || "effect"),[error,setError] = useState(""),[status,setStatus] = useState<ExportProgress>({stage: "待機",completed: 0,total: 0});
    const [busy,setBusy] = useState(false),[result,setResult] = useState<ExportResult>(),[preview,setPreview] = useState("");
    const controller = useRef<AbortController | null>(null), alive = useRef(true);
    useEffect(() => { alive.current = true; return () => { alive.current = false; controller.current?.abort(); }; },[]);
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); },[preview]);
    let estimate = "", planError = "";
    try { if (project.mode === "2d") { const plan = planExport(project,settings,editor.time.current); estimate = editor.language === "en"
        ? `${plan.times.length} frames / image ${settings.width}×${settings.height} / final ${plan.sheetWidth}×${plan.sheetHeight} / estimated transient memory ${Math.ceil(plan.estimatedBytes/1048576)} MiB`
        : `${plan.times.length}フレーム／画像${settings.width}×${settings.height}／完成${plan.sheetWidth}×${plan.sheetHeight}／一時メモリ見積り${Math.ceil(plan.estimatedBytes/1048576)}MiB`; } }
    catch (reason) { planError = reason instanceof Error ? reason.message : "出力設定を確認してください。"; }
    const effect = project.mode === "3d" ? exportEffect3D(project,settings.loop) : undefined;
    ////////////////////
    // 各設定は既存コマンドで検証・履歴・自動保存へ接続する。表示だけの進捗とは分ける。
    function change(patch: Partial<ExportSettings>) {
        try { const next = validateExportSettings({...settings,...patch}); if (editor.execute({kind: "project.export",settings: next})) { setError(""); setResult(undefined); } }
        catch (reason) { setError(reason instanceof Error ? reason.message : "設定を変更できません。"); }
    }
    ////////////////////
    // 連打を同期refで拒否する。画像参照はBlobを複製せず固定し、完了した成果物だけをダウンロード可能にする。
    async function start(previewOnly = false) {
        if (controller.current || !canExport) return;
        const abort = new AbortController(); controller.current = abort; setBusy(true); setError(""); setResult(undefined);
        const snapshot = editor.flow.history.snapshot.project, images = new Map<string,Blob>();
        for (const asset of snapshot.assets) { const blob = editor.flow.getImage(asset.id); if (blob) images.set(asset.id.toLowerCase(),blob); }
        let background: BackgroundSettings = DEFAULT_BACKGROUND;
        try { background = resolveBackground(DEFAULT_BACKGROUND,validateBackground(JSON.parse(localStorage.getItem("vfxcraft.preview.background") ?? "{}"))); } catch { /* 不正な共通設定は安全な既定値 */ }
        try {
            const completed = await runExport({project: snapshot,images,settings: previewOnly ? {...settings,format: "png",range: "current"} : settings,currentUs: editor.time.current,background,signal: abort.signal,progress: (value) => { if (alive.current) setStatus(value); }});
            if (!alive.current) return;
            if (previewOnly) setPreview(URL.createObjectURL(completed.blob)); else setResult(completed);
        } catch (reason) { if (alive.current) { if (abort.signal.aborted) setStatus({stage: "取消",completed: 0,total: 0}); else { setError(reason instanceof Error ? reason.message : "出力に失敗しました。"); setStatus({stage: "失敗",completed: 0,total: 0}); } } }
        finally { controller.current = null; if (alive.current) setBusy(false); }
    }
    const safeName = filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_").trim().slice(0,100) || "effect";
    ////////////////////
    // 単体PNGの外側ファイル名をメタデータへ反映し、ZIP内の固定連番名とは区別する。
    function singleMetadata(): Blob {
        const metadata = structuredClone(result?.metadata) as {frames: {filename: string}[]};
        for (const frame of metadata.frames) frame.filename = `${safeName}.png`;
        return new Blob([JSON.stringify(metadata,null,2)],{type: "application/json"});
    }
    const number = (key: "width"|"height"|"fps"|"startUs"|"endUs"|"columns"|"rows"|"padding"|"margin",label: string,min = 0,max = Number.MAX_SAFE_INTEGER) => <ExportNumber key={key} label={label} value={settings[key]} min={min} max={max} change={(value) => {
        if ((key === "width" || key === "height") && settings.aspect !== "free") { const [w,h] = settings.aspect.split(":").map(Number) as [number,number]; change(key === "width" ? {width: value,height: Math.round(value*h/w)} : {height: value,width: Math.round(value*w/h)}); }
        else change({[key]: value});
    }} />;
    return <><h1><UiText text="エクスポート" /></h1><p><UiText text="編集用.vcr保存とは別の出力です。開始時点の確定済み文書を使い、出力後も未保存状態は維持します。" /></p>
        {!canExport && <p><UiText text="先にプロジェクトを作成または開いてください。" /></p>}
        <div className="auxiliary-columns export-columns"><section><h2><UiText text="形式・設定" /></h2><fieldset disabled={busy || !canExport}>
            <label><UiText text="ファイル名" /><input aria-label={uiTranslate("出力ファイル名")} value={filename} onChange={(event) => setFilename(event.target.value)} /></label>
            <label><UiText text="出力形式" /><select aria-label={uiTranslate("出力形式")} value={settings.format} onChange={(event) => change({format: event.target.value as ExportSettings["format"]})}>{project.mode === "2d" ? <><option value="png"><UiText text="PNG単体（現在時刻／カスタム開始時刻）" /></option><option value="sequence"><UiText text="PNG連番 ZIP" /></option><option value="sheet"><UiText text="スプライトシート ZIP" /></option></> : <><option value="json"><UiText text="3D JSON（画像は外部参照）" /></option><option value="package"><UiText text="3D JSON＋使用画像 ZIP" /></option></>}</select></label>
            {project.mode === "2d" && <>
                <label><UiText text="解像度テンプレート" /><select aria-label={uiTranslate("解像度テンプレート")} value="" onChange={(event) => { if (event.target.value) { const [width,height] = event.target.value.split("x").map(Number); change({width: width!,height: height!,aspect: "free"}); } }}><option value=""><UiText text="任意サイズ" /></option>{["128x128","256x256","512x512","1024x1024","2048x2048","4096x4096","640x360","1280x720","1920x1080","2560x1440","3840x2160","720x1280","1080x1920"].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
                <label><UiText text="アスペクト比" /><select aria-label={uiTranslate("出力アスペクト比")} value={settings.aspect} onChange={(event) => { const aspect = event.target.value as ExportSettings["aspect"]; if (aspect === "free") change({aspect}); else { const [w,h] = aspect.split(":").map(Number) as [number,number]; change({aspect,height: Math.round(settings.width*h/w)}); } }}>{["free","1:1","4:3","16:9","9:16"].map((aspect) => <option key={aspect} value={aspect}>{aspect === "free" ? uiTranslate("固定解除・カスタム") : aspect}</option>)}</select></label>
                {number("width","出力幅",1,8192)}{number("height","出力高さ",1,8192)}{number("fps","出力FPS",1,1000000)}
                <label><UiText text="時間範囲" /><select aria-label={uiTranslate("出力時間範囲")} value={settings.range} onChange={(event) => change({range: event.target.value as ExportSettings["range"]})}><option value="whole"><UiText text="プロジェクト全体" /></option><option value="custom"><UiText text="任意区間" /></option><option value="current"><UiText text="現在フレーム" /></option></select></label>
                {settings.range === "custom" && <><ExportTime label={uiTranslate("開始時刻（秒）")} value={settings.startUs} change={startUs=>change({startUs})}/><ExportTime label={uiTranslate("終了時刻（秒）")} value={settings.endUs} change={endUs=>change({endUs})}/></>}
            </>}
            <label><input type="checkbox" aria-label={uiTranslate("ループ出力")} checked={settings.loop} onChange={(event) => change({loop: event.target.checked})} /><UiText text="ループ出力（終了時刻を除外）" /></label>
            {project.mode === "2d" && <>
                <label><input type="checkbox" aria-label={uiTranslate("終了フレームを含む")} disabled={settings.loop} checked={settings.includeEnd} onChange={(event) => change({includeEnd: event.target.checked})} /><UiText text="非ループで終了フレームを含む" /></label>
                <label><UiText text="背景" /><select aria-label={uiTranslate("出力背景")} value={settings.background} onChange={(event) => change({background: event.target.value as ExportSettings["background"],trim: event.target.value === "transparent" && settings.trim})}><option value="transparent"><UiText text="透過" /></option><option value="solid"><UiText text="単色" /></option><option value="project"><UiText text="プロジェクト背景" /></option></select></label>
                {settings.background === "solid" && <label><UiText text="背景色" /><input aria-label={uiTranslate("出力背景色")} type="color" value={colorHex(settings.color)} onChange={(event) => change({color: fromHex(event.target.value)})} /></label>}
                <label><input type="checkbox" aria-label={uiTranslate("出力Bloom")} checked={settings.bloom} onChange={(event) => change({bloom: event.target.checked})} /><UiText text="Bloom（正確品質）" /></label>
                {settings.format === "sheet" && <><label><UiText text="シート配置" /><select aria-label={uiTranslate("シート配置")} value={settings.layout} onChange={(event) => change({layout: event.target.value as ExportSettings["layout"]})}><option value="auto"><UiText text="自動・行優先" /></option><option value="manual"><UiText text="行列を指定" /></option></select></label>{settings.layout === "manual" && <>{number("columns","列数",1,8192)}{number("rows","行数",1,8192)}</>}{number("padding","フレーム間余白",0,8192)}{number("margin","シート外周余白",0,8192)}</>}
                <label><input type="checkbox" aria-label={uiTranslate("自動トリミング")} disabled={settings.background !== "transparent"} checked={settings.trim} onChange={(event) => change({trim: event.target.checked,metadata: event.target.checked || settings.metadata})} /><UiText text="自動トリミング（Alpha &gt; 0・位置メタデータ必須）" /></label>
                <label><input type="checkbox" aria-label={uiTranslate("メタデータ出力")} disabled={settings.trim} checked={settings.metadata} onChange={(event) => change({metadata: event.target.checked})} /><UiText text="位置・時刻メタデータ" /></label>
            </>}
            <button onClick={() => change({...DEFAULT_EXPORT_SETTINGS,format: project.mode === "2d" ? "png" : "package"})}><UiText text="出力設定を初期化" /></button>
        </fieldset></section><section><h2><UiText text="出力確認" /></h2>{estimate && <p data-testid="export-estimate">{estimate}</p>}
            {effect && <><p><UiText text="公開3Dスキーマ版1／右手系・Y上・前方−Z・Quaternion xyzw・整数µs。専用Importerは別途必要です。" /></p><p><UiText text="画像は到達する使用素材のみ。JSON単体では以下を外部配置してください。" /></p><ul>{effect.assets.map((asset) => <li key={asset.id}>{asset.name} → {asset.path}</li>)}</ul><p><UiText text="座標・ランタイム規則：docs/export/EXPORT_3D_FORMAT.md" /></p></>}
            <p><UiText text="2Dは元キャンバス全体を中央に収め、比率差は表示範囲を広げます。引き伸ばしません。ピクセルは出力画素の整数倍率を維持します。" /></p><p><UiText text="透過PNGはStraight Alpha。Additive/MultiplyとBloomは背景に依存し、任意の背景・エンジンで元の合成を完全再現する保証はありません。" /></p>
            {project.mode === "2d" && <button disabled={busy || !!planError || !canExport} onClick={() => void start(true)}><UiText text="現在フレームを出力プレビュー" /></button>}{preview && <img className="asset-detail" src={preview} alt={uiTranslate("出力プレビュー")} />}
            {(error || planError) && <p role="alert">{editor.language === "en" ? safeNotice(new Error(error || planError), "en").message : error || planError}</p>}
            <button className="primary" disabled={busy || !!planError || !canExport} onClick={() => void start()}><UiText text="エクスポート開始" /></button><button disabled={!busy} onClick={() => controller.current?.abort()}><UiText text="出力をキャンセル" /></button>
            <p role="status">{uiTranslate(status.stage)} {status.total > 0 && `${status.completed}/${status.total} (${Math.floor(status.completed/status.total*100)}%)`}</p>
            {result && <><button onClick={() => downloadArtifact(result.blob,`${safeName}.${result.extension}`)}><UiText text="完成ファイルをダウンロード" /></button>{settings.format === "png" && settings.metadata && result.metadata !== undefined && <button onClick={() => downloadArtifact(singleMetadata(),`${safeName}.json`)}><UiText text="単体PNGのメタデータをダウンロード" /></button>}</>}
        </section></div></>;
}
