import {test,expect} from "@playwright/test";
import fs from "node:fs/promises";

test("T15 実時間2時間の隔離ブラウザ制作操作・描画・保存・取消",async({page},info)=>{
    const errors:string[]=[];page.on("pageerror",error=>errors.push(error.name));
    await page.addInitScript(()=>{window.addEventListener("unhandledrejection",()=>{document.documentElement.dataset.unhandled="true";});});
    await page.goto("/");await expect(page.getByRole("navigation")).toBeVisible({timeout:60000});
    const duration=Number(process.env.VFXCRAFT_SOAK_MS??7200000); // 短縮試走を2時間完了と報告しない
    const started=Date.now(), records=[];let index=0;
    while(Date.now()-started<duration){
        const sample=await page.evaluate(async index=>{const path="/soak-runtime.js",runtime=await import(/* @vite-ignore */ path);return runtime.runCycle(index);},index++);
        records.push({elapsedMs:Date.now()-started,...sample});
        await fs.writeFile(info.outputPath("soak-progress.json"),JSON.stringify({browser:info.project.name,requiredMs:7200000,requestedMs:duration,elapsedMs:Date.now()-started,records,errors},null,2));
        expect(errors).toEqual([]);expect(await page.locator("html").getAttribute("data-unhandled")).toBeNull();
        await page.getByRole("navigation").getByRole("button",{name:/^(設定|Settings)$/,exact:true}).click();
        const language=index%2?"en":"ja";await page.getByRole("combobox",{name:/^(言語|Language)$/}).selectOption(language);
        await page.getByRole("combobox",{name:/^(テーマ|Theme)$/}).selectOption(index%2?"light":"dark");
        await page.getByRole("navigation").getByRole("button",{name:/^(ホーム|Home)$/,exact:true}).click();
        await page.waitForTimeout(15000);
    }
    const elapsedMs=Date.now()-started;await info.attach("soak-final.json",{body:JSON.stringify({browser:info.project.name,elapsedMs,completedTwoHours:elapsedMs>=7200000,cycles:index,records,errors},null,2),contentType:"application/json"});
    expect(elapsedMs).toBeGreaterThanOrEqual(duration);expect(errors).toEqual([]);
});
