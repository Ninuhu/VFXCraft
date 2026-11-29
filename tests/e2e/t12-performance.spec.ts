import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";

test("T12性能: 100件表示・検索・適用・画像編集・共通Library", async ({ page }, info) => {
    test.setTimeout(240000); await page.goto("/"); const start = performance.now();
    await page.getByRole("navigation").getByRole("button",{ name: "プリセットLibrary",exact: true }).click();
    await expect(page.locator(".preset-card")).toHaveCount(100); const listMs = performance.now() - start;
    await expect(page.locator(".preset-card img")).toHaveCount(100,{ timeout: 90000 }); const thumbnailsMs = performance.now() - start;
    await page.screenshot({ path: info.outputPath("t12-catalog.png"),fullPage: true });
    const contact = await page.evaluate(async () => {
        const images = [...document.querySelectorAll<HTMLImageElement>(".preset-card img")], canvas = document.createElement("canvas");
        images.forEach(image => { image.loading = "eager"; }); // 一覧外のlazy画像も記録時だけデコードする
        await Promise.all(images.map(image => image.decode())); // DOM件数だけではdata URL画像のデコード完了を保証しない
        canvas.width = 8*160; canvas.height = Math.ceil(images.length/8)*110; const context = canvas.getContext("2d")!;
        context.fillStyle = "#181824"; context.fillRect(0,0,canvas.width,canvas.height); context.font = "11px sans-serif";
        images.forEach((image,index) => { const x = index%8*160,y = Math.floor(index/8)*110;context.drawImage(image,x,y,160,90);context.fillStyle = "white";context.fillText(image.alt.slice(0,22),x+2,y+104); });
        const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!),"image/png"));canvas.width = canvas.height = 0;return [...new Uint8Array(await blob.arrayBuffer())];
    });
    await fs.writeFile(info.outputPath("t12-contact.png"),new Uint8Array(contact));
    const searchMs = [];
    for (let index = 0; index < 6; index++) { const begin = performance.now(); await page.getByLabel("プリセット検索",{ exact: true }).fill(index % 2 ? "" : "たき火"); await expect(page.locator(".preset-card")).toHaveCount(index % 2 ? 100 : 2); if (index > 0) searchMs.push(performance.now() - begin); }
    const api = await page.evaluate(async () => {
        const catalogPath = "/src/core/presets/standardCatalog.ts", factoryPath = "/src/app/editor/projectFactory.ts", editingPath = "/src/core/editing/command.ts";
        const assetsPath = "/src/app/projectFiles/assetManagement.ts", importsPath = "/src/app/projectFiles/projectImages.ts", flowPath = "/src/app/projectFiles/projectFileFlow.ts";
        const archivePath = "/src/core/persistence/vcrArchive.ts", filesPath = "/src/app/projectFiles/browserProjectFiles.ts", libraryPath = "/src/app/presets/presetLibrary.ts", presetPath = "/src/core/presets/presetEditing.ts";
        const { standardPresets } = await import(catalogPath), { newEditorProject } = await import(factoryPath), { applyEditCommand } = await import(editingPath);
        const { imageHash, editImage } = await import(assetsPath), { importProjectImage } = await import(importsPath), { ProjectFileFlow } = await import(flowPath);
        const { REVIEW_VCR_LIMITS } = await import(archivePath), { verifyBrowserImage } = await import(filesPath), { saveLibrary,loadLibrary,bundleFor } = await import(libraryPath), { capturePreset } = await import(presetPath);
        const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1024; const context = canvas.getContext("2d")!, pixels = context.createImageData(1024,1024);
        let seed = 12345; for (let index = 0; index < pixels.data.length; index++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; pixels.data[index] = index % 4 === 3 ? 255 : seed >>> 24; } context.putImageData(pixels,0,0);
        const image = await new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!),"image/png"));
        const flow = new ProjectFileFlow(newEditorProject("2d","basic","bench"),REVIEW_VCR_LIMITS,verifyBrowserImage,"test");
        const asset = await importProjectImage(flow,new File([image],"bench.png"),verifyBrowserImage);
        flow.history.execute({ kind: "material.setTexture",materialId: flow.history.preview.materials[0].id,assetId: asset.id });
        const preset = capturePreset(flow.history.preview,flow.history.preview.layers[0].id,true,"benchmark"), bundle = bundleFor(flow,preset);
        const samples = [];
        for (let index = 0; index < 6; index++) {
            let begin = performance.now(); const empty = { ...newEditorProject("2d","empty","apply"),durationUs: 6e6 }; applyEditCommand(empty,{ kind: "preset.apply",preset: standardPresets()[22] }); const applyMs = performance.now() - begin;
            begin = performance.now(); await imageHash(new Blob([image])); const hashMs = performance.now() - begin;
            begin = performance.now(); await editImage(image,{ x: 0,y: 0,width: 512,height: 512,turns: 1,flipX: true,flipY: false }); const editMs = performance.now() - begin;
            begin = performance.now(); await saveLibrary(bundle); const saveMs = performance.now() - begin;
            begin = performance.now(); const loaded = await loadLibrary(); const loadMs = performance.now() - begin; if (loaded.errors.length) throw new Error(loaded.errors.join("/"));
            if (index > 0) samples.push({ applyMs,hashMs,editMs,saveMs,loadMs });
        }
        return { browser: navigator.userAgent,imageBytes: image.size,samples };
    });
    const result = { ...api,listMs,thumbnailsMs,searchMs };
    console.log("T12_PERFORMANCE " + JSON.stringify(result)); await info.attach("t12-performance.json",{ body: JSON.stringify(result,null,2),contentType: "application/json" });
});
