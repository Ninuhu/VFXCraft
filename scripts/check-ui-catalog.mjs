import fs from "node:fs/promises";
import path from "node:path";
import { ENGLISH } from "../src/app/editor/uiCatalog.ts";

// 静的UIの翻訳欠落を検出する。利用者の文書名・素材名・入力内容は走査しない。
const missing = new Set(); let checked = 0;
for (const root of ["src/app/editor", "src/app/assets", "src/app/presets", "src/app/export", "src/app/timeline", "src/app/materials"]) {
    for (const file of await fs.readdir(root)) {
        if (!file.endsWith(".tsx") || file === "AuxiliaryScreens.tsx") continue;
        const source = await fs.readFile(path.join(root, file), "utf8");
        for (const match of source.matchAll(/(?:<UiText text=|(?:uiTranslate|\bt)\()"((?:\\.|[^"\\])*)"/gu)) {
            const text = JSON.parse('"' + match[1] + '"');
            if (!/[\u3040-\u30ff\u3400-\u9fff]/u.test(text)) continue;
            checked++; if (!Object.hasOwn(ENGLISH, text)) missing.add(text);
        }
    }
}
// 出力進捗はJSXへ動的に渡すため、生成元の固定ステージ名も確認する。
const exportSource=await fs.readFile("src/app/export/exportJob.ts","utf8");
for(const match of exportSource.matchAll(/\breport\("([^"]+)"/gu)){checked++;if(!Object.hasOwn(ENGLISH,match[1]))missing.add(match[1]);}
process.stdout.write(JSON.stringify({ checked, missing: [...missing] }, null, 2) + "\n");
if (missing.size) process.exitCode = 1;
