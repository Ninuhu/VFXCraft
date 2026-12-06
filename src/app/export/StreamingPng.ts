/** 帯一つの応答を待ってから次を送るPNG Worker。取消・失敗・終了時に必ず終了する。 */
export class StreamingPng {
    private readonly _worker:Worker; // この出力が所有する専用Worker
    private _pending:{resolve:(blob?:Blob)=>void;reject:(error:unknown)=>void}|undefined;
    private _closed=false; // 終了後の再送信を防止する
    ////////////////////
    // 同期生成エラーでも呼出側へ返す。セッションや文書の状態は保持しない。
    public constructor(){
        if(typeof Worker==="undefined"||typeof CompressionStream==="undefined")throw new Error("Streaming PNG requires Worker and CompressionStream.");
        this._worker=new Worker(new URL("./png.worker.ts",import.meta.url),{type:"module"});
        this._worker.onmessage=event=>{const pending=this._pending;this._pending=undefined;if(!pending)return;
            if(event.data.ok)pending.resolve(event.data.blob);else pending.reject(new Error("PNGエンコードに失敗しました。"));};
        this._worker.onerror=()=>this.dispose();
    }
    ////////////////////
    // 必ず前の帯が消費された後で呼ぶ。TransferableでRGBAの所有権をWorkerへ渡す。
    public send(message:unknown,transfer:Transferable[]=[]):Promise<Blob|undefined>{
        if(this._closed||this._pending)return Promise.reject(new Error("PNG worker state"));
        return new Promise((resolve,reject)=>{this._pending={resolve,reject};this._worker.postMessage(message,transfer);});
    }
    ////////////////////
    // 中断時は待機Promiseも拒否する。成果物の部分成功を返さない。
    public dispose():void{if(this._closed)return;this._closed=true;this._worker.terminate();this._pending?.reject(new DOMException("PNG cancelled","AbortError"));this._pending=undefined;}
}
