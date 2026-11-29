import { createProject } from "../document/createProject.ts";
import type { Gradient, Mode, Preset } from "../document/model.ts";
import { validatePreset, validateProject } from "../document/validateDocument.ts";
import { shareValidatedProject } from "../editing/snapshot.ts";
import { DEFAULT_APPEARANCE, DEFAULT_PREVIEW } from "../materials/materialEvaluation.ts";

export const PRESET_CATEGORIES = ["炎・熱", "水・液体", "氷・雪", "雷・電気", "魔法・エネルギー", "爆発・衝撃", "煙・粉塵", "自然・環境", "UI・演出"] as const;
type Motion = "rise" | "spray" | "radial" | "ring" | "fall" | "drift" | "orbit" | "pulse" | "beam" | "spiral";
type Recipe = readonly [name: string, category: number, motion: Motion, emission: "continuous" | "burst", stages: number, speed: number, gravity: number, lifetime: number, extent: number, delay: number];
// 各行は発生の構成・時間・移動・空間分布を組み合わせた独立の制作例。色名だけの複製は収録しない。
const RECIPES: readonly Recipe[] = [
    ["たき火",0,"rise","continuous",3,80,-25,1.8,22,0], ["火柱",0,"beam","burst",5,220,-40,1.1,16,0.08],
    ["飛び散る火花",0,"spray","burst",8,175,140,1.3,8,0.015], ["火炎弾",0,"beam","continuous",2,170,0,0.65,12,0.12],
    ["地面を走る炎",0,"drift","continuous",4,95,-30,1.2,60,0.15], ["渦巻く炎",0,"spiral","continuous",6,65,-45,2,40,0.05],
    ["消えかけの熾火",0,"pulse","burst",3,12,-6,3.2,25,0.6],
    ["噴水",1,"spray","continuous",7,160,150,2.2,5,0], ["雨",1,"fall","continuous",3,230,45,1.6,250,0],
    ["着水しぶき",1,"radial","burst",10,100,180,0.8,6,0], ["浮上する泡",1,"rise","continuous",4,30,-8,3.4,85,0.2],
    ["水面の波紋",1,"ring","burst",12,15,0,2.4,65,0.02],
    ["ゆっくり降る雪",2,"fall","continuous",5,20,3,4,230,0.1], ["砕ける氷片",2,"radial","burst",7,140,95,1.4,8,0.01],
    ["冷気の霧",2,"drift","continuous",3,18,-4,3.8,110,0.3], ["凍結の輪",2,"ring","burst",16,4,0,1.6,90,0.025],
    ["電気スパーク",3,"radial","burst",9,240,0,0.25,6,0.012], ["上向き放電",3,"beam","burst",6,300,0,0.18,20,0.045],
    ["帯電オーラ",3,"orbit","continuous",8,15,0,0.6,75,0.01], ["電撃の連鎖",3,"drift","burst",5,110,0,0.22,100,0.18],
    ["充電の収束",3,"spiral","burst",10,-90,0,0.9,100,0.025],
    ["回復の上昇光",4,"rise","continuous",6,45,-15,2.8,70,0.16], ["魔法陣の光点",4,"ring","continuous",16,2,0,1.4,100,0.03],
    ["回転する衛星",4,"orbit","continuous",3,1,0,0.9,95,0.2], ["収束する魔力",4,"radial","continuous",12,-55,0,1.5,90,0.04],
    ["魔力解放",4,"radial","burst",16,180,0,1.2,12,0.012], ["チャージの鼓動",4,"pulse","burst",5,5,0,1.1,50,0.4],
    ["螺旋の結界",4,"spiral","continuous",5,12,-10,2.5,80,0.12], ["転送の柱",4,"beam","continuous",4,100,-15,1.8,50,0.28],
    ["浮遊する魔法粒子",4,"drift","continuous",7,10,-1,3.5,120,0.22], ["魔法弾の軌跡風",4,"beam","continuous",3,150,0,0.4,4,0.09],
    ["爆発の閃光",5,"pulse","burst",2,3,0,0.25,8,0], ["爆炎と火花",5,"radial","burst",13,210,80,1.4,5,0.02],
    ["衝撃波",5,"ring","burst",16,110,0,0.65,12,0.005], ["斜めのヒット",5,"spray","burst",5,230,20,0.35,4,0.015],
    ["地面への衝突",5,"spray","burst",9,90,160,1.3,18,0.045], ["連鎖する小爆発",5,"drift","burst",6,25,15,0.7,90,0.3],
    ["煙突の煙",6,"rise","continuous",4,26,-4,4,18,0.15], ["横へ流れる霧",6,"drift","continuous",3,24,0,4,160,0],
    ["砂埃の巻き上げ",6,"spray","burst",6,45,35,2.3,55,0.1], ["床を覆う粉塵",6,"ring","burst",12,35,6,3.1,20,0.03],
    ["吸い込まれる煙",6,"spiral","continuous",5,-20,0,2.2,95,0.13],
    ["舞い落ちる葉",7,"fall","continuous",5,32,7,3.6,190,0.2], ["舞い上がる花びら",7,"spiral","continuous",7,22,-12,3,80,0.18],
    ["蛍の群れ",7,"orbit","continuous",6,3,0,2.2,110,0.3], ["風に流れる粒",7,"drift","burst",8,80,-6,1.8,180,0.12],
    ["報酬の星",8,"radial","burst",8,85,55,1.4,3,0.04], ["クリックのきらめき",8,"ring","burst",8,60,0,0.4,8,0.008],
    ["成功の上昇粒子",8,"rise","burst",5,95,70,1.8,75,0.08], ["ピクセルの通知光",8,"pulse","burst",4,0,0,0.8,22,0.22],
];
const PALETTES = [[1,0.2,0.025],[0.1,0.5,1],[0.4,0.8,1],[0.6,0.5,1],[0.5,0.15,1],[1,0.5,0.1],[0.4,0.35,0.3],[0.35,0.9,0.25],[1,0.8,0.25]] as const;
let catalog: readonly Preset[] | undefined; // 原本は一度生成して凍結し、適用時に独立させる

