import { chromium } from "playwright";

export async function captureDOM(url: string) {
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(url);
    const dom = await page.content();
    return { success: true, dom };
  } catch (err: any) {
    return { success: false, error: err.message };
  } finally {
    if (browser) await browser.close();
  }
}