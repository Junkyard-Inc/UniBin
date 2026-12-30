// Rejects bad input before it reaches SQL
// Could have used Zod (bun add zod), but wth this approach we have more control
//
// Can be useful for e.g. getNearBinsPosition

import { ErrorCodes, type ErrorCode } from "@unibin/shared";

/**
 * Thrown by the helpers below on bad input.
 * `withErrors` maps it to a 400 with the message as `{ error }`.
 * It extends Error so existing catch sites
 * (`try { … } catch (e) {}`, `expect(...).rejects.toThrow("…")`) still work.
 */
export class ValidationError extends Error {
  constructor(
    message: string,
    public code: ErrorCode = ErrorCodes.VALIDATION,
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

export function num(v: string | null, name: string): number {
  if (v === null || v.trim() === "") throw new ValidationError(`${name} is required`);
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ValidationError(`${name} must be a number`);
  return n;
}

export function inRange(n: number, min: number, max: number, name: string): number {
  if (n < min || n > max) throw new ValidationError(`${name} must be between ${min} and ${max}`);
  return n;
}

// Required non-empty string (query param)
export function str(v: string | null, name: string): string {
  if (v === null || v.trim() === "") throw new ValidationError(`${name} is required`);
  return v;
}

// Required integer (use for path ids)
export function int(v: string | null, name: string): number {
  const n = num(v, name);
  if (!Number.isInteger(n)) throw new ValidationError(`${name} must be an integer`);
  return n;
}

// Narrows a string to a member of an allowed set (e.g. bin type, state)
export function oneOf<T extends string>(
  v: string | null,
  allowed: readonly T[],
  name: string,
): T {
  if (v === null) throw new ValidationError(`${name} is required`);
  if (!allowed.includes(v as T)) {
    throw new ValidationError(`${name} must be one of: ${allowed.join(", ")}`);
  }
  return v as T;
}

// Convenience for the common "parse + range" combo
// optional, since inRange(num(v, name), min, max, name) already works.
export function numInRange(
  v: string | null, min: number, max: number, name: string,
): number {
  return inRange(num(v, name), min, max, name);
}
