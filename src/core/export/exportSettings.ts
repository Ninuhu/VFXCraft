export type ExportSettings = {
    format: "png" | "sequence" | "sheet" | "json" | "package";
    width: number; height: number; aspect: "free" | "1:1" | "4:3" | "16:9" | "9:16";
    fps: number; range: "whole" | "custom" | "current"; startUs: number; endUs: number;
    loop: boolean; includeEnd: boolean; background: "transparent" | "solid" | "project";
    color: readonly [number,number,number]; bloom: boolean;
    layout: "auto" | "manual"; columns: number; rows: number; padding: number; margin: number;
    trim: boolean; metadata: boolean;
};
export const DEFAULT_EXPORT_SETTINGS: Readonly<ExportSettings> = Object.freeze({ format: "png",width: 512,height: 512,aspect: "free",fps: 30,range: "whole",startUs: 0,endUs: 1000000,loop: true,includeEnd: false,background: "transparent",color: [0,0,0] as const,bloom: true,layout: "auto",columns: 4,rows: 4,padding: 0,margin: 0,trim: false,metadata: true }); // 旧文書にも適用する安全な既定値

////////////////////
// 保存設定の型・値・未知項目を検証し、外部入力を独立した設定へ変換する。
export function validateExportSettings(value: unknown): ExportSettings {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new RangeError("出力設定が不正です。");
    const input = value as Record<string,unknown>; // 外部JSONの検証境界
    if (Object.keys(input).some((key) => !Object.hasOwn(DEFAULT_EXPORT_SETTINGS,key))) throw new RangeError("未知の出力設定です。");
    const readNumber = (key: string, min: number, max: number): number => { const n = input[key]; if (typeof n !== "number" || !Number.isSafeInteger(n) || n < min || n > max) throw new RangeError(`出力設定 ${key} が不正です。`); return n; };
    const readChoice = <T extends string>(key: string, choices: readonly T[]): T => { const v = input[key]; if (!choices.includes(v as T)) throw new RangeError(`出力設定 ${key} が不正です。`); return v as T; };
    const readBoolean = (key: string): boolean => { if (typeof input[key] !== "boolean") throw new RangeError(`出力設定 ${key} が不正です。`); return input[key]; };
    if (!Array.isArray(input.color) || input.color.length !== 3 || input.color.some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1)) throw new RangeError("出力背景色が不正です。");
    return { format: readChoice("format",["png","sequence","sheet","json","package"]),width: readNumber("width",1,8192),height: readNumber("height",1,8192),aspect: readChoice("aspect",["free","1:1","4:3","16:9","9:16"]),fps: readNumber("fps",1,1000000),range: readChoice("range",["whole","custom","current"]),startUs: readNumber("startUs",0,Number.MAX_SAFE_INTEGER),endUs: readNumber("endUs",0,Number.MAX_SAFE_INTEGER),loop: readBoolean("loop"),includeEnd: readBoolean("includeEnd"),background: readChoice("background",["transparent","solid","project"]),color: [...input.color] as [number,number,number],bloom: readBoolean("bloom"),layout: readChoice("layout",["auto","manual"]),columns: readNumber("columns",1,8192),rows: readNumber("rows",1,8192),padding: readNumber("padding",0,8192),margin: readNumber("margin",0,8192),trim: readBoolean("trim"),metadata: readBoolean("metadata") };
}
