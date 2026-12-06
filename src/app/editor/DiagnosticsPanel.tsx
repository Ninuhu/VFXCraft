import {useEffect,useRef,useState} from "react";
import {useI18n} from "./i18n.tsx";
import {diagnosticReport} from "./diagnostics.ts";
import {APP_VERSION,PROJECT_LICENSE} from "./productInfo.ts";

////////////////////
// 利用者が内容を確認してから、端末内へ診断JSONを出力する。外部送信しない。
export function DiagnosticsPanel({light}:{light:boolean}) {
    const {language}=useI18n(),en=language==="en",[json,setJson]=useState(""); // 出力前の確認内容
    const url=useRef<string|null>(null); // この部品だけが所有するダウンロードURL
    useEffect(()=>()=>{if(url.current)URL.revokeObjectURL(url.current);},[]);
    return <fieldset id="information-preferences"><legend>{en?"About / local diagnostics":"アプリ情報・ローカル診断"}</legend>
        <p><a href="/third-party-notices.txt" target="_blank" rel="noreferrer">{en?"Third-party notices":"第三者ライセンス通知"}</a></p><p>VFXCraft {APP_VERSION} ({en?"candidate build":"候補ビルド"})<br/>{en?"Project license":"公開配布ライセンス"}: {PROJECT_LICENSE}</p>
        <p>{en?"Diagnostic data stays on your device. It excludes project contents, names, keys, prompts, file paths and recovery archives. GPU time is unavailable.":"診断は端末内に出力します。文書・名前・キー・プロンプト・ファイルパス・復元アーカイブは含めません。GPU時間は未取得です。"}</p>
        <button onClick={()=>{const canvas=document.createElement("canvas"),gl=canvas.getContext("webgl2");const webgl2=!!gl,maxTextureSize=gl?.getParameter(gl.MAX_TEXTURE_SIZE) as number|undefined;gl?.getExtension("WEBGL_lose_context")?.loseContext();canvas.width=canvas.height=0;
            setJson(JSON.stringify(diagnosticReport({userAgent:navigator.userAgent,secure:isSecureContext,...(maxTextureSize?{maxTextureSize}:{}),apis:{webgl2,indexedDB:typeof indexedDB!=="undefined",canvas:!!document.createElement("canvas").getContext("2d"),imageBitmap:typeof createImageBitmap==="function",file:typeof File!=="undefined",clipboard:!!navigator.clipboard,fileSave:"showSaveFilePicker"in window,worker:typeof Worker!=="undefined",compression:typeof CompressionStream!=="undefined"}},light?"light":"accurate"),null,2));}}>{en?"Preview diagnostic JSON":"診断JSONを確認"}</button>
        {json&&<><textarea aria-label={en?"Diagnostic JSON":"診断JSON"} value={json} readOnly rows={12} style={{width:"100%"}}/>
        <button onClick={()=>{if(url.current)URL.revokeObjectURL(url.current);url.current=URL.createObjectURL(new Blob([json],{type:"application/json"}));const link=document.createElement("a");link.href=url.current;link.download="vfxcraft-diagnostics.json";link.click();}}>{en?"Download reviewed diagnostics":"確認した診断をダウンロード"}</button></>}
    </fieldset>;
}
