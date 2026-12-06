import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import {gunzipSync} from "node:zlib";
import {createProductServer} from "../server/index.mjs";

test("T15 公開静的JSだけをgzip配信し、HEAD・拒否・元バイト列を維持する",async()=>{
    await fs.mkdir(".local-backups",{recursive:true});const folder=await fs.mkdtemp(".local-backups/t15-static-");await fs.mkdir(path.join(folder,"assets"));
    const file="index-fixture.js",original=Buffer.from("// public test fixture\n".repeat(300));await fs.writeFile(path.join(folder,"assets",file),original);
    const server=createProductServer({staticRoot:folder});await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const request=(encoding,method="GET")=>new Promise((resolve,reject)=>{http.request({hostname:"127.0.0.1",port:server.address().port,path:"/assets/"+file,method,headers:{"Accept-Encoding":encoding}},res=>{const chunks=[];res.on("data",chunk=>chunks.push(chunk));res.on("end",()=>resolve({headers:res.headers,bytes:Buffer.concat(chunks),status:res.statusCode}));}).on("error",reject).end();});
    try{const compressed=await request("gzip");assert.equal(compressed.headers["content-encoding"],"gzip");assert.deepEqual(gunzipSync(compressed.bytes),original);assert.ok(compressed.bytes.length<original.length);
        const raw=await request("gzip;q=0");assert.equal(raw.headers["content-encoding"],undefined);assert.deepEqual(raw.bytes,original);
        const head=await request("gzip","HEAD");assert.equal(head.bytes.length,0);assert.equal(Number(head.headers["content-length"]),compressed.bytes.length);
    }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.unlink(path.join(folder,"assets",file));await fs.rmdir(path.join(folder,"assets"));await fs.rmdir(folder);}
});
