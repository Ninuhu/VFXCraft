import { useEffect, useState } from "react";
import { deleteInvalidRecoveryEntries, deleteRecoveryEntries, groupRecovery, listRecoveryManagement, readRecovery, type InvalidRecoveryEntry, type RecoveryEntry } from "./recovery.ts";
import type { Language } from "./productSettings.ts";
import { verifyBrowserImage } from "../projectFiles/browserProjectFiles.ts";

////////////////////
// 自動削除は行わず、明示選択と確認によりアプリ所有の復元世代だけを整理する。
export function RecoverySettingsPanel({ language, limit, confirm, report, restore }: {
    language: Language; limit: number; confirm: (title: string, choices: readonly string[]) => Promise<number>; report: (error: unknown) => void;
    restore: (entry: RecoveryEntry) => Promise<void>;
}) {
    const [entries, setEntries] = useState<RecoveryEntry[]>([]), [selected, setSelected] = useState<Set<string>>(new Set()); // 選択は保存しない
    const [invalid, setInvalid] = useState<InvalidRecoveryEntry[]>([]), [invalidSelected, setInvalidSelected] = useState<Set<number>>(new Set()); // 破損メタデータは別に明示選択する
    const [checks, setChecks] = useState<ReadonlyMap<string, "valid" | "corrupt">>(new Map()); // アーカイブを未検証のまま正常と断定しない
    const [busy, setBusy] = useState(false), [estimatedBytes, setEstimatedBytes] = useState<number | null>(null), [quota, setQuota] = useState<number | null>(null); // ブラウザ推定とアプリ計算を区別
    const en = language === "en", locale = en ? "en-US" : "ja-JP", groups = groupRecovery(entries, limit); // 保存順と表示言語を分離
    ////////////////////
    // 候補情報だけを読み、画像や文書を全件展開しない。
    async function refresh() {
        const result = await listRecoveryManagement(); setEntries(result.entries); setInvalid(result.invalidEntries); setSelected(new Set()); setInvalidSelected(new Set()); setChecks(new Map());
    }
    useEffect(() => {
        let disposed = false; // 遅延読込でアンマウント後に表示しない
        void listRecoveryManagement().then((result) => { if (!disposed) { setEntries(result.entries); setInvalid(result.invalidEntries); } }).catch(report);
        void navigator.storage?.estimate?.().then((estimate) => { if (!disposed) { if (typeof estimate.usage === "number") setEstimatedBytes(estimate.usage); if (typeof estimate.quota === "number") setQuota(estimate.quota); } }).catch(() => {});
        return () => { disposed = true; };
    }, [report]);
    ////////////////////
    // 確認ダイアログ中に選択が変化しても、確認対象を追加しない。
    async function remove() {
        const targets = entries.filter((entry) => selected.has(entry.id)); // 固定した候補だけを削除
        if (!targets.length || busy) return;
        setBusy(true);
        try {
            const lines = targets.map((entry) => `${entry.name} — ${new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium" }).format(entry.savedAt)} — ${checks.get(entry.id) ?? (en ? "archive not yet validated" : "アーカイブ未検証")}`);
            if (await confirm((en ? `Permanently delete these ${targets.length} recovery generations?\n` : `次の復元候補${targets.length}件を完全に削除しますか。\n`) + lines.join("\n"), [en ? "Delete selected generations" : "選択した候補を削除"]) !== 0) return;
            await deleteRecoveryEntries(targets); await refresh();
        } catch (error) { report(error); } finally { setBusy(false); }
    }
    ////////////////////
    // メタデータ破損の削除は別の確認へ分離し、正常な候補が混入する余地をなくす。
    async function removeInvalid() {
        const targets = invalid.filter((_, index) => invalidSelected.has(index));
        if (!targets.length || busy) return;
        setBusy(true);
        try {
            if (await confirm(en ? `Delete ${targets.length} damaged metadata records only? Valid candidates and the current project will be retained.` : `メタデータが破損した候補${targets.length}件だけを削除しますか。正常な候補と現在の文書は保持します。`, [en ? "Delete damaged records" : "破損候補だけを削除"]) !== 0) return;
            await deleteInvalidRecoveryEntries(targets); await refresh();
        } catch (error) { report(error); } finally { setBusy(false); }
    }
    ////////////////////
    // 検証・復元を同時に走らせない。失敗しても候補や編集中文書を削除しない。
    async function inspect(entry: RecoveryEntry, shouldRestore: boolean) {
        if (busy) return; setBusy(true);
        try {
            if (shouldRestore) await restore(entry);
            else { await readRecovery(entry, verifyBrowserImage); setChecks((current) => new Map(current).set(entry.id, "valid")); }
        } catch (error) { if (!shouldRestore) setChecks((current) => new Map(current).set(entry.id, "corrupt")); report(error); }
        finally { setBusy(false); }
    }
    return <fieldset id="recovery-preferences"><legend>{en ? "Recovery storage" : "復元データ管理"}</legend>
        <p>{en ? "No generations are deleted automatically. Exceeding the threshold only displays a warning." : "警告件数を超えても自動削除しません。不要な候補を選択して整理してください。"}</p>
        <p>{en ? "Known recovery archive bytes" : "復元アーカイブの既知バイト数"}: {new Intl.NumberFormat(locale).format(groups.reduce((sum, group) => sum + group.bytes, 0) + invalid.reduce((sum, entry) => sum + (entry.bytes ?? 0), 0))}<br />
            {en ? "Candidates / damaged metadata" : "候補数 / メタデータ破損"}: {entries.length} / {invalid.length}<br />
            {en ? "Estimated storage for this origin (all app data)" : "このオリジン全体の推定使用量（他のアプリデータも含む）"}: {estimatedBytes === null ? (en ? "Unavailable" : "取得不可") : new Intl.NumberFormat(locale).format(estimatedBytes)}<br />
            {en ? "Estimated origin quota" : "オリジンの推定割当量"}: {quota === null ? (en ? "Unavailable" : "取得不可") : new Intl.NumberFormat(locale).format(quota)}</p>
        {invalid.length > 0 && <section><p role="alert">{en ? `${invalid.length} damaged metadata records are isolated. Unknown data sizes are not included in the known byte total.` : `${invalid.length}件の破損メタデータを隔離しています。容量が不明なデータは既知バイト数に含めません。`}</p>
            {invalid.map((entry, index) => <label key={index}><input type="checkbox" disabled={busy} checked={invalidSelected.has(index)} onChange={(event) => {
                const next = new Set(invalidSelected); if (event.target.checked) next.add(index); else next.delete(index); setInvalidSelected(next);
            }} />{en ? "Damaged metadata record" : "破損メタデータ候補"} {index + 1} ({entry.store}) — {entry.bytes === null ? (en ? "size unknown" : "容量不明") : entry.bytes + " B"}</label>)}
            <button disabled={busy || !invalidSelected.size} onClick={() => void removeInvalid()}>{en ? "Delete selected damaged records" : "選択した破損候補を削除"} ({invalidSelected.size})</button></section>}
        <button disabled={busy} onClick={() => void refresh().catch(report)}>{en ? "Refresh list" : "一覧を再読込"}</button>
        <button disabled={busy || !selected.size} onClick={() => void remove()}>{en ? "Delete selected" : "選択した候補を削除"} ({selected.size})</button>
        {groups.map((group) => <details key={group.projectId} open><summary>{group.entries[0]?.name} ({group.entries.length})</summary>
            <p>{en ? "Project archive bytes" : "プロジェクトのアーカイブ容量"}: {new Intl.NumberFormat(locale).format(group.bytes)} B</p>
            {group.overLimit > 0 && <p role="status">{en ? `${group.overLimit} generations above the warning threshold. All are retained.` : `警告件数を${group.overLimit}件超過しています。すべて保持しています。`}</p>}
            <button disabled={busy || !group.overLimit} onClick={() => setSelected(new Set(group.entries.slice(limit).map((entry) => entry.id)))}>{en ? "Select generations older than threshold" : "警告件数より古い候補を選択"}</button>
            {group.entries.map((entry) => <div key={entry.id}><label><input disabled={busy} type="checkbox" checked={selected.has(entry.id)} onChange={(event) => {
                const next = new Set(selected); if (event.target.checked) next.add(entry.id); else next.delete(entry.id); setSelected(next);
            }} /><span>{entry.mode?.toUpperCase() ?? "—"} {new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium" }).format(entry.savedAt)} / {new Intl.NumberFormat(locale).format(entry.archive.size)} B<br />
                {en ? "Generation / tab" : "世代 / タブ"}: {entry.sequence ?? "—"} / {entry.sessionId ?? (en ? "Legacy" : "旧版")} / {checks.get(entry.id) === "valid" ? (en ? "validated" : "検証済み") : checks.get(entry.id) === "corrupt" ? (en ? "corrupt archive" : "アーカイブ破損") : (en ? "not validated" : "未検証")}</span></label>
                <button disabled={busy} onClick={() => void inspect(entry, false)}>{en ? "Validate archive" : "アーカイブを検証"}</button>
                <button disabled={busy || checks.get(entry.id) === "corrupt"} onClick={() => void inspect(entry, true)}>{en ? "Restore this generation" : "この世代を復元"}</button></div>)}
        </details>)}
    </fieldset>;
}
