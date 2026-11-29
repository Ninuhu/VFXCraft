import assert from "node:assert/strict";

////////////////////
// 公開スキーマで使用する標準JSON Schemaキーワードを依存追加なしで検査するテスト用評価器。
// 一般向け完全実装ではない。未対応キーワードを追加した場合はテスト側も更新する。
export function conforms(schema, value) {
    if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value)) return false;
    if (schema.enum && !schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value))) return false;
    if (schema.anyOf && !schema.anyOf.some((item) => conforms(item,value))) return false;
    if (schema.oneOf && schema.oneOf.filter((item) => conforms(item,value)).length !== 1) return false;
    if (!schema.type) return true;
    if (schema.type === "null") return value === null;
    if (schema.type === "boolean") return typeof value === "boolean";
    if (schema.type === "number" || schema.type === "integer") return typeof value === "number" && Number.isFinite(value) && (schema.type !== "integer" || Number.isSafeInteger(value)) && (schema.minimum === undefined || value >= schema.minimum) && (schema.maximum === undefined || value <= schema.maximum);
    if (schema.type === "string") return typeof value === "string" && (!schema.pattern || new RegExp(schema.pattern).test(value));
    if (schema.type === "array") return Array.isArray(value) && (schema.minItems === undefined || value.length >= schema.minItems) && (schema.maxItems === undefined || value.length <= schema.maxItems) && value.every((item) => conforms(schema.items,item));
    if (schema.type === "object") return value !== null && typeof value === "object" && !Array.isArray(value) && (schema.required ?? []).every((key) => Object.hasOwn(value,key)) && Object.entries(value).every(([key,item]) => schema.properties[key] ? conforms(schema.properties[key],item) : schema.additionalProperties !== false);
    assert.fail("未対応のスキーマ型: " + schema.type);
}
