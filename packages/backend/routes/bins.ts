import type { BunRequest } from "bun";
import {
  getNearBinsPosition,
  searchBinsByType,
  getBinState,
  reportNewBin,
  reviewBin,
  startUserRequest
} from "../db";
import { ok, fail, parseJson } from "../lib/response";
import { withErrors } from "../middleware/errors";
import { num, inRange } from "../lib/validate";
import { requireUser } from "../middleware/auth";
import { ErrorCodes } from "@unibin/shared";

const validTypes = ["General Waste", "Food Waste", "Plastic", "Paper", "Glass", "Clothing", "Green Waste", "Stale Oil", "Batteries", "Cigarette Butts"];

export const binsRoutes = {
  // ── Static paths first ─────────────────────────────────────────────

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
        return fail("types is required for /search, use /near for unfiltered", 400, ErrorCodes.VALIDATION);
      }

      const bins = await searchBinsByType(lon, lat, rad, types);
      return ok(bins ?? []);
    })
  },

  // ── Root ──────────────────────────────────────────────────────────

  // POST /api/bins
  "/api/bins": {
    POST: withErrors(async (req) => {
      const user = await requireUser(req); // throws 401 if unauthenticated
      const body = await parseJson<{
        lon: number; lat: number; state: string; type: string;
      }>(req);
      if (!body) return fail("Invalid JSON body", 400, ErrorCodes.INVALID_JSON);

      // Refresh the daily counters if the user has crossed their local
      // midnight since the last request. Otherwise a stale counter (possibly
      // 0) from yesterday would make reportNewBin refuse the report, even
      // though the reset is due.
      await startUserRequest(user.username);

      // parseJson doe not guarantee that the "parameters" are of the right type
      if (typeof body.lon !== "number" || !Number.isFinite(body.lon)) {
        return fail("lon must be a number", 400, ErrorCodes.VALIDATION);
      }
      if (typeof body.lat !== "number" || !Number.isFinite(body.lat)) {
        return fail("lat must be a number", 400, ErrorCodes.VALIDATION);
      }
      if (typeof body.state !== "string" || body.state.trim() === "") {
        return fail("state is required", 400, ErrorCodes.VALIDATION);
      }
      if (typeof body.type !== "string" || body.type.trim() === "") {
        return fail("type is required", 400, ErrorCodes.VALIDATION);
      }

      // Validate against the lookup tables before calling reportNewBin
      if (!validTypes.includes(body.type)) {
        return fail("Unknown bin type", 400, ErrorCodes.VALIDATION);
      }

      const res = await reportNewBin(body.lon, body.lat, body.state, body.type, user.username);

      // Map the db-layer business string to HTTP status.
      if (res === "New trashbin added successfully!") return ok({ message: res }, 201);
      if (res === "Trashbin reactivated") return ok({ message: res }, 200);
      if (res === "Trashbin already exists") return fail(res, 409, ErrorCodes.ALREADY_EXISTS);
      if (res === "No user found") return fail(res, 404, ErrorCodes.NOT_FOUND);
      if (res.startsWith("You reached your daily limit")) return fail(res, 429, ErrorCodes.RATE_LIMIT);
      if (res === "Something went wrong") return fail(res, 500, ErrorCodes.INTERNAL);
      return fail(res, 400, ErrorCodes.VALIDATION);
    }),
  },

  // ── Parameterized paths last ──────────────────────────────────────

  // Using BunRequest cause type Request does not support parameters
  // GET /api/bins/:id/state
  "/api/bins/:id/state": {
    GET: withErrors(async (req: BunRequest<"/api/bins/:id/state">) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return fail("Invalid bin id", 400, ErrorCodes.VALIDATION);

      const state = await getBinState(id);
      if (state === null) return fail("Bin not found or has no reviews", 404, ErrorCodes.NOT_FOUND);
      return ok({ state });
    })
  },

  // POST /api/bins/:id/reviews
  /*"/api/bins/:id/reviews": {
    POST: withErrors(async (req) => {
      const user = requireUser(req);
      const body = await parseJson<{
        lon: number; lat: number; type: string; state: string;
      }>(req);
      if (!body) return fail("Invalid JSON body", 400, ErrorCodes.VALIDATION);

      const res = await reviewBin(body.lon, body.lat, body.type, user.username, body.state);

      if (res === "Trashbin reviewed successfully!" || res === "Trashbin state confirmed") {
        return ok({ message: res }, 201);
      }
      if (res.startsWith("You reached your daily limit")) return fail(res, 429, ErrorCodes.RATE_LIMIT);
      if (res === "Cannot find bin") return fail(res, 404, ErrorCodes.NOT_FOUND);
      return fail(res, 400, ErrorCodes.VALIDATION);
    }),
  },*/
};
