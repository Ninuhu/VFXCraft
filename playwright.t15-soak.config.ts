import {defineConfig} from "@playwright/test";
const destination=process.env.VFXCRAFT_SOAK_DIR??"test-results-t15-soak-app";
if(!/^test-results-[a-zA-Z0-9-]+$/.test(destination))throw new Error("Invalid soak folder");
export default defineConfig({testDir:"./tests/e2e",testMatch:"t15-soak.spec.ts",workers:2,timeout:7500000,
    use:{baseURL:"http://127.0.0.1:5188",locale:"ja-JP",viewport:{width:1280,height:720}},
    projects:[{name:"Chrome",use:{channel:"chrome"}},{name:"Edge",use:{channel:"msedge"}}],
    webServer:{command:`pnpm exec vite preview --host 127.0.0.1 --port 5188 --strictPort --outDir ${destination}`,url:"http://127.0.0.1:5188/",reuseExistingServer:false}});
