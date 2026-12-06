import { useEffect, useMemo, useRef, useState } from "react";
import type { AiProposal } from "../../core/ai/recipeProposal.ts";
import { aiProposalCommand, parseAiProposal } from "../../core/ai/recipeProposal.ts";
import { applyEditCommand, type EditCommand } from "../../core/editing/command.ts";
import { useEditor } from "./EditorContext.tsx";
import { useI18n } from "./i18n.tsx";
import { PresetPreview } from "../presets/PresetPreview.tsx";
import { AI_RESPONSE_BYTES } from "../../core/ai/recipeSchema.ts";
import { DEFAULT_APPEARANCE } from "../../core/materials/materialEvaluation.ts";
import { hierarchyRows, isLayerLocked } from "../../core/document/hierarchy.ts";
import type { Project } from "../../core/document/model.ts";
import { aiErrorMessage } from "./aiErrors.ts";

////////////////////
// 鍵は親が所有するセッションメモリだけに置き、提案は承認前に文書へ反映しない。
export function AiAssistantPanel({ sessionKey, canGenerate }: { sessionKey: { current: string }; canGenerate: boolean }) {
    const editor = useEditor(), { language } = useI18n(), en = language === "en"; // 同じ文書と表示言語
    const [key, setKey] = useState(sessionKey.current), [prompt, setPrompt] = useState(""), [consent, setConsent] = useState(false); // 鍵・プロンプトは永続化しない
    const [replace, setReplace] = useState(false), [running, setRunning] = useState(false), [status, setStatus] = useState(""); // 通信と明示承認を分離
    const [proposal, setProposal] = useState<{ value: AiProposal; preview: Project; images: Map<string, Blob>; revision: symbol; command: EditCommand; before: number; after: number; keysBefore: number; keysAfter: number; diff: string } | null>(null);
    const controller = useRef<AbortController | null>(null), mounted = useRef(true); // 画面終了で通信を取消す
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);
    const bundle = useMemo(() => proposal ? { preset: { id: proposal.preview.id, name: "AI preview", schemaVersion: proposal.preview.schemaVersion,
        template: proposal.preview, requiredAssetIds: proposal.preview.assets.map((asset) => asset.id), previewUs: Math.min(1e6, proposal.preview.durationUs) }, images: proposal.images } : undefined, [proposal]); // 実際の適用後文書と素材を独立してプレビュー
    ////////////////////
    // 利用者が確認した最小対象だけを送る。選択外・画像バイナリ・名前・保存パスは含めない。
    async function generate() {
        if (!canGenerate || running || !consent || !key || !prompt.trim()) return;
        const before = editor.flow.history.snapshot, project = before.project, selectedLayer = project.layers.find((layer) => layer.id === editor.selection.active); // 通信開始時の状態を固定
        if (editor.flow.history.isContinuousEditing) { setStatus(en ? "Finish the current edit first." : "編集中の操作を確定してください。"); return; }
        let selected: unknown = null; // 新規生成では既存文書の設定を送らない
        if (replace) {
            if (!selectedLayer || isLayerLocked(project, selectedLayer.id) || hierarchyRows(project, selectedLayer.id).length !== 1) {
                setStatus(en ? "Select an unlocked particle layer without children. No request was sent." : "子を持たない編集可能なパーティクルレイヤーを選択してください。通信は行っていません。"); return;
            }
            const emitter = project.emitters.find((item) => selectedLayer?.content.kind === "emitter" && item.id === selectedLayer.content.emitterId);
            const material = project.materials.find((item) => item.id === emitter?.materialId);
            if (!selectedLayer || !emitter || !material) { setStatus(en ? "Select a particle layer." : "パーティクルレイヤーを選択してください。"); return; }
            const particle = project.mode === "2d" ? emitter.particle2d : emitter.particle3d, appearance = material.appearance ?? DEFAULT_APPEARANCE;
            selected = { name: "Selected layer", parentIndex: null, position: selectedLayer.values.position, rotation: selectedLayer.values.rotation, size: selectedLayer.values.size,
                layerColor: selectedLayer.values.color, layerOpacity: selectedLayer.values.opacity,
                startUs: selectedLayer.startUs, endUs: selectedLayer.emissionEndUs ?? project.durationUs, emission: emitter.emission.kind,
                amount: emitter.emission.kind === "continuous" ? emitter.emission.ratePerSecond : emitter.emission.count, lifetimeUs: emitter.lifetimeUs,
                speed: particle?.speed ?? 0, direction: emitter.particle2d?.directionDegrees ?? emitter.particle3d?.direction ?? [0, 1, 0],
                acceleration: particle?.acceleration ?? (project.mode === "2d" ? [0, 0] : [0, 0, 0]), space: particle?.space ?? "local", seed: particle?.seed ?? 1,
                billboard: emitter.particle3d?.billboard ?? "camera", color: material.color, opacity: appearance.opacity, blend: material.blend === "alpha" ? "normal" : material.blend,
                bloomStrength: appearance.bloomStrength, keys: project.tracks.filter((track) => track.layerId === selectedLayer.id).flatMap((track) => track.keys.map((item) => ({ property: track.property,
                    offsetUs: item.offsetUs, interpolation: item.interpolation ?? track.interpolation, value: item.value }))), lifetime: appearance.lifetime, spatial: appearance.spatial,
                shape: project.mode === "3d" ? "point" : { kind: emitter.particle2d?.shape.kind ?? "point", radius: emitter.particle2d?.shape.kind === "circle" ? emitter.particle2d.shape.radius : 0,
                    width: emitter.particle2d?.shape.kind === "rectangle" ? emitter.particle2d.shape.width : 0, height: emitter.particle2d?.shape.kind === "rectangle" ? emitter.particle2d.shape.height : 0 } };
        }
        setRunning(true); setProposal(null); setStatus(""); controller.current = new AbortController();
        try {
            const response = await fetch("/api/ai", { method: "POST", signal: controller.current.signal, headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
                body: JSON.stringify({ mode: project.mode, prompt, selected }) }); // 共通キーをフロントへ埋め込まない
            if (!response.body) throw new Error("AI_RESPONSE");
            const reader = response.body.getReader(), decoder = new TextDecoder(); // 制限超過を全量読込前に拒否
            let text = "", size = 0;
            try { while (true) {
                const part = await reader.read(); if (part.done) break;
                size += part.value.byteLength; if (size > AI_RESPONSE_BYTES) { await reader.cancel(); throw new Error("AI_RESPONSE_LIMIT"); }
                text += decoder.decode(part.value, { stream: true });
            } text += decoder.decode(); } finally { reader.releaseLock(); }
            const data: unknown = JSON.parse(text); // 中継の応答も信頼せず検証する
            if (!response.ok || !data || typeof data !== "object" || !("proposal" in data)) {
                const code = data && typeof data === "object" && "code" in data && typeof data.code === "string" ? data.code : "AI_REQUEST_FAILED";
                throw new Error(code); // 表示時にはさらに許可済みコードへ制限する
            }
            const value = parseAiProposal(JSON.stringify(data.proposal), project.mode);
            const command = aiProposalCommand(project, value, replace ? selectedLayer?.id : undefined), after = applyEditCommand(project, command); // 実際に適用される範囲を差分にする
            const images = new Map<string, Blob>(); // 既存画像の実体はプレビュー内で共有し、APIへは送らない
            for (const asset of after.assets) { const image = editor.flow.getImage(asset.id); if (image) images.set(asset.id, image); }
            const beforeIds = new Set(project.layers.map((layer) => layer.id)), added = after.layers.filter((layer) => !beforeIds.has(layer.id));
            const oldEmitter = project.emitters.find((item) => selectedLayer?.content.kind === "emitter" && item.id === selectedLayer.content.emitterId); // 差分には変更前の材質・キーも含める
            const diff = JSON.stringify({ before: replace ? { layer: selectedLayer, emitter: oldEmitter, material: project.materials.find((item) => item.id === oldEmitter?.materialId),
                tracks: project.tracks.filter((track) => track.layerId === selectedLayer?.id), durationUs: project.durationUs } : { addedLayers: 0, durationUs: project.durationUs },
                after: { layers: added, emitters: after.emitters.filter((item) => added.some((layer) => layer.content.kind === "emitter" && layer.content.emitterId === item.id)),
                    materials: after.materials.filter((item) => !project.materials.some((old) => old.id === item.id)), tracks: after.tracks.filter((track) => added.some((layer) => layer.id === track.layerId)), durationUs: after.durationUs } }, null, 2); // 利用者へのローカル差分。ログ・診断・外部送信には使わない
            if (mounted.current) setProposal({ value, preview: after, images, diff, revision: before.revision, command, before: project.layers.length, after: after.layers.length,
                keysBefore: project.tracks.reduce((sum, track) => sum + track.keys.length, 0), keysAfter: after.tracks.reduce((sum, track) => sum + track.keys.length, 0) });
        } catch (error) {
            if (mounted.current) setStatus(aiErrorMessage(error, language));
        } finally { if (mounted.current) setRunning(false); controller.current = null; }
    }
    return <><h1>{en ? "AI effect proposals" : "AIエフェクト提案"}</h1>
        <p>{en ? "Optional OpenAI service (gpt-6.2-sol). Requires your own API account and incurs provider usage fees. AI is not needed for normal editing." : "任意のOpenAIサービス（gpt-6.2-sol）です。利用者自身のAPIアカウントが必要で、提供元の従量料金が発生します。通常編集にはAIは不要です。"}</p>
        <p aria-live="polite">{en ? "Connection: " : "接続状態："}{running ? (en ? "request in progress" : "通信中") : key ? (en ? "key entered; no automatic connection check" : "キー入力済み・自動接続確認は行いません") : (en ? "no key" : "キー未入力")}</p>
        {!canGenerate && <p>{en ? "Create or open a project before requesting a proposal. Key configuration alone does not send a request." : "提案を要求する前にプロジェクトを作成または開いてください。キーの設定だけでは通信しません。"}</p>}
        <p>{en ? "Your key remains in this page's memory until cleared or reloaded. It is sent through the configured VFXCraft backend to OpenAI. Use only a backend you trust. Prompt and selected settings are sent; images, paths, recovery data and other layers are not." : "キーはこのページのメモリだけに保持し、削除・再読込で消去します。設定されたVFXCraft中継を経由してOpenAIへ送信します。信頼できる中継だけを利用してください。プロンプトと選択設定を送り、画像・パス・復元履歴・選択外レイヤーは送りません。"}</p>
        <a href="https://openai.com/api/pricing/" target="_blank" rel="noreferrer">{en ? "Provider pricing" : "提供元の料金"}</a>
        <label>{en ? "Session API key" : "セッションAPIキー"}<input type="password" autoComplete="off" value={key} onChange={(event) => { setKey(event.target.value); sessionKey.current = event.target.value; }} /></label>
        <button onClick={() => { controller.current?.abort(); setKey(""); sessionKey.current = ""; }}>{en ? "Clear API key" : "APIキーを消去"}</button>
        <label>{en ? "Request" : "作りたい表現"}<textarea value={prompt} maxLength={12000} rows={4} onChange={(event) => setPrompt(event.target.value)} /></label>
        <label><input type="checkbox" checked={replace} disabled={running} onChange={(event) => setReplace(event.target.checked)} />{en ? "Propose a replacement for the active particle layer" : "アクティブなパーティクルレイヤーの変更を提案"}</label>
        <p>{en ? "Replacement requires an unlocked particle layer without children. Transforms use parent-local coordinates; review changes in the preview and details. Existing texture references are retained; no new external images are generated. Extend the project duration first if needed." : "置換は子を持たない編集可能なパーティクルレイヤーが対象です。変換は親ローカル座標で、変更をプレビューと詳細で確認してください。既存テクスチャ参照は保持し、新しい外部画像は生成しません。長い提案を適用する場合は先に制作尺を延長してください。"}</p>
        <label><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />{en ? "I consent to sending the shown data and any provider charges for each request." : "上記データの外部送信と、リクエストごとの提供元料金に同意します。"}</label>
        <button disabled={!canGenerate || running || !consent || !key || !prompt.trim()} onClick={() => void generate()}>{en ? "Generate proposal" : "提案を生成"}</button>
        <button disabled={!running} onClick={() => controller.current?.abort()}>{en ? "Cancel request" : "通信を取消"}</button>
        {status && <p role="status">{status}</p>}
        {proposal && <section><h2>{en ? "Review before applying" : "適用前の確認"}</h2><p>{proposal.value.summary}</p>
            <p>{en ? "Layers" : "レイヤー数"}: {proposal.before} → {proposal.after} / {en ? "Keys" : "キー数"}: {proposal.keysBefore} → {proposal.keysAfter}<br />
                {en ? "Proposed duration / emitted candidate upper bound" : "提案の制作尺 / 発生候補上限見積り"}: {proposal.value.project.durationUs / 1e6}s / {proposal.value.estimatedParticles}</p>
            {proposal.value.warnings.map((warning, index) => <p key={index}>{warning}</p>)}<PresetPreview bundle={bundle} />
            <details><summary>{en ? "Detailed changes (local only)" : "詳細な変更内容（ローカル表示のみ）"}</summary><pre style={{ maxHeight: 320, overflow: "auto" }}>{proposal.diff}</pre></details>
            <button onClick={() => {
                if (editor.flow.history.snapshot.revision !== proposal.revision || editor.flow.history.isContinuousEditing) { setStatus(en ? "The project changed. Generate and review a new proposal." : "文書が変更されました。提案を生成し直して確認してください。"); return; }
                if (editor.execute(proposal.command)) { setProposal(null); setStatus(en ? "Applied. One Undo restores the previous project." : "適用しました。Undo1回で元に戻せます。"); }
            }}>{en ? "Approve and apply" : "承認して適用"}</button><button onClick={() => setProposal(null)}>{en ? "Discard proposal" : "提案を破棄"}</button>
        </section>}
    </>;
}
