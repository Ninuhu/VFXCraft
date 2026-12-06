import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js";
import type { BackgroundSettings, Project } from "../../core/document/model.ts";
import { validateProject } from "../../core/document/validateDocument.ts";
import { exportEffect3D } from "../../core/export/export3D.ts";
import { alphaBounds, EXPORT_MEMORY_BUDGET, planExport } from "../../core/export/exportPlan.ts";
import { validateExportSettings, type ExportSettings } from "../../core/export/exportSettings.ts";
import { DEFAULT_BACKGROUND, resolveBackground } from "../../core/materials/materialEvaluation.ts";
import { MaterialPreview } from "../../rendering/MaterialPreview.ts";
import { verifyBrowserImage } from "../projectFiles/browserProjectFiles.ts";
import { readImageDimensions } from "../../core/persistence/imageDimensions.ts";
import { imageMediaType, REVIEW_VCR_LIMITS } from "../../core/persistence/vcrArchive.ts";
import { stripPng } from "./stripExport.ts";

export type ExportProgress = { stage: string; completed: number; total: number };
export type ExportResult = { blob: Blob; extension: string; metadata?: unknown };
export type ExportInput = { project: Project; images: ReadonlyMap<string,Blob>; settings: ExportSettings; currentUs: number; background?: BackgroundSettings; signal?: AbortSignal; progress?: (value: ExportProgress) => void };

