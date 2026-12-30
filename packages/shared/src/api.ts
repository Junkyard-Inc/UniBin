// Wire format every API response conforms to
export type Wrapped<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: ErrorCode };

// Error codes `fail()` can emit — shared so the frontend can switch on them
export type ErrorCode = "VALIDATION" | "NOT_FOUND" | "INTERNAL" | "INVALID_JSON";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}


// Frontend helper: reads a Wrapped<T> body and either returns `data` or
// throws with the server's `error` message.
// Consumers never see `{ ok, data }`
export async function unwrap<T>(res: Response): Promise<T> {
  let body: Wrapped<T>;
  try {
    body = await res.json() as Wrapped<T>;
  } catch {
    throw new ApiError(`HTTP ${res.status}: ${res.statusText}`, res.status);
  }
  if (!body.ok) {
    throw new ApiError(body.error, res.status, body.code);
  }
  return body.data;
}
