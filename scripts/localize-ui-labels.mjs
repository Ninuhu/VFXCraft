import * as ast from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";
import fs from "node:fs/promises";
import path from "node:path";

// UI属性だけをASTで変換する保守用ツール。保存値・ユーザー文字列・イベント処理には触れない。
const api = new API({ cwd: process.cwd() }), snapshot = api.updateSnapshot({ openProjects: [path.resolve("tsconfig.app.json")] });
const phrases = new Set();
try {
    const program = snapshot.getProject(path.resolve("tsconfig.app.json")).program;
    for (const root of ["src/app/editor", "src/app/assets", "src/app/presets", "src/app/export", "src/app/timeline", "src/app/materials"]) {
        for (const name of await fs.readdir(root)) {
            if (!name.endsWith(".tsx") || ["i18n.tsx", "ProductSettingsPanel.tsx", "RecoverySettingsPanel.tsx", "HelpCenter.tsx", "AiAssistantPanel.tsx"].includes(name)) continue;
            const file = path.join(root, name), source = await fs.readFile(file, "utf8"), tree = program.getSourceFile(path.resolve(file));
            const edits = [], owners = new Set();
            function visit(node, owner) {
                if (ast.isFunctionDeclaration(node) && node.name && /^[A-Z]/u.test(node.name.text) && node.body) owner = node;
                if (owner && ast.isJsxAttribute(node) && ["aria-label", "title", "placeholder", "label"].includes(node.name.text)
                    && node.initializer && ast.isStringLiteral(node.initializer) && /[\u3040-\u30ff\u3400-\u9fff]/u.test(node.initializer.text)) {
                    const text = node.initializer.text, translate = owner.name.text === "EditorApp" ? "t" : "uiTranslate";
                    phrases.add(text); owners.add(owner);
                    const start = source.indexOf("=", node.pos) + 1;
                    edits.push({ start, end: node.initializer.end, text: `{${translate}(${JSON.stringify(text)})}` });
                }
                node.forEachChild((child) => visit(child, owner));
            }
            visit(tree, null);
            if (!edits.length) continue;
            for (const owner of owners) {
                if (owner.name.text === "EditorApp" || source.slice(owner.body.pos, owner.body.end).includes("const uiTranslate =")) continue;
                const start = source.indexOf("{", owner.body.pos) + 1;
                edits.push({ start, end: start, text: "\n    const uiTranslate = useI18n().t; // 静的なUI属性だけを表示言語に接続\n" });
            }
            let changed = source;
            for (const edit of edits.sort((a, b) => b.start - a.start)) changed = changed.slice(0, edit.start) + edit.text + changed.slice(edit.end);
            if ([...owners].some((owner) => owner.name.text !== "EditorApp") && !source.includes("useI18n")) {
                const relative = path.relative(root, "src/app/editor/i18n.tsx").replaceAll("\\", "/");
                changed = `import { useI18n } from "${relative.startsWith(".") ? relative : "./" + relative}";\n` + changed;
            }
            await fs.writeFile(file, changed.replaceAll("\r\n", "\n"), "utf8");
        }
    }
} finally { snapshot.dispose(); api.close(); }
process.stdout.write(JSON.stringify([...phrases], null, 2) + "\n");
