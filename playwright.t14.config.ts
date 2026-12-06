import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({ ...base, testMatch: ["t14-settings.spec.ts"], timeout: 180000,
    projects: [{ name: "Chrome", use: { channel: "chrome" } }, { name: "Edge", use: { channel: "msedge" } }] });
