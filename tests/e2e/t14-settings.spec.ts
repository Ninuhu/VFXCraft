import { test, expect } from "@playwright/test";

test("T14 テーマ・自動保存設定・言語切替は文書と独立して即時反映・再起動後も保持", async ({ page }) => {
    const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.getByRole("navigation").getByRole("button", { name: "設定", exact: true }).click();
    await page.getByRole("combobox", { name: "テーマ", exact: true }).selectOption("light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByLabel("自動保存", { exact: true }).uncheck();
    await page.getByRole("combobox", { name: "言語", exact: true }).selectOption("en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("navigation").getByRole("button", { name: "Settings", exact: true })).toBeVisible();
    await expect(page.getByLabel("Autosave", { exact: true })).not.toBeChecked();
    await page.reload();
    await page.getByRole("navigation").getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Theme", exact: true })).toHaveValue("light");
    await expect(page.getByLabel("Autosave", { exact: true })).not.toBeChecked();
    await page.getByRole("button", { name: "Show settings JSON", exact: true }).click();
    const settings = JSON.parse(await page.getByLabel("Settings JSON", { exact: true }).inputValue());
    expect(settings.bundle.settings.language).toBe("en"); expect(settings.bundle.settings.autosaveEnabled).toBe(false);
    expect(Object.keys(settings)).toEqual(["format", "version", "bundle"]);
    expect(errors).toEqual([]);
});

test("T14 英語初回判定・検索ヘルプ・ガイド終了は文書を自動作成しない", async ({ browser }) => {
    const context = await browser.newContext({ locale: "en-US" });
    try {
        const page = await context.newPage(); await page.goto("/");
        await page.getByRole("navigation").getByRole("button", { name: "Help", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Getting started 1 / 9", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Exit guide", exact: true }).click();
        await page.getByLabel("Search help", { exact: true }).fill("transparency");
        await expect(page.getByRole("heading", { name: "Export and transparency", exact: true })).toBeVisible();
        await expect(page.getByRole("navigation").getByRole("button", { name: "Editor", exact: true })).toBeDisabled();
        await page.reload(); await page.getByRole("navigation").getByRole("button", { name: "Help", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Getting started 1 / 9", exact: true })).toHaveCount(0);
    } finally { await context.close(); }
});

test("T14 復元候補の整理は確認取消で保持、確定後も別プロジェクトを保持", async ({ page }) => {
    await page.goto("/"); await expect(page.getByRole("navigation")).toBeVisible({ timeout: 60000 });
    await page.evaluate(async () => {
        const { newEditorProject } = await import("/src/app/editor/" + "projectFactory.ts");
        const { ProjectFileFlow } = await import("/src/app/projectFiles/" + "projectFileFlow.ts");
        const { REVIEW_VCR_LIMITS } = await import("/src/core/persistence/" + "vcrArchive.ts");
        const { recoverySnapshot, storeRecovery } = await import("/src/app/editor/" + "recovery.ts");
        for (const name of ["Recovery A", "Recovery B"]) {
            const flow = new ProjectFileFlow(newEditorProject("2d", "basic", name), REVIEW_VCR_LIMITS, async () => {}, "test");
            for (let index = 0; index < (name === "Recovery A" ? 2 : 1); index++) await storeRecovery(await recoverySnapshot(flow, async () => {}));
        }
    });
    await page.getByRole("navigation").getByRole("button", { name: "設定", exact: true }).click();
    await page.getByLabel("プロジェクトごとの復元候補警告件数", { exact: true }).fill("1");
    await page.getByLabel("プロジェクトごとの復元候補警告件数", { exact: true }).press("Tab");
    const group = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: "Recovery A (2)" }) });
    await group.getByRole("button", { name: "警告件数より古い候補を選択", exact: true }).click();
    await page.getByRole("button", { name: "選択した候補を削除 (1)", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "キャンセル", exact: true }).click();
    await expect(group).toBeVisible();
    await page.getByRole("button", { name: "選択した候補を削除 (1)", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "選択した候補を削除", exact: true }).click();
    await expect(page.locator("summary").filter({ hasText: "Recovery A (1)" })).toBeVisible();
    await expect(page.locator("summary").filter({ hasText: "Recovery B (1)" })).toBeVisible();
});

