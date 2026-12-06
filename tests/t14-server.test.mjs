import test from "node:test";
import assert from "node:assert/strict";
import { createProductServer } from "../server/index.mjs";

test("T14 AI中継は同一オリジン・POST・有界JSON・固定入力を検証し、秘密を応答に含めない", async () => {
    let calls = 0;
    const server = createProductServer({ origins: ["http://vfxcraft.test"], provider: async ({ key, prompt, mode }) => {
        calls++; assert.equal(key, "fixture-not-a-real-key"); assert.equal(prompt, "test"); assert.equal(mode, "2d");
        return { summary: "fixture" };
    } });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`, headers = { Origin: "http://vfxcraft.test", "Content-Type": "application/json", Authorization: "Bearer fixture-not-a-real-key" };
    try {
        const valid = await fetch(base + "/api/ai", { method: "POST", headers, body: JSON.stringify({ prompt: "test", mode: "2d" }) });
        assert.equal(valid.status, 200); assert.deepEqual(await valid.json(), { proposal: { summary: "fixture" } });
        const foreign = await fetch(base + "/api/ai", { method: "POST", headers: { ...headers, Origin: "https://untrusted.invalid" }, body: "{}" });
        assert.equal(foreign.status, 403);
        const get = await fetch(base + "/api/ai", { headers }); assert.equal(get.status, 405);
        const bad = await fetch(base + "/api/ai", { method: "POST", headers, body: JSON.stringify({ prompt: "test", mode: "2d", endpoint: "https://untrusted.invalid" }) });
        assert.equal(bad.status, 400);
        const big = await fetch(base + "/api/ai", { method: "POST", headers, body: " ".repeat(65537) }); assert.equal(big.status, 413);
        const noKey = await fetch(base + "/api/ai", { method: "POST", headers: { Origin: headers.Origin, "Content-Type": "application/json" }, body: "{}" }); assert.equal(noKey.status, 401);
        assert.equal(calls, 1);
    } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
});

test("T14 AI中継のエラー応答・レート制限は入力内容やプロバイダー例外を漏らさない", async () => {
    const secret = "fixture-secret-not-real";
    const server = createProductServer({ origins: ["http://vfxcraft.test"], provider: async () => { throw new Error(secret); }, now: () => 1000 });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/ai`;
    try {
        for (let index = 0; index < 11; index++) {
            const response = await fetch(url, { method: "POST", headers: { Origin: "http://vfxcraft.test", "Content-Type": "application/json", Authorization: "Bearer " + secret }, body: JSON.stringify({ prompt: "private fixture prompt", mode: "2d" }) });
            const body = await response.text(); assert.equal(body.includes(secret), false); assert.equal(body.includes("private fixture"), false);
            assert.equal(response.status, index < 10 ? 400 : 429);
        }
    } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
});
