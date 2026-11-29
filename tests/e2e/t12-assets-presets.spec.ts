import { test, expect, type Page } from "@playwright/test";

////////////////////
// 正式UIから一つのプロジェクトを作成する。実ユーザーのブラウザ保存領域は使わない。
async function create(page: Page, mode = "2D") {
    await page.goto("/"); await expect(page.getByRole("button",{ name: "＋ 新規プロジェクトを作成",exact: true })).toBeVisible({ timeout: 60000 }); await page.getByRole("button",{ name: "＋ 新規プロジェクトを作成",exact: true }).click();
    await page.getByRole("button",{ name: mode + "エフェクト",exact: true }).click(); await page.getByRole("button",{ name: "作成する",exact: true }).click();
    await expect(page.getByLabel("エフェクトプレビュー")).toBeVisible({ timeout: 30000 });
}

////////////////////
// 手続き生成した色・Alphaの異なるテスト画像をBlobとして作り、外部画像を同梱しない。
async function imageBytes(page: Page, type = "image/png") {
    return page.evaluate(async (type) => {
        const canvas = document.createElement("canvas"); canvas.width = 12; canvas.height = 8;
        const context = canvas.getContext("2d")!; context.fillStyle = "#ff0000"; context.fillRect(0,0,6,4); context.fillStyle = "rgba(0,0,255,0.5)"; context.fillRect(6,4,6,4);
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!),type)); return [...new Uint8Array(await blob.arrayBuffer())];
    },type);
}

const errorsByPage = new WeakMap<Page,string[]>(); // 起動・描画の重大な例外を操作検証と別に記録
test.beforeEach(async ({ page }) => {
    const errors: string[] = []; errorsByPage.set(page,errors);
    page.on("pageerror",(error) => errors.push(error.message));
    page.on("dialog",(dialog) => void dialog.accept());
});
test.afterEach(async ({ page }) => { expect(errorsByPage.get(page) ?? []).toEqual([]); });

for (const mode of ["2D","3D"]) test(`T12 ${mode} 標準Libraryの検索・お気に入り・プレビュー・適用と履歴`, async ({ page }, info) => {
    const errors: string[] = []; page.on("pageerror",(error) => errors.push(error.message));
    await create(page,mode); await page.getByRole("button",{ name: "プリセット",exact: true }).click();
    await expect(page.locator(".preset-card")).toHaveCount(100);
    await page.getByLabel("プリセットモード",{ exact: true }).selectOption(mode.toLowerCase());
    await page.getByLabel("プリセットカテゴリ",{ exact: true }).selectOption("炎・熱"); await expect(page.locator(".preset-card")).toHaveCount(7);
    await page.getByLabel("プリセット検索",{ exact: true }).fill("たき火"); await expect(page.locator(".preset-card")).toHaveCount(1);
    await page.getByRole("button",{ name: mode + " たき火",exact: true }).click();
    await page.getByRole("button",{ name: "たき火 お気に入り",exact: true }).click(); await page.getByLabel("お気に入りのみ",{ exact: true }).check();
    await expect(page.getByLabel("選択プリセットのプレビュー")).toBeVisible();
    await expect.poll(async () => Number(await page.getByLabel("選択プリセットのプレビュー").getAttribute("data-time-us"))).toBeGreaterThan(100000);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".preset-card img")).toHaveCount(1,{ timeout: 45000 });
    await page.screenshot({ path: info.outputPath("t12-library.png"),fullPage: true });
    await page.getByRole("button",{ name: "新規レイヤーとして追加",exact: true }).click();
    await page.getByRole("navigation").getByRole("button",{ name: "エディタ",exact: true }).click();
    await expect(page.getByRole("treeitem")).toHaveCount(4);
    await page.getByRole("button",{ name: "↶ Undo",exact: true }).click(); await expect(page.getByRole("treeitem")).toHaveCount(1);
    await page.getByRole("button",{ name: "↷ Redo",exact: true }).click(); await expect(page.getByRole("treeitem")).toHaveCount(4);
    expect(errors).toEqual([]);
});

test("T12 自作プリセットの共通/プロジェクト保存・コピー・ファイル往復と置換取消", async ({ page }, info) => {
    await create(page); await page.getByRole("button",{ name: "プリセット",exact: true }).click();
    await page.getByLabel("プリセット名",{ exact: true }).fill("T12自作");
    await page.getByRole("button",{ name: "選択レイヤーをプリセット保存",exact: true }).click();
    await page.getByLabel("プリセット保存元",{ exact: true }).selectOption("project"); await expect(page.locator(".preset-card")).toHaveCount(1);
    await page.getByRole("button",{ name: "2D T12自作",exact: true }).click();
    const download = page.waitForEvent("download"); await page.getByRole("button",{ name: "プリセットファイルへ出力",exact: true }).click();
    const file = await download; await file.saveAs(info.outputPath("custom.vfxpreset"));
    await page.getByLabel("プリセット保存先",{ exact: true }).selectOption("common"); await page.getByRole("button",{ name: "選択先へコピー",exact: true }).click();
    await page.getByLabel("プリセット保存元",{ exact: true }).selectOption("common"); await expect(page.locator(".preset-card")).toHaveCount(1);
    await page.getByRole("button",{ name: "選択レイヤーを置換",exact: true }).click(); await expect(page.getByRole("dialog")).toBeVisible(); await page.keyboard.press("Escape");
    await page.getByLabel("プリセットファイルを取込",{ exact: true }).setInputFiles(info.outputPath("custom.vfxpreset"));
    await expect(page.locator(".preset-card")).toHaveCount(2);
    await page.reload(); await page.getByRole("navigation").getByRole("button",{ name: "プリセットLibrary",exact: true }).click();
    await page.getByLabel("プリセット保存元",{ exact: true }).selectOption("common"); await expect(page.locator(".preset-card")).toHaveCount(2);
    const manifest = await page.evaluate(async () => {
        const path = "/src/app/presets/presetLibrary.ts", library = await import(path); const result = await library.loadLibrary();
        return { names: result.bundles.map((bundle: { preset: { name: string } }) => bundle.preset.name),errors: result.errors };
    });
    expect(manifest.errors).toEqual([]); expect(manifest.names.length).toBe(2);
});

