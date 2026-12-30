// Error codes `fail()` can emit — shared so the frontend can switch on them
export const ErrorCodes = {
  VALIDATION: "VALIDATION",
  INVALID_JSON: "INVALID_JSON",
  NOT_FOUND: "NOT_FOUND",
  RATE_LIMIT: "RATE_LIMIT",
  INTERNAL: "INTERNAL",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  EMAIL_TAKEN: "EMAIL_TAKEN",
  USERNAME_TAKEN: "USERNAME_TAKEN",
  ALREADY_EXISTS: "ALREADY_EXISTS",
} as const;

export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes];

// Wire format every API response conforms to
export type Wrapped<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: ErrorCode };

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: ErrorCode,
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
