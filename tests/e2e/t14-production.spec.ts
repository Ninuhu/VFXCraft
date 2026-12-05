import { test, expect } from "@playwright/test";

test("T14 本番ビルドの9画面を英語ライトテーマで操作し、利用者名・編集履歴・再生位置を保持", async ({ page }, info) => {
    const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.name));
    await page.goto("/"); await expect(page.getByRole("navigation")).toBeVisible({ timeout: 30000 });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.screenshot({ path: info.outputPath("01-home-light-en.png"), fullPage: true });
    await page.getByRole("navigation").getByRole("button", { name: "New project", exact: true }).click();
    await page.getByLabel("Project name", { exact: true }).fill("User effect 星");
    await page.screenshot({ path: info.outputPath("02-new-light-en.png"), fullPage: true });
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByLabel("Effect preview", { exact: true })).toBeVisible();
    await page.locator("#editor-layer-name").fill("User layer 星"); await page.locator("#editor-layer-name").press("Tab");
    await page.getByLabel("Seek time", { exact: true }).fill("1.25"); await page.getByLabel("Seek time", { exact: true }).press("Enter");
    await page.screenshot({ path: info.outputPath("03-2d-light-en.png"), fullPage: true });
    await page.getByRole("button", { name: "⌂ Home", exact: true }).click();
    for (const [label, filename] of [["Preset library", "05-presets"], ["Assets", "06-assets"], ["Export", "07-export"], ["Settings", "08-settings"], ["Help", "09-help"]]) {
        await page.getByRole("navigation").getByRole("button", { name: label, exact: true }).click();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.screenshot({ path: info.outputPath(filename + "-light-en.png"), fullPage: true });
    }
    await page.getByRole("navigation").getByRole("button", { name: "Editor", exact: true }).click();
    await expect(page.locator("#editor-layer-name")).toHaveValue("User layer 星");
    await expect(page.getByLabel("Current time", { exact: true })).toContainText("1.25");
    await expect(page.getByRole("button", { name: "↶ Undo", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "⌂ Home", exact: true }).click();
    await page.getByRole("navigation").getByRole("button", { name: "New project", exact: true }).click();
    await page.getByRole("button", { name: /^3D/ }).click(); await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Continue without saving", exact: true }).click();
    await expect(page.getByLabel("Effect preview", { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath("04-3d-light-en.png"), fullPage: true });
    expect(errors).toEqual([]);
});

test("T14 本番同一オリジンHTTP中継のAIモックを承認し、一回Undo。実API通信なし", async ({ page }) => {
    await page.goto("/"); await page.getByRole("button", { name: "+ Create a project", exact: true }).click();
    await page.getByRole("button", { name: "Create", exact: true }).click(); await expect(page.getByLabel("Effect preview", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "⌂ Home", exact: true }).click();
    await page.getByRole("button", { name: "AI proposals", exact: true }).click();
    await page.getByLabel("Session API key", { exact: true }).fill("fixture-not-a-real-key");
    await page.getByLabel("Request", { exact: true }).fill("Local HTTP fixture only");
    await page.getByRole("checkbox", { name: /I consent/ }).check();
    await page.getByRole("button", { name: "Generate proposal", exact: true }).click();
    await expect(page.getByRole("button", { name: "Approve and apply", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Approve and apply", exact: true }).click();
    await page.getByRole("navigation").getByRole("button", { name: "Editor", exact: true }).click(); await expect(page.getByRole("treeitem")).toHaveCount(2);
    await page.getByRole("button", { name: "↶ Undo", exact: true }).click(); await expect(page.getByRole("treeitem")).toHaveCount(1);
});
