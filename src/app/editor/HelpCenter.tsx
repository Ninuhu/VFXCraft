import { useState } from "react";
import {APP_VERSION} from "./productInfo.ts";
import { useI18n } from "./i18n.tsx";
import { ACTION_LABELS, type Shortcuts, type ShortcutAction } from "./shortcuts.ts";

const TOPICS = [
    ["AI・料金・送信データ", "AI, fees and data sharing", "AIは任意のOpenAIサービスです。自身のAPIキーと従量料金への同意が必要です。キーはページのメモリだけに保持し、再読込で消えます。要求文・モード・選択対象の設定だけを送信し、画像や選択外文書は送りません。信頼できる中継を使用してください。提案はプレビューと差分を確認し、承認するまで文書を変更しません。生成後に文書を変更した場合は再提案が必要です。失敗時も料金が発生する場合があり、自動再試行しません。", "AI is an optional OpenAI service requiring your own API key and consent to usage fees. The key stays only in page memory and is cleared on reload. Only your prompt, mode and selected settings are sent, not images or other layers. Use a trusted backend. Review the preview and differences; the document changes only after approval. A project edit invalidates an older proposal. Failed requests may still incur fees; no automatic retry is made."],
    ["プロジェクト", "Projects", "新規作成で2D/3Dと空・基本・サンプルを選べます。同時に編集できる文書は1つです。", "Choose 2D or 3D and an empty, basic or sample project. One project is edited at a time."],
    ["パーティクル", "Particles", "Continuousは発生開始から連続生成、Burstは開始時に一括生成します。発生終了後も生成済み粒子は寿命まで残ります。", "Continuous emits from the start time; Burst emits once at the start. Existing particles remain alive after emission ends."],
    ["階層・ロック", "Hierarchy and locks", "親の位置・回転・スケール・色・透明度は子へ継承します。再親子化は現在時刻の見た目を維持します。祖先ロック中は編集できません。", "Children inherit transforms, color and opacity. Reparenting preserves the current world transform. An ancestor lock prevents editing."],
    ["マテリアル・Bloom", "Materials and Bloom", "色と透明度の独立した制御点を編集できます。寿命と空間グラデーションは乗算します。Normal・Additive・Multiplyを選択できます。Bloom強度は材質別、半径としきい値は共通です。", "Edit independent color and opacity stops. Lifetime and spatial gradients multiply. Choose Normal, Additive or Multiply. Bloom strength is per material; radius and threshold are shared."],
    ["タイムライン", "Timeline", "キーはLinearかStepで補間します。ドラッグだけスナップします。ループは終端を含まず、手動シークは終端を指定できます。停止は0秒へ戻ります。", "Keys use Linear or Step interpolation. Only dragging snaps. Loop playback excludes the end frame; manual seeking can reach it. Stop returns to zero."],
    ["ギズモ・Auto Key", "Gizmos and Auto Key", "WorldとParent Localは編集座標です。粒子のSimulation Spaceとは別です。Auto Keyは初期OFF。ONでは現在時刻のキーを追加・更新します。", "World and Parent Local are editing coordinates, separate from particle simulation space. Auto Key defaults off. When enabled, edits add or update keys at the current time."],
    ["保存と復元", "Saving and recovery", ".vcrは編集用の文書と全登録画像を保存します。ダウンロード方式は保存完了を利用者が確認して初めて保存済みになります。自動保存は明示保存ではなく、ブラウザのデータ消去で失われます。", ".vcr stores the editable document and all registered images. Download saves are marked saved only after your confirmation. Autosave is separate from explicit saving and can be lost if browser data is cleared."],
    ["プリセット・素材", "Presets and assets", "標準プリセットは2D50種・3D50種です。自作プリセットの保存と交換、PNG/JPEG/WebPの取込・画像編集に対応します。素材の出典と利用条件を確認してください。", "The library contains 50 2D and 50 3D presets. Save and exchange custom presets, import and edit PNG/JPEG/WebP images. Check the source and usage terms of imported assets."],
    ["出力と透過", "Export and transparency", "2DはPNG・PNG連番・スプライトシート、3DはJSONと使用画像ZIPに出力します。プレビュー補助背景は自動的に焼き込みません。加算・乗算は背景に依存し、単一PNGで全環境の見た目を完全再現できません。", "Export 2D PNGs, PNG sequences and sprite sheets, or 3D JSON with referenced images. Preview guides are not automatically baked in. Additive and Multiply depend on the background; one transparent PNG cannot reproduce every blend in every engine."],
    ["性能と品質", "Performance and quality", "軽量プレビューは表示負荷だけを下げ、保存設定・シミュレーション・最終出力を変更しません。GPU時間はCPU時間とは別です。", "Light preview reduces display cost without changing saved settings, simulation or final output. GPU time is separate from CPU time."],
] as const; // ユーザーデータを含まない両言語の原稿
const GUIDE = [
    ["新規作成でプロジェクトを作ります。編集中の文書は確認なしに置き換えません。", "Create a project from New project. The guide never replaces your work without confirmation."],
    ["プリセットLibraryで2D/3Dの見本を選び、プレビューを確認して適用します。", "Choose a matching preset in the library, preview it and apply it."],
    ["Hierarchyでレイヤーを選択します。複数選択時もPropertiesの編集対象はアクティブな1層です。", "Select a layer in Hierarchy. Properties edits the active layer even when several are selected."],
    ["Propertiesで寿命・速度・色などを変更します。Undoで戻せます。", "Change lifetime, speed or color in Properties. Undo restores the previous state."],
    ["再生して見た目を確認します。停止で0秒に戻り、一時停止では時刻を維持します。", "Play to preview. Stop returns to zero; pause keeps the current time."],
    ["Timelineで時間を移動します。秒・フレーム、ズーム、スクロールを使えます。", "Seek in the Timeline. Switch seconds/frames, zoom and scroll."],
    ["キーを追加し、Linear/Stepを選びます。Auto Keyは必要なときだけONにします。", "Add a key and choose Linear or Step. Enable Auto Key only when needed."],
    ["保存から.vcrへ明示保存します。ダウンロード方式では完了確認が必要です。", "Save explicitly to .vcr. Download mode requires your completion confirmation."],
    ["Exportでゲーム向けデータを作ります。出力は編集用.vcr保存とは別です。", "Use Export for game data. Exporting is separate from saving the editable .vcr project."],
] as const; // ガイドは説明だけを行い、文書を自動編集しない

