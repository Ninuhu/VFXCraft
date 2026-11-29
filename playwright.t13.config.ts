import { defineConfig } from "@playwright/test";
import base from "./playwright.t12.config";
export default defineConfig({ ...base,testMatch: [...(base.testMatch as string[]),"t13-export.spec.ts","t13-performance.spec.ts"],timeout: 240000 });
