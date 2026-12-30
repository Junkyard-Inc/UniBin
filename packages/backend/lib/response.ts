// Every handler returns either ok(...) or fail(...)
// clients always see { ok, data } or { ok, error }, never a bare string.

import type { ErrorCode } from "@unibin/shared";

export function ok<T>(data: T, status = 200): Response {
  return Response.json({ ok: true, data }, { status });
}

export function fail(message: string, status = 400, code?: ErrorCode): Response {
  return Response.json({ ok: false, error: message, code }, { status });
}

export async function parseJson<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}