////////////////////
// 検索可能な操作案内と再開可能な初心者ガイドを提供する。キー表示は現在の割当から取得する。
export function HelpCenter({ shortcuts, startGuide, completeGuide }: { shortcuts: Shortcuts; startGuide: boolean; completeGuide: () => void }) {
    const { language, t } = useI18n(), en = language === "en"; // 原稿と日付・数値の言語は共通
    const [query, setQuery] = useState(""), [step, setStep] = useState<number | null>(startGuide ? 0 : null); // 一時表示状態
    const topics = TOPICS.filter((topic) => topic.join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase())); // 日本語・英語の両方で検索
    return <><h1>{t("ヘルプ／ガイド")}</h1><button onClick={() => setStep(0)}>{t("ガイドを開始")}</button>
        {step !== null && <section aria-label={t("初心者ガイド")}><h2>{t("初心者ガイド")} {step + 1} / {GUIDE.length}</h2><p>{GUIDE[step]?.[en ? 1 : 0]}</p>
            <button disabled={step === 0} onClick={() => setStep(step - 1)}>{t("前へ")}</button><button onClick={() => { if (step + 1 === GUIDE.length) { setStep(null); completeGuide(); } else setStep(step + 1); }}>{step + 1 === GUIDE.length ? t("ガイドを終了") : t("次へ")}</button>
            <button onClick={() => { setStep(null); completeGuide(); }}>{t("ガイドを終了")}</button></section>}
        <p>VFXCraft {APP_VERSION} — {en?"candidate build":"候補ビルド"}</p>
        <label>{t("ヘルプを検索")}<input value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {!topics.length && <p>{t("検索結果はありません。")}</p>}{topics.map((topic) => <section key={topic[1]}><h2>{topic[en ? 1 : 0]}</h2><p>{topic[en ? 3 : 2]}</p></section>)}
        <section><h2>{t("現在のショートカット")}</h2><table><tbody>{(Object.keys(shortcuts) as ShortcutAction[]).map((id) => <tr key={id}><th>{t(ACTION_LABELS[id])}</th><td>{shortcuts[id].join(" / ") || "—"}</td></tr>)}</tbody></table></section>
    </>;
}
