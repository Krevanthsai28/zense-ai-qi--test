import fs from "fs-extra";
import path from "path";
import { PlaywrightMCPClient } from "../mcp/client/playwright-mcp-client";

(async () => {

  const client = new PlaywrightMCPClient();

  const AUTOMATION_DIR = path.resolve("output/automation");

  console.log("🚀 Executing LoginLogout.feature via MCP (Selenium / Cucumber / Maven) — HEADED mode...");

  const result = await client.call("execute-test", {
    runner: "maven-cucumber",
    cwd: AUTOMATION_DIR,
    tags: "@tc001",
    mavenProps: {
      BASE_URL: process.env["BASE_URL"] ?? "http://eaapp.somee.com/",
      BROWSER: process.env["BROWSER"] ?? "chrome",
      HEADLESS: "false",   // headed mode — browser window is visible
    },
  });

  console.log(`\n📋 Command run: ${result.command}\n`);

  if (!result.success) {

    console.log("❌ Failed. Capturing diagnostics...");
    console.log("\n--- stderr ---\n", result.error);
    console.log("\n--- stdout ---\n", result.output);

    const env = JSON.parse(
      fs.readFileSync(
        path.resolve("config/environments/dev.env.json"),
        "utf-8"
      )
    );

    const dom = await client.call("capture-dom", { url: env.baseUrl });
    const screenshot = await client.call("capture-screenshot", { url: env.baseUrl });

    await fs.ensureDir("reports/execution-history");

    await fs.writeFile(
      `reports/execution-history/failure-${Date.now()}.json`,
      JSON.stringify({ result, dom, screenshot }, null, 2)
    );

    console.log("📂 Failure report stored.");
  } else {
    console.log("✅ LoginLogout.feature — All scenarios PASSED.");
    console.log("\n--- Maven output (tail) ---");
    const lines: string[] = (result.output as string).split("\n");
    console.log(lines.slice(-30).join("\n"));
  }

})();
