import test from "node:test";
import assert from "node:assert/strict";
import { standardPresets, searchPresets, PRESET_CATEGORIES } from "../src/core/presets/standardCatalog.ts";
import { capturePreset } from "../src/core/presets/presetEditing.ts";
import { readPreset, writePreset } from "../src/core/presets/presetArchive.ts";
import { validatePreset, validateProject } from "../src/core/document/validateDocument.ts";
import { DOCUMENT_SCHEMA_VERSION } from "../src/core/document/model.ts";
import { EditingHistory } from "../src/core/editing/history.ts";
import { newEditorProject } from "../src/app/editor/projectFactory.ts";
import { ProjectFileFlow } from "../src/app/projectFiles/projectFileFlow.ts";
import { importProjectImage } from "../src/app/projectFiles/projectImages.ts";
import { imageHash, importImages, assetUsage } from "../src/app/projectFiles/assetManagement.ts";
import { evaluateParticles2D } from "../src/core/particles/evaluate2D.ts";
import { evaluateParticles3D } from "../src/core/particles/evaluate3D.ts";
import { readVcr, writeVcr, REVIEW_VCR_LIMITS } from "../src/core/persistence/vcrArchive.ts";
import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js";

const verify = async () => {}; // ブラウザ側で全対象形式の実デコードも行う
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMIqDjxHwAFPAKQ8H9qXAAAAABJRU5ErkJggg==","base64");
const presets = standardPresets();
const flowOf = (mode = "2d") => new ProjectFileFlow(newEditorProject(mode,"basic","T12"),REVIEW_VCR_LIMITS,verify,"test");
const samplesAt = (project,time) => project.mode === "2d" ? project.layers.flatMap((layer) => evaluateParticles2D(project,layer.id,time)) : evaluateParticles3D(project,time);

////////////////////
// 粒子評価のすべての数値を確認し、JSON化によるNaN→nullの見落としを避ける。
function finite(value) { if (typeof value === "number") assert.ok(Number.isFinite(value)); else if (value && typeof value === "object") for (const item of Object.values(value)) finite(item); }

for (const preset of presets) test(`T12 標準 ${preset.template.mode} ${preset.name}: 構造・素材・代表時刻・決定性`, () => {
    assert.deepEqual(validatePreset(preset),preset);
    for (const time of [0,preset.previewUs,3e6,5999999]) finite(samplesAt(preset.template,time));
    const expected = samplesAt(preset.template,preset.previewUs);
    assert.ok(expected.length > 0,"サムネイル時刻に粒子が存在する");
    if (preset.template.mode === "2d") assert.ok(expected.some((sample) => sample.position[0] >= 0 && sample.position[0] < 640 && sample.position[1] >= 0 && sample.position[1] < 360),"代表時刻で画面内に粒子が存在する");
    samplesAt(preset.template,0); assert.deepEqual(samplesAt(preset.template,preset.previewUs),expected);
    assert.throws(() => { preset.template.layers[0].values.opacity = 0; });
});

test("T12 2D/3D各50・全ID一意・カテゴリ配分・名前/色/seedを除いて構成重複なし", () => {
    assert.equal(presets.length,100); assert.equal(new Set(presets.map((preset) => preset.id)).size,100);
    for (const mode of ["2d","3d"]) {
        const list = presets.filter((preset) => preset.template.mode === mode); assert.equal(list.length,50);
        assert.deepEqual(PRESET_CATEGORIES.map((category) => list.filter((preset) => preset.category === category).length),[7,5,4,5,10,6,5,4,4]);
        const fingerprints = list.map(({ template }) => JSON.stringify(template,(key,value) => ["id","name","layerId","parentId","emitterId","materialId","seed","color","colors"].includes(key) ? undefined : value));
        assert.equal(new Set(fingerprints).size,50);
    }
});

test("T12 検索は空白・大小文字・名称・説明・タグとモード/カテゴリを扱う", () => {
    assert.equal(searchPresets(presets,"  BURST  ").length,presets.filter((preset) => preset.tags.includes("burst")).length);
    assert.ok(searchPresets(presets,"ピクセル").length >= 2);
    assert.equal(searchPresets(presets,"","炎・熱","","2d").length,7);
    assert.ok(searchPresets(presets,"","","pixel","2d").length > 0);
    assert.equal(searchPresets(presets,"",""," BURST ").length,searchPresets(presets,"","","burst").length);
});

