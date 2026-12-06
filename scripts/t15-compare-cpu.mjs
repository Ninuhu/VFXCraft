import {performance} from "node:perf_hooks";
import {pathToFileURL} from "node:url";
import path from "node:path";
import os from "node:os";
import {createHash} from "node:crypto";
import {newEditorProject} from "../src/app/editor/projectFactory.ts";
import {validateProject} from "../src/core/document/validateDocument.ts";
import {collectMaterialParticles} from "../src/rendering/materialParticleData.ts";

// 初回のローカル空間のばらつきを再検証する。同じプロセス・同じ文書で実行順を交互にする。
// 参照ソースはgit archive fee2bc3 srcから.local-backups/t15-before-sourceへ展開したもの。
const reference=await import(pathToFileURL(path.resolve(".local-backups/t15-before-source/src/rendering/materialParticleData.ts")).href);
const summary=values=>{const sorted=[...values].sort((a,b)=>a-b),q=p=>sorted[Math.ceil(sorted.length*p)-1];return {meanMs:values.reduce((a,b)=>a+b,0)/values.length,medianMs:q(.5),p95Ms:q(.95),p99Ms:q(.99),maxMs:sorted.at(-1)};};
const measurements=[];
for(const mode of ["2d","3d"])for(const space of ["local","world"])for(const count of [1000,5000,10000,20000,50000]){
    const base=newEditorProject(mode,"basic","paired benchmark"),project=validateProject({...base,emitters:base.emitters.map(e=>({...e,emission:{kind:"continuous",ratePerSecond:count-1},lifetimeUs:2000000,
        ...(mode==="2d"?{particle2d:{...e.particle2d,space}}:{particle3d:{...e.particle3d,space}})}))});
    const values=[[],[]],collectors=[reference.collectMaterialParticles,collectMaterialParticles],samples=[];
    for(let iteration=0;iteration<35;iteration++)for(const index of iteration%2?[1,0]:[0,1]){const start=performance.now();samples[index]=collectors[index](project,1000000);if(iteration>=5)values[index].push(performance.now()-start);}
    const fingerprints=samples.map(items=>createHash("sha256").update(JSON.stringify(items.map(({key,materialId,...sample})=>sample))).digest("hex"));
    const before=summary(values[0]),after=summary(values[1]);measurements.push({mode,space,count,warmup:5,repetitions:30,before,after,improvementPercent:(1-after.medianMs/before.medianMs)*100,equal:fingerprints[0]===fingerprints[1]});
}
console.log(JSON.stringify({referenceCommit:"fee2bc3",method:"alternating order, same process and document",node:process.version,cpu:os.cpus()[0]?.model,measurements},null,2));
