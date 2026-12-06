import {test,expect} from "@playwright/test";

test("T15 実負荷で一時軽量へ切り替え、粒子0の再生でも正確品質へ回復する",async({page})=>{
    await page.goto("/");await page.getByRole("button",{name:"＋ 新規プロジェクトを作成",exact:true}).click();await page.getByRole("button",{name:"作成する",exact:true}).click();
    await expect(page.getByLabel("エフェクトプレビュー",{exact:true})).toBeVisible({timeout:60000});
    await page.getByRole("button",{name:"設定",exact:true}).click();await page.getByRole("checkbox",{name:"プレビュー品質の自動調整（初期OFF）",exact:true}).check();
    await page.getByRole("navigation").getByRole("button",{name:"エディタ",exact:true}).click();
    const lifetime=page.getByLabel("寿命（秒）",{exact:true}),rate=page.getByLabel("発生率（個／秒）",{exact:true});
    await lifetime.fill("0.5");await lifetime.press("Enter");await rate.fill("150000");await rate.press("Enter");
    await page.getByRole("button",{name:"▶ 再生／一時停止",exact:true}).click();
    const temporary=page.getByText("一時的に軽量表示中（文書・出力は変更しません）",{exact:false});await expect(temporary).toBeVisible({timeout:30000});
    await rate.fill("0");await rate.press("Enter");await expect(page.locator(".preview-statistics")).toHaveAttribute("data-particles","0",{timeout:15000});
    await expect(temporary).not.toBeVisible({timeout:20000});
    await page.getByRole("button",{name:"■ 停止",exact:true}).click();
});
