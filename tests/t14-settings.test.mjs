import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { defaultProductSettings, validateProductSettings, importProductSettings, exportProductSettings, readProductSettings, resolveTheme } from "../src/app/editor/productSettings.ts";
import { AutosaveController } from "../src/app/editor/autosave.ts";
import { ProjectFileFlow } from "../src/app/projectFiles/projectFileFlow.ts";
import { newEditorProject } from "../src/app/editor/projectFactory.ts";
import { REVIEW_VCR_LIMITS } from "../src/core/persistence/vcrArchive.ts";
import { groupRecovery } from "../src/app/editor/recovery.ts";
import { defaultSettingsBundle, importSettingsBundle, exportSettingsBundle, settingsChanges } from "../src/app/editor/settingsBundle.ts";
import { safeNotice } from "../src/app/editor/notices.ts";
import { standardPresets } from "../src/core/presets/standardCatalog.ts";
import { presetLabels } from "../src/app/presets/catalogLabels.ts";
import { translateUi } from "../src/app/editor/translateUi.ts";

test("T14 初回言語は日本語系のみja、英語・その他はen。設定は独立したコピー", () => {
    for (const language of ["ja", "ja-JP", "JA-jp"]) assert.equal(defaultProductSettings(language).language, "ja");
    for (const language of ["en-US", "fr-FR", "javanese", ""]) assert.equal(defaultProductSettings(language).language, "en");
    const settings = defaultProductSettings(); settings.recoveryLimit = 5;
    assert.equal(defaultProductSettings().recoveryLimit, 30);
    assert.equal(resolveTheme("system", false), "light"); assert.equal(resolveTheme("system", true), "dark");
    assert.equal(resolveTheme("dark", false), "dark"); assert.equal(resolveTheme("light", true), "light");
});
test("T14 設定JSON往復、明示言語優先、ストレージ拒否と破損から復旧", () => {
    const settings = { ...defaultProductSettings("ja"), theme: "light", autosaveEnabled: false };
    assert.deepEqual(importProductSettings(exportProductSettings(settings)), settings);
    assert.deepEqual(readProductSettings({ getItem: () => exportProductSettings(settings) }, "en-US"), settings);
    for (const getItem of [() => "{", () => { throw new Error("denied"); }]) assert.equal(readProductSettings({ getItem }, "ja-JP").language, "ja");
});
test("T14 設定の未知項目・秘密・将来版・巨大入力を拒否し、入力を変更しない", () => {
    const settings = defaultProductSettings();
    assert.throws(() => validateProductSettings({ ...settings, apiKey: "not-a-real-key" }));
    const file = JSON.parse(exportProductSettings(settings)); file.version = 2;
    assert.throws(() => importProductSettings(JSON.stringify(file)));
    assert.throws(() => importProductSettings(" ".repeat(65537)));
    assert.throws(() => importProductSettings(JSON.stringify({ ...file, version: 1, token: "test" })));
    assert.deepEqual(settings, defaultProductSettings());
});
test("T14 設定の有限値・整数・真偽値・言語・テーマを厳格に検証", () => {
    const defaults = defaultProductSettings();
    for (const patch of [{ autosaveDelayMs: NaN }, { autosaveDelayMs: Infinity }, { autosaveDelayMs: 249 }, { autosaveDelayMs: 3600001 },
        { recoveryLimit: 0 }, { recoveryLimit: 1.5 }, { statistics: 1 }, { language: "fr" }, { theme: "sepia" }]) assert.throws(() => validateProductSettings({ ...defaults, ...patch }));
});
test("T14 自動保存OFFはタイマーとflushを抑止し、再ONは確定状態を一度だけ保存", async () => {
    const flow = new ProjectFileFlow(newEditorProject("2d", "basic", "test"), REVIEW_VCR_LIMITS, async () => {}, "test");
    let captures = 0, stores = 0;
    const controller = new AutosaveController(flow, async () => {}, { delayMs: 5, capture: async () => { captures++; return {}; }, store: async () => { stores++; } });
    controller.observe(); controller.configure(false, 250); await delay(20); await controller.flush();
    assert.equal(captures, 0); assert.equal(stores, 0);
    controller.configure(true, 250); await controller.flush();
    assert.equal(captures, 1); assert.equal(stores, 1);
    controller.configure(false, 500); controller.configure(true, 250); await controller.flush();
    assert.equal(stores, 1); assert.equal(flow.history.isSaved, false);
    assert.throws(() => controller.configure(true, NaN)); controller.dispose();
});

