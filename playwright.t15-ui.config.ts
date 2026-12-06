import {defineConfig} from "@playwright/test";
import base from "./playwright.t14-production.config.ts";
export default defineConfig({...base,testMatch:"t15-ui.spec.ts",timeout:180000});
