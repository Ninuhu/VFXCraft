import fs from "node:fs/promises";
import path from "node:path";

// インストール済みの一次資料から通知を収集する。アプリ自身のライセンスは決定しない。
const packages = new Map();
for (const entry of await fs.readdir("node_modules/.pnpm", { withFileTypes:true })) {
    if (!entry.isDirectory() || entry.name === "node_modules") continue;
    const root = path.join("node_modules/.pnpm",entry.name,"node_modules");
    let children; try { children = await fs.readdir(root,{withFileTypes:true}); } catch {continue;}
    for (const child of children) {
        if (!child.isDirectory()) continue;
        const folders = child.name.startsWith("@") ? (await fs.readdir(path.join(root,child.name),{withFileTypes:true})).filter(e=>e.isDirectory()).map(e=>path.join(root,child.name,e.name)) : [path.join(root,child.name)];
        for (const folder of folders) {
            let pkg; try { pkg=JSON.parse(await fs.readFile(path.join(folder,"package.json"),"utf8")); } catch {continue;}
            const key=pkg.name+"@"+pkg.version; if(packages.has(key))continue;
            const notices=[];
            for(const file of await fs.readdir(folder,{withFileTypes:true}))if(file.isFile()&&/^(?:licen[sc]e|copying|notice|copyright)(?:[._-].*)?$/i.test(file.name)){
                const full=path.join(folder,file.name);if((await fs.stat(full)).size<=262144)notices.push({name:file.name,text:await fs.readFile(full,"utf8")});
            }
            packages.set(key,{name:pkg.name,version:pkg.version,license:pkg.license??"Not specified",notices});
        }
    }
}
const sorted=[...packages.values()].toSorted((a,b)=>(a.name+"@"+a.version).localeCompare(b.name+"@"+b.version));
const text="# Third-party notices\n\nVFXCraftの公開配布ライセンスは未設定です。この資料はインストール済み依存の通知であり、アプリ自身の配布許諾ではありません。開発依存・任意プラットフォーム依存も含みます。公開配布時には実際の同梱物と照合してください。プリセットはリポジトリ内で作成した手続き的設定で、外部画像は収録していません。\n\n"+sorted.map(pkg=>`## ${pkg.name}@${pkg.version}\n\nLicense metadata: ${JSON.stringify(pkg.license)}\n\n`+ (pkg.notices.length?pkg.notices.map(n=>`### ${n.name}\n\n\`\`\`text\n${n.text.replace(/\r\n/g,"\n").split("\n").map(line=>line.trimEnd()).join("\n").trim()}\n\`\`\`\n`).join("\n"):"Package rootに通知本文が見つかりません。公開配布前に要確認。\n")).join("\n");
await fs.writeFile("docs/THIRD_PARTY_NOTICES.md",text,"utf8");
console.log(JSON.stringify({packages:sorted.length,missing:sorted.filter(p=>!p.notices.length).map(p=>p.name+"@"+p.version)},null,2));
