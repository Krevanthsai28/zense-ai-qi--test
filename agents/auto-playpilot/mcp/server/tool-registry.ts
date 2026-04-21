import { executeTest } from "../tools/execute-test.tool";
import { captureDOM } from "../tools/capture-dom.tool";
import { captureScreenshot } from "../tools/capture-screenshot.tool";
import { extractLocators } from "../tools/extract-locators.tool";

export async function handleTool(tool: string, payload: any) {
  switch (tool) {
    case "execute-test":
      return await executeTest(payload);
    case "capture-dom":
      return await captureDOM(payload.url);
    case "capture-screenshot":
      return await captureScreenshot(payload.url);
    case "extract-locators":
      return await extractLocators(payload.url, payload.credentials);
    default:
      return { success: false, error: "Unknown tool" };
  }
}