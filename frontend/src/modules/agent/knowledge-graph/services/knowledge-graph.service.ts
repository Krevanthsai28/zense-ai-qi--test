import type { KnowledgeFile, KnowledgeFileType, KnowledgeResponse } from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_OTHER_AGENTS_URL ?? "http://localhost:8003";

const EXT_TYPE_MAP: Record<string, KnowledgeFileType> = {
  txt:      "text",
  html:     "html",
  htm:      "html",
  json:     "json",
  md:       "md",
  markdown: "md",
};

export function getFileType(file: File): KnowledgeFileType | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPE_MAP[ext] ?? null;
}

export async function readAsKnowledgeFile(file: File): Promise<KnowledgeFile> {
  const type = getFileType(file);
  if (!type) throw new Error(`Unsupported file type: ${file.name}`);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) =>
      resolve({ name: file.name, type, content: (e.target?.result as string) ?? "", size: file.size });
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsText(file);
  });
}

export async function generate(files: KnowledgeFile[]): Promise<KnowledgeResponse> {
  const res = await fetch(`${BASE_URL}/api/knowledge-graph`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files }),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error ?? `Generation failed: ${res.status}`);
  }
  return data as KnowledgeResponse;
}
