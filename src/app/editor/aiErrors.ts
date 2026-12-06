import type { Language } from "./productSettings.ts";

const MESSAGES: Record<string, readonly [string, string]> = {
    AI_AUTH: ["APIキーまたは利用権限を確認してください。キーの内容は表示しません。", "Check your API key and access permissions. The key itself is never displayed."],
    AI_RATE_LIMIT: ["提供元または中継の利用制限に達しました。時間をおいて手動で再試行してください。", "A provider or backend rate limit was reached. Wait and retry manually."],
    AI_TIMEOUT: ["45秒以内に応答を受け取れませんでした。文書は保持しています。", "No response was received within 45 seconds. Your project is retained."],
    AI_REQUEST_LIMIT: ["送信する設定が大きすぎます。対象やキー数を減らしてください。", "The selected settings are too large. Reduce the scope or number of keys."],
    AI_RESPONSE_LIMIT: ["応答が安全上限を超えたため拒否しました。より小さな提案を要求してください。", "The response exceeded the safety limit. Request a smaller proposal."],
    AI_PARTICLE_LIMIT: ["適用先と提案を合わせた粒子数が安全上限200000を超えるため拒否しました。発生率・寿命・Burst数や対象を減らしてください。", "The combined project and proposal exceed the 200000-particle safety limit. Reduce rates, lifetimes, Burst counts or scope."],
    AI_VALIDATION: ["提案の値・参照・時刻・粒子数を検証できませんでした。文書は変更していません。", "The proposal's values, references, times or particle count failed validation. The project was not changed."],
    AI_CONNECTION: ["AI中継へ接続できませんでした。Node中継の起動とネットワークを確認してください。", "The AI backend could not be reached. Check that the Node backend is running and the network is available."],
    AI_REQUEST_FAILED: ["AI提案を取得できませんでした。サービスの稼働状況と入力形式を確認してください。", "The AI proposal could not be retrieved. Check service availability and the request format."],
}; // 外部例外本文・キー・プロンプトを表示文へ補間しない

////////////////////
// 中継の限定コードだけを受け入れ、未知の例外を利用者データとして表示しない。
export function aiErrorMessage(error: unknown, language: Language): string {
    const en = language === "en", name = error instanceof Error ? error.name : ""; // 名称と許可コードだけを使用
    if (name === "AbortError") return en ? "Cancelled. Your project was not changed. Charges may already have been incurred." : "取消しました。文書は変更していません。すでに発生した料金が取り消されるとは限りません。";
    const code = error instanceof Error && Object.hasOwn(MESSAGES, error.message) ? error.message
        : name === "TypeError" ? "AI_CONNECTION" : ["DocumentValidationError", "SyntaxError", "RangeError"].includes(name) ? "AI_VALIDATION" : "AI_REQUEST_FAILED";
    return MESSAGES[code]![en ? 1 : 0] + (en ? " No paid automatic retry was made. Failed requests may still incur fees." : " 有料の自動再試行は行っていません。失敗時も提供元料金が発生する場合があります。");
}
