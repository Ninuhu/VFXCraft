import { Component, type ReactNode } from "react";
import { LanguageContext } from "./i18n.tsx";

/** パネルだけを再起動し、親が所有する編集中文書・履歴を保持する障害境界。 */
export class PanelErrorBoundary extends Component<{ children: ReactNode; report: (error: unknown) => void }, { failed: boolean }> {
    public static contextType = LanguageContext; // 復帰画面も現在の表示言語を使う
    public declare context: React.ContextType<typeof LanguageContext>;
    public override state = { failed: false }; // 例外本文やスタックを保存しない
    ////////////////////
    // 子の描画例外をパネル単位で隔離する。
    public static getDerivedStateFromError() { return { failed: true }; }
    ////////////////////
    // 技術詳細をコピー対象へ混入させず、親へ安全な通知経路を使って報告する。
    public override componentDidCatch(error: Error) { this.props.report(error); }
    ////////////////////
    // 復帰ではパネルのGPU・入力資源だけを再生成し、プロジェクトは置き換えない。
    public override render() {
        const en = this.context === "en"; // Reactの全体再起動はしない
        return this.state.failed ? <section role="alert"><p>{en ? "This panel stopped. Your project is retained." : "このパネルを停止しました。編集中の文書は保持しています。"}</p>
            <button onClick={() => this.setState({ failed: false })}>{en ? "Retry panel" : "パネルを再試行"}</button></section> : this.props.children;
    }
}
