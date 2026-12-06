import {test,expect} from "@playwright/test";
import fs from "node:fs/promises";

test("T15 自動品質は既定OFF、診断は確認後の安全なローカルJSON。キー・履歴を混入しない",async({page},info)=>{
    const errors:string[]=[];page.on("pageerror",error=>errors.push(error.name));await page.goto("/");
    await page.getByRole("button",{name:"+ Create a project",exact:true}).click();await page.getByRole("button",{name:"Create",exact:true}).click();
    await expect(page.getByLabel("Effect preview",{exact:true})).toBeVisible();await expect(page.getByRole("button",{name:"↶ Undo",exact:true})).toBeDisabled();
    await page.getByRole("button",{name:"⌂ Home",exact:true}).click();await page.getByRole("button",{name:"AI proposals",exact:true}).click();
    await page.getByLabel("Session API key",{exact:true}).fill("fixture-private-diagnostic-key");
    await page.getByRole("navigation").getByRole("button",{name:"Settings",exact:true}).click();
    const adaptive=page.getByRole("checkbox",{name:"Adaptive preview quality (default off)",exact:true});await expect(adaptive).not.toBeChecked();await adaptive.check();
    await page.getByRole("button",{name:"Preview diagnostic JSON",exact:true}).click();const json=await page.getByLabel("Diagnostic JSON",{exact:true}).inputValue();
    const data=JSON.parse(json);expect(data.version).toBe("0.1.0-beta.1");expect(data.formats.document).toBe(8);expect(json).not.toContain("fixture-private");expect(json).not.toContain("Authorization");expect(json).not.toContain("layers");
    const download=page.waitForEvent("download");await page.getByRole("button",{name:"Download reviewed diagnostics",exact:true}).click();const file=await download;
    expect(JSON.parse(await fs.readFile((await file.path())!,"utf8"))).toEqual(data);
    await page.getByRole("navigation").getByRole("button",{name:"Editor",exact:true}).click();await expect(page.getByRole("button",{name:"↶ Undo",exact:true})).toBeDisabled();
    await page.screenshot({path:info.outputPath("editor-light-en.png"),fullPage:true});expect(errors).toEqual([]);
});

test("T15 日本語/英語・両テーマ・狭幅の主要画面を操作できる",async({page},info)=>{
    await page.goto("/");
    for(const [language,theme,width]of [["ja","dark",900],["en","light",1440]] as const){
        await page.setViewportSize({width,height:800});await page.getByRole("navigation").getByRole("button",{name:/^(Settings|設定)$/,exact:true}).click();
        await page.getByRole("combobox",{name:/^(Language|言語)$/}).selectOption(language);await page.getByRole("combobox",{name:/^(Theme|テーマ)$/}).selectOption(theme);
        for(const name of language==="en"?["Settings","Help","Preset library","Assets","Export"]:["設定","ヘルプ","プリセットLibrary","素材管理","エクスポート"]){
            await page.getByRole("navigation").getByRole("button",{name,exact:true}).click();await expect(page.getByRole("heading",{level:1})).toBeVisible();
            const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);expect(overflow).toBeLessThanOrEqual(1);
            await page.screenshot({path:info.outputPath(`${language}-${theme}-${name}.png`),fullPage:true});
        }
    }
});

test("T15 本番ホームはThreeを遅延読込し、エディタ初期化時間と取得JS量を記録",async({page},info)=>{
    await page.goto("/");await expect(page.getByRole("navigation")).toBeVisible();
    const home=await page.evaluate(()=>({appVisibleMs:performance.now(),scripts:performance.getEntriesByType("resource").filter(entry=>entry.name.endsWith(".js")).map(entry=>{const value=entry as PerformanceResourceTiming;return {file:entry.name.split("/").at(-1),encodedBytes:value.encodedBodySize,decodedBytes:value.decodedBodySize,durationMs:value.duration};})}));
    const start=performance.now();await page.getByRole("button",{name:"+ Create a project",exact:true}).click();await page.getByRole("button",{name:"Create",exact:true}).click();await expect(page.getByLabel("Effect preview",{exact:true})).toBeVisible();
    const editorMs=performance.now()-start;
    await fs.writeFile(info.outputPath("load-performance.json"),JSON.stringify({home,editorMs,initialThree:home.scripts.some(script=>script.file?.startsWith("three.module"))},null,2));
    expect(home.scripts.some(script=>script.file?.startsWith("three.module"))).toBe(false);
});

test("T14 英語の素材取込結果と出力進捗は利用者の日本語ファイル名を保持する",async({page})=>{
    await page.goto("/");await page.getByRole("button",{name:"+ Create a project",exact:true}).click();await page.getByRole("button",{name:"Create",exact:true}).click();await expect(page.getByLabel("Effect preview",{exact:true})).toBeVisible();
    await page.getByRole("button",{name:"⌂ Home",exact:true}).click();await page.getByRole("navigation").getByRole("button",{name:"Assets",exact:true}).click();
    const bytes=await page.evaluate(async()=>{const canvas=document.createElement("canvas");canvas.width=canvas.height=4;canvas.getContext("2d")!.fillRect(0,0,4,4);const blob=await new Promise<Blob>(resolve=>canvas.toBlob(value=>resolve(value!),"image/png"));return [...new Uint8Array(await blob.arrayBuffer())];});
    await page.getByLabel("Import images",{exact:true}).setInputFiles([{name:"利用者 asset.png",mimeType:"image/png",buffer:Buffer.from(bytes)},{name:"broken.png",mimeType:"image/png",buffer:Buffer.from("invalid")}]);
    const results=page.getByLabel("Asset import result",{exact:true});await expect(results).toContainText("Imported");await expect(results).toContainText("Failed");await expect(results).toContainText("利用者 asset.png");
    expect((await results.innerText()).replaceAll("利用者 asset.png","")).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff]/u);
    await page.getByRole("navigation").getByRole("button",{name:"Export",exact:true}).click();await page.getByRole("button",{name:"Start export",exact:true}).click();
    await expect(page.getByRole("button",{name:"Download completed file",exact:true})).toBeVisible();await expect(page.locator(".app-screen p[role=status]")).toContainText("Complete");
});
