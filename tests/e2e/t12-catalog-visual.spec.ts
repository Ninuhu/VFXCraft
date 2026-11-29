import { test,expect } from "@playwright/test";
import fs from "node:fs/promises";
test("T12 全100件のサムネイルをデコードし描画内容と一覧画像を確認",async({page},info)=>{
    await page.goto("/");await page.getByRole("navigation").getByRole("button",{name:"プリセットLibrary",exact:true}).click();
    await expect(page.locator(".preset-card img")).toHaveCount(100,{timeout:90000});
    const result=await page.evaluate(async()=>{
        const images=[...document.querySelectorAll<HTMLImageElement>(".preset-card img")];images.forEach(image=>{image.loading="eager";});await Promise.all(images.map(image=>image.decode()));
        const canvas=document.createElement("canvas"),tile=document.createElement("canvas");canvas.width=1280;canvas.height=1430;tile.width=160;tile.height=90;
        const context=canvas.getContext("2d")!,probe=tile.getContext("2d")!,blank:string[]=[];
        context.fillStyle="#181824";context.fillRect(0,0,canvas.width,canvas.height);context.font="10px sans-serif";
        for(const [index,image]of images.entries()){
            probe.clearRect(0,0,160,90);probe.drawImage(image,0,0,160,90);const data=probe.getImageData(0,0,160,90).data;
            if(!data.some((value,i)=>value!==data[i%4]))blank.push(`${index}: ${image.alt}`);
            const x=index%8*160,y=Math.floor(index/8)*110;context.drawImage(image,x,y,160,90);context.fillStyle="white";context.fillText((index<50?"2D ":"3D ")+image.alt.replace(" サムネイル",""),x+2,y+104);
        }
        const blob=await new Promise<Blob>(resolve=>canvas.toBlob(value=>resolve(value!),"image/png"));canvas.width=canvas.height=tile.width=tile.height=0;
        return {blank,bytes:[...new Uint8Array(await blob.arrayBuffer())]};
    });
    await fs.writeFile(info.outputPath("t12-contact-decoded.png"),new Uint8Array(result.bytes));expect(result.blank).toEqual([]);
});
