import type { Project } from "../document/model.ts";
import { frameToTimeUs } from "../document/time.ts";
import { validateExportSettings, type ExportSettings } from "./exportSettings.ts";

export const MAX_EXPORT_FRAMES = 10000; // 反復・メタデータの安全弁。製品性能目標とは別
export const EXPORT_MEMORY_BUDGET = 512 * 1024 * 1024; // 一時RGBAと包装データの実装上の予算
export type ExportPlan = { times: readonly number[]; startUs: number; endUs: number; columns: number; rows: number; sheetWidth: number; sheetHeight: number; estimatedBytes: number };

////////////////////
// 絶対フレーム番号から整数µsを求め、ループ終端を除外する。制作FPSには丸めない。
export function exportTimes(durationUs: number, settings: ExportSettings, currentUs: number): number[] {
    const s = validateExportSettings(settings); // 呼出側がUI以外でも同じ検証を通す
    if (!Number.isSafeInteger(durationUs) || durationUs <= 0 || !Number.isSafeInteger(currentUs) || currentUs < 0 || currentUs > durationUs) throw new RangeError("出力時刻が不正です。");
    const start = s.range === "whole" ? 0 : s.range === "current" ? currentUs : s.startUs;
    const end = s.range === "whole" ? durationUs : s.range === "current" ? currentUs : s.endUs;
    if (start > end || end > durationUs) throw new RangeError("出力時間範囲が制作尺の範囲外です。");
    if (s.format === "png" || s.range === "current") return [s.range === "custom" ? start : currentUs];
    if (start === end) throw new RangeError("連続出力の時間範囲は0より長くしてください。");
    const count = (BigInt(end - start) * BigInt(s.fps) + 999999n) / 1000000n;
    if (count > BigInt(MAX_EXPORT_FRAMES)) throw new RangeError(`一回の出力は${MAX_EXPORT_FRAMES}フレームまでです。範囲/FPSを減らしてください。`);
    const times: number[] = []; // 全画素は保持せず時刻だけを計画する
    for (let index = 0; index < Number(count); index++) { const time = start + frameToTimeUs(index,s.fps); if (time < end) times.push(time); }
    if (!s.loop && s.includeEnd && times.at(-1) !== end) times.push(end);
    if (times.length > MAX_EXPORT_FRAMES) throw new RangeError("終端を含むフレーム数が安全上限を超えます。");
    return times;
}

////////////////////
// 固定セルの行優先配置を事前計算し、完成シート・一時バッファの上限を確保前に検査する。
export function planExport(project: Project, settings: ExportSettings, currentUs: number, maxDimension = 8192): ExportPlan {
    const s = validateExportSettings(settings), times = exportTimes(project.durationUs,s,currentUs);
    if (!Number.isInteger(maxDimension) || maxDimension < 1) throw new RangeError("環境の画像上限が不正です。");
    if (s.trim && (s.background !== "transparent" || !s.metadata)) throw new RangeError("自動トリミングは透過背景と位置復元用メタデータが必要です。");
    let columns = 1, rows = 1; // PNG連番ではシートは確保しない
    if (s.format === "sheet") {
        if (s.layout === "manual") { columns = s.columns; rows = s.rows; }
        else {
            let best = Infinity;
            for (let c = 1; c <= times.length; c++) { const r = Math.ceil(times.length / c), w = c * (s.width + s.padding) - s.padding + 2 * s.margin, h = r * (s.height + s.padding) - s.padding + 2 * s.margin;
                const score = Math.max(w,h) + (c*r-times.length); if (w <= maxDimension && h <= maxDimension && score < best) { best = score; columns = c; rows = r; } }
            if (best === Infinity) throw new RangeError("全フレームを環境上限内の単一シートへ配置できません。");
        }
        if (columns * rows < times.length) throw new RangeError("指定した行列に全フレームを収容できません。");
    }
    const sheetWidth = s.format === "sheet" ? columns * (s.width+s.padding)-s.padding+2*s.margin : s.width;
    const sheetHeight = s.format === "sheet" ? rows * (s.height+s.padding)-s.padding+2*s.margin : s.height;
    if (Math.max(s.width,s.height,sheetWidth,sheetHeight) > Math.min(8192,maxDimension)) throw new RangeError(`画像寸法が環境上限${Math.min(8192,maxDimension)}pxを超えます。`);
    const imageBytes = project.assets.reduce((total,asset) => total + (project.materials.some(material=>material.textureAssetId?.toLowerCase()===asset.id.toLowerCase()) ? asset.width*asset.height*8 : 0),0); // デコードとGPU画像の追加領域
    const streamed=s.format!=="sheet"&&s.width*s.height>=4096**2;
    const estimatedBytes = (streamed ? s.width*512*4*6+288*1024*1024 : s.width*s.height*4*6) + imageBytes + (s.format === "sheet" ? sheetWidth*sheetHeight*4*2 : 0); // 圧縮上限272MiB＋帯と実装余白16MiB。実測メモリではない
    if (estimatedBytes > EXPORT_MEMORY_BUDGET) throw new RangeError(`一時メモリ見積り${Math.ceil(estimatedBytes/1048576)}MiBが実装予算512MiBを超えます。寸法を下げてください。`);
    return { times,startUs: s.format === "png" ? times[0]! : s.range === "whole" ? 0 : s.range === "current" ? currentUs : s.startUs,endUs: s.format === "png" ? times[0]! : s.range === "whole" ? project.durationUs : s.range === "current" ? currentUs : s.endUs,columns,rows,sheetWidth,sheetHeight,estimatedBytes };
}

export type TrimRect = { x: number; y: number; width: number; height: number; empty: boolean };
////////////////////
// Alphaが1/255以上の全画素を残す。完全透明でも時間軸を保つ1×1を返す。
export function alphaBounds(data: Uint8ClampedArray, width: number, height: number): TrimRect {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || data.length !== width*height*4) throw new RangeError("画素配列の寸法が不正です。");
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y*width+x)*4+3]! > 0) { left = Math.min(left,x); top = Math.min(top,y); right = Math.max(right,x); bottom = Math.max(bottom,y); }
    return right < 0 ? { x: 0,y: 0,width: 1,height: 1,empty: true } : { x: left,y: top,width: right-left+1,height: bottom-top+1,empty: false };
}
