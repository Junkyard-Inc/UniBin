// Wire format every API response conforms to
export type Wrapped<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: ErrorCode };

// Error codes `fail()` can emit — shared so the frontend can switch on them
export type ErrorCode = "VALIDATION" | "NOT_FOUND" | "INTERNAL" | "INVALID_JSON";

// Frontend helper: reads a Wrapped<T> body and either returns `data` or
// throws with the server's `error` message.
// Consumers never see `{ ok, data }`
export async function unwrap<T>(res: Response): Promise<T> {
  let body: Wrapped<T>;
  try {
    body = await res.json() as Wrapped<T>;
  } catch {
    // Non-JSON body (500 from a proxy, HTML error page, empty 204)
    throw new Error(`HTTP ${res.status}: ${res.statusText}`, { cause: res.status });
  }
  if (!body.ok) {
    throw new Error(body.error, { cause: res.status });
  }
  return body.data;
}
