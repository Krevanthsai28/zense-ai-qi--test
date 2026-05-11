import { BadRequestError } from "../../core/errors/index.js";

/**
 * Extract a required string route parameter, narrowing TypeScript away from
 * the `string | string[]` typing that Express params can carry.
 */
export function requireParam(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new BadRequestError(`${name} is required`);
  }
  return value;
}
