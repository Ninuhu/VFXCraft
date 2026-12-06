import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {createHash} from "node:crypto";
import {PreviewQualityMonitor} from "../src/app/editor/previewQuality.ts";
import {diagnosticReport,recordPerformance} from "../src/app/editor/diagnostics.ts";
import {APP_VERSION} from "../src/app/editor/productInfo.ts";
import {pngHeader,pngRows,pngChunk,readPngMessage} from "../src/core/export/pngStream.ts";
import {planExport,EXPORT_MEMORY_BUDGET} from "../src/core/export/exportPlan.ts";
import {DEFAULT_EXPORT_SETTINGS} from "../src/core/export/exportSettings.ts";
import {newEditorProject} from "../src/app/editor/projectFactory.ts";
import {validateProject} from "../src/core/document/validateDocument.ts";
import {collectMaterialParticles} from "../src/rendering/materialParticleData.ts";
import {hierarchyAt} from "../src/core/document/hierarchy.ts";
import {applyEditCommand} from "../src/core/editing/command.ts";

test("T15 継続負荷だけを通知し、30秒抑制と5秒回復を区別する",()=>{
    const monitor=new PreviewQualityMonitor();let high=0,recover=0;
    for(let now=50;now<=10000;now+=50)if(monitor.sample(now,50)==="high")high++;
    assert.equal(high,1);
    for(let now=10016;now<=17000;now+=16)if(monitor.sample(now,16)==="recover")recover++;
    assert.ok(recover>=1);monitor.reset();assert.equal(monitor.sample(NaN,Infinity),null);
});
test("T15 診断は数値とAPI許可項目のみ。利用者名・パス・秘密・プロジェクトを取り込まない",()=>{
    recordPerformance({count:10,calls:2,cpuMs:1,textures:1,bufferBytes:100,width:640,height:360,apiKey:"secret",project:"private"});
    const data=diagnosticReport({userAgent:"Chrome/158.0 sk-secret C:\\private\\user",secure:true,apis:{worker:true,secret:true}},"accurate"),json=JSON.stringify(data);
    for(const secret of ["sk-secret","private","apiKey","secret","C:"] )assert.ok(!json.includes(secret));
    assert.equal(data.version,APP_VERSION);assert.equal(data.apis.worker,true);assert.equal(data.gpuTime,"unavailable");
    recordPerformance({count:NaN,calls:0,cpuMs:0,textures:0,bufferBytes:0,width:0,height:0});assert.equal(diagnosticReport({userAgent:"",secure:false,apis:{}},"light").performance.count,10);
});
test("T15 PNG帯の寸法・行フィルター・CRCチャンクと安全予算",()=>{
    const [signature,header]=pngHeader(8192,8192);assert.deepEqual([...signature],[137,80,78,71,13,10,26,10]);assert.equal(new DataView(header.buffer).getUint32(8),8192);
    assert.deepEqual([...pngRows(new Uint8Array([255,0,0,128,0,0,0,0]),1)],[0,255,0,0,128,0,0,0,0,0]);
    assert.equal(Buffer.from(pngChunk("IEND",new Uint8Array())).toString("hex"),"0000000049454e44ae426082");
    for(const value of [0,8193,NaN,Infinity])assert.throws(()=>pngHeader(value,10));assert.throws(()=>pngRows(new Uint8Array(3),1));
    const project=newEditorProject("2d","basic","budget"),plan=planExport(project,{...DEFAULT_EXPORT_SETTINGS,format:"png",width:8192,height:8192},0);
    assert.ok(plan.estimatedBytes<=EXPORT_MEMORY_BUDGET);assert.equal(plan.estimatedBytes,384*1024*1024);
});
test("T15 階層キャッシュは祖先のアニメーション・新文書・シークを混同しない",()=>{
    let p=newEditorProject("2d","sample","cache");p=applyEditCommand(p,{kind:"layer.reparent",layerId:p.layers[1].id,parentId:p.layers[0].id,timeUs:0});
    const id=p.layers[1].id,before=hierarchyAt(p,id,1000000);assert.equal(hierarchyAt(p,id,2000000),before);
    p=applyEditCommand(p,{kind:"key.add",layerId:p.layers[0].id,property:"position",key:{offsetUs:0,value:[0,0]}});
    p=applyEditCommand(p,{kind:"key.add",layerId:p.layers[0].id,property:"position",key:{offsetUs:2000000,value:[100,0]}});
    const first=hierarchyAt(p,id,0),end=hierarchyAt(p,id,2000000);assert.equal(end.matrix[3]-first.matrix[3],100);assert.deepEqual(hierarchyAt(p,id,0),first);
});
test("T15 PNG Workerは不正メッセージ・上限撤廃・巨大転送を拒否する",()=>{
    assert.deepEqual(readPngMessage({kind:"finish"}),{kind:"finish"});assert.equal(readPngMessage({kind:"rows",buffer:new ArrayBuffer(4)}).kind,"rows");
    for(const input of [null,[],{kind:"eval",code:"x"},{kind:"finish",extra:true},{kind:"start",width:8192,height:8192,limit:Infinity},{kind:"start",width:8193,height:1,limit:10},{kind:"rows",buffer:new ArrayBuffer(8192*128*4+1)}])assert.throws(()=>readPngMessage(input));
});
test("T15 最適化前の粒子指紋を20条件で維持（IDを除く全描画用データ）",async()=>{
    const fixtures=JSON.parse(await fs.readFile(new URL("./fixtures/t15-particle-fingerprints.json",import.meta.url),"utf8"));
    for(const entry of fixtures){const base=newEditorProject(entry.mode,"basic","benchmark"),project=validateProject({...base,emitters:base.emitters.map(e=>({...e,emission:{kind:"continuous",ratePerSecond:entry.requested-1},lifetimeUs:2000000,...(entry.mode==="2d"?{particle2d:{...e.particle2d,space:entry.space}}:{particle3d:{...e.particle3d,space:entry.space}})}))});
        const samples=collectMaterialParticles(project,1000000).map(({key,materialId,...sample})=>sample);
        assert.equal(createHash("sha256").update(JSON.stringify(samples)).digest("hex"),entry.fingerprint,`${entry.mode}/${entry.space}/${entry.requested}`);}
});
test("T15 候補版と推奨Nodeが実行・設定と整合し、文書スキーマとは別",async()=>{
    const pkg=JSON.parse(await fs.readFile(new URL("../package.json",import.meta.url),"utf8"));assert.equal(pkg.version,APP_VERSION);assert.equal(pkg.engines.node,"24.22.3");
    assert.equal((await fs.readFile(new URL("../.node-version",import.meta.url),"utf8")).trim(),pkg.engines.node);assert.equal(newEditorProject("3d","empty","test").schemaVersion,8);
});
