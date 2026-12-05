export const PRODUCT_SETTINGS_KEY = "vfxcraft.product.settings"; // プロジェクトとは別の共通設定
export const SETTINGS_FORMAT = "vfxcraft-user-settings"; // 外部JSONの識別子
export type Language = "ja" | "en";
export type Theme = "dark" | "light" | "system";
////////////////////
// 明示設定とOS追従の優先順位を起動前・起動後で共通化する。
export function resolveTheme(theme: Theme, systemDark: boolean): "dark" | "light" { return theme === "system" ? (systemDark ? "dark" : "light") : theme; }
export type ProductSettings = { language: Language; theme: Theme; autosaveEnabled: boolean; autosaveDelayMs: number;
    recoveryLimit: number; statistics: boolean; lightPreview: boolean; adaptiveQuality: boolean; tutorialCompleted: boolean };

////////////////////
// 明示設定がない初回だけブラウザの言語を使用する。
export function defaultProductSettings(browserLanguage = "en"): ProductSettings {
    return { language: /^ja(?:-|$)/i.test(browserLanguage) ? "ja" : "en", theme: "system", autosaveEnabled: true,
        autosaveDelayMs: 2000, recoveryLimit: 30, statistics: true, lightPreview: false, adaptiveQuality: false, tutorialCompleted: false };
}

////////////////////
// 設定JSONは許可項目だけを受け入れ、秘密や未知項目を黙って再保存しない。
export function validateProductSettings(input: unknown): ProductSettings {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("設定はオブジェクトで指定してください。");
    const original = input as Record<string, unknown>; // 初期T14版の既知欠損だけは安全な既定値を補う
    const data: Record<string, unknown> = { ...original, ...(Object.hasOwn(original, "lightPreview") ? {} : { lightPreview: false }) }; // 未知のフィールドは保持して拒否する
    const keys = Object.keys(defaultProductSettings()); // 保存対象の許可リスト
    if (Object.keys(data).length !== keys.length || Object.keys(data).some((key) => !keys.includes(key))) throw new Error("設定項目が不足しているか、未対応の項目を含みます。");
    if (!["ja", "en"].includes(String(data.language)) || !["dark", "light", "system"].includes(String(data.theme))) throw new Error("未対応の言語またはテーマです。");
    for (const key of ["autosaveEnabled", "statistics", "lightPreview", "adaptiveQuality", "tutorialCompleted"] as const) {
        if (typeof data[key] !== "boolean") throw new Error("設定の真偽値が不正です。");
    }
    if (typeof data.autosaveDelayMs !== "number" || !Number.isSafeInteger(data.autosaveDelayMs) || data.autosaveDelayMs < 250 || data.autosaveDelayMs > 3600000) throw new Error("自動保存間隔は250〜3600000ミリ秒で指定してください。");
    if (typeof data.recoveryLimit !== "number" || !Number.isSafeInteger(data.recoveryLimit) || data.recoveryLimit < 1 || data.recoveryLimit > 10000) throw new Error("復元候補の警告件数は1〜10000件で指定してください。");
    return structuredClone(data) as ProductSettings;
}

////////////////////
// 読み出しの破損・ストレージ利用拒否では起動可能な初期値に戻す。
export function readProductSettings(storage: Pick<Storage, "getItem">, browserLanguage: string): ProductSettings {
    try { const text = storage.getItem(PRODUCT_SETTINGS_KEY); return text ? importProductSettings(text) : defaultProductSettings(browserLanguage); }
    catch { return defaultProductSettings(browserLanguage); }
}

////////////////////
// プロジェクト・秘密・ブラウザ固有ハンドルはシリアライズしない。
export function exportProductSettings(settings: ProductSettings): string {
    return JSON.stringify({ format: SETTINGS_FORMAT, version: 1, settings: validateProductSettings(settings) }, null, 2);
}

////////////////////
// 将来版と巨大入力を拒否してから内容を検証する。適用前の確認はUI側が所有する。
export function importProductSettings(text: string): ProductSettings {
    if (text.length > 65536) throw new Error("設定JSONが大きすぎます。");
    const input: unknown = JSON.parse(text); // JSONでも外部入力として扱う
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("設定ファイルが不正です。");
    const data = input as Record<string, unknown>; // 識別子・版を先に検査
    if (data.format !== SETTINGS_FORMAT || data.version !== 1 || Object.keys(data).sort().join() !== "format,settings,version") throw new Error("未対応の設定ファイルです。");
    return validateProductSettings(data.settings);
}
