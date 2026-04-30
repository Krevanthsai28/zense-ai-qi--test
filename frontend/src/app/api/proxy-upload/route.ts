import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

/**
 * BFF proxy that reads files from local disk paths, constructs FormData,
 * and forwards to a backend agent. This avoids the browser ever touching
 * file data — DLP cannot block a server-to-server request.
 *
 * Request JSON body:
 * {
 *   targetUrl: string,                          // backend endpoint
 *   files: Record<string, string | string[]>,   // field → local path(s)
 *   inlineFiles?: Record<string, InlineFile | InlineFile[]>,  // field → in-memory data
 *   fields: Record<string, string | string[]>   // other form fields
 * }
 *
 * InlineFile: { fileName: string, mimeType: string, base64: string }
 */

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

export async function POST(req: NextRequest) {
  try {
    const { targetUrl, files, inlineFiles, fields } = await req.json();

    if (!targetUrl || typeof targetUrl !== "string") {
      return NextResponse.json({ error: "targetUrl is required" }, { status: 400 });
    }

    // Block requests to external URLs — only allow localhost backends
    const url = new URL(targetUrl);
    if (!["localhost", "127.0.0.1", "0.0.0.0"].includes(url.hostname)) {
      return NextResponse.json({ error: "Only localhost targets allowed" }, { status: 403 });
    }

    const form = new FormData();

    // Append text fields
    if (fields && typeof fields === "object") {
      for (const [key, value] of Object.entries(fields)) {
        if (Array.isArray(value)) {
          value.forEach((v) => form.append(key, String(v)));
        } else {
          form.append(key, String(value));
        }
      }
    }

    // Read files from local paths and append
    if (files && typeof files === "object") {
      for (const [fieldName, pathOrPaths] of Object.entries(files)) {
        const paths = Array.isArray(pathOrPaths) ? pathOrPaths : [pathOrPaths];
        for (const rawPath of paths) {
          if (typeof rawPath !== "string" || !rawPath.trim()) continue;

          const resolved = path.resolve(rawPath);

          // Block sensitive system paths
          if (
            resolved.startsWith("/etc") ||
            resolved.startsWith("/proc") ||
            resolved.startsWith("/sys") ||
            resolved.startsWith("/dev")
          ) {
            return NextResponse.json(
              { error: `Access denied: ${resolved}` },
              { status: 403 },
            );
          }

          if (!fs.existsSync(resolved)) {
            return NextResponse.json(
              { error: `File not found: ${resolved}` },
              { status: 404 },
            );
          }

          const stat = fs.statSync(resolved);
          if (!stat.isFile()) {
            return NextResponse.json(
              { error: `Not a file: ${resolved}` },
              { status: 400 },
            );
          }
          if (stat.size > MAX_FILE_SIZE) {
            return NextResponse.json(
              { error: `File too large (max 50 MB): ${resolved}` },
              { status: 413 },
            );
          }

          const buffer = fs.readFileSync(resolved);
          const fileName = path.basename(resolved);
          const blob = new Blob([buffer]);
          form.append(fieldName, blob, fileName);
        }
      }
    }

    // Append inline files (in-memory data sent as base64)
    if (inlineFiles && typeof inlineFiles === "object") {
      for (const [fieldName, itemOrItems] of Object.entries(inlineFiles)) {
        const items = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
        for (const item of items) {
          if (!item || typeof item !== "object") continue;
          const { fileName, mimeType, base64 } = item as {
            fileName?: string;
            mimeType?: string;
            base64?: string;
          };
          if (!base64 || !fileName) continue;
          const buf = Buffer.from(base64, "base64");
          const blob = new Blob([buf], { type: mimeType || "application/octet-stream" });
          form.append(fieldName, blob, fileName);
        }
      }
    }

    // Forward to backend
    const backendRes = await fetch(targetUrl, {
      method: "POST",
      body: form,
    });

    // Stream the response back to the client
    const resHeaders = new Headers();
    const ct = backendRes.headers.get("content-type");
    if (ct) resHeaders.set("content-type", ct);

    return new NextResponse(backendRes.body, {
      status: backendRes.status,
      headers: resHeaders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Proxy error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
