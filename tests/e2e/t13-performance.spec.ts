import { test } from "@playwright/test";
test("T13性能: 解像度・フレーム数別の正確出力と環境上限",async({page},info)=>{
    test.setTimeout(360000);await page.goto("/");
    const results=await page.evaluate(async()=>{
        const jobPath="/src/app/export/exportJob.ts",factoryPath="/src/app/editor/projectFactory.ts",settingsPath="/src/core/export/exportSettings.ts",rendererPath="/src/rendering/MaterialPreview.ts";
        const {runExport}=await import(jobPath),{newEditorProject}=await import(factoryPath),{DEFAULT_EXPORT_SETTINGS}=await import(settingsPath),{MaterialPreview}=await import(rendererPath);
        const project=newEditorProject("2d","sample","benchmark"),canvas=document.createElement("canvas"),probe=new MaterialPreview(canvas);const dimension=probe.maxOutputDimension;probe.dispose();
        const output=[];let maximumGapMs=0,previous=performance.now();const timer=setInterval(()=>{const now=performance.now();maximumGapMs=Math.max(maximumGapMs,now-previous);previous=now;},10);
        try{for(const [width,height,count]of [[256,256,60],[512,512,120],[1024,1024,60],[1920,1080,1],[4096,4096,1]]){
            const samples=[];let bytes=0;
            for(let iteration=0;iteration<4;iteration++){
                const start=performance.now(),result=await runExport({project,images:new Map(),settings:{...DEFAULT_EXPORT_SETTINGS,format:count===1?"png":"sequence",width,height,fps:30,range:count===1?"current":"custom",startUs:0,endUs:Math.round(count/30*1e6),bloom:true},currentUs:1000000});
                bytes=result.blob.size;if(iteration>0)samples.push(performance.now()-start);
            }
            output.push({width,height,frames:count,samples,bytes});
        }}finally{clearInterval(timer);}
        const memory=(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize;
        return {browser:navigator.userAgent,resolution:[innerWidth,innerHeight],samples:3,warmup:1,dimension,maximumGapMs,usedJSHeapBytes:memory??null,conditions:output};
    });
    console.log("T13_PERFORMANCE "+JSON.stringify(results));await info.attach("t13-performance.json",{body:JSON.stringify(results,null,2),contentType:"application/json"});
});
