import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { conforms } from "./schemaValidation.mjs";
import { DEFAULT_EXPORT_SETTINGS, validateExportSettings } from "../src/core/export/exportSettings.ts";
import { exportTimes, planExport, alphaBounds } from "../src/core/export/exportPlan.ts";
import { exportEffect3D } from "../src/core/export/export3D.ts";
import { newEditorProject } from "../src/app/editor/projectFactory.ts";
import { standardPresets } from "../src/core/presets/standardCatalog.ts";
import { EditingHistory } from "../src/core/editing/history.ts";
import { readVcr,writeVcr,REVIEW_VCR_LIMITS } from "../src/core/persistence/vcrArchive.ts";
import { validateProject } from "../src/core/document/validateDocument.ts";
import { BlobWriter,TextReader,ZipWriter } from "@zip.js/zip.js";
const s = (patch = {}) => ({...DEFAULT_EXPORT_SETTINGS,format: "sequence",...patch});
const p = newEditorProject("2d","basic","T13");
test("T13 時刻は絶対フレーム番号から計算し制作FPSに依存せずループ終端を除外",() => {
    const times = exportTimes(2e6,s({fps:60}),0); assert.equal(times.length,120); assert.equal(times.at(-1),1983333); assert.equal(times.includes(2e6),false);
    assert.deepEqual(exportTimes(1e6,s({fps:3}),0),[0,333333,666667]);
    assert.deepEqual(exportTimes(1000100,s({fps:3,loop:false,includeEnd:true}),0),[0,333333,666667,1000000,1000100]);
    assert.equal(exportTimes(2e6,s({format:"png",range:"current"}),2e6)[0],2e6);
    assert.deepEqual(exportTimes(2e6,s({range:"custom",startUs:250001,endUs:750001,fps:4}),0),[250001,500001]);
});
test("T13 不正なFPS・範囲・時刻・過剰フレームを拒否",() => {
    for(const patch of [{fps:0},{fps:NaN},{fps:Infinity},{range:"custom",startUs:-1},{range:"custom",startUs:2e6,endUs:1e6},{range:"custom",endUs:3e6},{fps:1000000}]) assert.throws(()=>exportTimes(2e6,s(patch),0));
    assert.throws(()=>exportTimes(2e6,s(),-1)); assert.throws(()=>exportTimes(2e6,s({format:"unknown"}),0));
});
test("T13 手動・自動シートは行優先・余白・容量・最大寸法を事前検証",() => {
    const plan = planExport({...p,durationUs:1e6},s({format:"sheet",width:16,height:8,fps:4,layout:"manual",columns:2,rows:2,padding:3,margin:2}),0);
    assert.equal(plan.sheetWidth,39);assert.equal(plan.sheetHeight,23);assert.deepEqual(plan.times,[0,250000,500000,750000]);
    const auto=planExport({...p,durationUs:1e6},s({format:"sheet",width:256,height:256,fps:60}),0); assert.ok(auto.columns*auto.rows>=60);assert.ok(auto.sheetWidth<=8192);
    for(const patch of [{layout:"manual",columns:1,rows:1},{width:8192,height:8192},{width:4096,height:4096,layout:"manual",columns:3,rows:3}]) assert.throws(()=>planExport(p,s({format:"sheet",...patch}),0));
    assert.throws(()=>planExport(p,s({width:1024}),0,512));
    assert.throws(()=>planExport(p,s({trim:true,background:"solid"}),0));assert.throws(()=>planExport(p,s({trim:true,metadata:false}),0));
});
test("T13 Alpha1の薄い発光を残し、空フレームは1角、オフセットを保持",() => {
    const data=new Uint8ClampedArray(4*3*4); data[(1*4+2)*4+3]=1;
    assert.deepEqual(alphaBounds(data,4,3),{x:2,y:1,width:1,height:1,empty:false});
    assert.deepEqual(alphaBounds(new Uint8ClampedArray(48),4,3),{x:0,y:0,width:1,height:1,empty:true});assert.throws(()=>alphaBounds(data,0,3));
});
test("T13 デコードとGPUへ展開する素材もメモリ予算へ含める",()=>{
    const asset={id:crypto.randomUUID(),name:"large.png",mediaType:"image/png",width:8192,height:8192};
    const project={...p,assets:[asset],materials:p.materials.map(m=>({...m,textureAssetId:asset.id}))};
    assert.throws(()=>planExport(project,s({format:"png"}),0),/メモリ/);
});
test("T13 出力設定の旧版既定値・厳格な未知入力・履歴・保存往復",async()=>{
    const old=validateProject({...p,schemaVersion:7});assert.equal(old.exportSettings,undefined);assert.equal(DEFAULT_EXPORT_SETTINGS.width,512);
    assert.throws(()=>validateExportSettings({...s(),future:true}));assert.throws(()=>validateProject({...old,schemaVersion:7,exportSettings:s()}));
    assert.throws(()=>validateProject({...p,exportSettings:s({format:"json"})}));assert.throws(()=>validateProject({...newEditorProject("3d","basic","3d"),exportSettings:s()}));
    const history=new EditingHistory(p),before=history.snapshot; history.execute({kind:"project.export",settings:s({trim:true})});history.undo();assert.equal(history.snapshot,before);history.redo();
    const file=await writeVcr({project:history.snapshot.project,images:new Map()},REVIEW_VCR_LIMITS,async()=>{},"test");const loaded=await readVcr(file,REVIEW_VCR_LIMITS,async()=>{});assert.deepEqual(loaded.project.exportSettings,s({trim:true}));
});
test("T13 T12論理版7のZIP読込・再保存はプリセットと時刻を維持",async()=>{
    const template=structuredClone(standardPresets()[0]);template.schemaVersion=7;template.template.schemaVersion=7;
    const project={...p,schemaVersion:7,presets:[template]};
    const writer=new ZipWriter(new BlobWriter(),{useWebWorkers:false});await writer.add("metadata.json",new TextReader(JSON.stringify({format:"VFXCraft",containerVersion:1,createdByVersion:"T12"})));await writer.add("project.json",new TextReader(JSON.stringify(project)));
    const loaded=await readVcr(await writer.close(),REVIEW_VCR_LIMITS,async()=>{});assert.equal(loaded.project.schemaVersion,8);assert.equal(loaded.project.presets.length,1);assert.equal(loaded.project.exportSettings,undefined);
    const second=await readVcr(await writeVcr(loaded,REVIEW_VCR_LIMITS,async()=>{},"T13"),REVIEW_VCR_LIMITS,async()=>{});assert.deepEqual(second.project,loaded.project);
});
const schema=JSON.parse(fs.readFileSync(new URL("../schemas/vfxcraft-export-3d.schema.json",import.meta.url)));
for(const preset of standardPresets().filter(p=>p.template.mode==="3d"))test("T13 公開3Dスキーマ: "+preset.name,()=>{
    const effect=exportEffect3D(preset.template,true);assert.equal(conforms(schema,effect),true);assert.equal(effect.coordinates.up,"+Y");assert.equal(effect.coordinates.quaternion,"xyzw");
    for(const field of ["schemaVersion","presets","isLocked","exportSettings","assetsBlob","preview"])assert.equal(Object.hasOwn(effect,field),false);
    assert.equal(conforms(schema,{...effect,version:999}),false);assert.equal(conforms(schema,{...effect,extra:1}),false);
});
test("T13 到達する素材だけを相対パスで出力し、編集情報と素材実体を混同しない",()=>{
    const project=newEditorProject("3d","basic","image"),a={id:crypto.randomUUID(),name:"used.png",mediaType:"image/png",width:1,height:1},b={...a,id:crypto.randomUUID(),name:"unused.png"};
    const effect=exportEffect3D({...project,assets:[a,b],materials:project.materials.map(m=>({...m,textureAssetId:a.id}))},false);
    assert.equal(effect.assets.length,1);assert.match(effect.assets[0].path,/^assets\//);assert.equal(conforms(schema,effect),true);
    assert.throws(()=>exportEffect3D(p,true));assert.throws(()=>exportEffect3D({...project,layers:[{...project.layers[0],parentId:project.layers[0].id}]},true));
});
test("T13 公開3Dサンプル4種と2Dメタデータは公開スキーマを満たす",()=>{
    for(const name of ["basic","hierarchy","animated","textured"]){const effect=JSON.parse(fs.readFileSync(new URL(`../docs/export/examples/${name}.json`,import.meta.url)));assert.equal(conforms(schema,effect),true,name);}
    const metadata=JSON.parse(fs.readFileSync(new URL("../docs/export/examples/frames/metadata.json",import.meta.url))),frameSchema=JSON.parse(fs.readFileSync(new URL("../schemas/vfxcraft-frames.schema.json",import.meta.url)));
    assert.equal(conforms(frameSchema,metadata),true);for(const frame of metadata.frames){const bytes=fs.readFileSync(new URL(`../docs/export/examples/frames/${frame.filename}`,import.meta.url));assert.equal(bytes.subarray(1,4).toString(),"PNG");assert.equal(bytes.readUInt32BE(16),frame.width);assert.equal(bytes.readUInt32BE(20),frame.height);}
});
