// This is the Bun-native alternative to Express app.use(errorHandler)
// every route exports withErrors(async (req) => { ... })

//  Wraps a handler so throws become JSON
import { fail } from "../lib/response";
import { ValidationError } from "../lib/validate";

type Handler = (req: Request) => Response | Promise<Response>;

export function withErrors(handler: Handler): Handler {
  return async (req) => {
    try {
      return await handler(req);
    } catch (e) {
      // Expected user-input errors → 400 with the message.
      // (ValidationError extends Error, so it must be checked FIRST
      // otherwise it falls into the generic 500 branch below.)
      if (e instanceof ValidationError) {
        return fail(e.message, 400, "VALIDATION");
      }

      // Anything else is a genuine bug or a DB failure → log + 500.
      console.error(`[${req.method}] ${new URL(req.url).pathname}`, e);
      return fail("Internal server error", 500, "INTERNAL");
    }
  };
}
