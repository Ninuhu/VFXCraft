import { useI18n } from "./i18n.tsx";
import { UiText } from "./i18n.tsx";
import { useState } from "react";
import { hierarchyRows, isLayerLocked } from "../../core/document/hierarchy.ts";
import { selectLayer } from "./selection.ts";
import { useEditor } from "./EditorContext.tsx";

////////////////////
// 階層の表示・選択は一時状態、変更はT09のロック検証を通るコマンドに委ねる。
export function HierarchyPanel() {
    const uiTranslate = useI18n().t; // 静的なUI属性だけを表示言語に接続

    const editor = useEditor(), project = editor.flow.history.preview; // 連続入力も表示に反映
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set()); // 折りたたみは文書に含めない
    const all = hierarchyRows(project), hidden = new Set<string>(); // 可視順と範囲選択の共通基準
    const rows = all.filter(({ layer }) => {
        if (layer.parentId && (collapsed.has(layer.parentId) || hidden.has(layer.parentId))) { hidden.add(layer.id); return false; }
        return true;
    });
    const active = project.layers.find((item) => item.id === editor.selection.active); // 複数選択でも編集は一層
    return <><div className="editor-actions">
        <button onClick={() => editor.execute({ kind: "hierarchy.add", parentId: null })}><UiText text="＋ レイヤーを追加" /></button>
        <button disabled={!active} onClick={() => active && editor.execute({ kind: "hierarchy.add", parentId: active.id })}><UiText text="子を追加" /></button>
        <button onClick={() => editor.execute({ kind: "hierarchy.add", parentId: null, isGroup: true })}><UiText text="グループ追加" /></button>
    </div><div role="tree" aria-label={uiTranslate("レイヤー階層")} aria-multiselectable="true">
        {rows.map(({ layer, depth }) => <div key={layer.id} className={"layer-row " + (editor.selection.ids.includes(layer.id) ? "selected" : "")}
            style={{ paddingLeft: Math.min(depth, 20) * 14 }} role="treeitem" aria-selected={editor.selection.ids.includes(layer.id)} aria-level={depth + 1}
            draggable={!isLayerLocked(project, layer.id)} onDragStart={(event) => event.dataTransfer.setData("vfxcraft-layer", layer.id)}
            onDragOver={(event) => { if (!isLayerLocked(project, layer.id)) { event.preventDefault(); event.currentTarget.classList.add("drop-target"); } }}
            onDragLeave={(event) => event.currentTarget.classList.remove("drop-target")}
            onDrop={(event) => { event.preventDefault(); event.currentTarget.classList.remove("drop-target");
                const id = event.dataTransfer.getData("vfxcraft-layer"); // コマンド側で循環・ロック・Shearも再検証
                if (id) editor.execute({ kind: "layer.reparent", layerId: id, parentId: layer.id, timeUs: editor.time.current }); }}>
            <button aria-label={layer.name + " " + uiTranslate("展開切替")} onClick={() => { const next = new Set(collapsed); if (!next.delete(layer.id)) next.add(layer.id); setCollapsed(next); }}>{collapsed.has(layer.id) ? "▸" : "▾"}</button>
            <button className="layer-name" title={isLayerLocked(project, layer.id) ? uiTranslate("自身または祖先のロックを継承中。選択は可能です。") : uiTranslate("Ctrlで追加選択、Shiftで範囲選択")}
                onClick={(event) => editor.setSelection(selectLayer(editor.selection, layer.id, rows.map((item) => item.layer.id), event.ctrlKey, event.shiftKey))}>{layer.content.kind === "group" ? "▱ " : "✦ "}{layer.name}</button>
            <button aria-label={layer.name + " " + uiTranslate("表示")} onClick={() => editor.execute({ kind: "layer.update", layerId: layer.id, patch: { isVisible: !layer.isVisible } })}>{layer.isVisible ? "◉" : "○"}</button>
            <button aria-label={layer.name + " " + uiTranslate("ロック")} title={isLayerLocked(project, layer.id) && !layer.isLocked ? uiTranslate("祖先のロックを継承中") : uiTranslate("自身のロック切替")}
                onClick={() => editor.execute({ kind: "layer.update", layerId: layer.id, patch: { isLocked: !layer.isLocked } })}>{layer.isLocked ? "🔒" : isLayerLocked(project, layer.id) ? "⛓" : "▫"}</button>
        </div>)}
    </div>{active && <><p>{editor.selection.ids.length}<UiText text="層選択／編集対象：" />{active.name}<UiText text="（一括編集なし）" /></p>
        <label><UiText text="親" /><select aria-label={uiTranslate("親レイヤー")} value={active.parentId ?? ""} onChange={(event) => editor.execute({ kind: "layer.reparent", layerId: active.id, parentId: event.target.value || null, timeUs: editor.time.current })}>
            <option value=""><UiText text="ルート" /></option>{all.filter(({ layer }) => layer.id !== active.id).map(({ layer }) => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
        </select></label><div className="editor-actions">
            {([-1, 1] as const).map((direction) => <button key={direction} onClick={() => editor.execute({ kind: "hierarchy.reorder", layerId: active.id, direction })}>{direction === -1 ? "↑" : "↓"}</button>)}
            <button title={editor.tip("duplicate", "選択した階層と設定・キーを独立複製")} onClick={() => editor.execute({ kind: "hierarchy.duplicate", layerId: active.id })}><UiText text="複製" /></button>
            <button title={editor.tip("delete", "階層削除は確認後に実行")} onClick={() => void editor.confirm("選択したレイヤーと子孫を削除しますか。", ["親と子孫を削除"]).then((choice) => {
                if (choice === 0) editor.execute({ kind: "layer.remove", layerId: active.id, descendants: true });
            })}><UiText text="削除" /></button>
        </div></>}
    </>;
}
