import { performance } from "node:perf_hooks";
import os from "node:os";
import { createHash } from "node:crypto";
import { newEditorProject } from "../src/app/editor/projectFactory.ts";
import { validateProject } from "../src/core/document/validateDocument.ts";
import { collectMaterialParticles } from "../src/rendering/materialParticleData.ts";

// 同一条件で基準値と変更後を比較する。GPU時間は計測しない。
const results = [];
for (const mode of ["2d", "3d"]) for (const space of ["local", "world"]) for (const count of [1000, 5000, 10000, 20000, 50000]) {
    const base = newEditorProject(mode, "basic", "benchmark");
    const project = validateProject({ ...base, emitters: base.emitters.map(emitter => ({ ...emitter,
        emission: { kind: "continuous", ratePerSecond: count - 1 }, lifetimeUs: 2000000,
        ...(mode === "2d" ? { particle2d: { ...emitter.particle2d, space } } : { particle3d: { ...emitter.particle3d, space } }) })) });
    const samples = []; let particles;
    for (let iteration = 0; iteration < 13; iteration++) {
        const start = performance.now(); particles = collectMaterialParticles(project, 1000000);
        if (iteration >= 3) samples.push(performance.now() - start);
    }
    const ordered = samples.toSorted((a,b)=>a-b), quantile = p => ordered[Math.ceil(ordered.length*p)-1];
    const fingerprint = createHash("sha256").update(JSON.stringify(particles.map(({key,materialId,...sample})=>sample))).digest("hex");
    results.push({ mode, space, requested: count, actual: particles.length, warmup:3, repetitions:10,
        meanMs:samples.reduce((a,b)=>a+b,0)/samples.length, medianMs:quantile(.5), p95Ms:quantile(.95), p99Ms:quantile(.99), maxMs:ordered.at(-1), fingerprint });
}
console.log(JSON.stringify({ node:process.version, os:os.platform()+" "+os.release(), cpu:os.cpus()[0]?.model,
    ramBytes:os.totalmem(), gpuTime:"unavailable", measurements:results },null,2));