test("T12 追加はIDを再発行し、設定・キーを独立させて一回のUndo/Redoで復元", () => {
    const history = new EditingHistory(newEditorProject("2d","empty","apply")), before = history.snapshot;
    const preset = presets.find((preset) => preset.template.mode === "2d" && preset.tags.includes("orbit"));
    history.execute({ kind: "timeline.duration",durationUs: 6e6 }); const start = history.snapshot;
    history.execute({ kind: "preset.apply",preset }); const applied = history.snapshot;
    assert.equal(history.preview.layers.length,preset.template.layers.length);
    assert.ok(history.preview.layers.every((layer) => !preset.template.layers.some((item) => item.id === layer.id)));
    assert.deepEqual(history.preview.tracks.map((track) => track.keys),preset.template.tracks.map((track) => track.keys));
    history.undo(); assert.equal(history.snapshot,start); history.redo(); assert.equal(history.snapshot,applied);
    history.execute({ kind: "layer.update",layerId: history.preview.layers[0].id,patch: { name: "独立" } });
    assert.notEqual(preset.template.layers[0].name,"独立"); assert.equal(before.project.layers.length,0);
});

test("T12 モード・ロック・尺不足・子孫を持つ置換を拒否し履歴を維持", () => {
    const flow = flowOf(), history = flow.history, first = history.preview.layers[0];
    const before = history.snapshot;
    assert.throws(() => history.execute({ kind: "preset.apply",preset: presets[50] })); assert.equal(history.snapshot,before);
    history.execute({ kind: "layer.update",layerId: first.id,patch: { isLocked: true } }); const locked = history.snapshot;
    assert.throws(() => history.execute({ kind: "preset.apply",preset: presets[0],parentId: first.id }));
    assert.throws(() => history.execute({ kind: "preset.apply",preset: presets[0],replaceLayerId: first.id })); assert.equal(history.snapshot,locked);
    history.execute({ kind: "layer.update",layerId: first.id,patch: { isLocked: false } }); history.execute({ kind: "hierarchy.add",parentId: first.id });
    const parent = history.snapshot; assert.throws(() => history.execute({ kind: "preset.apply",preset: presets[0],replaceLayerId: first.id })); assert.equal(history.snapshot,parent);
    history.execute({ kind: "timeline.duration",durationUs: 100000,outside: "keep" });
    assert.throws(() => history.execute({ kind: "preset.apply",preset: presets[0] }));
});

test("T12 単一レイヤー置換で親・順序・基本TRSを維持し、元のキーもUndoで戻す", () => {
    const history = new EditingHistory(newEditorProject("2d","basic","replace")), layer = history.preview.layers[0];
    const captured = capturePreset(history.preview,layer.id,false,"replacement");
    history.execute({ kind: "key.add",layerId: layer.id,property: "opacity",key: { offsetUs: 0,value: 0.3,interpolation: "step" } });
    const before = history.snapshot;
    history.execute({ kind: "preset.apply",preset: captured,replaceLayerId: layer.id });
    assert.deepEqual(history.preview.layers[0].values.position,layer.values.position); assert.equal(history.preview.tracks.length,0);
    history.undo(); assert.equal(history.snapshot,before); history.redo(); assert.equal(history.preview.layers.length,1);
});

test("T12 単一/階層の独立保存で親外部参照を残さず、キー時刻を維持", () => {
    const history = new EditingHistory(newEditorProject("3d","basic","capture")), root = history.preview.layers[0];
    history.execute({ kind: "hierarchy.add",parentId: root.id }); const child = history.preview.layers[1];
    history.execute({ kind: "key.add",layerId: child.id,property: "opacity",key: { offsetUs: 1e6,value: 0.5 } });
    const single = capturePreset(history.preview,child.id,false,"single"), hierarchy = capturePreset(history.preview,root.id,true,"hierarchy");
    assert.equal(single.template.layers.length,1); assert.equal(single.template.layers[0].parentId,null); assert.deepEqual(single.template.layers[0].values,child.values);
    assert.equal(hierarchy.template.layers.length,2); assert.deepEqual(single.template.tracks[0].keys,history.preview.tracks[0].keys);
    assert.notEqual(single.template.id,history.preview.id); assert.ok(!Object.hasOwn(single.template,"presets"));
});

test("T12 同一バイナリは名前が異なっても既存IDを再利用し、履歴を増やさない", async () => {
    const flow = flowOf(), first = await importProjectImage(flow,new File([png],"first.png"),verify), before = flow.history.snapshot;
    const second = await importProjectImage(flow,new File([png],"second.webp"),verify);
    assert.equal(first.id,second.id); assert.equal(flow.history.snapshot,before); assert.equal(flow.history.preview.assets.length,1);
    assert.equal(await imageHash(new Blob([png])),await imageHash(new Blob([png])));
    assert.notEqual(await imageHash(new Blob([png])),await imageHash(new Blob([png,"different"])));
});

