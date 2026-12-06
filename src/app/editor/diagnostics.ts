import { APP_VERSION } from "./productInfo.ts";

export type SafePerformance = {count:number;calls:number;cpuMs:number;textures:number;bufferBytes:number;width:number;height:number};
let latest:SafePerformance|null=null; // 最新の数値だけ。文書・名前・例外本文は保持しない
////////////////////
// 計測側から許可した有限の非負数だけを採る。外部入力の余分なプロパティはコピーしない。
export function recordPerformance(input:SafePerformance):void {
    const result={} as SafePerformance;for(const key of ["count","calls","cpuMs","textures","bufferBytes","width","height"] as const){const value=input[key];if(!Number.isFinite(value)||value<0)return;result[key]=value;}latest=result;
}
////////////////////
// 端末識別・キー・履歴・文書を受け取らない安全なローカル診断DTOを作る。
export function diagnosticReport(environment:{userAgent:string;secure:boolean;apis:Record<string,boolean>;maxTextureSize?:number},quality:"accurate"|"light") {
    const browser=environment.userAgent.match(/(?:Edg|Chrome)\/[\d.]+/)?.[0]??"Other";
    const os=environment.userAgent.includes("Windows")?"Windows":environment.userAgent.includes("Macintosh")?"macOS":"Other";
    const apis:Record<string,boolean>={};for(const key of ["webgl2","indexedDB","canvas","imageBitmap","file","clipboard","fileSave","worker","compression"]){apis[key]=environment.apis[key]===true;}
    return {application:"VFXCraft",version:APP_VERSION,release:"candidate",browser,os,secureContext:environment.secure===true,
        apis,quality,webgl:{maxTextureSize:Number.isSafeInteger(environment.maxTextureSize)&&environment.maxTextureSize!>0&&environment.maxTextureSize!<=65536?environment.maxTextureSize:null},formats:{vcrContainer:1,document:8,recoveryDatabase:2},performance:latest?{...latest}:null,gpuTime:"unavailable"};
}
