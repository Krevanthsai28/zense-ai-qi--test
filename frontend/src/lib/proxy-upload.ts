/**
 * Client utility for the proxy-upload BFF.
 * Sends file paths + form fields to the BFF, which reads files from
 * disk and forwards them server-to-server to the backend agent.
 * The browser never touches file data — bypasses DLP entirely.
 */

export interface InlineFile {
  fileName: string;
  mimeType: string;
  base64: string;
}

interface ProxyUploadOptions {
  /** Backend agent endpoint, e.g. "http://localhost:8008/greenfield/run" */
  targetUrl: string;
  /** Map of FormData field name → local file path(s) */
  files?: Record<string, string | string[]>;
  /** Map of FormData field name → in-memory file data (base64) */
  inlineFiles?: Record<string, InlineFile | InlineFile[]>;
  /** Other text/string fields to include in FormData */
  fields?: Record<string, string | string[]>;
}

/**
 * Proxy a FormData upload through the BFF.
 * Returns the parsed JSON response from the backend.
 */
export async function proxyUpload<T = unknown>(
  options: ProxyUploadOptions,
): Promise<T> {
  const res = await fetch("/api/proxy-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetUrl: options.targetUrl,
      files: options.files ?? {},
      inlineFiles: options.inlineFiles ?? {},
      fields: options.fields ?? {},
    }),
  });

  if (!res.ok) {
    let detail = `Proxy upload failed: ${res.status}`;
    try {
      const body = await res.json();
      detail = body.error ?? body.detail ?? detail;
    } catch { /* ignore */ }
    throw new Error(detail);
  }

  return res.json() as Promise<T>;
}
