import {test,expect} from "@playwright/test";
import fs from "node:fs/promises";

test("T15 帯PNGは通常描画と整合し、8192透過・Bloom・取消を検証",async({page},info)=>{
    test.setTimeout(600000);await page.goto("/");
    const result=await page.evaluate(async()=>{
        const [{MaterialPreview},{newEditorProject},{stripPng},{runExport},{DEFAULT_EXPORT_SETTINGS}]=await Promise.all(["/src/rendering/MaterialPreview.ts","/src/app/editor/projectFactory.ts","/src/app/export/stripExport.ts","/src/app/export/exportJob.ts","/src/core/export/exportSettings.ts"].map(path=>import(path)));
        const project=newEditorProject("2d","sample","large"),images=new Map(),canvas=document.createElement("canvas"),renderer=new MaterialPreview(canvas),results=[];
        const originalWorker=window.Worker,activeWorkers=new Set<Worker>();let createdWorkers=0,peakWorkers=0,proof:number[]=[];
        window.Worker=class extends originalWorker {constructor(url:string|URL,options?:WorkerOptions){super(url,options);activeWorkers.add(this);createdWorkers++;peakWorkers=Math.max(peakWorkers,activeWorkers.size);}override terminate(){activeWorkers.delete(this);super.terminate();}};
        try{
            for(const pixel of [false,true])for(const bloom of [false,true]){
                const p={...project,drawing:pixel?"pixel":"normal",pixelScale:4};renderer.draw(p,1000000,{light:false,images,output:{width:512,height:512,bloom}});
                const original=canvas.getContext("2d")!.getImageData(0,0,512,512).data;
                const {blob}=await stripPng(renderer,canvas,p,1000000,512,512,{light:false,images},bloom,false),bitmap=await createImageBitmap(blob),copy=document.createElement("canvas");copy.width=copy.height=512;copy.getContext("2d")!.drawImage(bitmap,0,0);bitmap.close();
                const actual=copy.getContext("2d")!.getImageData(0,0,512,512).data;let total=0,max=0,different=0;for(let i=0;i<actual.length;i++){const delta=Math.abs(actual[i]-original[i]);total+=delta;max=Math.max(max,delta);if(delta>3)different++;}
                results.push({kind:"comparison",pixel,bloom,meanDelta:total/actual.length,maxDelta:max,differentFraction:different/actual.length});copy.width=copy.height=0;
            }
            let maxPulseGap=0,last=performance.now();const pulse=setInterval(()=>{const now=performance.now();maxPulseGap=Math.max(maxPulseGap,now-last);last=now;},10);
            try{for(const size of [4096,8192])for(const bloom of [false,true]){
                const start=performance.now(),output=await runExport({project,images,settings:{...DEFAULT_EXPORT_SETTINGS,format:"png",width:size,height:size,bloom},currentUs:1000000});
                const bitmap=await createImageBitmap(output.blob),probe=document.createElement("canvas");probe.width=probe.height=128;probe.getContext("2d")!.drawImage(bitmap,0,0,128,128);let opaque=0,transparent=0;const pixels=probe.getContext("2d")!.getImageData(0,0,128,128).data;
                for(let i=3;i<pixels.length;i+=4){if(pixels[i])opaque++;else transparent++;}
                results.push({kind:"large",size,bloom,width:bitmap.width,height:bitmap.height,bytes:output.blob.size,elapsedMs:performance.now()-start,opaque,transparent,heap:(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize??null});
                if(size===8192&&bloom)proof=[...new Uint8Array(await output.blob.arrayBuffer())];
                bitmap.close();probe.width=probe.height=0;
            }}finally{clearInterval(pulse);}
            const controller=new AbortController();let cancelled=false;try{await runExport({project,images,settings:{...DEFAULT_EXPORT_SETTINGS,width:8192,height:8192,format:"png"},currentUs:1000000,signal:controller.signal,progress:(p:{stage:string})=>{if(p.stage==="帯描画・PNG圧縮")controller.abort();}});}catch(error){if(!controller.signal.aborted)throw error;cancelled=true;}
            return {results,cancelled,maxPulseGap,userAgent:navigator.userAgent,workers:{created:createdWorkers,peak:peakWorkers,remaining:activeWorkers.size},proof};
        }finally{window.Worker=originalWorker;renderer.dispose();canvas.width=canvas.height=0;}
    });
    await fs.writeFile(info.outputPath("large-export.json"),JSON.stringify({...result,proof:undefined},null,2));await fs.writeFile(info.outputPath("8192-bloom.png"),new Uint8Array(result.proof));
    expect(result.workers.peak).toBe(1);expect(result.workers.remaining).toBe(0);
    expect(result.cancelled).toBe(true);
    for(const value of result.results){if(value.kind==="comparison"){expect(value.meanDelta).toBeLessThan(.3);expect(value.differentFraction).toBeLessThan(.005);}else{expect(value.width).toBe(value.size);expect(value.height).toBe(value.size);expect(value.opaque).toBeGreaterThan(0);expect(value.transparent).toBeGreaterThan(0);}}
});
