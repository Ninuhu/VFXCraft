import type { Project } from "../../core/document/model.ts";
import { alphaBounds, type TrimRect } from "../../core/export/exportPlan.ts";
import { DEFAULT_PREVIEW } from "../../core/materials/materialEvaluation.ts";
import type { MaterialPreview, MaterialFrameOptions } from "../../rendering/MaterialPreview.ts";
import { StreamingPng } from "./StreamingPng.ts";

export const STRIP_ROWS=128; // 転送待ちは一帯だけ。全RGBAフレームを確保しない
export const MAX_STREAM_PNG_BYTES=272*1024*1024; // 最大RGBA256MiB＋圧縮オーバーヘッド16MiB。残りは描画/素材へ配分
////////////////////
// 近傍依存のBloomに4σ以上の余白を付け、全画像と同じ射影の中央帯だけをエンコードする。
export async function stripPng(renderer:MaterialPreview,canvas:HTMLCanvasElement,project:Project,timeUs:number,
    width:number,height:number,options:Omit<MaterialFrameOptions,"output">,bloom:boolean,trim:boolean,
    signal?:AbortSignal,progress?:(completed:number,total:number)=>void):Promise<{blob:Blob;rect:TrimRect}> {
    const scale=project.mode==="2d"&&project.drawing==="pixel"?project.pixelScale:1;
    const radius=bloom?(project.preview??DEFAULT_PREVIEW).bloom.radius:0,halo=Math.ceil((radius*4+scale*2)/scale)*scale;
    const context=canvas.getContext("2d")!; // 呼出元が所有する出力帯Canvas
    let rect:TrimRect={x:0,y:0,width,height,empty:false};
    ////////////////////
    // 負の画素/部分pixelを避けて帯を描く。Canvasは帯の高さしか持たない。
    function draw(y:number,rows:number){signal?.throwIfAborted();const top=Math.max(0,Math.floor((y-halo)/scale)*scale),bottom=Math.min(height,Math.ceil((y+rows+halo)/scale)*scale);
        renderer.draw(project,timeUs,{...options,light:false,output:{width,height:bottom-top,fullHeight:height,offsetY:top,bloom}});
        if(renderer.glError)throw new Error("出力中にWebGLエラーが発生しました。");return y-top;
    }
    if(trim){let left=width,right=-1,top=height,bottom=-1;
        for(let y=0;y<height;y+=STRIP_ROWS){const rows=Math.min(STRIP_ROWS,height-y),offset=draw(y,rows),bounds=alphaBounds(context.getImageData(0,offset,width,rows).data,width,rows);
            if(!bounds.empty){left=Math.min(left,bounds.x);right=Math.max(right,bounds.x+bounds.width-1);top=Math.min(top,y+bounds.y);bottom=Math.max(bottom,y+bounds.y+bounds.height-1);}await new Promise(resolve=>setTimeout(resolve,0));}
        rect=right<0?{x:0,y:0,width:1,height:1,empty:true}:{x:left,y:top,width:right-left+1,height:bottom-top+1,empty:false};
    }
    const encoder=new StreamingPng(),cancel=()=>encoder.dispose();signal?.addEventListener("abort",cancel,{once:true});
    try{
        signal?.throwIfAborted();await encoder.send({kind:"start",width:rect.width,height:rect.height,limit:MAX_STREAM_PNG_BYTES});
        for(let y=0;y<rect.height;y+=STRIP_ROWS){const rows=Math.min(STRIP_ROWS,rect.height-y),offset=draw(rect.y+y,rows);
            const pixels=context.getImageData(rect.x,offset,rect.width,rows).data; // TransferableでCPUバッファを移譲
            await encoder.send({kind:"rows",buffer:pixels.buffer},[pixels.buffer]);signal?.throwIfAborted();progress?.(y+rows,rect.height);
            await new Promise(resolve=>setTimeout(resolve,0));}
        const blob=await encoder.send({kind:"finish"});signal?.throwIfAborted();if(!blob)throw new Error("PNG completion missing");return {blob,rect};
    }finally{signal?.removeEventListener("abort",cancel);encoder.dispose();}
}
