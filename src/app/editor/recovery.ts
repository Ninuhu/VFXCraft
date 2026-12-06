import { APP_VERSION } from "./productInfo.ts";
import type { ProjectFileFlow } from "../projectFiles/projectFileFlow.ts";
import { readVcr, REVIEW_VCR_LIMITS, writeVcr, type VerifyImage } from "../../core/persistence/vcrArchive.ts";

export type RecoveryEntry = { id: string; name: string; savedAt: number; archive: Blob;
    projectId?: string; mode?: "2d" | "3d"; sessionId?: string; sequence?: number };
export type RecoveryListing = { entries: RecoveryEntry[]; invalidCount: number };
export type InvalidRecoveryEntry = { store: "snapshots" | "generations"; key: IDBValidKey; stamp: string; bytes: number | null };
export type RecoveryManagementListing = RecoveryListing & { invalidEntries: InvalidRecoveryEntry[] };
const DATABASE = "vfxcraft-project-recovery"; // T01検証用DBと分離する
const LEGACY_STORE = "snapshots"; // T10の候補を削除・上書きせず読む
const STORE = "generations"; // タブ・世代ごとに独立した完成済みアーカイブ
const SESSION_ID = crypto.randomUUID(); // 別タブ・再起動後も衝突しない識別子
let sequence = 0; // 同一タブでは時計が戻っても取得順を識別できる
let databaseOpening: Promise<IDBDatabase> | undefined; // 再マウントの同時接続要求をまとめる

////////////////////
// 自動保存も既存シリアライズを通す。文書とBlob参照は最初のawaitより前に固定する。
export async function recoverySnapshot(flow: ProjectFileFlow, verify: VerifyImage): Promise<RecoveryEntry> {
    const project = flow.history.snapshot.project; // 確定状態のみ。ドラッグ候補は含めない
    const currentSequence = ++sequence; // 保存の完了順と独立した世代番号
    const savedAt = Date.now(); // 表示用日時。別タブの更新優先度には使わない
    const images = new Map<string, Blob>(); // Blob本体は複製しない
    for (const asset of project.assets) {
        const image = flow.getImage(asset.id); // 未使用の登録画像も復元対象
        if (!image) throw new Error("自動保存に必要な画像がありません: " + asset.name);
        images.set(asset.id.toLowerCase(), image);
    }
    return { id: SESSION_ID + ":" + currentSequence, projectId: project.id, mode: project.mode,
        sessionId: SESSION_ID, sequence: currentSequence, name: project.name, savedAt,
        archive: await writeVcr({ project, images }, REVIEW_VCR_LIMITS, verify, APP_VERSION) };
}

////////////////////
// DB内のメタデータも外部入力として確認し、一つの不正候補で一覧を停止しない。
export function isRecoveryEntry(input: unknown): input is RecoveryEntry {
    if (!input || typeof input !== "object") return false;
    const value = input as Record<string, unknown>; // アーカイブ本体は選択時に厳格検証
    return typeof value.id === "string" && value.id.length > 0 && typeof value.name === "string"
        && typeof value.savedAt === "number" && Number.isSafeInteger(value.savedAt) && value.savedAt >= 0
        && value.archive instanceof Blob && value.archive.size > 0 && value.archive.size <= REVIEW_VCR_LIMITS.archiveBytes
        && (value.projectId === undefined || typeof value.projectId === "string")
        && (value.mode === undefined || value.mode === "2d" || value.mode === "3d")
        && (value.sessionId === undefined || typeof value.sessionId === "string")
        && (value.sequence === undefined || typeof value.sequence === "number" && Number.isSafeInteger(value.sequence) && value.sequence > 0);
}

////////////////////
// 復元は通常読込と同じ完全検証後に返す。候補の取り違えも拒否する。
export async function readRecovery(entry: RecoveryEntry, verify: VerifyImage) {
    if (!isRecoveryEntry(entry)) throw new Error("復元データの情報が破損しています。");
    const loaded = await readVcr(entry.archive, REVIEW_VCR_LIMITS, verify); // 文書・画像・参照を検証
    if (loaded.project.id !== (entry.projectId ?? entry.id) || entry.mode && loaded.project.mode !== entry.mode)
        throw new Error("復元候補とプロジェクト情報が一致しません。");
    return loaded;
}