////////////////////
// 中断を処理境界で検査する。PNGエンコード自体はブラウザAPI完了後に停止する。
function check(signal?: AbortSignal): void { signal?.throwIfAborted(); }
////////////////////
// PNGが生成不能な環境を空の成功データとして扱わない。
function png(canvas: HTMLCanvasElement): Promise<Blob> { return new Promise((resolve,reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNGエンコードに失敗しました。寸法/メモリを確認してください。")),"image/png")); }
////////////////////
// 完成成果物だけを返す。文書・素材参照のスナップショット以外へ一切書き戻さない。
export async function runExport(input: ExportInput): Promise<ExportResult> {
    const project = validateProject(input.project), settings = validateExportSettings(input.settings), images = new Map(input.images); // await前に独立した保存対象を固定
    const signal = input.signal, report = (stage: string,completed = 0,total = 0) => { check(signal); input.progress?.({stage,completed,total}); };
    report("入力検証");
    if ((project.mode === "3d") !== ["json","package"].includes(settings.format)) throw new RangeError("プロジェクトモードと出力形式が一致しません。");
    const writer = settings.format === "png" || settings.format === "json" ? undefined : new ZipWriter(new BlobWriter("application/zip"),{ useWebWorkers: false });
    let closed = false, packagedBytes = 0; // 完成前のZIPを公開しない
    const add = async (name: string,blob: Blob) => { check(signal); packagedBytes += blob.size; if (packagedBytes > EXPORT_MEMORY_BUDGET) throw new RangeError("ZIP内の成果物が512MiBの実装予算を超えました。出力範囲を減らしてください。"); await writer!.add(name,new BlobReader(blob),{ level: 0,...(signal ? {signal} : {}) }); };
    const json = (value: unknown) => new Blob([JSON.stringify(value,null,2)],{type: "application/json"});
    let renderer: MaterialPreview | undefined;
    const canvas = document.createElement("canvas"), frame = document.createElement("canvas"), sheet = document.createElement("canvas"); // 一フレームずつ再利用する
    const bitmaps = new Map<string,ImageBitmap>();
    try {
        if (project.mode === "3d") {
            report("JSON生成"); const effect = exportEffect3D(project,settings.loop);
            if (settings.format === "json") { report("完了",1,1); return {blob: json(effect),extension: "json"}; }
            await add("effect.json",json(effect));
            for (const [index,asset] of effect.assets.entries()) { report("素材検証・ZIP生成",index,effect.assets.length); const blob = images.get(asset.id.toLowerCase()); if (!blob) throw new Error("出力素材が不足しています。"); const mediaType = await imageMediaType(blob), dimensions = await readImageDimensions(blob,mediaType,REVIEW_VCR_LIMITS.imagePixels); if (mediaType !== asset.mediaType || dimensions.width !== asset.width || dimensions.height !== asset.height) throw new Error("出力素材のメタデータが一致しません。"); await verifyBrowserImage(blob,asset); await add(asset.path,blob); }
            await add("manifest.json",json({format: "VFXCraftEffectPackage",version: 1,effect: "effect.json",schemaVersion: effect.version,assets: effect.assets}));
            report("ZIP生成"); const blob = await writer!.close(); closed = true; report("完了",1,1); return {blob,extension: "zip"};
        }
        report("出力準備"); renderer = new MaterialPreview(canvas);
        const plan = planExport(project,settings,input.currentUs,renderer.maxOutputDimension); // GPU・完成シート・メモリを確保前に検証
        for (const asset of project.assets) {
            if (!project.materials.some((material) => material.textureAssetId?.toLowerCase() === asset.id.toLowerCase())) continue;
            const blob = images.get(asset.id.toLowerCase()); if (!blob) throw new Error("描画に必要な画像素材が不足しています。");
            const mediaType = await imageMediaType(blob), dimensions = await readImageDimensions(blob,mediaType,REVIEW_VCR_LIMITS.imagePixels);
            if (mediaType !== asset.mediaType || dimensions.width !== asset.width || dimensions.height !== asset.height) throw new Error("描画素材のメタデータが一致しません。");
            bitmaps.set(asset.id.toLowerCase(),await createImageBitmap(blob,{imageOrientation: "none"})); check(signal);
        }
        const common = input.background ?? DEFAULT_BACKGROUND, background = settings.background === "transparent" ? undefined : { ...resolveBackground(common,settings.background === "project" ? project.preview?.background ?? {} : {color: settings.color}),checker: false,grid: false };
        if (settings.format === "sheet") { sheet.width = plan.sheetWidth; sheet.height = plan.sheetHeight; if (!sheet.getContext("2d")) throw new Error("シートCanvasを確保できません。"); }
        const frames = []; // 圧縮前のRGBAフレーム列は保持しない
        let single: Blob | undefined;
        for (const [index,timeUs] of plan.times.entries()) {
            report("粒子評価・フレーム描画",index,plan.times.length);
            if(settings.format!=="sheet"&&settings.width*settings.height>=4096**2){
                const result=await stripPng(renderer,canvas,project,timeUs,settings.width,settings.height,{light:false,images:bitmaps,...(background?{background}:{})},settings.bloom,settings.trim,signal,
                    (done,total)=>report("帯描画・PNG圧縮",done,total));
                const rect=result.rect,filename=`effect_${String(index).padStart(4,"0")}.png`;single=result.blob;
                if(writer)await add(filename,single);
                frames.push({index,timeUs,durationUs:(plan.times[index+1]??plan.endUs)-timeUs,filename,x:0,y:0,width:rect.width,height:rect.height,sourceWidth:settings.width,sourceHeight:settings.height,offsetX:rect.x,offsetY:rect.y,pivot:[settings.width/2-rect.x,settings.height/2-rect.y],empty:rect.empty});
                report("フレーム完了",index+1,plan.times.length);continue;
            }
            renderer.draw(project,timeUs,{light: false,images: bitmaps,...(background ? {background} : {}),output: {width: settings.width,height: settings.height,bloom: settings.bloom}});
            if (renderer.glError !== 0) throw new Error("出力中にWebGLエラーが発生しました。");
            const context = canvas.getContext("2d")!, bounds = alphaBounds(context.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
            const rect = settings.trim ? bounds : {x: 0,y: 0,width: settings.width,height: settings.height,empty: bounds.empty};
            frame.width = rect.width; frame.height = rect.height; const frameContext = frame.getContext("2d")!; frameContext.imageSmoothingEnabled = false;
            if (!rect.empty || !settings.trim) frameContext.drawImage(canvas,rect.x,rect.y,rect.width,rect.height,0,0,rect.width,rect.height);
            const x = settings.margin + (index % plan.columns)*(settings.width+settings.padding), y = settings.margin + Math.floor(index/plan.columns)*(settings.height+settings.padding);
            const filename = settings.format === "sheet" ? "sheet.png" : `effect_${String(index).padStart(4,"0")}.png`;
            if (settings.format === "sheet") sheet.getContext("2d")!.drawImage(frame,x,y);
            else { report("PNGエンコード",index,plan.times.length); single = await png(frame); check(signal); if (writer) await add(filename,single); }
            frames.push({index,timeUs,durationUs: (plan.times[index+1] ?? plan.endUs)-timeUs,filename,x: settings.format === "sheet" ? x : 0,y: settings.format === "sheet" ? y : 0,width: rect.width,height: rect.height,sourceWidth: settings.width,sourceHeight: settings.height,offsetX: rect.x,offsetY: rect.y,pivot: [settings.width/2-rect.x,settings.height/2-rect.y],empty: rect.empty});
            report("フレーム完了",index+1,plan.times.length); await new Promise<void>((resolve) => setTimeout(resolve,0)); // UIと取消へ制御を返す
        }
        const metadata = {format: "VFXCraftFrames",version: 1,name: project.name,fps: settings.fps,startUs: plan.startUs,endUs: plan.endUs,loop: settings.loop,includeEnd: !settings.loop && settings.includeEnd,frameCount: frames.length,origin: "top-left",units: "pixel",alpha: "straight",layout: "row-major",columns: plan.columns,rows: plan.rows,width: plan.sheetWidth,height: plan.sheetHeight,padding: settings.padding,margin: settings.margin,frames};
        if (settings.format === "sheet") { report("シートPNGエンコード",frames.length,frames.length); await add("sheet.png",await png(sheet)); }
        if (writer) { if (settings.metadata) await add("metadata.json",json(metadata)); report("ZIP生成",frames.length,frames.length); const blob = await writer.close(); closed = true; report("完了",frames.length,frames.length); return {blob,extension: "zip",metadata}; }
        report("完了",1,1); return {blob: single!,extension: "png",metadata};
    } finally {
        renderer?.dispose(); for (const image of bitmaps.values()) image.close(); bitmaps.clear(); canvas.width = canvas.height = frame.width = frame.height = sheet.width = sheet.height = 0;
        if (writer && !closed) { try { await writer.close(); } catch { /* 失敗した部分成果物を返さず資源だけ解放 */ } }
    }
}
