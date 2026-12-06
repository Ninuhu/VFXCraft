import { test, expect, type Page } from "@playwright/test";
import { BlobReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";
import fs from "node:fs/promises";
import { conforms } from "../schemaValidation.mjs";

////////////////////
// ダウンロード結果をCRC検査して解析し、画面の完了表示だけを合格条件にしない。
async function unzip(bytes: Uint8Array) {
    const reader = new ZipReader(new BlobReader(new Blob([new Uint8Array(bytes)])),{checkSignature: true});
    try { const result = new Map<string,Uint8Array>(); for (const entry of await reader.getEntries()) if (!entry.directory) result.set(entry.filename,await entry.getData!(new Uint8ArrayWriter(),{checkSignature:true})); return result; }
    finally { await reader.close(); }
}
async function create(page: Page,mode = "2D") {
    await page.goto("/"); await expect(page.getByRole("button",{name:"＋ 新規プロジェクトを作成",exact:true})).toBeVisible({timeout:60000});
    await page.getByRole("button",{name:"＋ 新規プロジェクトを作成",exact:true}).click(); await page.getByRole("button",{name:mode+"エフェクト",exact:true}).click();await page.getByRole("button",{name:"作成する",exact:true}).click();
    await expect(page.getByLabel("エフェクトプレビュー")).toBeVisible({timeout:45000});await page.getByRole("button",{name:"⌂ ホーム",exact:true}).click();await page.getByRole("navigation").getByRole("button",{name:"エクスポート",exact:true}).click();
}
async function number(page: Page,label: string,value: string) { await page.getByLabel(label,{exact:true}).fill(value);await page.getByLabel(label,{exact:true}).press("Tab"); }
test("T13 正式UIからPNG連番とシートを生成し、ダウンロードのPNG/時刻/配置を検査",async({page},info)=>{
    const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));page.on("dialog",d=>void d.accept());
    await create(page);await page.getByLabel("出力形式",{exact:true}).selectOption("sequence");await number(page,"出力幅","64");await number(page,"出力高さ","36");await number(page,"出力FPS","20");
    await page.getByLabel("出力時間範囲",{exact:true}).selectOption("custom");await number(page,"終了時刻（秒）","0.1");
    await expect(page.getByTestId("export-estimate")).toContainText("2フレーム");
    await page.getByRole("button",{name:"エクスポート開始",exact:true}).click();await expect(page.getByRole("button",{name:"完成ファイルをダウンロード",exact:true})).toBeVisible({timeout:30000});
    const download=page.waitForEvent("download");await page.getByRole("button",{name:"完成ファイルをダウンロード",exact:true}).click();const file=await download;
    const bytes=await fs.readFile((await file.path())!),entries=await unzip(bytes);expect([...entries.keys()]).toEqual(["effect_0000.png","effect_0001.png","metadata.json"]);
    const metadata=JSON.parse(new TextDecoder().decode(entries.get("metadata.json")));expect(metadata.frames.map((frame:{timeUs:number})=>frame.timeUs)).toEqual([0,50000]);
    const png=Buffer.from(entries.get("effect_0000.png")!);expect(png.subarray(1,4).toString()).toBe("PNG");expect(png.readUInt32BE(16)).toBe(64);expect(png.readUInt32BE(20)).toBe(36);
    const schema=JSON.parse(await fs.readFile("schemas/vfxcraft-frames.schema.json","utf8"));expect(conforms(schema,metadata)).toBe(true);
    await fs.writeFile(info.outputPath("frames-metadata.json"),JSON.stringify(metadata,null,2)+"\n");await fs.writeFile(info.outputPath("effect_0000.png"),png);await fs.writeFile(info.outputPath("effect_0001.png"),entries.get("effect_0001.png")!);
    await page.getByLabel("出力形式",{exact:true}).selectOption("sheet");await page.getByRole("button",{name:"エクスポート開始",exact:true}).click();await expect(page.getByRole("button",{name:"完成ファイルをダウンロード",exact:true})).toBeVisible();
    const sheetDownload=page.waitForEvent("download");await page.getByRole("button",{name:"完成ファイルをダウンロード",exact:true}).click();const sheetFile=await sheetDownload;
    const sheetEntries=await unzip(await fs.readFile((await sheetFile.path())!));expect([...sheetEntries.keys()]).toEqual(["sheet.png","metadata.json"]);
    const sheetMetadata=JSON.parse(new TextDecoder().decode(sheetEntries.get("metadata.json")));expect(conforms(schema,sheetMetadata)).toBe(true);expect(sheetMetadata.frameCount).toBe(2);
    for(const frame of sheetMetadata.frames){expect(frame.x+frame.width).toBeLessThanOrEqual(sheetMetadata.width);expect(frame.y+frame.height).toBeLessThanOrEqual(sheetMetadata.height);}
    await page.screenshot({path:info.outputPath("t13-export-ui.png"),fullPage:true});expect(errors).toEqual([]);
});
test("T13 正式3D画面の公開JSONは内部.vcrと独立し、設定をUndoできる",async({page})=>{
    page.on("dialog",d=>void d.accept());await create(page,"3D");await page.getByLabel("出力形式",{exact:true}).selectOption("json");
    await expect(page.getByLabel("出力幅",{exact:true})).toHaveCount(0);await page.getByRole("button",{name:"エクスポート開始",exact:true}).click();await expect(page.getByRole("button",{name:"完成ファイルをダウンロード",exact:true})).toBeVisible();
    const download=page.waitForEvent("download");await page.getByRole("button",{name:"完成ファイルをダウンロード",exact:true}).click();const file=await download;const effect=JSON.parse(await fs.readFile((await file.path())!,"utf8"));
    expect(effect.format).toBe("VFXCraftEffect3D");expect(effect.version).toBe(1);expect(effect.schemaVersion).toBeUndefined();expect(effect.presets).toBeUndefined();expect(effect.coordinates.quaternion).toBe("xyzw");
    const schema=JSON.parse(await fs.readFile("schemas/vfxcraft-export-3d.schema.json","utf8"));expect(conforms(schema,effect)).toBe(true);
    await page.getByRole("button",{name:"↶ Undo",exact:true}).click();await expect(page.getByLabel("出力形式",{exact:true})).toHaveValue("package");
});
test("T13 実描画PNGのAlpha/Bloom/ピクセル/プレビュー一致、空フレームと原子的取消",async({page},info)=>{
    await page.goto("/");const result=await page.evaluate(async()=>{
        const jobPath="/src/app/export/exportJob.ts",factoryPath="/src/app/editor/projectFactory.ts",settingsPath="/src/core/export/exportSettings.ts",rendererPath="/src/rendering/MaterialPreview.ts",validationPath="/src/core/document/validateDocument.ts",appearancePath="/src/core/materials/materialEvaluation.ts";
        const {runExport}=await import(jobPath),{newEditorProject}=await import(factoryPath),{DEFAULT_EXPORT_SETTINGS}=await import(settingsPath),{MaterialPreview}=await import(rendererPath),{validateProject}=await import(validationPath),{DEFAULT_APPEARANCE}=await import(appearancePath);
        const raw=newEditorProject("2d","basic","pixel test");
        const project=validateProject({...raw,canvasWidth:64,canvasHeight:64,layers:raw.layers.map((l:any)=>({...l,values:{...l.values,position:[32,32]}})),emitters:raw.emitters.map((e:any)=>({...e,emission:{kind:"burst",count:1},particle2d:{...e.particle2d,speed:0,shape:{kind:"point"}}})),materials:raw.materials.map((m:any)=>({...m,blend:"alpha",color:[1,.2,.1],appearance:{...DEFAULT_APPEARANCE,opacity:.5,bloomStrength:2}}))});
        const settings={...DEFAULT_EXPORT_SETTINGS,width:64,height:64,range:"current",bloom:false};
        const image=async(blob:Blob)=>{const bitmap=await createImageBitmap(blob),canvas=document.createElement("canvas");canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext("2d")!.drawImage(bitmap,0,0);bitmap.close();const data=canvas.getContext("2d")!.getImageData(0,0,canvas.width,canvas.height).data;const result={width:canvas.width,height:canvas.height,data:[...data]};canvas.width=canvas.height=0;return result;};
        const base=await runExport({project,images:new Map(),settings,currentUs:0}),pixels=await image(base.blob);
        const canvas=document.createElement("canvas"),renderer=new MaterialPreview(canvas);renderer.draw({...project,materials:project.materials.map((m:any)=>({...m,appearance:{...m.appearance,bloomStrength:0}}))},0,{images:new Map(),light:false});const match=canvas.getContext("2d")!.getImageData(0,0,64,64).data.every((v:number,i:number)=>v===pixels.data[i]);renderer.dispose();
        const trimmed=await runExport({project,images:new Map(),settings:{...settings,trim:true},currentUs:0}),rect=trimmed.metadata.frames[0],restored=document.createElement("canvas");restored.width=restored.height=64;
        const cut=await createImageBitmap(trimmed.blob);restored.getContext("2d")!.drawImage(cut,rect.offsetX,rect.offsetY);cut.close();const restoration=restored.getContext("2d")!.getImageData(0,0,64,64).data.every((v:number,i:number)=>v===pixels.data[i]);restored.width=restored.height=0;
        const wide=await image((await runExport({project,images:new Map(),settings:{...settings,width:128,height:64,trim:true},currentUs:0})).blob);
        const bloom=await image((await runExport({project,images:new Map(),settings:{...settings,bloom:true},currentUs:0})).blob);
        const areas=(data:number[])=>data.filter((v,i)=>i%4===3&&v>0).length;
        const modes=[],comparison=document.createElement("canvas");comparison.width=4*128;comparison.height=3*96;const comparisonContext=comparison.getContext("2d")!;
        for(const [row,blend]of ["alpha","additive","multiply"].entries())for(const [column,color]of [[0,0,0],[1,1,1],[.1,.2,.4],null].entries()){
            const p={...project,materials:project.materials.map((m:any)=>({...m,blend}))};const output=await runExport({project:p,images:new Map(),settings:{...settings,background:color?"solid":"transparent",color:color??[0,0,0]},currentUs:0});
            const bitmap=await createImageBitmap(output.blob);comparisonContext.fillStyle=column===3?"#999":"#333";comparisonContext.fillRect(column*128,row*96,128,96);comparisonContext.drawImage(bitmap,column*128,row*96,128,80);bitmap.close();comparisonContext.fillStyle="white";comparisonContext.font="10px sans-serif";comparisonContext.fillText(blend+" / "+["black","white","blue","alpha"][column],column*128+2,row*96+92);
            if(column===2){const frame=await image(output.blob);modes.push(frame.data.slice((32*64+32)*4,(32*64+32)*4+4));}
        }
        const comparisonBlob=await new Promise<Blob>(resolve=>comparison.toBlob(b=>resolve(b!),"image/png"));comparison.width=comparison.height=0;
        const pixel=[];for(const scale of [2,4,8])for(const pixelBloom of ["pixel","smooth"]){const frame=await runExport({project:{...project,drawing:"pixel",pixelScale:scale,preview:{background:{},bloom:{radius:8,threshold:.1},pixelBloom}},images:new Map(),settings:{...settings,bloom:true},currentUs:0});pixel.push({scale,pixelBloom,bytes:frame.blob.size});}
        const empty=await runExport({project:newEditorProject("2d","empty","empty"),images:new Map(),settings:{...settings,format:"sequence",range:"custom",startUs:0,endUs:100000,fps:20,trim:true},currentUs:0});
        const abort=new AbortController();let cancelled=false;try{await runExport({project,images:new Map(),settings:{...settings,format:"sequence",range:"whole"},currentUs:0,signal:abort.signal,progress:(p:any)=>{if(p.stage==="フレーム完了")abort.abort();}});}catch{cancelled=abort.signal.aborted;}
        const large=await runExport({project,images:new Map(),settings:{...settings,width:8192,height:8192},currentUs:0}); // T15で帯PNGにより実生成可能になった
        const largeHeader=new DataView(await large.blob.slice(16,24).arrayBuffer()),largeSize=[largeHeader.getUint32(0),largeHeader.getUint32(4)];
        return {png:[...new Uint8Array(await base.blob.arrayBuffer())],comparison:[...new Uint8Array(await comparisonBlob.arrayBuffer())],pixels,match,restoration,trimSize:[rect.width,rect.height],wideSize:[wide.width,wide.height],bloomArea:areas(bloom.data),baseArea:areas(pixels.data),modes,pixel,empty:[...new Uint8Array(await empty.blob.arrayBuffer())],cancelled,largeSize};
    });
    expect(result.match).toBe(true);expect(result.pixels.data[3]).toBe(0);expect(result.baseArea).toBeGreaterThan(0);expect(result.bloomArea).toBeGreaterThan(result.baseArea);expect(new Set(result.modes.map(v=>v.join(","))).size).toBe(3);expect(result.cancelled).toBe(true);expect(result.largeSize).toEqual([8192,8192]);
    for(let index=0;index<result.pixels.data.length;index+=4)if(result.pixels.data[index+3]===0)expect(result.pixels.data.slice(index,index+3)).toEqual([0,0,0]);
    expect(result.restoration).toBe(true);expect(result.trimSize).toEqual(result.wideSize);expect(result.trimSize[0]).toBeLessThan(64);
    const empty=await unzip(new Uint8Array(result.empty)),metadata=JSON.parse(new TextDecoder().decode(empty.get("metadata.json")));expect(metadata.frames).toHaveLength(2);expect(metadata.frames.every((f:{empty:boolean;width:number;height:number})=>f.empty&&f.width===1&&f.height===1)).toBe(true);
    await fs.writeFile(info.outputPath("t13-transparent.png"),Buffer.from(result.png));
    await fs.writeFile(info.outputPath("t13-blend-comparison.png"),Buffer.from(result.comparison));
});
test("T13 3Dパッケージは使用画像だけを同梱し、出力中編集・保存済み位置を分離",async({page})=>{
    await page.goto("/");const result=await page.evaluate(async()=>{
        const jobPath="/src/app/export/exportJob.ts",factoryPath="/src/app/editor/projectFactory.ts",settingsPath="/src/core/export/exportSettings.ts",historyPath="/src/core/editing/history.ts";
        const {runExport}=await import(jobPath),{newEditorProject}=await import(factoryPath),{DEFAULT_EXPORT_SETTINGS}=await import(settingsPath),{EditingHistory}=await import(historyPath);
        const base=newEditorProject("3d","basic","assets"),canvas=document.createElement("canvas");canvas.width=canvas.height=1;canvas.getContext("2d")!.fillRect(0,0,1,1);const blob=await new Promise<Blob>(resolve=>canvas.toBlob(b=>resolve(b!),"image/png"));
        const a={id:crypto.randomUUID(),name:"used.png",mediaType:"image/png",width:1,height:1},b={...a,id:crypto.randomUUID(),name:"unused.png"};
        const project={...base,exportSettings:{...DEFAULT_EXPORT_SETTINGS,format:"package",width:256},assets:[a,b],materials:base.materials.map((m:any)=>({...m,textureAssetId:a.id}))},history=new EditingHistory(project);history.markSaved(history.snapshot);const snapshot=history.snapshot;
        const job=runExport({project:snapshot.project,images:new Map([[a.id,blob],[b.id,blob]]),settings:{...DEFAULT_EXPORT_SETTINGS,format:"package"},currentUs:0});
        history.execute({kind:"layer.update",layerId:project.layers[0].id,patch:{name:"after export"}});const file=await job;
        const flowPath="/src/app/projectFiles/projectFileFlow.ts",archivePath="/src/core/persistence/vcrArchive.ts",filesPath="/src/app/projectFiles/browserProjectFiles.ts",recoveryPath="/src/app/editor/recovery.ts";
        const {ProjectFileFlow}=await import(flowPath),{REVIEW_VCR_LIMITS}=await import(archivePath),{verifyBrowserImage}=await import(filesPath),{recoverySnapshot,storeRecovery,readRecovery}=await import(recoveryPath);
        const flow=new ProjectFileFlow(history.snapshot.project,REVIEW_VCR_LIMITS,verifyBrowserImage,"test");flow.rememberImage(a.id,blob);flow.rememberImage(b.id,blob);const entry=await recoverySnapshot(flow,verifyBrowserImage);await storeRecovery(entry);const restored=await readRecovery(entry,verifyBrowserImage);
        return {bytes:[...new Uint8Array(await file.blob.arrayBuffer())],dirty:!history.isSaved,snapshotName:snapshot.project.layers[0].name,currentName:history.snapshot.project.layers[0].name,restoredWidth:restored.project.exportSettings.width};
    });
    const entries=await unzip(new Uint8Array(result.bytes)),effect=JSON.parse(new TextDecoder().decode(entries.get("effect.json")));expect(entries.size).toBe(3);expect(effect.assets).toHaveLength(1);expect(entries.has(effect.assets[0].path)).toBe(true);expect(effect.layers[0].name).toBe(result.snapshotName);expect(result.currentName).toBe("after export");expect(result.dirty).toBe(true);expect(result.restoredWidth).toBe(256);
});
