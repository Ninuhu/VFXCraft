import { defineConfig } from "@playwright/test";
import base from "./playwright.t11.config";
export default defineConfig({ ...base,testMatch: [...(base.testMatch as string[]),"t12-assets-presets.spec.ts","t12-performance.spec.ts"],timeout: 180000 });
