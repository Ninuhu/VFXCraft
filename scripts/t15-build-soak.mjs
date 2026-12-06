import { build } from "vite";
import fs from "node:fs/promises";

// 実時間試験中にソース変更/HMRが影響しない専用のビルドを固定する。既存成果物を削除しない。
const destination=process.env.VFXCRAFT_SOAK_DIR??"test-results-t15-soak-app";
if(!/^test-results-[a-zA-Z0-9-]+$/.test(destination))throw new Error("Soak destination must stay within the workspace.");
await fs.mkdir(destination,{recursive:true});
for(const entry of await fs.readdir("dist"))await fs.cp("dist/"+entry,destination+"/"+entry,{recursive:true,errorOnExist:true,force:false});
await build({configFile:false,build:{outDir:destination,emptyOutDir:false,lib:{entry:"scripts/t15-soak-runtime.ts",formats:["es"],fileName:"soak-runtime"}}});