test("T14 復元候補はプロジェクト別に集計し、超過しても削除・順序変更しない", () => {
    const a = { id: "a", projectId: "p", savedAt: 1, name: "A", archive: new Blob(["aa"]) };
    const b = { ...a, id: "b", savedAt: 2, archive: new Blob(["bbb"]) };
    const c = { ...a, id: "c", projectId: "q" };
    const entries = [a, b, c], groups = groupRecovery(entries, 1);
    assert.equal(groups.length, 2); assert.equal(groups[0].overLimit, 1); assert.equal(groups[0].bytes, 5);
    assert.deepEqual(groups[0].entries.map((entry) => entry.id), ["b", "a"]);
    assert.deepEqual(entries, [a, b, c]); assert.equal(entries.length, 3);
    assert.throws(() => groupRecovery(entries, 0)); assert.throws(() => groupRecovery(entries, Infinity));
});

test("T14 共通設定JSONは配置・ショートカット・背景・両スナップを保ち、競合・未知項目を拒否", () => {
    const bundle = defaultSettingsBundle("ja"); bundle.layout.hierarchy.visible = false; bundle.background.grid = false; bundle.background.gridOpacity = 0;
    bundle.snap["3d"] = .25; bundle.shortcuts.move = ["Alt+W"];
    assert.deepEqual(importSettingsBundle(exportSettingsBundle(bundle)), bundle);
    const conflict = structuredClone(bundle); conflict.shortcuts.rotate = ["Alt+W"];
    assert.throws(() => exportSettingsBundle(conflict));
    assert.throws(() => exportSettingsBundle({ ...bundle, apiKey: "fixture-secret" }));
    const largeLayout = structuredClone(bundle); largeLayout.layout.leftWidth = 100000;
    assert.throws(() => exportSettingsBundle(largeLayout));
    const disguised = structuredClone(bundle); disguised.shortcuts = { [Object.keys(bundle.shortcuts).sort().join()]: [] };
    assert.throws(() => exportSettingsBundle(disguised));
    for (const key of ["Ctrl+Ctrl+S", "Shift+Ctrl+S", "F90"]) {
        const invalid = structuredClone(bundle); invalid.shortcuts.move = [key]; assert.throws(() => exportSettingsBundle(invalid));
    }
    const next = structuredClone(bundle); next.settings.recoveryLimit = 1;
    assert.deepEqual(settingsChanges(bundle, next), ["settings.recoveryLimit: 30 → 1"]);
});

test("T14 コピー用エラー詳細に例外・キー・利用者名・パス・プロンプトを含めない", () => {
    const text = "fixture private prompt user project C:\\private\\fixture.vcr sk-fixtureSecret Authorization: fixture-value";
    for (const language of ["ja", "en"]) {
        const notice = safeNotice(new Error(text), language);
        assert.equal(notice.details.includes("fixture"), false); assert.equal(notice.message.includes("fixture"), false);
        assert.deepEqual(JSON.parse(notice.details), { application: "VFXCraft", code: "OPERATION_FAILED" });
    }
});

test("T14 標準100種の名前・説明だけを翻訳し、原本と利用者の同名作品を変更しない", () => {
    const presets = standardPresets(), before = JSON.stringify(presets);
    assert.equal(presets.length, 100);
    for (const preset of presets) {
        const labels = presetLabels(preset, "en", true);
        assert.doesNotMatch(labels.name + labels.description + labels.category, /[\u3040-\u30ff\u3400-\u9fff]/u);
        assert.equal(presetLabels(preset, "en", false).name, preset.name);
        assert.equal(presetLabels(preset, "en", false).description, preset.description);
    }
    assert.equal(JSON.stringify(presets), before);
    assert.equal(translateUi("位置 X", "en"), "Position X");
    assert.equal(translateUi("回転 X度", "en"), "Rotate X°");
    assert.equal(translateUi("キー値 2", "en"), "Key value 2");
});