test("T12 複数取込で追加・再利用・失敗をファイルごとに返す", async () => {
    const flow = flowOf(); const result = await importImages(flow,[new File([png],"ok.png"),new File(["bad"],"bad.png"),new File([png],"again.png")],verify);
    assert.deepEqual(result.map((item) => item.status),["imported","failed","reused"]); assert.equal(flow.history.preview.assets.length,1);
});

test("T12 プロジェクト内プリセット・画像・参照解除を保存往復とUndoで完全復元", async () => {
    const flow = flowOf(), layer = flow.history.preview.layers[0]; const asset = await importProjectImage(flow,new File([png],"asset.png"),verify);
    flow.history.execute({ kind: "material.setTexture",materialId: flow.history.preview.materials[0].id,assetId: asset.id });
    const preset = capturePreset(flow.history.preview,layer.id,true,"inside"); flow.history.execute({ kind: "preset.store",preset });
    assert.ok(assetUsage(flow.history.preview,asset.id).some((name) => name.includes("inside")));
    const file = await writeVcr({ project: flow.history.preview,images: new Map([[asset.id,new Blob([png])]]) },REVIEW_VCR_LIMITS,verify,"test");
    const loaded = await readVcr(file,REVIEW_VCR_LIMITS,verify); assert.equal(loaded.project.schemaVersion,DOCUMENT_SCHEMA_VERSION); assert.deepEqual(loaded.project,flow.history.preview);
    const before = flow.history.snapshot; flow.history.execute({ kind: "asset.remove",assetId: asset.id });
    assert.equal(flow.history.preview.presets[0].template.materials[0].textureAssetId,null); assert.equal(flow.history.preview.presets[0].template.assets.length,0);
    flow.history.undo(); assert.equal(flow.history.snapshot,before); assert.equal(flow.getImage(asset.id).size,png.length);
    const invalid = structuredClone(before.project); invalid.presets[0].template.presets = []; assert.throws(() => validateProject(invalid));
    const duplicate = structuredClone(before.project); duplicate.presets.push(duplicate.presets[0]); assert.throws(() => validateProject(duplicate));
    const collision = structuredClone(before.project); collision.presets[0].id = collision.layers[0].id; assert.throws(() => validateProject(collision));
});

test("T12 ロックされたプリセット内レイヤーの参照解除を拒否", async () => {
    const flow = flowOf(), layer = flow.history.preview.layers[0], asset = await importProjectImage(flow,new File([png],"a.png"),verify);
    flow.history.execute({ kind: "material.setTexture",materialId: flow.history.preview.materials[0].id,assetId: asset.id });
    const preset = capturePreset(flow.history.preview,layer.id,false,"locked");
    preset.template.layers[0].isLocked = true; flow.history.execute({ kind: "preset.store",preset }); const before = flow.history.snapshot;
    assert.throws(() => flow.history.execute({ kind: "asset.remove",assetId: asset.id })); assert.equal(flow.history.snapshot,before);
});

test("T12 専用プリセットファイルは全素材を持ち、破損/未知版/不正パスを拒否", async () => {
    const flow = flowOf(), asset = await importProjectImage(flow,new File([png],"image.png"),verify);
    flow.history.execute({ kind: "material.setTexture",materialId: flow.history.preview.materials[0].id,assetId: asset.id });
    const preset = capturePreset(flow.history.preview,flow.history.preview.layers[0].id,true,"portable"), images = new Map([[asset.id,new Blob([png])]]);
    const archive = await writePreset({ preset,images },verify), reopened = await readPreset(archive,verify);
    assert.deepEqual(reopened.preset,preset); assert.deepEqual(Buffer.from(await reopened.images.get(asset.id).arrayBuffer()),png);
    await assert.rejects(() => readPreset(new Blob(["bad"]),verify));
    const writer = new ZipWriter(new BlobWriter(),{ level: 0,useWebWorkers: false });
    await writer.add("../evil",new BlobReader(new Blob(["bad"])));
    const unsafe = await writer.close(); await assert.rejects(() => readPreset(unsafe,verify));
    const future = new ZipWriter(new BlobWriter(),{ level: 0,useWebWorkers: false });
    await future.add("manifest.json",new BlobReader(new Blob([JSON.stringify({ format: "VFXCraftPreset",version: 999,preset: {} })])));
    await future.add("template.vcr",new BlobReader(new Blob(["unused"])));
    const futureFile = await future.close(); await assert.rejects(() => readPreset(futureFile,verify),/未対応/);
});
test("T12 読込上限を超えるプリセットメタデータを保存前にも拒否",async()=>{
    const oversized={...presets[0],name:"x".repeat(REVIEW_VCR_LIMITS.jsonBytes)};
    await assert.rejects(()=>writePreset({preset:oversized,images:new Map()},verify),/上限/);
});