test("T14 AIモックの独立プレビュー・承認・Undoと、セッションキーの永続保存禁止", async ({ page }, info) => {
    const key = "fixture-api-key-never-real"; let sent: Record<string, unknown> | undefined;
    await page.route("**/api/ai", async (route) => {
        sent = route.request().postDataJSON() as Record<string, unknown>;
        expect(Object.keys(sent).sort()).toEqual(["mode", "prompt", "selected"]);
        expect(JSON.stringify(sent)).not.toContain(key);
        await route.fulfill({ json: { proposal: { summary: "Fixture proposal", warnings: [], mode: "2d", durationUs: 4000000, layers: [{
            name: "Fixture particle", parentIndex: null, position: [320, 180], rotation: 0, size: [1, 1], layerColor: [1, 1, 1], layerOpacity: 1,
            startUs: 0, endUs: 4000000, emission: "continuous", amount: 10, lifetimeUs: 1000000, speed: 20, direction: 270, acceleration: [0, 10],
            space: "local", seed: 1, billboard: "camera", color: [1, .2, .1], opacity: .8, blend: "normal", bloomStrength: 1,
            shape: { kind: "point", radius: 0, width: 0, height: 0 }, lifetime: { colors: [], alphas: [] }, spatial: { colors: [], alphas: [] }, keys: [],
        }] } } });
    });
    await page.goto("/"); await page.getByRole("button", { name: "＋ 新規プロジェクトを作成", exact: true }).click();
    await page.getByRole("button", { name: "作成する", exact: true }).click();
    await expect(page.getByLabel("エフェクトプレビュー", { exact: true })).toBeVisible({ timeout: 45000 });
    await page.getByRole("button", { name: "⌂ ホーム", exact: true }).click();
    await page.getByRole("button", { name: "AI提案", exact: true }).click();
    await page.getByLabel("セッションAPIキー", { exact: true }).fill(key);
    await page.getByLabel("作りたい表現", { exact: true }).fill("Fixture request only; no paid API call");
    await page.getByRole("checkbox", { name: /上記データの外部送信/ }).check();
    await page.getByRole("button", { name: "提案を生成", exact: true }).click();
    await expect(page.getByRole("button", { name: "承認して適用", exact: true })).toBeVisible({ timeout: 30000 });
    expect(sent?.selected).toBe(null);
    await expect(page.getByLabel("選択プリセットのプレビュー", { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath("ai-proposal.png"), fullPage: true });
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(key);
    await page.getByRole("button", { name: "承認して適用", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("適用しました");
    await page.getByRole("navigation").getByRole("button", { name: "エディタ", exact: true }).click();
    await expect(page.getByRole("treeitem")).toHaveCount(2);
    await page.getByRole("button", { name: "↶ Undo", exact: true }).click(); await expect(page.getByRole("treeitem")).toHaveCount(1);
    await page.getByRole("button", { name: "⌂ ホーム", exact: true }).click(); await page.getByRole("button", { name: "AI提案", exact: true }).click();
    await expect(page.getByLabel("セッションAPIキー", { exact: true })).toHaveValue(key);
    await page.getByLabel("作りたい表現", { exact: true }).fill("Second fixture for stale revision check");
    await page.getByRole("checkbox", { name: /上記データの外部送信/ }).check();
    await page.getByRole("button", { name: "提案を生成", exact: true }).click();
    await expect(page.getByRole("button", { name: "承認して適用", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "↷ Redo", exact: true }).click();
    await page.getByRole("button", { name: "承認して適用", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("文書が変更されました");
    await page.getByRole("button", { name: "APIキーを消去", exact: true }).click(); await expect(page.getByLabel("セッションAPIキー", { exact: true })).toHaveValue("");
});

test("T14 破損メタデータの削除は正常候補を保護し、確認後に正常化した記録の削除を拒否", async ({ page }) => {
    await page.goto("/"); await expect(page.getByRole("navigation")).toBeVisible({ timeout: 60000 });
    await page.evaluate(async () => {
        const { newEditorProject } = await import("/src/app/editor/" + "projectFactory.ts");
        const { ProjectFileFlow } = await import("/src/app/projectFiles/" + "projectFileFlow.ts");
        const { REVIEW_VCR_LIMITS } = await import("/src/core/persistence/" + "vcrArchive.ts");
        const { recoverySnapshot, storeRecovery } = await import("/src/app/editor/" + "recovery.ts");
        const flow = new ProjectFileFlow(newEditorProject("2d", "basic", "Recovery safe"), REVIEW_VCR_LIMITS, async () => {}, "test");
        await storeRecovery(await recoverySnapshot(flow, async () => {}));
        const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open("vfxcraft-project-recovery", 2); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
        try { await new Promise<void>((resolve, reject) => { const tx = db.transaction("generations", "readwrite"); tx.objectStore("generations").add({ id: "fixture-damaged", savedAt: NaN, archive: new Blob(["broken fixture"]) }); tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); }); }
        finally { db.close(); }
    });
    await page.getByRole("navigation").getByRole("button", { name: "設定", exact: true }).click();
    await page.getByRole("checkbox", { name: /破損メタデータ候補 1/ }).check();
    await page.getByRole("button", { name: "選択した破損候補を削除 (1)", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "破損候補だけを削除", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: /破損メタデータ候補 1/ })).toHaveCount(0);
    await expect(page.locator("summary").filter({ hasText: "Recovery safe (1)" })).toBeVisible();
    const protectedResult = await page.evaluate(async () => {
        const api = await import("/src/app/editor/" + "recovery.ts");
        const db = await new Promise<IDBDatabase>((resolve) => { const request = indexedDB.open("vfxcraft-project-recovery", 2); request.onsuccess = () => resolve(request.result); });
        const put = async (record: unknown) => new Promise<void>((resolve, reject) => { const tx = db.transaction("generations", "readwrite"); tx.objectStore("generations").put(record); tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); });
        try {
            await put({ id: "fixture-race", savedAt: NaN });
            const damaged = (await api.listRecoveryManagement()).invalidEntries;
            const normal = (await api.listRecoveryReport()).entries[0];
            await put({ ...normal, id: "fixture-race" });
            let rejected = false; try { await api.deleteInvalidRecoveryEntries(damaged); } catch { rejected = true; }
            return { rejected, valid: (await api.listRecoveryReport()).entries.length };
        } finally { db.close(); }
    });
    expect(protectedResult).toEqual({ rejected: true, valid: 2 });
    await page.getByRole("button", { name: "一覧を再読込", exact: true }).click();
    await page.getByRole("button", { name: "この世代を復元", exact: true }).first().click();
    await expect(page.getByLabel("エフェクトプレビュー", { exact: true })).toBeVisible({ timeout: 45000 });
    await expect(page.getByRole("button", { name: "↶ Undo", exact: true })).toBeDisabled();
});
