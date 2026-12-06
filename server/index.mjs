import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requestAiProposal, AI_REQUEST_BYTES } from "./aiProvider.mjs";
import {gzip} from "node:zlib";
import {promisify} from "node:util";
const compress=promisify(gzip); // 公開静的ファイルのみ。AI応答や秘密を圧縮・キャッシュしない

const ROOT = path.resolve(fileURLToPath(new URL("../dist/", import.meta.url))); // 公開できるファイルをビルド成果物に限定
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

////////////////////
// 同一オリジンの本番配信と固定AI中継。鍵・本文・例外詳細をログやディスクへ保存しない。
export function createProductServer({ origins, provider = requestAiProposal, now = Date.now, staticRoot=ROOT } = {}) {
    const root=path.resolve(staticRoot); // 起動側の依存注入だけ。HTTP入力から公開ルートを選ばせない
    const rates = new Map(); // IPごとの短時間カウンターだけをメモリに置く
    const server = http.createServer(async (request, response) => {
        response.setHeader("X-Content-Type-Options", "nosniff"); response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("Cache-Control", "no-store");
        function json(status, value) { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(value)); }
        try {
            const url = new URL(request.url ?? "/", "http://localhost"); // パスだけに利用し、外部へ転送しない
            if (url.pathname === "/api/ai") {
                if (request.method !== "POST") { json(405, { code: "AI_METHOD" }); return; }
                if (!Array.isArray(origins) || !origins.includes(request.headers.origin)) { json(403, { code: "AI_ORIGIN" }); return; }
                if (url.search || request.headers["content-type"]?.split(";")[0] !== "application/json") { json(400, { code: "AI_REQUEST" }); return; }
                const timestamp = now(), ip = request.socket.remoteAddress ?? "local"; // 個人情報を永続記録しない
                for (const [key, entry] of rates) if (timestamp - entry.start >= 60000) rates.delete(key);
                const rate = rates.get(ip) ?? { start: timestamp, count: 0 };
                if (rates.size >= 10000 || rate.count >= 10) { json(429, { code: "AI_RATE_LIMIT" }); return; }
                rate.count++; rates.set(ip, rate);
                const length = Number(request.headers["content-length"] ?? 0);
                if (!Number.isFinite(length) || length > AI_REQUEST_BYTES) { json(413, { code: "AI_REQUEST_LIMIT" }); return; }
                const chunks = []; let size = 0; // 受信も圧縮展開も行わない有界JSON
                for await (const part of request) {
                    size += part.length;
                    if (size > AI_REQUEST_BYTES) { json(413, { code: "AI_REQUEST_LIMIT" }); return; }
                    chunks.push(part);
                }
                const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
                if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !["prompt", "mode", "selected"].includes(key))) { json(400, { code: "AI_REQUEST" }); return; }
                const authorization = request.headers.authorization ?? "";
                if (!authorization.startsWith("Bearer ")) { json(401, { code: "AI_AUTH" }); return; }
                const abort = new AbortController(); // クライアントが取消した場合も上流へ伝える
                response.on("close", () => { if (!response.writableEnded) abort.abort(); });
                const proposal = await provider({ key: authorization.slice(7), prompt: body.prompt, mode: body.mode, selected: body.selected ?? null, signal: abort.signal });
                if (!response.destroyed) json(200, { proposal });
                return;
            }
            if (!["GET", "HEAD"].includes(request.method ?? "")) { json(405, { code: "METHOD" }); return; }
            const requested = decodeURIComponent(url.pathname), relative = requested === "/" ? "index.html" : requested.slice(1);
            if (relative.includes("\\") || relative.includes("\0") || relative.split("/").some((part) => part === ".." || part.startsWith("."))) { json(404, { code: "NOT_FOUND" }); return; }
            const target = path.resolve(root, relative); // 正規化後も公開ルート境界を確認する
            if (!target.startsWith(root + path.sep)) { json(404, { code: "NOT_FOUND" }); return; }
            const type = MIME[path.extname(target)], realTarget = await fs.realpath(target); // シンボリックリンクも公開範囲外へ抜けない
            if (!type || !realTarget.startsWith(root + path.sep)) { json(404, { code: "NOT_FOUND" }); return; }
            let data = await fs.readFile(realTarget); // ディレクトリ一覧・プロジェクトファイル・秘密ファイルは配信しない
            const acceptsGzip=(request.headers["accept-encoding"]??"").split(",").some(part=>part.split(";")[0].trim().toLowerCase()==="gzip"&&!/;\s*q=0(?:\.0*)?\s*(?:;|$)/i.test(part));
            const encoded=acceptsGzip&&data.length>=1024&&/^(?:text\/|application\/json)/.test(type);
            if(encoded)data=await compress(data); // Node組込の非同期圧縮で初回JS転送量を減らす
            response.writeHead(200, { "Content-Type": type,"Content-Length":data.length,"Vary":"Accept-Encoding",...(encoded?{"Content-Encoding":"gzip"}:{}) }); response.end(request.method === "HEAD" ? undefined : data);
        } catch (error) {
            const codes = new Set(["AI_AUTH", "AI_RATE_LIMIT", "AI_PROVIDER", "AI_SCHEMA", "AI_RESPONSE", "AI_RESPONSE_LIMIT", "AI_REQUEST", "AI_REQUEST_LIMIT", "AI_INCOMPLETE"]); // エラーに鍵や本文を含めない
            const code = error?.name === "TimeoutError" ? "AI_TIMEOUT" : error?.name === "AbortError" ? "AI_CANCELLED" : codes.has(error?.message) ? error.message : "REQUEST_FAILED";
            if (!response.destroyed && !response.headersSent) json(400, { code });
        }
    });
    server.requestTimeout = 30000; server.headersTimeout = 10000; server.maxHeadersCount = 40; // 遅い受信を無期限に保持しない
    return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT ?? 8787); // 起動プロセスだけの設定。OS環境設定を変更しない
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid server port");
    const origins = process.env.VFXCRAFT_ORIGIN ? [new URL(process.env.VFXCRAFT_ORIGIN).origin] : [`http://127.0.0.1:${port}`, `http://localhost:${port}`, "http://127.0.0.1:5173", "http://127.0.0.1:5174"];
    createProductServer({ origins }).listen(port, "127.0.0.1"); // 公開時はTLSのリバースプロキシを明示設定する
}
