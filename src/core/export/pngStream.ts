const ENCODER = new TextEncoder(); // PNGチャンクのASCII識別子
const CRC_TABLE = new Uint32Array(256); // CRC-32（PNG標準多項式）
for(let i=0;i<256;i++){let value=i;for(let bit=0;bit<8;bit++)value=(value&1)?0xedb88320^(value>>>1):value>>>1;CRC_TABLE[i]=value;}
////////////////////
// 型名と内容をCRCで保護する。入力は所有者が確定したバイト配列。
export function pngChunk(type:string,data:Uint8Array):Uint8Array<ArrayBuffer> {
    const result=new Uint8Array(data.length+12), view=new DataView(result.buffer);view.setUint32(0,data.length);result.set(ENCODER.encode(type),4);result.set(data,8);
    let crc=0xffffffff;for(let i=4;i<result.length-4;i++)crc=CRC_TABLE[(crc^result[i]!)&255]!^(crc>>>8);view.setUint32(result.length-4,(crc^0xffffffff)>>>0);return result;
}
////////////////////
// フルサイズのRGBA画像を確保せず、RGBA8/非インターレースPNGの先頭だけを生成する。
export function pngHeader(width:number,height:number):Uint8Array<ArrayBuffer>[] {
    if(![width,height].every(value=>Number.isSafeInteger(value)&&value>0&&value<=8192))throw new RangeError("PNG寸法が不正です。");
    const header=new Uint8Array(13),view=new DataView(header.buffer);view.setUint32(0,width);view.setUint32(4,height);header[8]=8;header[9]=6;
    return [new Uint8Array([137,80,78,71,13,10,26,10]),pngChunk("IHDR",header)];
}
////////////////////
// 各行にNoneフィルターを付ける。帯のバッファだけを複製し、全画像は保持しない。
export function pngRows(rgba:Uint8Array,width:number):Uint8Array<ArrayBuffer> {
    const stride=width*4;if(!Number.isSafeInteger(width)||width<1||width>8192||rgba.length%stride)throw new RangeError("PNG帯の画素数が不正です。");
    const rows=rgba.length/stride,result=new Uint8Array(rgba.length+rows);
    for(let row=0;row<rows;row++)result.set(rgba.subarray(row*stride,(row+1)*stride),row*(stride+1)+1);return result;
}

export type PngMessage={kind:"start";width:number;height:number;limit:number}|{kind:"rows";buffer:ArrayBuffer}|{kind:"finish"};
////////////////////
// Worker境界もunknownから検証する。巨大転送・未知項目・上限の無効化を受け入れない。
export function readPngMessage(input:unknown):PngMessage {
    if(!input||typeof input!=="object"||Array.isArray(input))throw new RangeError("PNG message");
    const value=input as Record<string,unknown>,keys=Object.keys(value).sort().join(",");
    if(value.kind==="start"&&keys==="height,kind,limit,width"){
        if(typeof value.width!=="number"||typeof value.height!=="number"||typeof value.limit!=="number"||!Number.isSafeInteger(value.limit)||value.limit<1||value.limit>272*1024*1024)throw new RangeError("PNG limits");
        pngHeader(value.width,value.height);return {kind:"start",width:value.width,height:value.height,limit:value.limit};
    }
    if(value.kind==="rows"&&keys==="buffer,kind"&&value.buffer instanceof ArrayBuffer&&value.buffer.byteLength>0&&value.buffer.byteLength<=8192*128*4)return {kind:"rows",buffer:value.buffer};
    if(value.kind==="finish"&&keys==="kind")return {kind:"finish"};throw new RangeError("PNG message");
}