////////////////////
// 接続は処理単位で所有する。blocked後の遅延成功と版更新でも接続を残さない。
async function openDatabase(): Promise<IDBDatabase> {
    if (databaseOpening) return databaseOpening;
    const request = indexedDB.open(DATABASE, 2); // 同期的なアクセス拒否はキャッシュしない
    databaseOpening = new Promise((resolve, reject) => {
        let rejected = false; // blocked後に成功しても利用しない
        request.onupgradeneeded = () => {
            const db = request.result; // 追加ストアだけを作る非破壊移行
            if (!db.objectStoreNames.contains(LEGACY_STORE)) db.createObjectStore(LEGACY_STORE, { keyPath: "id" });
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
        };
        request.onsuccess = () => {
            databaseOpening = undefined;
            const db = request.result; // 他タブの版更新を妨げない
            db.onversionchange = () => db.close();
            if (rejected) db.close(); else resolve(db);
        };
        request.onerror = () => { databaseOpening = undefined; reject(request.error); };
        // blockedでもnative要求は取消不能。解放まで同じ拒否を共有し、後続要求の永久待機を防ぐ。
        request.onblocked = () => { rejected = true; reject(new Error("自動保存DBの更新が他のタブで保留されています。他のVFXCraftタブを閉じて再試行してください。")); };
    });
    return databaseOpening;
}

////////////////////
// 完成した文書・画像を一レコードの原子トランザクションで追加する。既存世代は消さない。
export async function storeRecovery(entry: RecoveryEntry): Promise<void> {
    if (!isRecoveryEntry(entry)) throw new Error("自動保存データが不正です。");
    const db = await openDatabase(); // 成功・失敗ともfinallyで解放
    try {
        await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction(STORE, "readwrite"); // 失敗で以前の正常世代を失わない
            transaction.objectStore(STORE).add(entry); // 同じIDの上書きも許可しない
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error ?? new Error("自動保存を中断しました。"));
            transaction.onerror = () => reject(transaction.error ?? new Error("自動保存に失敗しました。"));
        });
    } finally { db.close(); }
}

////////////////////
// 管理対象ストアと主キーを同じreadonlyトランザクションで読み、文書本体は展開しない。
async function recoveryRecords(): Promise<{ store: InvalidRecoveryEntry["store"]; key: IDBValidKey; value: unknown }[]> {
    const db = await openDatabase(); // 一覧はアーカイブを展開しない
    try {
        return await new Promise<{ store: InvalidRecoveryEntry["store"]; key: IDBValidKey; value: unknown }[]>((resolve, reject) => {
            const transaction = db.transaction([LEGACY_STORE, STORE], "readonly"); // 同じ時点の二ストア
            const legacy = transaction.objectStore(LEGACY_STORE).getAll(), current = transaction.objectStore(STORE).getAll(); // v1互換
            const legacyKeys = transaction.objectStore(LEGACY_STORE).getAllKeys(), currentKeys = transaction.objectStore(STORE).getAllKeys(); // getAllと同じ主キー順
            transaction.oncomplete = () => resolve([
                ...(legacy.result as unknown[]).map((value, index) => ({ store: LEGACY_STORE as InvalidRecoveryEntry["store"], key: legacyKeys.result[index]!, value })),
                ...(current.result as unknown[]).map((value, index) => ({ store: STORE as InvalidRecoveryEntry["store"], key: currentKeys.result[index]!, value })),
            ]);
            transaction.onabort = () => reject(transaction.error ?? new Error("復元候補の読込を中断しました。"));
            transaction.onerror = () => reject(transaction.error);
        });
    } finally { db.close(); }
}

////////////////////
// 破損したメタデータの変更だけを照合する。Blob全量・任意の入れ子・秘密をUIへ展開しない。
function invalidRecoveryStamp(value: unknown): string {
    if (!value || typeof value !== "object") return typeof value;
    const data = value as Record<string, unknown>; // IndexedDBからの外部入力
    const scalar = (item: unknown) => typeof item === "string" ? ["string", item.length, item.slice(0, 256), item.slice(-256)]
        : typeof item === "number" ? ["number", String(item)] : [typeof item]; // 非有限値も区別する
    return JSON.stringify([Object.keys(data).length, ...["name", "savedAt", "projectId", "sessionId", "sequence", "mode"].map((key) => scalar(data[key])),
        data.archive instanceof Blob ? ["blob", data.archive.size, data.archive.type] : scalar(data.archive)]);
}

////////////////////
// 正常メタデータと破損メタデータの削除対象を分離し、未知の本文は表示しない。
export async function listRecoveryManagement(): Promise<RecoveryManagementListing> {
    const records = await recoveryRecords(), entries = records.map((record) => record.value).filter(isRecoveryEntry); // 正常性は既存検証を再利用
    entries.sort((a, b) => b.savedAt - a.savedAt || (a.sessionId === b.sessionId ? (b.sequence ?? 0) - (a.sequence ?? 0) : 0) || a.id.localeCompare(b.id));
    const invalidEntries = records.filter((record) => !isRecoveryEntry(record.value)).map((record) => ({ store: record.store, key: record.key, stamp: invalidRecoveryStamp(record.value),
        bytes: record.value && typeof record.value === "object" && "archive" in record.value && record.value.archive instanceof Blob ? record.value.archive.size : null }));
    return { entries, invalidEntries, invalidCount: invalidEntries.length };
}

