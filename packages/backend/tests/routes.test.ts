import { test, expect, describe, afterAll } from "bun:test";
import { unwrap, ApiError } from "@unibin/shared";
import type { NearBin } from "@unibin/shared/bins";
import { serveConfig } from "../routes";
import {
  useCleanDb,
  createUser,
  createBin,
  createReview,
} from "./helpers";

useCleanDb();

// Port 0 → OS picks an ephemeral port.
// `server.port` reads it once bound.
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, ...serveConfig });
const BASE = `http://127.0.0.1:${server.port}`;

const DUOMO = { lng: 9.1919, lat: 45.4641 };
const ROME  = { lng: 12.4964, lat: 41.9028 };

afterAll(async () => {
  await server.stop(true);
  // NOTE: do NOT call connection.close() here — the pool is shared
  // with db.test.ts.
  // See the lifecycle note below.
});


// ---------------------------------------------------------------------------
// Loacal helpers
// ---------------------------------------------------------------------------

/**
 * Runs unwrap(res), asserts it threw an ApiError, and returns it typed.
 * The `instanceof` check is what narrows `unknown` → `ApiError` for
 * TypeScript; expect().toBeInstanceOf() doesn't narrow because it's just a
 * function call, not control flow.
 * It also gives a clearer failure message
 * than a bare `undefined` on `.status`.
 */
async function expectApiError(res: Response): Promise<ApiError> {
  const err = await unwrap(res).catch((e) => e);
  if (!(err instanceof ApiError)) {
    throw new Error(
      `expected ApiError, got ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`,
    );
  }
  return err;
}

// ---------------------------------------------------------------------------
// health and fallback
// ---------------------------------------------------------------------------
describe("GET /api/health", () => {
  test("returns ok with db connected", async () => {
    const res = await fetch(`${BASE}/api/health`);
    expect(res.status).toBe(200);

    const data = await unwrap<{ db: string }>(res);
    expect(data.db).toBe("connected");
  });
});

describe("404 fallback", () => {
  test("unknown path returns JSON 404, not HTML", async () => {
    const res = await fetch(`${BASE}/api/does/not/exist`);
    const err = await expectApiError(res);

    expect(err.status).toBe(404);
    expect(err.code).toBe("NOT_FOUND");
  });
});

// ---------------------------------------------------------------------------
// GET /api/bins/near
// ---------------------------------------------------------------------------
describe("GET /api/bins/near", () => {
  test("200 with an array of nearby bins in the wire shape", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createBin(u, ROME.lng, ROME.lat, "Glass");

    const res = await fetch(`${BASE}/api/bins/near?lon=9.1919&lat=45.4641&rad=2000`);
    expect(res.status).toBe(200);

    const data = await unwrap<NearBin[]>(res);
    expect(data.length).toBe(1);
    expect(data[0]!.type).toBe("Plastic");
    expect(data[0]!.longitude).toBeCloseTo(DUOMO.lng, 4);
    expect(data[0]!.latitude).toBeCloseTo(DUOMO.lat, 4);
    expect(typeof data[0]!.distance).toBe("number");
  });

  test("returns [] when nothing is inside the radius", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lon=0&lat=0&rad=1000`);
    expect(res.status).toBe(200);

    const data = await unwrap<NearBin[]>(res);
    expect(data).toEqual([]);
  });

  test("orders by distance (closest first)", async () => {
    const u = await createUser();
    await createBin(u, 9.195, 45.4641, "Plastic");
    await createBin(u, 9.193, 45.4641, "Glass");
    await createBin(u, 9.1919, 45.4641, "Paper");

    const res = await fetch(`${BASE}/api/bins/near?lon=9.1919&lat=45.4641&rad=1000`);
    const data = await unwrap<NearBin[]>(res);
    expect(data.length).toBe(3);
    expect(data[0]!.distance).toBeLessThanOrEqual(data[1]!.distance);
    expect(data[1]!.distance).toBeLessThanOrEqual(data[2]!.distance);
  });

  test("excludes Inactive bins", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");
    await createBin(u, 9.193, 45.4641, "Glass", "Inactive");

    const res = await fetch(`${BASE}/api/bins/near?lon=9.1919&lat=45.4641&rad=2000`);
    const data = await unwrap<NearBin[]>(res);
    expect(data.length).toBe(1);
    expect(data[0]!.type).toBe("Plastic");
  });

  test("400 when lon is missing", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lat=45&rad=1000`);
    const err = await expectApiError(res);

    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toMatch(/lon/i);
  });

  test("400 when lat is missing", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lon=9.19&rad=1000`);
    const err = await expectApiError(res);

    expect(err.status).toBe(400);
    expect(err.message).toMatch(/lat/i);
  });

  test("400 when lon is not a number", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lon=abc&lat=45&rad=1000`);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
  });

  test("400 when lon is out of range (>180)", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lon=200&lat=45&rad=1000`);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
  });

  test("400 when lat is out of range (>90) — the range fix", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lon=9.19&lat=120&rad=1000`);
    const err = await expectApiError(res);

    expect(err.status).toBe(400);
    expect(err.message).toMatch(/lat.*90|90.*lat/i);
  });

  test("400 when lat is out of range (<-90)", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lon=9.19&lat=-120&rad=1000`);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
  });

  test("defaults rad to 1000 when omitted", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");

    const res = await fetch(`${BASE}/api/bins/near?lon=9.1919&lat=45.4641`);
    const data = await unwrap<NearBin[]>(res);
    expect(data.length).toBe(1);
  });

  test("400 when rad is not a number", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lon=9.19&lat=45&rad=lots`);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
  });

  test("POST to /near is rejected (route is GET-only)", async () => {
    const res = await fetch(`${BASE}/api/bins/near?lon=9.19&lat=45&rad=1000`, {
      method: "POST",
    });
    const err = await expectApiError(res);

    expect(err.status).toBe(404);
    expect(err.code).toBe("NOT_FOUND");
  });
});

