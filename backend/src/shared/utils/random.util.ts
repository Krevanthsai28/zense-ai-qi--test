import { randomBytes, createHash } from "node:crypto";

/**
 * Generate an opaque, high-entropy refresh token (URL-safe base64).
 * The raw value is given to the client; only the SHA-256 hash is stored.
 */
export function generateOpaqueToken(byteLength = 48): string {
  return randomBytes(byteLength).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
