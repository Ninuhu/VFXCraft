import type { Asset, Preset } from "../../core/document/model.ts";
import { validatePreset } from "../../core/document/validateDocument.ts";
import { readPreset, writePreset, type PresetBundle } from "../../core/presets/presetArchive.ts";
import { imageHash } from "../projectFiles/assetManagement.ts";
import type { ProjectFileFlow } from "../projectFiles/projectFileFlow.ts";
import { verifyBrowserImage } from "../projectFiles/browserProjectFiles.ts";

type LibraryRecord = { id: string; archive: Blob }; // 完成したプリセットと素材を一レコードで保持
const DATABASE = "vfxcraft-preset-library"; // T11の復元候補ストアを更新しない

////////////////////
// 共通Libraryは操作ごとに接続を所有し、アップグレード時にも閉じる。
async function openLibrary(): Promise<IDBDatabase> {
    return new Promise((resolve,reject) => {
        let rejected = false; // blocked後の遅延成功を利用せず接続を解放する
        const request = indexedDB.open(DATABASE,1);
        request.onupgradeneeded = () => request.result.createObjectStore("presets",{ keyPath: "id" });
        request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); if (rejected) request.result.close(); else resolve(request.result); };
        request.onerror = () => reject(request.error);
        request.onblocked = () => { rejected = true; reject(new Error("共通Libraryが他のタブで使用中です。")); };
    });
}

////////////////////
// 成功はトランザクション完了で判断し、失敗で以前のデータを失わない。
async function libraryOperation(write: boolean, operation: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
    const database = await openLibrary();
    try {
        return await new Promise((resolve,reject) => {
            const transaction = database.transaction("presets",write ? "readwrite" : "readonly");
            const request = operation(transaction.objectStore("presets"));
            transaction.oncomplete = () => resolve(request.result as unknown);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error ?? new Error("Library操作を中断しました。"));
        });
    } finally { database.close(); }
}

////////////////////
// 共通保存はプロジェクトのUndoと保存済み位置に通知しない。更新は既存IDへの明示putだけ。
export async function saveLibrary(bundle: PresetBundle): Promise<void> {
    const archive = await writePreset(bundle,verifyBrowserImage);
    await libraryOperation(true,(store) => store.put({ id: bundle.preset.id.toLowerCase(), archive } satisfies LibraryRecord));
}

////////////////////
// 候補の一部が破損しても他のLibrary項目を読み出し、理由をUIへ返す。
export async function loadLibrary(): Promise<{ bundles: PresetBundle[]; errors: string[] }> {
    const records = await libraryOperation(false,(store) => store.getAll());
    const bundles: PresetBundle[] = [], errors: string[] = [];
    if (!Array.isArray(records)) throw new Error("Libraryデータが不正です。");
    for (const record of records as unknown[]) {
        try {
            if (!record || typeof record !== "object" || !("archive" in record) || !(record.archive instanceof Blob) || !("id" in record) || typeof record.id !== "string")
                throw new Error("Library候補情報が破損しています。");
            const bundle = await readPreset(record.archive,verifyBrowserImage);
            if (bundle.preset.id.toLowerCase() !== record.id.toLowerCase()) throw new Error("LibraryのIDが一致しません。");
            bundles.push(bundle);
        } catch (error) { errors.push(error instanceof Error ? error.message : "Libraryを読み込めませんでした。"); }
    }
    return { bundles,errors };
}

////////////////////
// 共通Libraryの削除はUIの確認後にだけ呼ぶ。プロジェクト内のコピーは削除しない。
export async function removeLibrary(id: string): Promise<void> { await libraryOperation(true,(store) => store.delete(id.toLowerCase())); }

////////////////////
// 適用・プロジェクト内保存の前に素材IDを解決する。ハッシュが一致する既存画像だけを共有する。
export async function preparePreset(flow: ProjectFileFlow, bundle: PresetBundle): Promise<PresetBundle> {
    const before = flow.history.snapshot; // 検証中の編集を失わない
    const preset = validatePreset(bundle.preset), remap = new Map<string,string>(), images = new Map<string,Blob>();
    const byHash = new Map<string,{ asset: Asset; image: Blob }>();
    for (const asset of before.project.assets) { const image = flow.getImage(asset.id); if (image) byHash.set(await imageHash(image),{ asset,image }); }
    const assets: Asset[] = [];
    for (const asset of preset.template.assets) {
        const image = bundle.images.get(asset.id.toLowerCase());
        if (!image) throw new Error("プリセットの画像がありません: " + asset.name);
        await verifyBrowserImage(image,asset);
        const hash = await imageHash(image), existing = byHash.get(hash);
        const next = existing?.asset ?? { ...asset, id: crypto.randomUUID() };
        remap.set(asset.id.toLowerCase(),next.id);
        if (!assets.some((item) => item.id === next.id)) assets.push(next);
        images.set(next.id.toLowerCase(),existing?.image ?? image);
        if (!existing) byHash.set(hash,{ asset: next,image }); // 同じプリセット内の重複も再利用
    }
    if (before !== flow.history.snapshot) throw new Error("プリセット準備中に編集が追加されました。再試行してください。");
    return { preset: validatePreset({ ...preset, template: { ...preset.template, assets,
        materials: preset.template.materials.map((item) => ({ ...item, textureAssetId: item.textureAssetId ? remap.get(item.textureAssetId.toLowerCase())! : null })) },
        requiredAssetIds: assets.map((asset) => asset.id) }), images };
}

////////////////////
// プロジェクト内保存は素材登録とプリセット更新を一つの履歴にまとめる。
export function storeProjectPreset(flow: ProjectFileFlow, bundle: PresetBundle): void {
    const known = new Set(flow.history.preview.assets.map((asset) => asset.id.toLowerCase()));
    const commands = bundle.preset.template.assets.filter((asset) => !known.has(asset.id.toLowerCase())).map((asset) => ({ kind: "asset.add" as const, asset }));
    flow.history.execute({ kind: "edit.batch", commands: [...commands,{ kind: "preset.store", preset: bundle.preset }] });
    for (const [id,image] of bundle.images) flow.rememberImage(id,image);
}

////////////////////
// 現在文書の画像所有者からプリセット専用の参照マップを固定する。
export function bundleFor(flow: ProjectFileFlow, preset: Preset): PresetBundle {
    const images = new Map<string,Blob>();
    for (const asset of preset.template.assets) { const image = flow.getImage(asset.id); if (!image) throw new Error("画像素材がありません。"); images.set(asset.id.toLowerCase(),image); }
    return { preset,images };
}
