import type { Preset } from "../../core/document/model.ts";
import type { Language } from "../editor/productSettings.ts";

const NAMES: Record<string, string> = {
    "たき火": "Campfire", "火柱": "Flame pillar", "飛び散る火花": "Scattered sparks", "火炎弾": "Fireball", "地面を走る炎": "Ground fire", "渦巻く炎": "Swirling flames", "消えかけの熾火": "Fading embers",
    "噴水": "Fountain", "雨": "Rain", "着水しぶき": "Water splash", "浮上する泡": "Rising bubbles", "水面の波紋": "Water ripples",
    "ゆっくり降る雪": "Gentle snowfall", "砕ける氷片": "Shattered ice", "冷気の霧": "Cold mist", "凍結の輪": "Freezing ring",
    "電気スパーク": "Electric sparks", "上向き放電": "Upward discharge", "帯電オーラ": "Charged aura", "電撃の連鎖": "Electric chain", "充電の収束": "Converging charge",
    "回復の上昇光": "Rising healing light", "魔法陣の光点": "Magic circle motes", "回転する衛星": "Orbiting satellites", "収束する魔力": "Converging magic", "魔力解放": "Magic release", "チャージの鼓動": "Charge pulse", "螺旋の結界": "Spiral barrier", "転送の柱": "Teleport pillar", "浮遊する魔法粒子": "Floating magic particles", "魔法弾の軌跡風": "Magic projectile streak",
    "爆発の閃光": "Explosion flash", "爆炎と火花": "Fireburst and sparks", "衝撃波": "Shockwave", "斜めのヒット": "Diagonal hit", "地面への衝突": "Ground impact", "連鎖する小爆発": "Chained small explosions",
    "煙突の煙": "Chimney smoke", "横へ流れる霧": "Drifting fog", "砂埃の巻き上げ": "Dust kickup", "床を覆う粉塵": "Ground dust", "吸い込まれる煙": "Inward smoke",
    "舞い落ちる葉": "Falling leaves", "舞い上がる花びら": "Rising petals", "蛍の群れ": "Firefly swarm", "風に流れる粒": "Windblown particles",
    "報酬の星": "Reward stars", "クリックのきらめき": "Click sparkle", "成功の上昇粒子": "Rising success particles", "ピクセルの通知光": "Pixel notification glow",
}; // 標準原本の表示用だけ。利用者の同名作品へ適用しない
const CATEGORIES: Record<string, string> = { "炎・熱": "Fire and heat", "水・液体": "Water and liquids", "氷・雪": "Ice and snow", "雷・電気": "Lightning and electricity",
    "魔法・エネルギー": "Magic and energy", "爆発・衝撃": "Explosions and impacts", "煙・粉塵": "Smoke and dust", "自然・環境": "Nature and environment", "UI・演出": "UI and presentation", "自作": "Custom" };

////////////////////
// フィルターの保存値は変えず、既知の分類だけを表示用に翻訳する。
export function categoryLabel(category: string, language: Language): string { return language === "en" ? CATEGORIES[category] ?? category : category; }

////////////////////
// 標準原本だけを投影する。カスタム名・説明・タグ・保存データは変更しない。
export function presetLabels(preset: Preset, language: Language, isStandard: boolean) {
    if (language === "ja" || !isStandard) return { name: preset.name, description: preset.description ?? "", category: preset.category ?? "", tags: preset.tags ?? [] };
    const motion = preset.tags?.[0] ?? "particle", emission = preset.tags?.includes("burst") ? "staggered Burst emission" : "Continuous emission"; // 既存の標準タグを読む
    const changes = ["orbit", "spiral", "pulse", "ring"].includes(motion) ? "keyframed changes" : "direction and constant acceleration";
    return { name: NAMES[preset.name] ?? preset.name,
        description: `Editable ${preset.template.mode.toUpperCase()} example with ${preset.template.layers.length} stages of ${motion}, ${emission}, and ${changes}.`,
        category: categoryLabel(preset.category ?? "", language), tags: (preset.tags ?? []).map((tag) => tag === "ドット" ? "pixel art" : categoryLabel(tag, language)) };
}
