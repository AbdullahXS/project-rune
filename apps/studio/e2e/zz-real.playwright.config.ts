import base from "./business.playwright.config.ts";
export default { ...base, testMatch: "zz-real.spec.ts", outputDir: "../../../.tmp/real-results" };
