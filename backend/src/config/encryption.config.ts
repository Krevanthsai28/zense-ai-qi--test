import "dotenv/config";

function loadKey(): Buffer {
  const value = process.env["ENCRYPTION_KEY"];
  if (!value) {
    throw new Error(
      "Missing ENCRYPTION_KEY env var — required for integration credential storage. " +
        'Generate with: node -e "console.log(require(\\"crypto\\").randomBytes(32).toString(\\"base64\\"))"',
    );
  }
  const buf = Buffer.from(value, "base64");
  if (buf.length !== 32) {
    throw new Error(
      `ENCRYPTION_KEY must decode to exactly 32 bytes (got ${buf.length}). Use a base64-encoded 32-byte key.`,
    );
  }
  return buf;
}

export const encryptionConfig = {
  key: loadKey(),
} as const;
