import type {
  PredictiveFile,
  PredictiveFileRole,
  PredictiveRequest,
  PredictiveResponse,
} from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_OTHER_AGENTS_URL ?? "http://localhost:8003";

// ─── File reading ─────────────────────────────────────────────────────────────

export async function readAsPredictiveFile(
  file: File,
  role: PredictiveFileRole,
): Promise<PredictiveFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) =>
      resolve({
        name: file.name,
        type: role,
        content: (e.target?.result as string) ?? "",
        size: file.size,
      });
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsText(file);
  });
}

// ─── Analyse ──────────────────────────────────────────────────────────────────

export async function analyse(req: PredictiveRequest): Promise<PredictiveResponse> {
  const res = await fetch(`${BASE_URL}/api/predictive-intelligence`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error ?? `Analysis failed: ${res.status}`);
  }
  return data as PredictiveResponse;
}
