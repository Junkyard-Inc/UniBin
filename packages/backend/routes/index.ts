// This file exports the complete HTTP surface,
// so both backend/index.ts (production) and tests/routes.test.ts import it identically.
// No test-specific exports in index.ts itself.

import { connection } from "../db";
import { binsRoutes } from "./bins";
import { withErrors } from "../middleware/errors";
import { ok, fail, parseJson } from "../lib/response";
import { usersRoutes } from "./users";
import { authRoutes } from "./auth";
import { ErrorCodes } from "@unibin/shared";

const healthRoute = {
  "/api/health": {
    GET: withErrors(async () => {
      await connection`SELECT 1`;
      return ok({ db: "connected" }); // response: { "ok": true, "data": { "db": "connected" } }
    }),
  },
};

// Every route the backend serves
export const routes = {
  ...healthRoute,
  ...binsRoutes,
  ...usersRoutes,
  ...authRoutes,
};

// The catch-all for unmatched paths.
// Kept next to `routes` so tests can pass it to their own Bun.serve and get identical 404 behaviour.
export const fallback = () => fail("Not found", 404, ErrorCodes.NOT_FOUND);

// What Bun.serve actually needs.
// Both index.ts and the route tests use this.
export const serveConfig = { routes, fetch: fallback };
