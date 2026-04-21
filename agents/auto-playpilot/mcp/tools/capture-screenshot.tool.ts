import { chromium } from "playwright";
import fs from "fs-extra";
import path from "path";

export async function captureScreenshot(url: string) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(url);

  const folder = path.resolve("reports/screenshots");
  await fs.ensureDir(folder);

  const filePath = path.join(folder, `screenshot-${Date.now()}.png`);
  await page.screenshot({ path: filePath });

  await browser.close();
  return { success: true, screenshotPath: filePath };
}