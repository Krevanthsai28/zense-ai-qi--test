/**
 * Parse a duration string like "30d", "15m", "2h", "45s" into milliseconds.
 * Supports: s (seconds), m (minutes), h (hours), d (days).
 */
export function parseDurationMs(value: string): number {
  const match = /^(\d+)\s*(s|m|h|d)$/.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid duration: "${value}". Expected format like "15m", "2h", "30d".`);
  }
  const amount = parseInt(match[1]!, 10);
  const unit = match[2];
  switch (unit) {
    case "s": return amount * 1000;
    case "m": return amount * 60 * 1000;
    case "h": return amount * 60 * 60 * 1000;
    case "d": return amount * 24 * 60 * 60 * 1000;
    default: throw new Error(`Unsupported unit: "${unit}"`);
  }
}

export function dateAfter(durationStr: string, from = new Date()): Date {
  return new Date(from.getTime() + parseDurationMs(durationStr));
}
