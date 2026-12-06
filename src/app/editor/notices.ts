import type { Language } from "./productSettings.ts";

export type SafeNotice = { code: string; message: string; details: string };
////////////////////
// UIに必要な説明だけを残し、コピー用詳細へ例外・パス・利用者データを含めない。
export function safeNotice(error: unknown, language: Language): SafeNotice {
    const en = language === "en", name = error instanceof Error ? error.name : ""; // 例外本文を診断へコピーしない
    let code = name === "QuotaExceededError" ? "STORAGE_QUOTA" : ["SecurityError", "NotAllowedError"].includes(name) ? "ACCESS_DENIED"
        : name === "AbortError" ? "CANCELLED" : name === "DocumentValidationError" || name === "RangeError" ? "INVALID_INPUT" : "OPERATION_FAILED";
    const text = error instanceof Error ? error.message : typeof error === "string" ? error : ""; // 判定にだけ使い診断へは含めない
    if (/Shear|せん断|特異行列|逆変換/u.test(text)) code = "TRANSFORM_UNREPRESENTABLE";
    else if (/ロック/u.test(text)) code = "LAYER_LOCKED";
    else if (/重複|同一時刻/u.test(text)) code = "DUPLICATE_VALUE";
    else if (/上限|大きすぎ/u.test(text)) code = "SAFETY_LIMIT";
    else if (/容量が不足/u.test(text)) code = "STORAGE_QUOTA";
    else if (/WebGL/u.test(text)) code = /restored|復元され/u.test(text) ? "WEBGL_RESTORED" : "WEBGL_CONTEXT";
    else if (/共通設定.*保存/u.test(text)) code = "SETTINGS_STORAGE";
    else if (/未対応の設定|設定.*不正|ショートカット.*競合/u.test(text)) code = "SETTINGS_FORMAT";
    else if (/復元候補情報.*破損/u.test(text)) code = "RECOVERY_METADATA";
    const messages: Record<string, readonly [string, string]> = {
        STORAGE_QUOTA: ["ブラウザ内ストレージの容量が不足しています。現在の文書は保持されています。.vcrへ保存してください。", "Browser storage is full. Your current document is retained. Save it to .vcr."],
        ACCESS_DENIED: ["アクセスが許可されていません。権限を確認するか、別名保存・ダウンロード方式を選んでください。", "Access was denied. Check permissions or use Save as / download mode."],
        CANCELLED: ["操作を中断しました。現在の文書は保持されています。", "The operation was cancelled. Your current document is retained."],
        INVALID_INPUT: ["入力または提案を適用できません。値の範囲・参照先・ロック状態を確認してください。現在の文書は保持されています。", "The input or proposal cannot be applied. Check value ranges, references and locks. Your current document is retained."],
        OPERATION_FAILED: ["操作を完了できませんでした。現在の文書を保持しています。入力や保存先を確認して再試行してください。", "The operation could not be completed. Your current document is retained. Check the input or destination and retry."],
        TRANSFORM_UNREPRESENTABLE: ["変換を正確に表現できないため操作を拒否しました。親の回転や非一様/ゼロスケールを確認してください。元の階層・キーは保持しています。", "The transform cannot be represented exactly. Check parent rotation and nonuniform or zero scale. The original hierarchy and keys are retained."],
        LAYER_LOCKED: ["自身または祖先がロックされています。編集するには先に手動でロックを解除してください。", "This layer or an ancestor is locked. Unlock it manually before editing."],
        DUPLICATE_VALUE: ["同一時刻のキーまたは識別子が重複しています。上書き確認か別の位置を選んでください。", "A key time or identifier is duplicated. Confirm replacement or choose another position."],
        SAFETY_LIMIT: ["安全上限を超えたため処理を中止しました。対象数・寸法・容量を減らしてください。文書は保持しています。", "The operation exceeded a safety limit. Reduce the item count, dimensions or size. Your document is retained."],
        WEBGL_CONTEXT: ["WebGL描画を中断しました。文書は保持し、ブラウザによる復元を待ちます。", "WebGL drawing stopped. Your document is retained while waiting for browser restoration."],
        WEBGL_RESTORED: ["WebGL描画が復元されました。文書は保持しています。", "WebGL drawing was restored. Your document is retained."],
        SETTINGS_STORAGE: ["共通設定を保存できませんでした。編集文書は保持していますが、設定は再起動後に戻る可能性があります。", "Common settings could not be persisted. Your project is retained, but preferences may revert after reload."],
        SETTINGS_FORMAT: ["設定形式・項目・キー割当を確認してください。不正な設定は適用していません。", "Check the settings format, fields and key bindings. Invalid settings were not applied."],
        RECOVERY_METADATA: ["一部の復元候補情報が破損しています。正常な候補は利用でき、設定の復元データ管理で破損候補を整理できます。", "Some recovery metadata is damaged. Valid candidates remain available. Manage damaged records in Recovery storage settings."],
    };
    // アプリが明示的に作った説明文のみ表示する。外部例外本文は無条件に表示しない。
    let message = messages[code]![en ? 1 : 0];
    if (typeof error === "string" && !en) message = error.slice(0, 500)
        .replace(/(?:Bearer\s+|sk-)[A-Za-z0-9._-]+/giu, "[非表示]")
        .replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\s\n「」]+/gu, "[パス非表示]")
        .replace(/(?:api[_-]?key|authorization|token)\s*[:=]\s*[^\s,;]+/giu, "[秘密情報非表示]");
    return { code, message, details: JSON.stringify({ application: "VFXCraft", code }, null, 2) };
}
