import { useI18n } from "./i18n.tsx";
import { UiText } from "./i18n.tsx";
import { useEffect, useRef, useState } from "react";
import { Quaternion, Vector3 } from "three";
import { MaterialPreview } from "../../rendering/MaterialPreview.ts";
import { attachCameraInput } from "../../rendering/cameraInput3D.ts";
import { drawHierarchyGrid } from "../../rendering/hierarchyGrid.ts";
import { hierarchyAt, IDENTITY_MATRIX, isLayerLocked } from "../../core/document/hierarchy.ts";
import { DEFAULT_BACKGROUND, resolveBackground } from "../../core/materials/materialEvaluation.ts";
import { validateBackground } from "../../core/document/validateDocument.ts";
import type { Project } from "../../core/document/model.ts";
import { displayedTransform, transformCommand } from "./transformEditing.ts";
import { useEditor } from "./EditorContext.tsx";
import { PreviewQualityMonitor } from "./previewQuality.ts";
import { recordPerformance } from "./diagnostics.ts";

export type PreviewActions = { reset(): void; frame(): void };

////////////////////
// 描画ループはReactから独立し、同じ文書プレビューを読む。GPU・画像・入力はこの部品が解放する。
export function PreviewPanel({ actions }: { actions: { current: PreviewActions | null } }) {
    const uiTranslate = useI18n().t; // 静的なUI属性だけを表示言語に接続

    const editor = useEditor(), latest = useRef(editor); // フレームごとにReactを更新せず最新設定だけ読む
    const [unavailable, setUnavailable] = useState(false), [attempt, setAttempt] = useState(0); // 文書を保持したまま描画だけ再試行できる
    latest.current = editor;
    const [loadWarning,setLoadWarning]=useState(false),[temporaryLight,setTemporaryLight]=useState(false); // 警告と一時品質は文書や共通設定へ保存しない
    const temporary=useRef(false),automatic=useRef(false); // RAFからReactの更新を待たず参照する
    const canvas = useRef<HTMLCanvasElement>(null), overlay = useRef<SVGSVGElement>(null), stats = useRef<HTMLOutputElement>(null); // 描画と補助表示
    const renderer = useRef<MaterialPreview | null>(null); // ギズモとカメラが共有する一台
    const points = useRef<{ origin: [number, number]; ends: [number, number][]; unit: number } | null>(null); // 現在の射影軸
    const drag = useRef<{ token: symbol; x: number; y: number; axis: number; values: ReturnType<typeof displayedTransform>;
        project: Project; length: number; dx: number; dy: number; time: number } | null>(null); // 一ドラッグの固定基準

    useEffect(() => {
        let active: MaterialPreview; // マウントごとに所有する資源
        setUnavailable(false);
        try { active = new MaterialPreview(canvas.current!); } catch (error) { setUnavailable(true); latest.current.report(error); return; }
        renderer.current = active;
        const quality=new PreviewQualityMonitor();let lastDrawAt=0,lastTime=-1; // 実際に描画した再生フレームの間隔
        const detach = attachCameraInput(canvas.current!, active.view, (error) => latest.current.report(error)); // ハンドル上はイベントを停止する
        const images = new Map<string, ImageBitmap>(), blobs = new Map<string, Blob>(); // デコードは文書変更時だけ
        let disposed = false, frame = 0, previous: Project | undefined, lastReport = 0, lastDrawProject: Project | undefined, lastDrawKey = "", imageRevision = 0; // 解除と統計更新の管理
        let fpsStart = performance.now(), drawnFrames = 0, measuredFps: number | null = null; // 実際に描画指示した頻度。制作FPSと区別する
        let contextLost = false, lastStatsLanguage = ""; // GPU復元中は粒子や文書を破棄しない
        const detachContext = active.observeContext((lost) => {
            contextLost = lost; lastDrawKey = "";
            latest.current.report(latest.current.language === "en" ? (lost ? "WebGL context lost. Your project is retained; waiting for browser restoration." : "WebGL context restored. Your project is retained.")
                : (lost ? "WebGL描画を中断しました。文書は保持し、ブラウザによる復元を待ちます。" : "WebGL描画が復元されました。文書は保持しています。"));
        });
        actions.current = { reset: () => active.view.reset(), frame: () => active.frame() };
        ////////////////////
        // カメラの射影で編集軸を同じCanvas座標へ配置する。
        function render(now: number) {
            const current = latest.current, project = current.flow.history.preview, time = current.time.current; // 一文書を読む
            if (contextLost) { frame = requestAnimationFrame(render); return; }
            if (!current.statistics) { drawnFrames = 0; fpsStart = now; measuredFps = null; lastStatsLanguage = ""; }
            if (current.statistics && now - fpsStart >= 1000) {
                measuredFps = Math.round(drawnFrames * 1000 / (now - fpsStart)); drawnFrames = 0; fpsStart = now;
                if (stats.current) { stats.current.dataset.fps = String(measuredFps); stats.current.textContent = (stats.current.textContent ?? "").replace(/\/ (?:…|[\d.]+) FPS \//u, `/ ${measuredFps} FPS /`); }
            }
            try {
                if (previous !== project) {
                    const ids = new Set(project.assets.map((item) => item.id.toLowerCase())); // 削除画像をGPUからも解放
                    for (const [id] of blobs) if (!ids.has(id)) { images.get(id)?.close(); images.delete(id); blobs.delete(id); }
                    for (const id of ids) {
                        const blob = current.flow.getImage(id); // 保存フローの所有するBlob
                        if (!blob || blobs.get(id) === blob) continue;
                        blobs.set(id, blob);
                        void createImageBitmap(blob, { premultiplyAlpha: "none" }).then((image) => {
                            if (disposed || blobs.get(id) !== blob) image.close(); else { images.get(id)?.close(); images.set(id, image); imageRevision++; }
                        }).catch((error: unknown) => { if (!disposed) current.report(error); });
                    }
                    previous = project;
                }
                let common = DEFAULT_BACKGROUND; // 設定欠損時も描画を続行
                try { common = resolveBackground(DEFAULT_BACKGROUND, validateBackground(JSON.parse(localStorage.getItem("vfxcraft.preview.background") ?? "{}"))); } catch { /* 既定値へ復旧 */ }
                if(!current.adaptiveQuality&&automatic.current){automatic.current=false;temporary.current=false;setTemporaryLight(false);}
                const light=current.light||temporary.current; // 正確出力の設定やシミュレーションには触れない
                const drawKey = JSON.stringify([time, light, current.selection.active, current.space, current.interval, common, imageRevision, current.language, current.statistics,
                    current.tool, active.view.camera.position.toArray(), active.view.camera.quaternion.toArray()]); // 静止時にGPUへ同じデータを再転送しない
                if (lastDrawProject === project && lastDrawKey === drawKey) { frame = requestAnimationFrame(render); return; }
                const result = active.draw(project, time, { light, images, background: common, hideBackgroundGrid: true, collectStats: current.statistics }); // T09の編集グリッドだけを重ねる
                if(time!==lastTime&&lastDrawAt&&!document.hidden){const decision=quality.sample(now,now-lastDrawAt); // 粒子0でも再生中は回復を判定する
                    if(decision==="high"){if(current.adaptiveQuality&&!current.light&&!temporary.current){automatic.current=temporary.current=true;setTemporaryLight(true);}else if(!light)setLoadWarning(true);}
                    if(decision==="recover"&&automatic.current){automatic.current=temporary.current=false;setTemporaryLight(false);}
                }else quality.reset();lastDrawAt=now;lastTime=time;
                if(current.statistics)recordPerformance({count:result.count,calls:result.calls,cpuMs:result.simulationMs+result.sortMs+result.prepareMs+result.bodyMs+result.bloomMs,textures:result.textures,bufferBytes:result.bufferBytes,width:canvas.current!.width,height:canvas.current!.height});
                if (current.statistics) drawnFrames++;
                lastDrawProject = project; lastDrawKey = drawKey;
                if (stats.current && current.statistics) {
                    stats.current.dataset.cpuMs = String(result.simulationMs + result.sortMs + result.prepareMs + result.bodyMs + result.bloomMs);
                    stats.current.dataset.particles = String(result.count);
                }
                const background = resolveBackground(common, project.preview?.background ?? {}); // 補助グリッドと同じ表示規則
                if (background.grid) drawHierarchyGrid(canvas.current!, project, time, current.selection.active ?? undefined, current.space, current.interval, active.view, background.gridOpacity);
                const layer = project.layers.find((item) => item.id === current.selection.active); // 選択対象のワールド位置
                const width = canvas.current!.width, height = canvas.current!.height; // 内部描画解像度
                overlay.current!.setAttribute("viewBox", `0 0 ${width} ${height}`);
                const group = overlay.current!.querySelector<SVGGElement>("g")!; // 編集ハンドル全体
                group.style.display = layer && current.tool !== "select" && !isLayerLocked(project, layer.id) ? "" : "none";
                if (layer) {
                    const matrix = hierarchyAt(project, layer.id, time).matrix; // アニメーション評価を含む
                    const origin = [matrix[3]!, matrix[7]!, matrix[11]!] as const; // 行列の平行移動
                    const parent = current.space === "parent" && layer.parentId ? hierarchyAt(project, layer.parentId, time).matrix : IDENTITY_MATRIX;
                    const unit = project.mode === "2d" ? 70 : Math.max(0.05, active.view.camera.position.distanceTo(new Vector3(...origin)) * 0.12); // 操作しやすい画面長
                    const projectPoint = (point: readonly number[]): [number, number] => { // 射影は描画器と同じカメラ
                        if (project.mode === "2d") return [point[0]!, point[1]!];
                        const ndc = new Vector3(point[0], point[1], point[2]).project(active.view.camera);
                        return [(ndc.x + 1) * width / 2, (1 - ndc.y) * height / 2];
                    };
                    const start = projectPoint(origin), ends = [0, 1, 2].map((axis) => {
                        const direction = new Vector3(parent[axis], parent[axis + 4], parent[axis + 8]).normalize().multiplyScalar(unit); // 親軸の尺度は操作量へ混ぜない
                        return projectPoint([origin[0] + direction.x, origin[1] + direction.y, origin[2] + direction.z]);
                    });
                    points.current = { origin: start, ends, unit };
                    group.querySelectorAll<SVGGElement>("g").forEach((handle, axis) => {
                        const end = ends[axis]!, line = handle.querySelector("line")!, circle = handle.querySelector("circle")!; // 軸ごとの表示
                        handle.style.display = project.mode === "2d" && axis === 2 && current.tool !== "rotate" ? "none" : "";
                        const finish = project.mode === "2d" && current.tool === "rotate" ? [start[0] + 55, start[1] - 55] : end;
                        line.setAttribute("x1", String(start[0])); line.setAttribute("y1", String(start[1]));
                        line.setAttribute("x2", String(finish[0])); line.setAttribute("y2", String(finish[1]));
                        circle.setAttribute("cx", String(finish[0])); circle.setAttribute("cy", String(finish[1]));
                    });
                }
                if (stats.current && current.statistics && (now - lastReport > 250 || lastStatsLanguage !== current.language)) {
                    const en = current.language === "en", cpu = result.simulationMs + result.sortMs + result.prepareMs + result.bodyMs + result.bloomMs; // CPUの経過時間。GPU時間を推定しない
                    stats.current.textContent = `${project.mode.toUpperCase()} / ${en ? "Particles" : "粒子"} ${result.count} / CPU ${cpu.toFixed(2)} ms / ${en ? "Simulation" : "粒子評価"} ${result.simulationMs.toFixed(2)} / ${en ? "Sort" : "ソート"} ${result.sortMs.toFixed(2)} / ${en ? "Prepare" : "準備"} ${result.prepareMs.toFixed(2)} / ${en ? "Submit" : "描画指示"} ${(result.bodyMs + result.bloomMs).toFixed(2)} ms / ${en ? "Calls" : "描画呼出"} ${result.calls} / ${canvas.current!.width}×${canvas.current!.height} / ${en ? "Layers" : "レイヤー"} ${project.layers.length} / ${light ? (en ? "Light" : "軽量") : (en ? "Accurate" : "正確")} / GL ${active.glError} / ${measuredFps === null ? "…" : measuredFps} FPS / GPU ${en ? "unmeasured" : "未計測"}`;
                    lastReport = now; lastStatsLanguage = current.language;
                }
            } catch (error) { latest.current.report(error); }
            frame = requestAnimationFrame(render);
        }
        frame = requestAnimationFrame(render);
        return () => {
            disposed = true; cancelAnimationFrame(frame); detach(); detachContext(); actions.current = null; renderer.current = null;
            if (drag.current) { latest.current.flow.history.cancelContinuousEdit(drag.current.token); drag.current = null; }
            active.dispose(); for (const image of images.values()) image.close();
        };
    }, [editor.flow, actions, attempt]);

    ////////////////////
    // ギズモは開始時の値から絶対差分を計算し、取消時に全体を戻す。
    function finish(cancel: boolean) {
        if (!drag.current) return;
        const token = drag.current.token; // 現在のギズモ操作
        if (cancel) editor.flow.history.cancelContinuousEdit(token);
        else if (!editor.flow.history.commitContinuousEdit(token)) {
            try { editor.flow.history.cancelContinuousEdit(token); } catch { /* 無変更時は既に確定済み */ }
        }
        drag.current = null; editor.refresh();
    }
    return <>{temporaryLight&&<p role="status">{editor.language==="en"?"Temporary light preview (project and exports unchanged)":"一時的に軽量表示中（文書・出力は変更しません）"}
        <button onClick={()=>{automatic.current=temporary.current=false;setTemporaryLight(false);}}>{editor.language==="en"?"Return to configured quality":"設定した品質へ戻す"}</button></p>}
        {loadWarning&&<div role="alert"><p>{editor.language==="en"?"Preview load has remained high. Light preview may improve responsiveness.":"プレビューの高負荷が続いています。軽量プレビューで操作性が改善する可能性があります。"}</p>
            <button onClick={()=>{automatic.current=false;temporary.current=true;setTemporaryLight(true);setLoadWarning(false);}}>{editor.language==="en"?"Use light preview":"軽量表示に切替"}</button>
            <button onClick={()=>setLoadWarning(false)}>{editor.language==="en"?"Keep current quality":"現在の品質を維持"}</button><button onClick={()=>setLoadWarning(false)}>{editor.language==="en"?"Dismiss":"通知を閉じる"}</button></div>}
        <div className="preview-surface">
        <canvas ref={canvas} aria-label={uiTranslate("エフェクトプレビュー")} />
        <svg ref={overlay} className="gizmo-overlay" style={{ visibility: unavailable ? "hidden" : "visible" }} aria-label={uiTranslate("Transformギズモ")}><g>
            {["X", "Y", "Z"].map((name, axis) => <g key={name} role="button" aria-label={(editor.language==="en"?"Gizmo ":"ギズモ ") + name} tabIndex={0}
                stroke={["#ff747e", "#74ef9e", "#82aaff"][axis]} fill={["#ff747e", "#74ef9e", "#82aaff"][axis]}
                onPointerDown={(event) => {
                    event.preventDefault(); event.stopPropagation();
                    event.currentTarget.focus(); // Escapeをドラッグ中のハンドルへ届ける
                    const layer = editor.flow.history.preview.layers.find((item) => item.id === editor.selection.active), p = points.current; // ドラッグ基準
                    if (!layer || !p) return;
                    try {
                        const rect = overlay.current!.getBoundingClientRect(), end = p.ends[axis]!; // CSS表示倍率も考慮
                        const scale = Math.min(rect.width / canvas.current!.width, rect.height / canvas.current!.height); // meet射影の余白で操作量が変化しない
                        const dx = (end[0] - p.origin[0]) * scale, dy = (end[1] - p.origin[1]) * scale;
                        drag.current = { token: editor.flow.history.beginContinuousEdit(), x: event.clientX, y: event.clientY, axis,
                            values: displayedTransform(editor.flow.history.preview, layer, editor.time.current, editor.space),
                            project: editor.flow.history.preview, length: p.unit, dx, dy, time: editor.time.current };
                        event.currentTarget.setPointerCapture(event.pointerId);
                    } catch (error) { editor.report(error); }
                }} onPointerMove={(event) => {
                    const active = drag.current; // 基準文書は更新のたびに変えない
                    if (!active) return;
                    const layer = active.project.layers.find((item) => item.id === editor.selection.active)!;
                    const delta = ((event.clientX - active.x) * active.dx + (event.clientY - active.y) * active.dy) / Math.max(1, active.dx ** 2 + active.dy ** 2); // 軸への射影
                    const property = editor.tool === "rotate" ? "rotation" : editor.tool === "scale" ? "size" : "position";
                    let value = active.values[property]; // 選択ツールごとの候補
                    if (property === "rotation") {
                        const angle = (event.clientX - active.x - event.clientY + active.y) * Math.PI / 180; // 画面1pxを1度として連続入力
                        value = typeof active.values.rotation === "number" ? active.values.rotation + angle * 180 / Math.PI
                            : new Quaternion().setFromAxisAngle(new Vector3(...([0, 1, 2].map((index) => index === axis ? 1 : 0) as [number, number, number])), angle)
                                .multiply(new Quaternion(...active.values.rotation)).normalize().toArray();
                    } else {
                        const original = active.values[property]; // 2Dと3Dの型を保つ
                        value = original.map((part, index) => index === axis ? property === "position" ? part + delta * active.length : part * Math.max(0.001, 1 + delta) : part) as never;
                    }
                    try { editor.flow.history.updateContinuousEdit(active.token, transformCommand(active.project, layer, active.time, editor.space, property, value, editor.autoKey,
                        editor.snap ? editor.interval : undefined)); editor.refresh(); } catch (error) { editor.report(error); }
                }} onPointerUp={() => finish(false)} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)} onKeyDown={(event) => { if (event.key === "Escape") finish(true); }}>
                <line strokeWidth={3} /><circle r={9} strokeWidth={4} />
            </g>)}
        </g></svg><output className="preview-statistics" ref={stats} aria-label={uiTranslate("描画状態")} hidden={!editor.statistics || unavailable} />
    </div>{unavailable && <p role="alert">{editor.language === "en" ? "The preview is unavailable. Your project is retained." : "プレビューを開始できません。編集中の文書は保持しています。"}
        <button onClick={() => setAttempt((value) => value + 1)}>{editor.language === "en" ? "Retry preview" : "プレビューを再試行"}</button></p>}
        <p className="hint"><UiText text="視点：左ドラッグでOrbit、右ドラッグでPan、ホイールでZoom。色付きハンドルをドラッグして編集。" /></p></>;
}
