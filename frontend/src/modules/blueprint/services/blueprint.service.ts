import type { BlueprintRequest, BlueprintResponse, BlueprintFile } from "../types";
import JSZip from "jszip";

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

/** Download all files as a combined package (markdown) or ZIP (code mode) */
export async function downloadPackage(files: BlueprintFile[], filename = "blueprint-package.md"): Promise<void> {
  // If any file has sourceFiles, produce a real ZIP with original source files
  const hasSource = files.some((f) => f.sourceFiles && f.sourceFiles.length > 0);
  if (hasSource) {
    const zip = new JSZip();
    for (const bundle of files) {
      if (bundle.sourceFiles) {
        for (const sf of bundle.sourceFiles) {
          zip.file(sf.path, sf.content);
        }
      }
    }
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename.replace(/\.md$/, ".zip");
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  // Fallback: combined markdown
  const combined = files.map((f) =>
    `${"=".repeat(80)}\n📄 FILE: ${f.id} | ${f.title}\n${"=".repeat(80)}\n\n${f.content}`
  ).join("\n\n\n");
  downloadMarkdown(combined, filename);
}

/** Download individual file — ZIP if sourceFiles present, else .md */
export async function downloadSingleFile(file: BlueprintFile): Promise<void> {
  if (file.sourceFiles && file.sourceFiles.length > 0) {
    const zip = new JSZip();
    for (const sf of file.sourceFiles) {
      zip.file(sf.path, sf.content);
    }
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${file.id}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  downloadMarkdown(file.content, `${file.id}.md`);
}
