export const AI_RESPONSE_BYTES = 1_048_576; // 構造化応答の上限。任意コードは受け付けない
export const AI_MAX_LAYERS = 16; // 一提案で確認可能な階層数

////////////////////
// Structured Outputs用スキーマ。モデル出力もクライアント側で独立検証する。
export function aiRecipeSchema(mode: "2d" | "3d") {
    const number = { type: "number", minimum: -1000000, maximum: 1000000 }; // 有限値はJSONとアプリの両方で確認
    const vector = (length: number, item: object = number) => ({ type: "array", items: item, minItems: length, maxItems: length });
    const rgb = vector(3, { type: "number", minimum: 0, maximum: 1 }); // Linear RGB
    const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, properties, required: Object.keys(properties) });
    const gradient = object({ colors: { type: "array", maxItems: 64, items: object({ offset: { type: "number", minimum: 0, maximum: 1 }, value: rgb }) },
        alphas: { type: "array", maxItems: 64, items: object({ offset: { type: "number", minimum: 0, maximum: 1 }, value: { type: "number", minimum: 0, maximum: 1 } }) } }); // 既存の独立制御点上限と同じ意味
    return object({
        summary: { type: "string", maxLength: 2000 }, warnings: { type: "array", maxItems: 16, items: { type: "string", maxLength: 300 } },
        mode: { type: "string", enum: [mode] }, durationUs: { type: "integer", minimum: 1, maximum: 60000000 },
        layers: { type: "array", minItems: 1, maxItems: AI_MAX_LAYERS, items: object({
            name: { type: "string", minLength: 1, maxLength: 100 }, parentIndex: { anyOf: [{ type: "null" }, { type: "integer", minimum: 0, maximum: AI_MAX_LAYERS - 1 }] },
            position: vector(mode === "2d" ? 2 : 3), rotation: mode === "2d" ? number : vector(4), size: vector(mode === "2d" ? 2 : 3, { type: "number", minimum: 0.0001, maximum: 10000 }),
            layerColor: rgb, layerOpacity: { type: "number", minimum: 0, maximum: 1 },
            startUs: { type: "integer", minimum: 0, maximum: 60000000 }, endUs: { type: "integer", minimum: 1, maximum: 60000000 },
            emission: { type: "string", enum: ["continuous", "burst"] }, amount: { type: "number", minimum: 0, maximum: 200000 },
            lifetimeUs: { type: "integer", minimum: 1, maximum: 60000000 }, speed: { type: "number", minimum: 0, maximum: 100000 },
            direction: mode === "2d" ? number : vector(3), acceleration: vector(mode === "2d" ? 2 : 3),
            space: { type: "string", enum: ["world", "local"] }, seed: { type: "integer", minimum: 0, maximum: 4294967295 },
            billboard: { type: "string", enum: ["camera", "world-y"] }, color: rgb, opacity: { type: "number", minimum: 0, maximum: 1 },
            shape: mode === "3d" ? { type: "string", enum: ["point"] } : object({ kind: { type: "string", enum: ["point", "circle", "rectangle"] }, radius: { type: "number", minimum: 0, maximum: 10000 }, width: { type: "number", minimum: 0, maximum: 10000 }, height: { type: "number", minimum: 0, maximum: 10000 } }),
            lifetime: gradient, spatial: gradient,
            blend: { type: "string", enum: ["normal", "additive", "multiply"] }, bloomStrength: { type: "number", minimum: 0, maximum: 8 },
            keys: { type: "array", maxItems: 128, items: object({
                property: { type: "string", enum: ["position", "rotation", "size", "color", "opacity", "rate", "lifetimeUs", "speed", "direction", "acceleration", "particleSize", "materialColor", "materialOpacity", "bloomStrength"] },
                offsetUs: { type: "integer", minimum: 0, maximum: 60000000 }, interpolation: { type: "string", enum: ["linear", "step"] },
                value: { anyOf: [{ type: "number", minimum: -1000000000, maximum: 1000000000 }, { type: "array", items: number, minItems: 2, maxItems: 4 }] },
            }) },
        }) },
    });
}

////////////////////
// 上記の限定スキーマだけを評価する。未対応の型や余分なフィールドを黙って通さない。
export function assertAiSchema(value: unknown, schema: unknown, depth = 0): void {
    if (depth > 12 || !schema || typeof schema !== "object") throw new Error("AI_SCHEMA");
    const rule = schema as Record<string, unknown>; // スキーマ自身はアプリ所有
    if (Array.isArray(rule.anyOf)) {
        for (const option of rule.anyOf) { try { assertAiSchema(value, option, depth + 1); return; } catch { /* 次の許可型を試す */ } }
        throw new Error("AI_SCHEMA");
    }
    if (rule.type === "null") { if (value !== null) throw new Error("AI_SCHEMA"); return; }
    if (rule.type === "object") {
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("AI_SCHEMA");
        const object = value as Record<string, unknown>, properties = rule.properties as Record<string, unknown>; // 出力は厳格な許可リスト
        if (Object.keys(object).length !== Object.keys(properties).length || Object.keys(object).some((key) => !Object.hasOwn(properties, key))) throw new Error("AI_SCHEMA");
        for (const [key, child] of Object.entries(properties)) assertAiSchema(object[key], child, depth + 1);
    } else if (rule.type === "array") {
        if (!Array.isArray(value) || value.length < Number(rule.minItems ?? 0) || value.length > Number(rule.maxItems ?? 0)) throw new Error("AI_SCHEMA");
        for (const item of value) assertAiSchema(item, rule.items, depth + 1);
    } else if (rule.type === "string") {
        if (typeof value !== "string" || value.length < Number(rule.minLength ?? 0) || value.length > Number(rule.maxLength ?? 10000) || Array.isArray(rule.enum) && !rule.enum.includes(value)) throw new Error("AI_SCHEMA");
    } else if (rule.type === "number" || rule.type === "integer") {
        if (typeof value !== "number" || !Number.isFinite(value) || rule.type === "integer" && !Number.isSafeInteger(value)
            || value < Number(rule.minimum) || value > Number(rule.maximum)) throw new Error("AI_SCHEMA");
    } else throw new Error("AI_SCHEMA");
}
