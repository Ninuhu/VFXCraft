import { MaterialPreview } from "../src/rendering/MaterialPreview.ts";
import { newEditorProject } from "../src/app/editor/projectFactory.ts";
import { ProjectFileFlow } from "../src/app/projectFiles/projectFileFlow.ts";
import { REVIEW_VCR_LIMITS, writeVcr, readVcr } from "../src/core/persistence/vcrArchive.ts";
import { verifyBrowserImage } from "../src/app/projectFiles/browserProjectFiles.ts";
import { importProjectImage } from "../src/app/projectFiles/projectImages.ts";
import { editImage } from "../src/app/projectFiles/assetManagement.ts";
import { standardPresets } from "../src/core/presets/standardCatalog.ts";
import { recoverySnapshot, storeRecovery, listRecovery, readRecovery } from "../src/app/editor/recovery.ts";
import { runExport } from "../src/app/export/exportJob.ts";
import { DEFAULT_EXPORT_SETTINGS } from "../src/core/export/exportSettings.ts";
import { parseAiProposal, aiProposalCommand } from "../src/core/ai/recipeProposal.ts";
import { recipe } from "../tests/fixtures/aiRecipe.mjs";

// 隔離プロファイルでのみ実行する長時間試験。実API通信・ユーザーファイル操作は行わない。
export async function runCycle(index: number) {
    const mode = index % 2 ? "3d" : "2d", start = performance.now();
    const flow = new ProjectFileFlow(newEditorProject(mode,"sample","Soak fixture"),REVIEW_VCR_LIMITS,verifyBrowserImage,"soak");
    flow.history.execute({kind:"hierarchy.add",parentId:flow.history.preview.layers[0]!.id});
    const layer = flow.history.preview.layers[0]!;
    flow.history.execute({kind:"key.add",layerId:layer.id,property:"opacity",key:{offsetUs:1000000,value:.5,interpolation:"linear"}});
    flow.history.undo();flow.history.redo();
    const preset=standardPresets().filter(p=>p.template.mode===mode)[index%50]!;
    if(preset.template.durationUs>flow.history.preview.durationUs)flow.history.execute({kind:"timeline.duration",durationUs:preset.template.durationUs});
    flow.history.execute({kind:"preset.apply",preset});
    const source=document.createElement("canvas");source.width=source.height=16;source.getContext("2d")!.fillRect(0,0,16,16);
    const blob=await new Promise<Blob>(resolve=>source.toBlob(b=>resolve(b!),"image/png"));
    const image=await editImage(blob,{x:0,y:0,width:8,height:8,turns:1,flipX:true,flipY:false});
    await importProjectImage(flow,image,verifyBrowserImage);source.width=source.height=0;
    const archive=await writeVcr({project:flow.history.preview,images:new Map(flow.history.preview.assets.map(asset=>[asset.id.toLowerCase(),flow.getImage(asset.id)!]))},REVIEW_VCR_LIMITS,verifyBrowserImage,"test");
    const loaded=await readVcr(archive,REVIEW_VCR_LIMITS,verifyBrowserImage);
    const snapshot=await recoverySnapshot(flow,verifyBrowserImage);await storeRecovery(snapshot);await readRecovery(snapshot,verifyBrowserImage);
    const proposal=parseAiProposal(JSON.stringify(recipe(mode)),mode); // 課金のない構造化応答fixture
    flow.history.execute(aiProposalCommand(flow.history.preview,proposal));flow.history.undo();flow.history.redo();flow.history.undo();
    const canvas=document.createElement("canvas"), renderer=new MaterialPreview(canvas), frames=[],times=[];let stats;
    try {
        let previous=performance.now();
        for(let i=0;i<30;i++){await new Promise(requestAnimationFrame);const now=performance.now();frames.push(now-previous);previous=now;
            const begin=performance.now();stats=renderer.draw(loaded.project,i*33000,{light:index%3===0,images:new Map()});times.push(performance.now()-begin);}
        if(renderer.glError)throw new Error("WebGL failure");
    }finally{renderer.dispose();canvas.width=canvas.height=0;}
    if(mode==="2d"){
        await runExport({project:loaded.project,images:loaded.images,settings:{...DEFAULT_EXPORT_SETTINGS,width:128,height:128,format:"png"},currentUs:1000000});
        const controller=new AbortController();let cancelled=false;
        try{await runExport({project:loaded.project,images:loaded.images,settings:{...DEFAULT_EXPORT_SETTINGS,width:128,height:128,format:"sequence"},currentUs:1000000,signal:controller.signal,progress:value=>{if(value.completed>=1)controller.abort();}});}catch(error){if(controller.signal.aborted)cancelled=true;else throw error;}
        if(!cancelled)throw new Error("Export cancellation failed");
    }
    const entries=await listRecovery();
    return {index,mode,elapsedMs:performance.now()-start,frames,cpuMs:times,stats,recoveryCount:entries.length,archiveBytes:archive.size,
        heapBytes:(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize??null};
}
