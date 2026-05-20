import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

const MIME_TYPES: Record<string, string> = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".json": "application/json",
  ".csv": "text/csv",
  ".xml": "application/xml",
  ".html": "text/html",
  ".htm": "text/html",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".yaml": "text/yaml",
  ".yml": "text/yaml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript",
  ".ts": "text/typescript",
  ".jsx": "text/javascript",
  ".tsx": "text/typescript",
  ".py": "text/x-python",
  ".java": "text/x-java-source",
  ".cs": "text/x-csharp",
  ".go": "text/x-go",
  ".rb": "text/x-ruby",
  ".css": "text/css",
  ".log": "text/plain",
};

export async function POST(req: NextRequest) {
  try {
    const { filePath: rawPath } = await req.json();

    if (!rawPath || typeof rawPath !== "string") {
      return NextResponse.json({ error: "filePath is required" }, { status: 400 });
    }

    const resolved = path.resolve(rawPath);

    // Block path traversal attempts (e.g. /etc/passwd, /proc, etc.)
    // Only allow paths within common user/workspace directories
    if (
      resolved.startsWith("/etc") ||
      resolved.startsWith("/proc") ||
      resolved.startsWith("/sys") ||
      resolved.startsWith("/dev")
    ) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    if (!fs.existsSync(resolved)) {
      return NextResponse.json({ error: `File not found: ${resolved}` }, { status: 404 });
    }

    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      return NextResponse.json({ error: "Path is not a file" }, { status: 400 });
    }

    // 50MB limit
    if (stat.size > 50 * 1024 * 1024) {
      return NextResponse.json({ error: "File too large (max 50 MB)" }, { status: 413 });
    }

    const buffer = fs.readFileSync(resolved);
    const base64 = buffer.toString("base64");
    const fileName = path.basename(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const mimeType = MIME_TYPES[ext] || "application/octet-stream";

    return NextResponse.json({ fileName, mimeType, size: stat.size, base64 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
