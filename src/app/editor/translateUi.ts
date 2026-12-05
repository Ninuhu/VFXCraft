import { ENGLISH } from "./uiCatalog.ts";
import type { Language } from "./productSettings.ts";

////////////////////
// 静的な表示文だけを翻訳する。入力名・素材名・ユーザーの説明は呼出元で除外する。
export function translateUi(text: string, language: Language): string {
    let value = language === "ja" ? text : ENGLISH[text] ?? text; // 未対応の文言を機械キーとして表示しない
    if (language === "en" && value === text) {
        const label = /^(位置|スケール|回転|発生方向|加速度|キー値)([ XYZ度0-9]*)$/u.exec(text); // 既知の軸/成分ラベルだけを補間
        if (label) value = (ENGLISH[label[1]!] ?? label[1]!) + label[2]!.replaceAll("度", "°");
        const gradient = /^(寿命方向|空間方向) (色位置|透明度位置|透明度|色制御点|Alpha制御点|色|Alpha)( ?[0-9]+)$/u.exec(text); // 制御点の番号は保存値のまま
        if (gradient) value = `${ENGLISH[gradient[1]!] ?? gradient[1]} ${ENGLISH[gradient[2]!] ?? gradient[2]}${gradient[3]}`;
    }
    return value.replaceAll("&gt;", ">").replaceAll("&lt;", "<").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
}
