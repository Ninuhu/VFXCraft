import { createContext, useContext } from "react";
import type { Language } from "./productSettings.ts";
import { translateUi } from "./translateUi.ts";
export { translateUi } from "./translateUi.ts";

export const LanguageContext = createContext<Language>("ja"); // 技術検証画面は従来表示、正式UIは初期言語を明示する
////////////////////
// コンテキスト更新だけで即時切替し、文書や再生状態には触れない。
export function useI18n() {
    const language = useContext(LanguageContext); // 利用者が選んだ表示言語
    return { language, t: (text: string) => translateUi(text, language) };
}
////////////////////
// 既存の静的JSXテキストを表示言語に接続する。
export function UiText({ text }: { text: string }) { return translateUi(text, useContext(LanguageContext)); }
