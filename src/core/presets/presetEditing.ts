import type { Preset, Project } from "../document/model.ts";
import { validatePreset, validateProject } from "../document/validateDocument.ts";
import { hierarchyRows, isLayerLocked } from "../document/hierarchy.ts";
import { removeHierarchy } from "../editing/hierarchyCommands.ts";

////////////////////
// 選択レイヤーのローカル値と絶対開始時刻を保持し、外部の親・未使用設定を切り離す。
export function capturePreset(project: Project, layerId: string, descendants: boolean, name: string): Preset {
    const rows = hierarchyRows(project, layerId); // 外部の親はテンプレートへ持ち込まない
    const selected = descendants ? rows.map((row) => row.layer) : rows.slice(0, 1).map((row) => row.layer);
    if (!selected.length) throw new RangeError("保存するレイヤーがありません。");
    if (selected.some((layer) => isLayerLocked(project,layer.id))) throw new RangeError("ロックされたレイヤーはプリセット保存元にできません。先にロックを解除してください。");
    const ids = new Set(selected.map((layer) => layer.id.toLowerCase())); // 独立した階層の参照集合
    const emitterIds = new Set(selected.flatMap((layer) => layer.content.kind === "emitter" ? [layer.content.emitterId.toLowerCase()] : []));
    const emitters = project.emitters.filter((item) => emitterIds.has(item.id.toLowerCase()));
    const materialIds = new Set(emitters.map((item) => item.materialId.toLowerCase()));
    const materials = project.materials.filter((item) => materialIds.has(item.id.toLowerCase()));
    const assetIds = new Set(materials.flatMap((item) => item.textureAssetId ? [item.textureAssetId.toLowerCase()] : []));
    const { presets: _presets, ...base } = project; // プリセットの再帰的な入れ子を作らない
    const template = validateProject({ ...structuredClone(base), id: crypto.randomUUID(), name,
        layers: selected.map((layer) => ({ ...layer, parentId: layer.parentId && ids.has(layer.parentId.toLowerCase()) ? layer.parentId : null })),
        emitters, materials, tracks: project.tracks.filter((track) => ids.has(track.layerId.toLowerCase())), assets: project.assets.filter((asset) => assetIds.has(asset.id.toLowerCase())) });
    return validatePreset({ schemaVersion: project.schemaVersion, id: crypto.randomUUID(), name, template,
        requiredAssetIds: template.assets.map((asset) => asset.id), description: "", category: "自作", tags: [], previewUs: Math.min(1e6, project.durationUs) });
}

export type ApplyPreset = { kind: "preset.apply"; preset: Preset; parentId?: string | null; replaceLayerId?: string; preserveReplacementTransform?: boolean };

////////////////////
// 設定とキーのIDを再発行して一つの編集候補へ結合する。子を持つ置換は安全のため拒否する。
export function applyPreset(project: Project, command: ApplyPreset): Project {
    if (command.preserveReplacementTransform !== undefined && typeof command.preserveReplacementTransform !== "boolean") throw new RangeError("置換時の変換保持設定が不正です。");
    const preset = validatePreset(command.preset), template = preset.template; // 外部コマンドも同じ検証を通す
    if (template.mode !== project.mode) throw new RangeError("異なる2D/3Dモードのプリセットは適用できません。");
    let base = project, parentId = command.parentId ?? null; // 追加位置は明示した親、既定はルート
    let replacement: Project["layers"][number] | undefined;
    if (command.replaceLayerId) {
        replacement = project.layers.find((layer) => layer.id.toLowerCase() === command.replaceLayerId!.toLowerCase());
        if (!replacement || isLayerLocked(project, replacement.id)) throw new RangeError("置換対象がないか、ロックされています。");
        if (hierarchyRows(project, replacement.id).length !== 1 || template.layers.filter((layer) => !layer.parentId).length !== 1)
            throw new RangeError("子孫を持つ対象、または複数ルートの置換は安全に行えません。新規追加を使用してください。");
        parentId = replacement.parentId;
        base = removeHierarchy(project, replacement.id, false) as Project;
    }
    if (parentId && (!base.layers.some((layer) => layer.id.toLowerCase() === parentId!.toLowerCase()) || isLayerLocked(base, parentId)))
        throw new RangeError("追加先の親が存在しないか、ロックされています。");
    if (template.layers.some((layer) => layer.startUs >= project.durationUs || layer.emissionEndUs !== undefined && layer.emissionEndUs > project.durationUs)
        || template.tracks.some((track) => track.keys.some((key) => key.offsetUs + template.layers.find((layer) => layer.id.toLowerCase() === track.layerId.toLowerCase())!.startUs > project.durationUs)))
        throw new RangeError("適用先の制作尺が不足しています。先に尺を延長してください。");
    const layerIds = new Map(template.layers.map((layer) => [layer.id.toLowerCase(), crypto.randomUUID()]));
    const emitterIds = new Map(template.emitters.map((item) => [item.id.toLowerCase(), crypto.randomUUID()]));
    const materialIds = new Map(template.materials.map((item) => [item.id.toLowerCase(), crypto.randomUUID()]));
    const order = base.layers.reduce((max, layer) => Math.max(max, layer.order), -1) + 1; // 描画順の末尾へ追加
    const layers = template.layers.map((layer, index) => ({ ...structuredClone(layer), id: layerIds.get(layer.id.toLowerCase())!,
        parentId: layer.parentId ? layerIds.get(layer.parentId.toLowerCase())! : parentId, order: replacement && !layer.parentId ? replacement.order : order + index,
        values: replacement && !layer.parentId && command.preserveReplacementTransform !== false ? { ...layer.values,position: replacement.values.position,rotation: replacement.values.rotation,size: replacement.values.size } : layer.values,
        content: layer.content.kind === "group" ? { kind: "group" as const } : { kind: "emitter" as const, emitterId: emitterIds.get(layer.content.emitterId.toLowerCase())! } }));
    const assets = [...base.assets]; // 同じIDの素材は同じ検証済みメタデータだけを許可
    for (const asset of template.assets) {
        const existing = assets.find((item) => item.id.toLowerCase() === asset.id.toLowerCase());
        if (existing && (existing.mediaType !== asset.mediaType || existing.width !== asset.width || existing.height !== asset.height)) throw new RangeError("素材IDが衝突しています。");
        if (!existing) assets.push(asset);
    }
    return validateProject({ ...base, assets, layers: [...base.layers, ...layers],
        emitters: [...base.emitters, ...template.emitters.map((item) => ({ ...structuredClone(item), id: emitterIds.get(item.id.toLowerCase())!, materialId: materialIds.get(item.materialId.toLowerCase())! }))],
        materials: [...base.materials, ...template.materials.map((item) => ({ ...structuredClone(item), id: materialIds.get(item.id.toLowerCase())! }))],
        tracks: [...base.tracks, ...template.tracks.map((item) => ({ ...structuredClone(item), layerId: layerIds.get(item.layerId.toLowerCase())! }))] });
}