////////////////////
// 既存呼出元の一覧APIと、破損レコードを自動削除しない挙動を維持する。
export async function listRecoveryReport(): Promise<RecoveryListing> {
    const result = await listRecoveryManagement(); return { entries: result.entries, invalidCount: result.invalidCount };
}

////////////////////
// 既存の一覧利用者向けAPIを維持する。
export async function listRecovery(): Promise<RecoveryEntry[]> { return (await listRecoveryReport()).entries; }

export type RecoveryGroup = { projectId: string; entries: RecoveryEntry[]; bytes: number; overLimit: number };
////////////////////
// 上限は削除命令ではなく警告にだけ使う。旧候補は個別IDで区別する。
export function groupRecovery(entries: readonly RecoveryEntry[], limit: number): RecoveryGroup[] {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000) throw new Error("復元候補の警告件数が不正です。");
    const groups = new Map<string, RecoveryEntry[]>(); // 同じプロジェクトの複数タブ・世代をまとめる
    for (const entry of entries) {
        const key = entry.projectId ?? entry.id; // 旧版はプロジェクトIDを候補IDに保持
        const group = groups.get(key) ?? []; group.push(entry); groups.set(key, group);
    }
    return [...groups].map(([projectId, items]) => {
        const sorted = [...items].sort((a, b) => b.savedAt - a.savedAt || (b.sequence ?? 0) - (a.sequence ?? 0) || a.id.localeCompare(b.id)); // 入力順を変更しない
        return { projectId, entries: sorted, bytes: sorted.reduce((sum, entry) => sum + entry.archive.size, 0), overLimit: Math.max(0, sorted.length - limit) };
    });
}

////////////////////
// 明示確認された世代だけを一つのトランザクションで削除する。他のプロジェクト・DBは触らない。
export async function deleteRecoveryEntries(entries: readonly RecoveryEntry[]): Promise<void> {
    if (entries.length === 0) return;
    if (entries.some((entry) => !isRecoveryEntry(entry))) throw new Error("削除する復元候補が不正です。");
    const db = await openDatabase(); // 接続の所有者は本操作
    try {
        await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction([LEGACY_STORE, STORE], "readwrite"); // 途中の失敗は全削除をロールバック
            for (const entry of entries) {
                for (const storeName of [LEGACY_STORE, STORE]) {
                    const store = transaction.objectStore(storeName), request = store.get(entry.id); // 旧・新ストアの同一IDは内容照合して保護
                    request.onsuccess = () => {
                        const current: unknown = request.result; // 一覧取得後に置換された旧世代を削除しない
                        if (current === undefined) return;
                        if (!isRecoveryEntry(current) || current.savedAt !== entry.savedAt || current.archive.size !== entry.archive.size
                            || current.projectId !== entry.projectId || current.sessionId !== entry.sessionId || current.sequence !== entry.sequence) {
                            transaction.abort(); return;
                        }
                        store.delete(entry.id);
                    };
                }
            }
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error ?? new Error("復元候補が変更されたため削除を中止しました。一覧を再読込してください。"));
            transaction.onerror = () => reject(transaction.error ?? new Error("復元候補を削除できませんでした。"));
        });
    } finally { db.close(); }
}

////////////////////
// 破損候補の明示削除。現在正常になった記録や、確認後に情報が変わった記録は絶対に削除しない。
export async function deleteInvalidRecoveryEntries(entries: readonly InvalidRecoveryEntry[]): Promise<void> {
    if (!entries.length) return;
    if (entries.some((entry) => ![LEGACY_STORE, STORE].includes(entry.store) || typeof entry.stamp !== "string")) throw new Error("削除対象が不正です。");
    for (const entry of entries) indexedDB.cmp(entry.key, entry.key); // 無効キーは書込トランザクションの開始前に拒否する
    const db = await openDatabase(); // このDBの二ストア以外へはアクセスしない
    try {
        await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction([LEGACY_STORE, STORE], "readwrite"); // 一部だけの削除は残さない
            for (const entry of entries) {
                const store = transaction.objectStore(entry.store), request = store.get(entry.key);
                request.onsuccess = () => {
                    const current: unknown = request.result;
                    if (current === undefined) return;
                    if (isRecoveryEntry(current) || invalidRecoveryStamp(current) !== entry.stamp) { transaction.abort(); return; }
                    store.delete(entry.key);
                };
            }
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error ?? new Error("候補が変更されたため削除を中止しました。"));
            transaction.onerror = () => reject(transaction.error ?? new Error("破損候補を削除できませんでした。"));
        });
    } finally { db.close(); }
}
