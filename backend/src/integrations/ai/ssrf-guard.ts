import { AppError } from "../../core/errors/index.js";

/**
 * SSRF guard: only allow outbound HTTP calls to hosts derived from the env.
 *
 * The allowlist is built lazily from every env var whose name ends in `_URL`
 * (or `_BASE_URL`). Each one's `protocol://host` becomes an allowed origin.
 * Any fetch made via the upstream/KB clients is checked against this list,
 * so a future code change that ever composes a URL from user input still
 * can't reach an internal host the operator didn't pre-register.
 */

let cache: Set<string> | null = null;

function buildAllowedOrigins(): Set<string> {
  const set = new Set<string>();
  for (const [key, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (!(key.endsWith("_URL") || key.endsWith("_BASE_URL"))) continue;
    try {
      const u = new URL(value);
      set.add(`${u.protocol}//${u.host}`);
    } catch {
      // skip non-URL env values
    }
  }
  return set;
}

/** Force a rebuild — used by tests that mutate the env between cases. */
export function resetSsrfAllowlist(): void {
  cache = null;
}

export function assertAllowedUpstreamUrl(url: string): void {
  if (!cache) cache = buildAllowedOrigins();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new AppError(`Invalid upstream URL: ${url}`, 502);
  }
  const origin = `${parsed.protocol}//${parsed.host}`;
  if (!cache.has(origin)) {
    throw new AppError(`Upstream host not allowed: ${parsed.host}`, 502);
  }
}
