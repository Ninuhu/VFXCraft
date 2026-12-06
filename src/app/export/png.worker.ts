import { pngChunk,pngHeader,pngRows,readPngMessage } from "../../core/export/pngStream.ts";

const scope=self as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(message:unknown)=>void}; // DOMとWorkerの型ライブラリを混在させない
let width=0,height=0,rows=0,bytes=0,limit=0; // 一つの出力だけを所有する
let parts:Blob[]=[]; // 各圧縮チャンクを即座に不変Blobへ移し、最後の全ArrayBuffer複製を避ける
let writer:WritableStreamDefaultWriter<BufferSource>|undefined,reading:Promise<void>|undefined;
let queue=Promise.resolve(); // メッセージの順序を固定し、同時書込を防ぐ
scope.onmessage=event=>{queue=queue.then(async()=>{
    const message=readPngMessage(event.data as unknown);
    if(message.kind==="start"){
        width=message.width;height=message.height;limit=message.limit;parts=pngHeader(width,height).map(part=>new Blob([part]));rows=bytes=0;
        const stream=new CompressionStream("deflate");writer=stream.writable.getWriter();
        reading=(async()=>{const reader=stream.readable.getReader();try{while(true){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.byteLength;
            if(bytes>limit)throw new RangeError("PNG compressed limit");parts.push(new Blob([pngChunk("IDAT",chunk.value)]));}}finally{reader.releaseLock();}})();
        // 読出側の失敗で未処理Promiseを発生させず、書込を中断して送信元へ返す。
        void reading.catch(()=>writer?.abort().catch(()=>{}));scope.postMessage({ok:true});
    }else if(message.kind==="rows"){
        const rgba=new Uint8Array(message.buffer),count=rgba.length/(width*4);if(!writer||!Number.isInteger(count)||rows+count>height)throw new RangeError("PNG rows");
        await writer.write(pngRows(rgba,width));rows+=count;scope.postMessage({ok:true});
    }else if(message.kind==="finish"){
        if(!writer||rows!==height)throw new RangeError("PNG incomplete");await writer.close();await reading;parts.push(new Blob([pngChunk("IEND",new Uint8Array())]));
        const blob=new Blob(parts,{type:"image/png"});parts=[];writer=undefined;scope.postMessage({ok:true,blob});
    }else throw new RangeError("PNG message");
}).catch(()=>{parts=[];scope.postMessage({ok:false});});};
