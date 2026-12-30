// This is the Bun-native alternative to Express app.use(errorHandler)
// every route exports withErrors(async (req) => { ... })

//  Wraps a handler so throws become JSON
import { fail } from "../lib/response";
import { ValidationError } from "../lib/validate";
import { AuthError } from "./auth";
import { ErrorCodes, type ErrorCode } from "@unibin/shared";

// Generic over the request type so BunRequest<path> survives the wrapper
type Handler<R extends Request = Request> = (req: R) => Response | Promise<Response>;

export function withErrors<R extends Request = Request>(handler: Handler<R>): Handler<R> {
  return async (req: R) => {
    try {
      return await handler(req);
    } catch (e) {
      // Expected user-input errors → 400 with the message.
      // (ValidationError extends Error, so it must be checked FIRST
      // otherwise it falls into the generic 500 branch below.)
      if (e instanceof ValidationError) {
        return fail(e.message, 400, e.code);
      }
      // That makes requireUser(req) inside a route handler automatically produce a
      // 401 { ok: false, error: "Authentication required", code: "UNAUTHENTICATED" }.
      // No per-route null checks.
      if (e instanceof AuthError) {
        return fail(e.message, e.status, e.code);
      }

      // Anything else is a bug or a DB failure → log + 500.
      console.error(`[${req.method}] ${new URL(req.url).pathname}`, e);
      return fail("Internal server error", 500, ErrorCodes.INTERNAL);
    }
  };
}
