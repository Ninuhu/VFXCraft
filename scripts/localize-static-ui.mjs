import * as ts from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";
import fs from "node:fs/promises";
import path from "node:path";

// 開発用の一回変換。JSXに直書きされた表示文だけを対象にし、文書値・ID・保存データは変更しない。
const roots = ["src/app/editor", "src/app/assets", "src/app/presets", "src/app/export", "src/app/timeline", "src/app/materials"];
const phrases = new Set();
const api = new API({ cwd: process.cwd() });
const snapshot = api.updateSnapshot({ openProjects: [path.resolve("tsconfig.app.json")] });
const program = snapshot.getProject(path.resolve("tsconfig.app.json")).program;
try {
for (const root of roots) {
    for (const name of await fs.readdir(root)) {
        if (!name.endsWith(".tsx") || ["i18n.tsx", "ProductSettingsPanel.tsx", "RecoverySettingsPanel.tsx", "HelpCenter.tsx"].includes(name)) continue;
        const file = path.join(root, name), source = await fs.readFile(file, "utf8");
        const tree = program.getSourceFile(path.resolve(file)), edits = [], visited = new WeakSet();
        if (!tree) throw new Error("Source file not found: " + file);
        function visit(node) {
            if (!node || typeof node !== "object" || visited.has(node)) return;
            visited.add(node);
            if (ts.isJsxText(node) && /[\u3040-\u30ff\u3400-\u9fff]/u.test(node.text)) {
                const text = node.text.replace(/\s+/gu, " ").trim();
                if (text) { phrases.add(text); edits.push({ start: node.pos, end: node.end, text: `<UiText text=${JSON.stringify(text)} />` }); }
            }
            node.forEachChild(visit);
        }
        visit(tree);
        if (!edits.length) continue;
        let changed = source;
        for (const edit of edits.sort((a, b) => b.start - a.start)) changed = changed.slice(0, edit.start) + edit.text + changed.slice(edit.end);
        const relative = path.relative(root, "src/app/editor/i18n.tsx").replaceAll("\\", "/");
        changed = `import { UiText } from "${relative.startsWith(".") ? relative : "./" + relative}";\n` + changed;
        await fs.writeFile(file, changed.replaceAll("\r\n", "\n"), "utf8");
    }
}
} finally { snapshot.dispose(); api.close(); }
process.stdout.write(JSON.stringify([...phrases], null, 2) + "\n");