// ---------------------------------------------------------------------------
// GET /api/bins/search
// ---------------------------------------------------------------------------
describe("GET /api/bins/search", () => {
  test("200 with bins of every requested type (comma-separated)", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");
    await createBin(u, 9.193,  45.4641, "Glass");
    await createBin(u, 9.195,  45.4641, "Paper");

    const res = await fetch(
      `${BASE}/api/bins/search?lon=9.1919&lat=45.4641&rad=1000&types=Plastic,Glass`,
    );
    expect(res.status).toBe(200);

    const data = await unwrap<NearBin[]>(res);
    expect(data.map((b) => b.type).sort()).toEqual(["Glass", "Plastic"]);
  });

  test("single type in the list still works", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");
    await createBin(u, 9.193, 45.4641, "Glass");

    const res = await fetch(
      `${BASE}/api/bins/search?lon=9.1919&lat=45.4641&rad=1000&types=Plastic`,
    );
    const data = await unwrap<NearBin[]>(res);
    expect(data.length).toBe(1);
    expect(data[0]!.type).toBe("Plastic");
  });

  test("trims whitespace around comma-separated types", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");
    await createBin(u, 9.193, 45.4641, "Glass");

    const res = await fetch(
      `${BASE}/api/bins/search?lon=9.1919&lat=45.4641&rad=1000&types=Plastic%2C%20Glass`,
    );
    const data = await unwrap<NearBin[]>(res);
    expect(data.length).toBe(2);
  });

  test("unknown types in the list are ignored", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");

    const res = await fetch(
      `${BASE}/api/bins/search?lon=9.1919&lat=45.4641&rad=1000&types=Plastic,DoesNotExist`,
    );
    const data = await unwrap<NearBin[]>(res);
    expect(data.length).toBe(1);
    expect(data[0]!.type).toBe("Plastic");
  });

  test("400 when types is missing — use /near for unfiltered", async () => {
    const res = await fetch(`${BASE}/api/bins/search?lon=9.19&lat=45&rad=1000`);
    const err = await expectApiError(res);

    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toMatch(/types/i);
  });

  test("400 when types is empty string", async () => {
    const res = await fetch(`${BASE}/api/bins/search?lon=9.19&lat=45&rad=1000&types=`);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
  });

  test("400 when types is only whitespace / commas", async () => {
    const res = await fetch(
      `${BASE}/api/bins/search?lon=9.19&lat=45&rad=1000&types=${encodeURIComponent(" , , ")}`,
    );
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
  });

  test("400 when lon/lat missing or out of range", async () => {
    for (const qs of [
      "lat=45&rad=1000&types=Plastic",
      "lon=9.19&rad=1000&types=Plastic",
      "lon=200&lat=45&rad=1000&types=Plastic",
      "lon=9.19&lat=120&rad=1000&types=Plastic",
      "lon=abc&lat=45&rad=1000&types=Plastic",
    ]) {
      const res = await fetch(`${BASE}/api/bins/search?${qs}`);
      const err = await expectApiError(res);
      expect(err.status).toBe(400);
    }
  });

  test("returns [] when matching types have no bins in radius", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Paper");

    const res = await fetch(
      `${BASE}/api/bins/search?lon=9.1919&lat=45.4641&rad=1000&types=Plastic,Glass`,
    );
    const data = await unwrap<NearBin[]>(res);
    expect(data).toEqual([]);
  });

  test("duplicate types in the list do not duplicate rows", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");

    const res = await fetch(
      `${BASE}/api/bins/search?lon=9.1919&lat=45.4641&rad=1000&types=Plastic,Plastic`,
    );
    const data = await unwrap<NearBin[]>(res);
    expect(data.length).toBe(1);
  });

  test("POST to /search is rejected (route is GET-only)", async () => {
    const res = await fetch(`${BASE}/api/bins/search?lon=9.19&lat=45&rad=1000&types=Plastic`, {
      method: "POST",
    });
    const err = await expectApiError(res);
    expect(err.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// GET /api/bins/:id/state
// ---------------------------------------------------------------------------
describe("GET /api/bins/:id/state", () => {
  test("200 with the latest state for a bin that has reviews", async () => {
    const alice = await createUser("alice");
    const bin = await createBin(alice, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, alice, "Full");

    const res = await fetch(`${BASE}/api/bins/${bin}/state`);
    expect(res.status).toBe(200);

    const data = await unwrap<{ state: string }>(res);
    expect(data.state).toBe("Full");
  });

  test("picks the most recent review's state, not the first", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full",   10);
    await createReview(bin, u, "Broken",  1);

    const res = await fetch(`${BASE}/api/bins/${bin}/state`);
    const data = await unwrap<{ state: string }>(res);
    expect(data.state).toBe("Broken");
  });

  test("uses reviewed_at, not insertion order", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Broken",  1);
    await createReview(bin, u, "Full",   10);

    const res = await fetch(`${BASE}/api/bins/${bin}/state`);
    const data = await unwrap<{ state: string }>(res);
    expect(data.state).toBe("Broken");
  });

  test("404 when the bin does not exist", async () => {
    const res = await fetch(`${BASE}/api/bins/9999/state`);
    const err = await expectApiError(res);

    expect(err.status).toBe(404);
    expect(err.code).toBe("NOT_FOUND");
  });

  test("404 when the bin has no reviews (invariant violation, test-only)", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    const res = await fetch(`${BASE}/api/bins/${bin}/state`);
    const err = await expectApiError(res);
    expect(err.status).toBe(404);
    expect(err.code).toBe("NOT_FOUND");
  });

  test("400 when id is not a number", async () => {
    const res = await fetch(`${BASE}/api/bins/abc/state`);
    const err = await expectApiError(res);

    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION");
  });

  test("400 when id is not an integer", async () => {
    const res = await fetch(`${BASE}/api/bins/1.5/state`);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION");
  });

  test("route precedence: /near is not captured by :id", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");

    const res = await fetch(`${BASE}/api/bins/near?lon=9.1919&lat=45.4641&rad=2000`);
    const data = await unwrap<NearBin[]>(res);
    expect(Array.isArray(data)).toBe(true);
  });

  test("route precedence: /search is not captured by :id", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");

    const res = await fetch(
      `${BASE}/api/bins/search?lon=9.1919&lat=45.4641&rad=1000&types=Plastic`,
    );
    const data = await unwrap<NearBin[]>(res);
    expect(Array.isArray(data)).toBe(true);
  });

  test("POST to /:id/state is rejected (route is GET-only)", async () => {
    const res = await fetch(`${BASE}/api/bins/1/state`, { method: "POST" });
    const err = await expectApiError(res);
    expect(err.status).toBe(404);
  });
});
