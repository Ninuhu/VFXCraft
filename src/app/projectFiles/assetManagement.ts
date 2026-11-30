import type { Project } from "../../core/document/model.ts";
import { REVIEW_VCR_LIMITS, type VerifyImage } from "../../core/persistence/vcrArchive.ts";
import type { ProjectFileFlow } from "./projectFileFlow.ts";
import { importProjectImage } from "./projectImages.ts";
export { imageHash } from "./imageHash.ts";

////////////////////
// プロジェクト内と内蔵プリセットの参照を列挙し、削除前の確認情報にする。
export function assetUsage(project: Project, assetId: string): string[] {
    const names: string[] = []; // 共通Libraryは別領域なので対象に含めない
    const inspect = (document: Project, prefix: string) => {
        const materials = new Set(document.materials.filter((item) => item.textureAssetId?.toLowerCase() === assetId.toLowerCase()).map((item) => item.id));
        const emitters = new Set(document.emitters.filter((item) => materials.has(item.materialId)).map((item) => item.id));
        for (const layer of document.layers) if (layer.content.kind === "emitter" && emitters.has(layer.content.emitterId)) names.push(prefix + layer.name);
        if (materials.size && !emitters.size) names.push(prefix + "未使用マテリアル");
    };
    inspect(project, "レイヤー: ");
    for (const preset of project.presets ?? []) if (preset.requiredAssetIds.some((id) => id.toLowerCase() === assetId.toLowerCase())) {
        names.push("プリセット: " + preset.name); inspect(preset.template, preset.name + "/");
    }
    return names;
}

export type ImageEdit = { x: number; y: number; width: number; height: number; flipX: boolean; flipY: boolean; turns: number };

////////////////////
// 元画像を変更せず編集結果をPNG化する。入力・出力の画素上限とBitmapの寿命を守る。
export async function editImage(source: Blob, edit: ImageEdit): Promise<File> {
    if (![edit.x,edit.y,edit.width,edit.height,edit.turns].every(Number.isSafeInteger) || edit.x < 0 || edit.y < 0 || edit.width < 1 || edit.height < 1 || edit.turns < 0 || edit.turns > 3
        || edit.width * edit.height > REVIEW_VCR_LIMITS.imagePixels) throw new RangeError("トリミング範囲または回転が不正です。");
    const bitmap = await createImageBitmap(source, { imageOrientation: "none" }); // 呼出元の素材Blobは保持
    try {
        if (edit.x + edit.width > bitmap.width || edit.y + edit.height > bitmap.height) throw new RangeError("トリミング範囲が元画像を超えています。");
        const canvas = document.createElement("canvas"); // 関数内だけで所有する一時バッファ
        canvas.width = edit.turns % 2 ? edit.height : edit.width; canvas.height = edit.turns % 2 ? edit.width : edit.height;
        try {
            const context = canvas.getContext("2d")!;
            context.imageSmoothingEnabled = false; context.translate(canvas.width / 2,canvas.height / 2); context.rotate(edit.turns * Math.PI / 2);
            context.scale(edit.flipX ? -1 : 1,edit.flipY ? -1 : 1);
            context.drawImage(bitmap,edit.x,edit.y,edit.width,edit.height,-edit.width / 2,-edit.height / 2,edit.width,edit.height);
            const blob = await new Promise<Blob>((resolve,reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("編集画像を生成できませんでした。")),"image/png"));
            return new File([blob],"編集画像.png",{ type: "image/png" });
        } finally { canvas.width = canvas.height = 0; }
    } finally { bitmap.close(); }
}

////////////////////
// 逐次取り込みは成功・再利用・失敗を各ファイルごとに返す。失敗したファイルだけをロールバックする。
export async function importImages(flow: ProjectFileFlow, files: readonly File[], verify: VerifyImage) {
    const results: { name: string; status: "imported" | "reused" | "failed"; message: string }[] = [];
    for (const file of files) {
        const count = flow.history.preview.assets.length;
        try { const asset = await importProjectImage(flow,file,verify); results.push({ name: file.name, status: flow.history.preview.assets.length === count ? "reused" : "imported", message: asset.name }); }
        catch (error) { results.push({ name: file.name, status: "failed", message: error instanceof Error ? error.message : "画像を取り込めませんでした。" }); }
    }
    return results;
}
