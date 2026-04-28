import type { BlueprintRequest, BlueprintResponse, BlueprintFile } from "../types";

const BASE = "/api/blueprint";

export async function fetchAgentInventory(): Promise<Record<string, {
  id: string;
  backendDir: string;
  configFiles: string[];
  ruleFiles: string[];
  promptFiles: string[];
  frontendTypes: string[];
  frontendServices: string[];
  backendEntry: string | null;
}>> {
  const res = await fetch(`${BASE}/agents`);
  const data = await res.json();
  return data.agents;
}

export async function generateBlueprint(req: BlueprintRequest): Promise<BlueprintResponse> {
  const res = await fetch(`${BASE}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  return res.json();
}

export function copyToClipboard(text: string): void {
  navigator.clipboard.writeText(text);
}

export function downloadMarkdown(text: string, filename = "blueprint-prompt.md"): void {
  const blob = new Blob([text], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Download all prompt files as a ZIP */
export async function downloadPackage(files: BlueprintFile[]): Promise<void> {
  // Build a simple concatenated package with file separators
  const combined = files.map((f) =>
    `${"=".repeat(80)}\n📄 FILE: ${f.id}.md | ${f.title}\n${"=".repeat(80)}\n\n${f.content}`
  ).join("\n\n\n");
  downloadMarkdown(combined, "blueprint-package.md");
}

/** Download individual files as separate .md */
export function downloadSingleFile(file: BlueprintFile): void {
  downloadMarkdown(file.content, `${file.id}.md`);
}
