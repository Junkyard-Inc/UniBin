import type { BunRequest } from "bun";
import {
  getNearBinsPosition,
  searchBinsByType,
  getBinState,
  reportNewBin,
  reviewBin
} from "../db";
import { ok, fail, parseJson } from "../lib/response";
import { withErrors } from "../middleware/errors";
import { num, inRange } from "../lib/validate";
//import { requireUser } from "../middleware/auth";


export const binsRoutes = {
  // GET /api/bins/near?lon=9.19&lat=45.46&rad=1000
  "/api/bins/near": {
    GET: withErrors(async (req) => {
      const url = new URL(req.url);
      const lon = inRange(num(url.searchParams.get("lon"), "lon"), -180, 180, "lon");
      const lat = inRange(num(url.searchParams.get("lat"), "lat"), -90, 90, "lat");
      const rad = num(url.searchParams.get("rad") ?? "1000", "rad");

      const bins = await getNearBinsPosition(lon, lat, rad);
      return ok(bins ?? []); // null → [] at the HTTP boundary
    })
  },

  // GET /api/bins/search?lon=9.19&lat=45.46&rad=1000&types=Plastic,Glass
  "/api/bins/search": {
    GET: withErrors(async (req) => {
      const url = new URL(req.url);
      const lon = inRange(num(url.searchParams.get("lon"), "lon"), -180, 180, "lon");
      const lat = inRange(num(url.searchParams.get("lat"), "lat"), -90, 90, "lat");
      const rad = num(url.searchParams.get("rad") ?? "1000", "rad");

      const typesParam = url.searchParams.get("types");
      const types = typesParam ? typesParam.split(",").map(s => s.trim()).filter(Boolean) : [];
      if (types.length === 0) {
        return fail("types is required for /search, use /near for unfiltered", 400, "VALIDATION");
      }

      const bins = await searchBinsByType(lon, lat, rad, types);
      return ok(bins ?? []);
    })
  },

  // Using BunRequest cause type Request does not support parameters
  // GET /api/bins/:id/state
  "/api/bins/:id/state": {
    GET: withErrors(async (req: BunRequest<"/api/bins/:id/state">) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return fail("Invalid bin id", 400, "VALIDATION");

      const state = await getBinState(id);
      if (state === null) return fail("Bin not found or has no reviews", 404, "NOT_FOUND");
      return ok({ state });
    })
  },

  // POST /api/bins
  /*"/api/bins": {
    POST: withErrors(async (req) => {
      const user = requireUser(req); // throws 401 if unauthenticated
      const body = await parseJson<{
        lon: number; lat: number; state: string; type: string;
      }>(req);
      if (!body) return fail("Invalid JSON body", 400);

      const res = await reportNewBin(body.lon, body.lat, body.state, body.type, user.username);

      // Map the db-layer business string to HTTP status.
      if (res === "New trashbin added successfully!") return ok({ message: res }, 201);
      if (res === "No user found") return fail(res, 404);
      if (res.startsWith("You reached your daily limit")) return fail(res, 429);
      return fail(res, 400);
    }),
  },

  // POST /api/bins/:id/reviews
  "/api/bins/:id/reviews": {
    POST: withErrors(async (req) => {
      const user = requireUser(req);
      const body = await parseJson<{
        lon: number; lat: number; type: string; state: string;
      }>(req);
      if (!body) return fail("Invalid JSON body", 400);

      const res = await reviewBin(body.lon, body.lat, body.type, user.username, body.state);

      if (res === "Trashbin reviewed successfully!" || res === "Trashbin state confirmed") {
        return ok({ message: res }, 201);
      }
      if (res.startsWith("You reached your daily limit")) return fail(res, 429);
      if (res === "Cannot find bin") return fail(res, 404);
      return fail(res, 400);
    }),
  },*/
};
