import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";

test("T15 描画性能・再現性・全100プリセットの描画と保存往復", async ({ page }, info) => {
    await page.goto("/");
    const data = await page.evaluate(async () => {
        const paths = ["/src/rendering/MaterialPreview.ts", "/src/app/editor/projectFactory.ts", "/src/core/document/validateDocument.ts", "/src/core/presets/standardCatalog.ts", "/src/core/editing/history.ts", "/src/core/persistence/vcrArchive.ts"];
        const [{MaterialPreview},{newEditorProject},{validateProject},{standardPresets},{EditingHistory},{writeVcr,readVcr,REVIEW_VCR_LIMITS}] = await Promise.all(paths.map(path=>import(path)));
        const canvas = document.createElement("canvas"), renderer = new MaterialPreview(canvas), images = new Map();
        const conditions = [], presets = [], sheets: string[] = [];
        const summary = (values: number[]) => { const sorted=[...values].sort((a,b)=>a-b); return { mean:values.reduce((a,b)=>a+b,0)/values.length, median:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],p99:sorted[Math.ceil(sorted.length*.99)-1],max:sorted.at(-1),overBudget:values.filter(x=>x>16.67).length/values.length }; };
        try {
            for (const mode of ["2d","pixel","3d"]) for (const count of [1000,5000,10000,20000,50000]) for (const light of [false,true]) for(const bloom of [false,true]) {
                const base = newEditorProject(mode==="pixel"?"2d":mode,"sample","benchmark");
                const project = validateProject({...base,...(mode==="pixel"?{drawing:"pixel",pixelScale:4}:{}),layers:[base.layers[0]],materials:base.materials.map((m:Record<string,unknown>)=>({...m,appearance:{...m.appearance as object,bloomStrength:bloom?1.5:0}})),emitters:base.emitters.map((e: Record<string,unknown>)=>({...e,emission:{kind:"burst",count},lifetimeUs:3000000}))});
                const frames=[],cpu=[],stages=[]; let stats,previous=performance.now();
                for (let i=0;i<23;i++) { await new Promise(requestAnimationFrame); const start=performance.now(),gap=start-previous;previous=start;stats=renderer.draw(project,1000000+i*1000,{light,images}); if(i>=3){cpu.push(performance.now()-start);stages.push(stats);frames.push(gap);} }
                conditions.push({mode,count:stats.count,light,bloom,samples:20,warmup:3,cpuMs:summary(cpu),frameMs:summary(frames),drawFps:1000/(frames.reduce((a,b)=>a+b,0)/frames.length),stages});
            }
            for(const mode of ["2d","3d"]) {
                const sheet=document.createElement("canvas");sheet.width=5*240;sheet.height=10*165;const ctx=sheet.getContext("2d")!;ctx.fillStyle="#171724";ctx.fillRect(0,0,sheet.width,sheet.height);ctx.font="11px sans-serif";
                for(const [index,preset] of standardPresets().filter((p:{template:{mode:string}})=>p.template.mode===mode).entries()) {
                    const times=[Math.min(100000,preset.template.durationUs),preset.previewUs??1000000,Math.max(0,preset.template.durationUs-100000)];
                    const counts=[];
                    for(const time of times){const stats=renderer.draw(preset.template,time,{light:false,images});counts.push(stats.count);if(renderer.glError)throw new Error("GL failure");}
                    renderer.draw(preset.template,times[1],{light:false,images});
                    const pixels=canvas.getContext("2d")!.getImageData(0,0,canvas.width,canvas.height).data;let visible=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i])visible++;
                    ctx.drawImage(canvas,index%5*240,Math.floor(index/5)*165,240,140);ctx.fillStyle="white";ctx.fillText(preset.name,index%5*240+3,Math.floor(index/5)*165+155);
                    presets.push({id:preset.id,name:preset.name,mode,counts,visible});
                    const history=new EditingHistory({...newEditorProject(mode,"empty","roundtrip"),durationUs:preset.template.durationUs});
                    history.execute({kind:"preset.apply",preset});const expected=JSON.stringify(history.preview);history.undo();if(history.preview.layers.length)throw new Error("Preset Undo failure");history.redo();
                    const archive=await writeVcr({project:history.preview,images:new Map()},REVIEW_VCR_LIMITS,async()=>{},"test");
                    const loaded=await readVcr(archive,REVIEW_VCR_LIMITS,async()=>{},"test");if(JSON.stringify(loaded.project)!==expected)throw new Error("Preset save roundtrip failure");
                }
                sheets.push(sheet.toDataURL("image/png"));sheet.width=sheet.height=0;
            }
            return {userAgent:navigator.userAgent,dpr:devicePixelRatio,resolution:[640,360],gpuTime:null,conditions,presets,sheets};
        } finally {renderer.dispose();canvas.width=canvas.height=0;}
    });
    expect(data.presets).toHaveLength(100);expect(data.presets.every(p=>p.visible>0)).toBe(true);
    for(const [index,url] of data.sheets.entries())await fs.writeFile(info.outputPath(`presets-${index===0?"2d":"3d"}.png`),Buffer.from(url.split(",")[1]!,"base64"));
    await fs.writeFile(info.outputPath("performance.json"),JSON.stringify({...data,sheets:undefined},null,2));
});
