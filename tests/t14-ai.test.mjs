import test from "node:test";
import assert from "node:assert/strict";
import { parseAiProposal, aiProposalCommand } from "../src/core/ai/recipeProposal.ts";
import { requestAiProposal, AI_MODEL } from "../server/aiProvider.mjs";
import { newEditorProject } from "../src/app/editor/projectFactory.ts";
import { ProjectFileFlow } from "../src/app/projectFiles/projectFileFlow.ts";
import { REVIEW_VCR_LIMITS } from "../src/core/persistence/vcrArchive.ts";

import { recipe } from "./fixtures/aiRecipe.mjs";
import {validateProject} from "../src/core/document/validateDocument.ts";
for (const mode of ["2d", "3d"]) test(`T14 AI ${mode} 候補は独立文書・新規IDで生成し、一回のUndo/Redoに統合`, () => {
    const result = parseAiProposal(JSON.stringify(recipe(mode)), mode), other = parseAiProposal(JSON.stringify(recipe(mode)), mode);
    assert.notEqual(result.project.layers[0].id, other.project.layers[0].id);
    const flow = new ProjectFileFlow(newEditorProject(mode, "basic", "Original"), REVIEW_VCR_LIMITS, async () => {}, "test");
    const before = flow.history.snapshot;
    flow.history.execute(aiProposalCommand(before.project, result));
    assert.equal(flow.history.preview.layers.length, 2); flow.history.undo(); assert.deepEqual(flow.history.preview, before.project);
    flow.history.redo(); assert.equal(flow.history.preview.layers.length, 2);
});
test("T14 AI 任意コード・未知属性・不正参照・モード違い・過大負荷・重複キーを拒否", () => {
    assert.throws(() => parseAiProposal("alert('x')", "2d"));
    const script = recipe(); script.layers[0].script = "test fixture";
    assert.throws(() => parseAiProposal(JSON.stringify(script), "2d"));
    const cycle = recipe(); cycle.layers[0].parentIndex = 0; assert.throws(() => parseAiProposal(JSON.stringify(cycle), "2d"));
    assert.throws(() => parseAiProposal(JSON.stringify(recipe("3d")), "2d"));
    const large = recipe(); large.layers[0].amount = 200000; assert.throws(() => parseAiProposal(JSON.stringify(large), "2d"));
    const keys = recipe(); keys.layers[0].keys = [0, 0].map((offsetUs) => ({ property: "opacity", offsetUs, interpolation: "linear", value: .5 }));
    assert.throws(() => parseAiProposal(JSON.stringify(keys), "2d"));
});
test("T14 AI ロック中の置換拒否は文書を保持する", () => {
    const flow = new ProjectFileFlow(newEditorProject("2d", "basic", "Original"), REVIEW_VCR_LIMITS, async () => {}, "test");
    const layerId = flow.history.preview.layers[0].id;
    flow.history.execute({ kind: "layer.update", layerId, patch: { isLocked: true } });
    const before = flow.history.snapshot;
    assert.throws(() => aiProposalCommand(before.project, parseAiProposal(JSON.stringify(recipe()), "2d"), layerId));
    assert.equal(flow.history.snapshot, before);
});
test("T15 AIは既存文書との合算負荷も検証し、拒否時に履歴を増やさない",()=>{
    const base=newEditorProject("2d","basic","budget"),project=validateProject({...base,emitters:base.emitters.map(item=>({...item,emission:{kind:"burst",count:150000}}))});
    const response=recipe();response.layers[0].emission="burst";response.layers[0].amount=100000;const proposal=parseAiProposal(JSON.stringify(response),"2d");
    const flow=new ProjectFileFlow(project,REVIEW_VCR_LIMITS,async()=>{},"test"),before=flow.history.snapshot;
    assert.throws(()=>aiProposalCommand(before.project,proposal),/AI_PARTICLE_LIMIT/);assert.equal(flow.history.snapshot,before);assert.equal(flow.history.canUndo,false);
    assert.doesNotThrow(()=>aiProposalCommand(before.project,proposal,before.project.layers[0].id));
});
test("T14 AI 固定公式URL・Structured Outputs・保存禁止をモック通信で確認し、鍵を結果へ含めない", async () => {
    const secret = "fixture-key-not-a-real-api-key";
    let requests = 0;
    const result = await requestAiProposal({ key: secret, prompt: "Fixture effect", mode: "2d" }, async (url, init) => {
        requests++; assert.equal(url, "https://api.openai.com/v1/responses"); assert.equal(init.headers.Authorization, "Bearer " + secret);
        const body = JSON.parse(init.body); assert.equal(body.model, AI_MODEL); assert.equal(body.store, false); assert.equal(body.text.format.strict, true);
        assert.equal(JSON.stringify(body).includes(secret), false);
        return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(recipe()) }] }] });
    });
    assert.equal(requests, 1); assert.equal(JSON.stringify(result).includes(secret), false);
});
test("T14 AI 認証・レート制限は安全なコードだけ返し、有料自動再試行しない", async () => {
    for (const [status, code] of [[401, "AI_AUTH"], [429, "AI_RATE_LIMIT"], [500, "AI_PROVIDER"]]) {
        let requests = 0;
        await assert.rejects(requestAiProposal({ key: "fixture-key-not-real", prompt: "test", mode: "2d" }, async () => {
            requests++; return new Response("provider internal detail must not leak", { status });
        }), { message: code });
        assert.equal(requests, 1);
    }
});
