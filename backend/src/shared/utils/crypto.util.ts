import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { encryptionConfig } from "../../config/encryption.config.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // GCM standard
const FORMAT_VERSION = "v1";

/**
 * Encrypt a UTF-8 string with AES-256-GCM. Output format:
 *   "v1:<iv-b64>:<authTag-b64>:<ciphertext-b64>"
 * The iv is fresh per call so identical plaintexts produce different ciphertexts.
 */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, encryptionConfig.key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    FORMAT_VERSION,
    iv.toString("base64"),
    authTag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
    throw new Error("Invalid encrypted payload format");
  }
  const iv = Buffer.from(parts[1]!, "base64");
  const authTag = Buffer.from(parts[2]!, "base64");
  const ciphertext = Buffer.from(parts[3]!, "base64");
  const decipher = createDecipheriv(ALGORITHM, encryptionConfig.key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString("utf8");
}

/**
 * Produce a non-reversible mask for display: keeps the first 4 and last 4 chars,
 * replaces the middle with bullets. Useful for "sk-...abcd" style hints.
 * Short secrets (< 12 chars) are fully masked.
 */
export function maskSecret(value: string): string {
  if (value.length < 12) return "•".repeat(Math.max(8, value.length));
  return `${value.slice(0, 4)}${"•".repeat(8)}${value.slice(-4)}`;
}
