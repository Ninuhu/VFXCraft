import { APP_VERSION } from "../productInfo.ts";
import { BlobReader, BlobWriter, ZipReader, ZipWriter } from "@zip.js/zip.js";
import type { Preset } from "../document/model.ts";
import { validatePreset } from "../document/validateDocument.ts";
import { extractZipEntry, readVcr, writeVcr, REVIEW_VCR_LIMITS, type VerifyImage } from "../persistence/vcrArchive.ts";

export type PresetBundle = { preset: Preset; images: ReadonlyMap<string, Blob> };
export const PRESET_FORMAT_VERSION = 1; // 編集文書の論理版と独立した交換コンテナ版

////////////////////
// manifest.jsonと厳格検証付きtemplate.vcrを同梱する。画像とキーは既存保存契約を再利用する。
export async function writePreset(bundle: PresetBundle, verify: VerifyImage): Promise<Blob> {
    const preset = validatePreset(bundle.preset), { template, ...metadata } = preset; // 呼出元のデータを変更しない
    const file = await writeVcr({ project: template, images: bundle.images }, REVIEW_VCR_LIMITS, verify, APP_VERSION);
    const manifest = new Blob([JSON.stringify({ format: "VFXCraftPreset",version: PRESET_FORMAT_VERSION,preset: metadata })]); // 読込側と同じ外側容量契約
    if (manifest.size > REVIEW_VCR_LIMITS.jsonBytes || manifest.size + file.size > REVIEW_VCR_LIMITS.totalBytes) throw new RangeError("プリセットのJSONまたは展開容量が上限を超えています。");
    const writer = new ZipWriter(new BlobWriter("application/zip"), { level: 0, useWebWorkers: false });
    try {
        await writer.add("manifest.json", new BlobReader(manifest));
        await writer.add("template.vcr", new BlobReader(file));
    } catch (error) { await writer.close(); throw error; }
    const archive = await writer.close(); // 未完成ファイルは公開しない
    if (archive.size > REVIEW_VCR_LIMITS.archiveBytes) throw new RangeError("プリセット容量が上限を超えています。");
    return archive;
}

////////////////////
// 外側・内側両方のCRC・サイズ・パス・画像・文書参照を検証してから返す。
export async function readPreset(file: Blob, verify: VerifyImage): Promise<PresetBundle> {
    if (file.size > REVIEW_VCR_LIMITS.archiveBytes) throw new RangeError("プリセット容量が上限を超えています。");
    const reader = new ZipReader(new BlobReader(file), { strictness: "strict", filenameValidation: "strict", checkCrc32: true, useWebWorkers: false });
    try {
        const entries = new Map<string, Blob>(); let total = 0; // 許可した二つのパス以外は拒否
        for await (const entry of reader.getEntriesGenerator()) {
            if (entry.directory || entry.encrypted || entries.has(entry.filename) || !["manifest.json", "template.vcr"].includes(entry.filename) || entries.size >= 2)
                throw new RangeError("不正なプリセットZIPエントリです。");
            const limit = entry.filename === "manifest.json" ? REVIEW_VCR_LIMITS.jsonBytes : REVIEW_VCR_LIMITS.totalBytes;
            const blob = await extractZipEntry(entry, limit); total += blob.size;
            if (total > REVIEW_VCR_LIMITS.totalBytes) throw new RangeError("プリセット展開容量が上限を超えています。");
            entries.set(entry.filename, blob);
        }
        if (entries.size !== 2) throw new RangeError("プリセットの必須ファイルがありません。");
        const manifest: unknown = JSON.parse(await entries.get("manifest.json")!.text());
        if (!manifest || typeof manifest !== "object" || !("format" in manifest) || manifest.format !== "VFXCraftPreset"
            || !("version" in manifest) || manifest.version !== PRESET_FORMAT_VERSION || !("preset" in manifest)
            || Object.keys(manifest).some((key) => !["format", "version", "preset"].includes(key)) || !manifest.preset || typeof manifest.preset !== "object")
            throw new RangeError("未対応または不正なプリセット形式です。");
        const loaded = await readVcr(entries.get("template.vcr")!, REVIEW_VCR_LIMITS, verify);
        return { preset: validatePreset({ ...manifest.preset, template: loaded.project }), images: loaded.images };
    } finally { await reader.close(); }
}
