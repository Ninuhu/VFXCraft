import type { Mode, Project, Preset, Gradient } from "../document/model.ts";
import { createProject } from "../document/createProject.ts";
import { validateProject } from "../document/validateDocument.ts";
import { applyEditCommand, type EditCommand } from "../editing/command.ts";
import { DEFAULT_APPEARANCE } from "../materials/materialEvaluation.ts";
import { AI_RESPONSE_BYTES, aiRecipeSchema, assertAiSchema } from "./recipeSchema.ts";
import { tracksFor } from "../document/animation.ts";

const MAX_AI_PARTICLES=200000; // 描画器と同じ安全上限。合成先も保守的に検証する
////////////////////
// 適用後の文書を全レイヤーで合算する。発生率/寿命のキーの最大値から同時生存数の上界を求める。
function verifyCombinedBudget(project:Project):void {
    const emitters=new Map(project.emitters.map(item=>[item.id.toLowerCase(),item]));let count=0; // 粒子配列は生成しない
    for(const layer of project.layers){if(layer.content.kind!=="emitter")continue;const emitter=emitters.get(layer.content.emitterId.toLowerCase());if(!emitter)throw new Error("AI_REFERENCE");
        const duration=Math.max(0,Math.min(layer.emissionEndUs??project.durationUs,project.durationUs)-layer.startUs);if(duration===0)continue;
        if(emitter.emission.kind==="burst")count+=emitter.emission.count;
        else{const tracks=tracksFor(project,layer.id),rate=tracks?.get("rate")?.keys.reduce((maximum,key)=>Math.max(maximum,key.value as number),emitter.emission.ratePerSecond)??emitter.emission.ratePerSecond;
            const lifetime=tracks?.get("lifetimeUs")?.keys.reduce((maximum,key)=>Math.max(maximum,key.value as number),emitter.lifetimeUs)??emitter.lifetimeUs;
            count+=Math.ceil(rate*Math.min(duration,lifetime)/1e6)+1;}
        if(!Number.isFinite(count)||count>MAX_AI_PARTICLES)throw new Error("AI_PARTICLE_LIMIT");
    }
}

type RecipeLayer = { name: string; parentIndex: number | null; position: number[]; rotation: number | number[]; size: number[];
    startUs: number; endUs: number; emission: "continuous" | "burst"; amount: number; lifetimeUs: number; speed: number;
    direction: number | number[]; acceleration: number[]; space: "world" | "local"; seed: number; billboard: "camera" | "world-y";
    color: number[]; opacity: number; blend: "normal" | "additive" | "multiply"; bloomStrength: number;
    layerColor: number[]; layerOpacity: number; lifetime: Gradient; spatial: Gradient; shape: "point" | { kind: "point" | "circle" | "rectangle"; radius: number; width: number; height: number };
    keys: { property: string; offsetUs: number; interpolation: "linear" | "step"; value: number | number[] }[] };
export type AiProposal = { project: Project; summary: string; warnings: string[]; estimatedParticles: number };