////////////////////
// 再起動でも同じ標準IDを使用し、お気に入りを安定して参照する。
function stableId(value: number): string { return "12000000-0000-4000-8000-" + value.toString(16).padStart(12, "0"); }

////////////////////
// 一つの制作例を既存のEmitter/Material/Trackだけで構成する。3Dの追加発生形状は導入しない。
function buildPreset(mode: Mode, recipe: Recipe, index: number): Preset {
    const [name, category, motion, emission, stages, speed, gravity, life, extent, delay] = recipe;
    const baseId = (mode === "2d" ? 1 : 101) * 100000 + index * 1000;
    const dimension = mode === "2d" ? 1 : 0.015; // 2Dピクセル相当を3D制作単位へ明示変換
    const base = createProject({ id: stableId(baseId + 1), name, durationUs: 6e6,
        ...(mode === "2d" ? { mode, drawing: index >= 46 || index % 13 === 0 ? "pixel" : "normal", canvasWidth: 640, canvasHeight: 360 } : { mode }) });
    const gradient: Gradient = { colors: [{ offset: 0, value: [1,1,1] }, { offset: 0.35, value: PALETTES[category]! }, { offset: 1, value: category === 6 ? [0.08,0.08,0.08] : PALETTES[category]! }],
        alphas: [{ offset: 0, value: 0.2 }, { offset: 0.12, value: 1 }, { offset: 0.65, value: 0.65 }, { offset: 1, value: 0 }] };
    const data = { ...base, layers: [] as unknown[], emitters: [] as unknown[], materials: [] as unknown[], tracks: [] as unknown[],
        preview: { ...DEFAULT_PREVIEW, bloom: { radius: 10, threshold: 0.25 } } };
    for (let part = 0; part < stages; part++) {
        const angle = part * Math.PI * 2 / stages, phase = motion === "spray" ? (-Math.PI / 2 + (part / Math.max(1, stages - 1) - 0.5) * 1.7) : angle;
        const distributed = ["ring","orbit","spiral","drift","fall"].includes(motion);
        const x = distributed ? Math.cos(angle) * extent : 0, y = motion === "fall" ? -110 : distributed ? Math.sin(angle) * extent * 0.45 : 30;
        const position = mode === "2d" ? [320 + x, 180 + y] : [x * dimension, -y * dimension, Math.sin(angle * 2) * extent * dimension * 0.6];
        const direction = motion === "rise" || motion === "beam" ? -Math.PI / 2 : motion === "fall" ? Math.PI / 2 : motion === "drift" ? 0 : phase;
        const startUs = Math.round(part * delay * 1e6), layerId = stableId(baseId + 10 + part * 3);
        const emitterId = stableId(baseId + 11 + part * 3), materialId = stableId(baseId + 12 + part * 3);
        data.layers.push({ id: layerId, name: name + " " + (part + 1), parentId: part > 0 && ["orbit","spiral","pulse"].includes(motion) ? stableId(baseId + 10) : null,
            order: part, isVisible: true, isLocked: false, startUs, emissionEndUs: Math.min(5e6, startUs + (emission === "burst" ? 100000 : 3500000 - part * 50000)),
            values: { position: part > 0 && ["orbit","spiral","pulse"].includes(motion) ? (mode === "2d" ? [x,y] : [x * dimension,-y * dimension,0]) : position,
                rotation: mode === "2d" ? 0 : [0,0,0,1], size: mode === "2d" ? [1,1] : [1,1,1],
                color: [1,1,1], opacity: category === 6 ? 0.2 : 1 }, content: { kind: "emitter", emitterId } });
        data.emitters.push({ id: emitterId, materialId, lifetimeUs: Math.round(life * 1e6),
            emission: emission === "continuous" ? { kind: "continuous", ratePerSecond: motion === "fall" ? 8 : motion === "beam" ? 35 : 12 } : { kind: "burst", count: motion === "pulse" ? 1 : 6 + part % 3 },
            ...(mode === "2d" ? { particle2d: { speed: Math.abs(speed), directionDegrees: direction * 180 / Math.PI + (speed < 0 ? 180 : 0), acceleration: [motion === "drift" ? 4 : 0, gravity], space: motion === "orbit" ? "local" : "world", seed: index * 43 + part,
                shape: motion === "fall" ? { kind: "rectangle", width: extent / stages, height: 8 } : distributed ? { kind: "point" } : { kind: "circle", radius: 5 + part } } }
                : { particle3d: { speed: Math.abs(speed) * dimension, direction: [Math.cos(direction) * (speed < 0 ? -1 : 1), -Math.sin(direction) * (speed < 0 ? -1 : 1), ["radial","spray"].includes(motion) ? Math.sin(angle * 1.5) : 0.2],
                    acceleration: [0,-gravity * dimension,0], space: motion === "orbit" ? "local" : "world", seed: index * 43 + part, shape: "point", billboard: category === 0 && motion === "rise" ? "world-y" : "camera" } }) });
        data.materials.push({ id: materialId, color: PALETTES[category], hasBloom: false, gradient: [], textureAssetId: null,
            blend: category === 6 ? "alpha" : category === 2 || category === 7 ? "alpha" : "additive", appearance: { ...DEFAULT_APPEARANCE, lifetime: gradient,
                spatial: { colors: [{ offset: 0, value: [1,1,1] }, { offset: 1, value: [0.3,0.3,0.3] }], alphas: [{ offset: 0, value: 1 }, { offset: 0.65, value: 0.4 }, { offset: 1, value: 0 }] }, bloomStrength: category === 6 ? 0 : 1.1 } });
        if (!["pulse","ring"].includes(motion)) data.tracks.push({ layerId,property: "particleSize",interpolation: "linear",keys: [{ offsetUs: 0,value: category === 6 ? 3.5 : mode === "2d" ? 1.4 : 0.75 }] }); // レイヤーTRSで速度・座標まで拡大しない
        if (["orbit","spiral"].includes(motion)) data.tracks.push({ layerId, property: "position", interpolation: "linear", keys: Array.from({ length: 9 }, (_, key) => {
            const turn = angle + key * Math.PI / 2, center = part > 0 ? 0 : mode === "2d" ? 320 : 0;
            return { offsetUs: key * 450000, value: mode === "2d" ? [center + Math.cos(turn) * extent, (part > 0 ? 0 : 180) + Math.sin(turn) * extent * 0.4 - (motion === "spiral" ? key * 8 : 0)]
                : [Math.cos(turn) * extent * dimension, (motion === "spiral" ? key * 0.1 : Math.sin(turn) * extent * dimension * 0.4), Math.sin(turn) * extent * dimension] };
        }) });
        if (["pulse","ring"].includes(motion)) data.tracks.push({ layerId, property: "particleSize", interpolation: "linear", keys: [0,0.4,1.3].map((time, key) => ({ offsetUs: Math.round(time * 1e6), value: mode === "2d" ? 0.7 + key * 2 : 0.3 + key * 0.6 })) });
    }
    const template = shareValidatedProject(undefined, validateProject(data)); // 原本を深く凍結する
    const tags = [motion, emission, mode, PRESET_CATEGORIES[category]!, ...(mode === "2d" && template.mode === "2d" && template.drawing === "pixel" ? ["pixel","ドット"] : [])];
    const previewUs = Math.round((emission === "burst" ? delay * (stages - 1) * 0.6 + Math.min(life * 0.3,0.25) : Math.min(2,life * 0.5 + delay * stages * 0.5)) * 1e6); // 短いBurstが消えた後をサムネイルにしない
    const preset = validatePreset({ schemaVersion: template.schemaVersion, id: stableId(baseId), name, template, requiredAssetIds: [], category: PRESET_CATEGORIES[category], tags,
        description: `${stages}段の${motion}構成。${emission === "burst" ? "時間差の一括発生" : "連続発生"}と${["orbit","spiral","pulse","ring"].includes(motion) ? "キーによる変化" : "方向・一定加速度"}を使う編集可能な${mode.toUpperCase()}制作例。`, previewUs });
    return Object.freeze({ ...preset, template, tags: Object.freeze(tags) });
}

////////////////////
// 2D50件・3D50件を読み取り専用のカタログとして返す。
export function standardPresets(): readonly Preset[] {
    catalog ??= Object.freeze((["2d","3d"] as const).flatMap((mode) => RECIPES.map((recipe,index) => buildPreset(mode,recipe,index))));
    return catalog;
}

////////////////////
// 日本語・英語・タグ・説明を同じ基準で絞り込み、お気に入りIDは呼出側のスコープで管理する。
export function searchPresets(presets: readonly Preset[], query: string, category = "", tag = "", mode = ""): Preset[] {
    const terms = query.trim().normalize("NFKC").toLocaleLowerCase().split(/\s+/u).filter(Boolean);
    const normalizedTag = tag.trim().normalize("NFKC").toLocaleLowerCase();
    return presets.filter((preset) => (!category || preset.category === category) && (!normalizedTag || preset.tags?.some((value) => value.normalize("NFKC").toLocaleLowerCase() === normalizedTag)) && (!mode || preset.template.mode === mode)
        && terms.every((term) => [preset.name,preset.description ?? "",...(preset.tags ?? [])].join(" ").normalize("NFKC").toLocaleLowerCase().includes(term)));
}