test("T12 複数素材・再利用・派生編集・適用・参照解除とUndo", async ({ page }, info) => {
    await create(page); await page.getByRole("button",{ name: "素材",exact: true }).click(); const bytes = await imageBytes(page);
    await page.getByLabel("画像をインポート",{ exact: true }).setInputFiles([{ name: "source.png",mimeType: "image/png",buffer: Buffer.from(bytes) },{ name: "duplicate.webp",mimeType: "image/webp",buffer: Buffer.from(bytes) },{ name: "broken.png",mimeType: "image/png",buffer: Buffer.from("bad") }]);
    await expect(page.locator(".asset-grid button")).toHaveCount(1); await expect(page.getByLabel("素材取込結果")).toContainText("再利用"); await expect(page.getByLabel("素材取込結果")).toContainText("失敗");
    await page.getByRole("button",{ name: "素材を編集",exact: true }).click(); await page.getByLabel("トリミング width",{ exact: true }).fill("6"); await page.getByLabel("トリミング height",{ exact: true }).fill("4");
    await page.getByLabel("画像回転",{ exact: true }).selectOption("1"); await page.getByRole("button",{ name: "編集をプレビュー",exact: true }).click();
    await expect(page.getByAltText("画像編集プレビュー",{ exact: true })).toBeVisible(); await page.getByRole("button",{ name: "画像編集を取消",exact: true }).click(); await expect(page.locator(".asset-grid button")).toHaveCount(1);
    await page.getByRole("button",{ name: "素材を編集",exact: true }).click(); await page.getByLabel("トリミング width",{ exact: true }).fill("6"); await page.getByLabel("画像回転",{ exact: true }).selectOption("1");
    await page.getByRole("button",{ name: "編集をプレビュー",exact: true }).click(); await page.getByRole("button",{ name: "派生素材として確定",exact: true }).click();
    await expect(page.locator(".asset-grid button")).toHaveCount(2); await page.getByRole("button",{ name: "選択レイヤーへ素材を適用",exact: true }).click();
    await expect(page.getByText(/使用箇所: レイヤー/)).toBeVisible(); await page.getByRole("button",{ name: "素材を削除",exact: true }).click();
    await page.getByRole("button",{ name: "関連する参照を解除して削除",exact: true }).click(); await expect(page.locator(".asset-grid button")).toHaveCount(1);
    await page.getByRole("button",{ name: "↶ Undo",exact: true }).click(); await expect(page.locator(".asset-grid button")).toHaveCount(2);
    await page.screenshot({ path: info.outputPath("t12-assets.png"),fullPage: true });
    const result = await page.evaluate(async (bytes) => {
        const path = "/src/app/projectFiles/assetManagement.ts", { editImage } = await import(path);
        const file = await editImage(new Blob([new Uint8Array(bytes)]),{ x: 0,y: 0,width: 12,height: 8,flipX: true,flipY: true,turns: 1 });
        const bitmap = await createImageBitmap(file), canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
        const context = canvas.getContext("2d")!; context.drawImage(bitmap,0,0); const pixels = context.getImageData(0,0,canvas.width,canvas.height).data;
        bitmap.close(); return { width: canvas.width,height: canvas.height,alphas: [...pixels].filter((_,index) => index % 4 === 3) };
    },bytes);
    expect(result.width).toBe(8); expect(result.height).toBe(12); expect(result.alphas).toContain(0); expect(result.alphas.some((alpha) => alpha > 0 && alpha < 255)).toBe(true);
});

test("T12 D&Dと画像貼り付けは通常テキスト入力を妨げず、公開APIも不正値を拒否", async ({ page }) => {
    await create(page); await page.getByRole("button",{ name: "素材",exact: true }).click(); const bytes = await imageBytes(page,"image/webp");
    await page.getByLabel("素材管理領域",{ exact: true }).evaluate((element,bytes) => {
        const transfer = new DataTransfer(); transfer.items.add(new File([new Uint8Array(bytes)],"drop.webp",{ type: "image/webp" })); element.dispatchEvent(new DragEvent("drop",{ bubbles: true,cancelable: true,dataTransfer: transfer }));
    },bytes);
    await expect(page.locator(".asset-grid button")).toHaveCount(1);
    await page.getByLabel("素材管理領域",{ exact: true }).evaluate((element,bytes) => {
        const transfer = new DataTransfer(); transfer.items.add(new File([new Uint8Array(bytes)],"paste.webp",{ type: "image/webp" })); element.dispatchEvent(new ClipboardEvent("paste",{ bubbles: true,cancelable: true,clipboardData: transfer }));
    },bytes);
    await expect(page.getByLabel("素材取込結果")).toContainText("再利用"); await expect(page.locator(".asset-grid button")).toHaveCount(1);
    const rejected = await page.evaluate(async (bytes) => {
        const path = "/src/app/projectFiles/assetManagement.ts", { editImage } = await import(path);
        try { await editImage(new Blob([new Uint8Array(bytes)]),{ x: -1,y: 0,width: 1,height: 1,turns: 0,flipX: false,flipY: false }); return false; } catch { return true; }
    },bytes); expect(rejected).toBe(true);
});