////////////////////
// AIの構造化レシピを既存モデルに変換する。任意命令・参照ID・画像・コードは受け入れない。
export function parseAiProposal(text: string, mode: Mode): AiProposal {
    if (new TextEncoder().encode(text).byteLength > AI_RESPONSE_BYTES) throw new Error("AI_RESPONSE_LIMIT");
    const input: unknown = JSON.parse(text); // 型を付ける前にスキーマ全体を検証
    assertAiSchema(input, aiRecipeSchema(mode));
    const recipe = input as { summary: string; warnings: string[]; durationUs: number; layers: RecipeLayer[] }; // 検証済みの構造
    let project = createProject({ id: crypto.randomUUID(), name: "AI proposal", durationUs: recipe.durationUs,
        ...(mode === "2d" ? { mode, drawing: "normal", canvasWidth: 640, canvasHeight: 360 } as const : { mode }) }); // 候補は編集中文書から独立
    let estimatedParticles = 0; // 既存200000粒子の評価安全上限を生成提案でも超えない
    for (const [index, value] of recipe.layers.entries()) {
        if (value.parentIndex !== null && value.parentIndex >= index || value.startUs >= value.endUs || value.endUs > recipe.durationUs
            || value.emission === "burst" && !Number.isSafeInteger(value.amount) || value.keys.some((key) => key.offsetUs + value.startUs > recipe.durationUs)) throw new Error("AI_INVALID_LAYER");
        const maximumRate = Math.max(value.amount, ...value.keys.filter((key) => key.property === "rate" && typeof key.value === "number").map((key) => key.value as number)); // キーによる負荷増加も含める
        estimatedParticles += value.emission === "burst" ? value.amount : Math.ceil(maximumRate * (value.endUs - value.startUs) / 1e6) + 1;
        if (estimatedParticles > MAX_AI_PARTICLES) throw new Error("AI_PARTICLE_LIMIT");
        project = applyEditCommand(project, { kind: "hierarchy.add", parentId: value.parentIndex === null ? null : project.layers[value.parentIndex]!.id });
        const layer = project.layers[index]!, emitter = project.emitters.find((item) => layer.content.kind === "emitter" && item.id === layer.content.emitterId)!; // アプリが発行した参照
        const tracks = new Map<string, RecipeLayer["keys"]>(); // ES2022の範囲でキーを対象別にまとめる
        for (const key of value.keys) { const keys = tracks.get(key.property) ?? []; keys.push(key); tracks.set(key.property, keys); }
        const shape = typeof value.shape === "string" ? { kind: "point" } : value.shape.kind === "point" ? { kind: "point" }
            : value.shape.kind === "circle" ? { kind: "circle", radius: value.shape.radius } : { kind: "rectangle", width: value.shape.width, height: value.shape.height }; // 描画モデルに存在する形状だけ
        project = validateProject({ ...project, layers: project.layers.map((item) => item === layer ? { ...item, name: value.name, startUs: value.startUs, emissionEndUs: value.endUs,
            values: { position: value.position, rotation: value.rotation, size: value.size, color: value.layerColor, opacity: value.layerOpacity } } : item),
            emitters: project.emitters.map((item) => item === emitter ? { ...item, lifetimeUs: value.lifetimeUs,
                emission: value.emission === "continuous" ? { kind: "continuous", ratePerSecond: value.amount } : { kind: "burst", count: value.amount },
                ...(mode === "2d" ? { particle2d: { speed: value.speed, directionDegrees: value.direction, acceleration: value.acceleration, space: value.space, seed: value.seed, shape } }
                    : { particle3d: { speed: value.speed, direction: value.direction, acceleration: value.acceleration, space: value.space, seed: value.seed, shape: "point", billboard: value.billboard } }) } : item),
            materials: project.materials.map((item) => item.id === emitter.materialId ? { ...item, color: value.color, blend: value.blend === "normal" ? "alpha" : value.blend,
                appearance: { ...DEFAULT_APPEARANCE, opacity: value.opacity, bloomStrength: value.bloomStrength, lifetime: value.lifetime, spatial: value.spatial } } : item),
            tracks: [...project.tracks, ...[...tracks].map(([property, keys]) => ({ layerId: layer.id,
                property, interpolation: "linear", keys: keys.map(({ property: _property, ...key }) => key) }))] });
    }
    return { project, summary: recipe.summary, warnings: recipe.warnings, estimatedParticles };
}

////////////////////
// 適用は既存のプリセット経路でIDを再発行し、ロック・参照・キー・安全性を再検証する。
export function aiProposalCommand(current: Project, proposal: AiProposal, replaceLayerId?: string): EditCommand {
    let template = proposal.project; // 既存素材は外部へ送らず、置換時に元の参照を保持する
    if (replaceLayerId) {
        const layer = current.layers.find((item) => item.id === replaceLayerId), emitter = current.emitters.find((item) => layer?.content.kind === "emitter" && item.id === layer.content.emitterId);
        const material = current.materials.find((item) => item.id === emitter?.materialId), asset = current.assets.find((item) => item.id === material?.textureAssetId);
        if (asset && template.layers.length === 1) template = validateProject({ ...template, assets: [asset],
            materials: template.materials.map((item) => ({ ...item, textureAssetId: asset.id })) }); // 共有画像実体はそのまま
    }
    const preset: Preset = { id: crypto.randomUUID(), name: "AI proposal", schemaVersion: proposal.project.schemaVersion,
        template, requiredAssetIds: template.assets.map((asset) => asset.id) }; // 新しい外部画像参照は生成しない
    const command: EditCommand = { kind: "preset.apply", preset, ...(replaceLayerId ? { replaceLayerId, preserveReplacementTransform: false } : {}) }; // 一回のUndo単位
    verifyCombinedBudget(applyEditCommand(current, command)); // 元文書を変更せず、追加/置換後も安全上限を確認する
    return command;
}
