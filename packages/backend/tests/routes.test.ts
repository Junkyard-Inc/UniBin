import { test, expect, describe, afterAll } from "bun:test";
import { unwrap, ApiError } from "@unibin/shared";
import type { NearBin } from "@unibin/shared/bins";
import { serveConfig } from "../routes";
import {
  useCleanDb,
  createUser,
  createBin,
  createReview,
  binCount,
  reviewCount,
  counters,
} from "./helpers";
import { connection, createSession } from "../db";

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

function cookieFrom(res: Response): string {
  const set = res.headers.get("set-cookie");
  if (!set) throw new Error("expected a Set-Cookie header");
  return set.split(";")[0]!;   // "unibin_session=..."
}

function authHeaders(cookie: string): Record<string, string> {
  return { Cookie: cookie, "Content-Type": "application/json" };
}

// A session cookie without going through /api/auth/register
// (faster; the auth routes have their own tests).
async function sessionFor(username: string): Promise<{ cookie: string; userId: number }> {
  const userId = await createUser(username);
  const { token } = await createSession(userId);
  return { cookie: `unibin_session=${token}`, userId };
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


// ---------------------------------------------------------------------------
// auth and users routes
// ---------------------------------------------------------------------------

describe("POST /api/auth/register", () => {
  test("201 + sets an HttpOnly session cookie", async () => {
    const res = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "alice@test.com", username: "alice", password: "Passw0rd!",
      }),
    });
    expect(res.status).toBe(201);

    const cookie = cookieFrom(res);
    expect(cookie.startsWith("unibin_session=")).toBe(true);

    const set = res.headers.get("set-cookie")!;
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);

    const body = await res.json() as any;
    expect(body.ok).toBe(true);
    expect(body.data.user.username).toBe("alice");
  });

  test("409 when the email is already taken", async () => {
    await createUser("alice");   // alice@test.com
    const res = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "alice@test.com", username: "other", password: "Passw0rd!",
      }),
    });
    expect(res.status).toBe(409);
    const body = await res.json() as any;
    expect(body.code).toBe("EMAIL_TAKEN");
  });

  test("400 on a weak password", async () => {
    const res = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "new@test.com", username: "bob", password: "abc",
      }),
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/auth/login", () => {
  test("200 + cookie on correct credentials", async () => {
    await createUser("alice", { password: "Passw0rd!" });

    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "Passw0rd!" }),
    });
    expect(res.status).toBe(200);
    expect(cookieFrom(res).startsWith("unibin_session=")).toBe(true);
  });

  test("401 on wrong password", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "wrong" }),
    });
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.code).toBe("INVALID_CREDENTIALS");
  });

  test("401 on unknown username (same message, no enumeration)", async () => {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "ghost", password: "whatever" }),
    });
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.error).toBe("Invalid credentials");
  });
});

describe("GET /api/auth/me", () => {
  test("200 with a valid session cookie", async () => {
    const reg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "alice@test.com", username: "alice", password: "Passw0rd!",
      }),
    });
    const cookie = cookieFrom(reg);

    const res = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.username).toBe("alice");
    expect(body.data.role).toBe("Registered User");
  });

  test("401 without a cookie", async () => {
    const res = await fetch(`${BASE}/api/auth/me`);
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.code).toBe("UNAUTHENTICATED");
  });
});

describe("POST /api/auth/logout", () => {
  test("clears the cookie and invalidates the session server-side", async () => {
    const reg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "alice@test.com", username: "alice", password: "Passw0rd!",
      }),
    });
    const cookie = cookieFrom(reg);

    const out = await fetch(`${BASE}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/i);

    // The old cookie no longer works — the server-side row was deleted.
    const me = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookie } });
    expect(me.status).toBe(401);
  });
});

describe("POST /api/users/:username/reviews", () => {
  test("201 when authenticated", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    await createUser("bob");

    const login = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "Passw0rd!" }),
    });
    const cookie = cookieFrom(login);

    const res = await fetch(`${BASE}/api/users/bob/reviews`, {
      method: "POST",
      headers: authHeaders(cookie),
      body: JSON.stringify({ title: "Great", body: "Helpful", vote: 80 }),
    });
    expect(res.status).toBe(201);
  });

  test("401 without a cookie", async () => {
    const res = await fetch(`${BASE}/api/users/bob/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "x", body: "y", vote: 50 }),
    });
    expect(res.status).toBe(401);
  });

  test("400 when reviewing yourself", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    const login = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "Passw0rd!" }),
    });
    const cookie = cookieFrom(login);

    const res = await fetch(`${BASE}/api/users/alice/reviews`, {
      method: "POST",
      headers: authHeaders(cookie),
      body: JSON.stringify({ title: "x", body: "y", vote: 50 }),
    });
    expect(res.status).toBe(400);
  });
});

describe("PATCH /api/users/me/timezone", () => {
  test("200 with a valid timezone", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    const login = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "Passw0rd!" }),
    });
    const cookie = cookieFrom(login);

    const res = await fetch(`${BASE}/api/users/me/timezone`, {
      method: "PATCH",
      headers: authHeaders(cookie),
      body: JSON.stringify({ timezone: "Asia/Tokyo" }),
    });
    expect(res.status).toBe(200);
  });

  test("400 with an invalid timezone", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    const login = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "Passw0rd!" }),
    });
    const cookie = cookieFrom(login);

    const res = await fetch(`${BASE}/api/users/me/timezone`, {
      method: "PATCH",
      headers: authHeaders(cookie),
      body: JSON.stringify({ timezone: "Not/AZone" }),
    });
    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// POST /api/bins
// ---------------------------------------------------------------------------
describe("POST /api/bins", () => {
  async function postBin(body: unknown, cookie: string) {
    return fetch(`${BASE}/api/bins`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  // ---- auth -------------------------------------------------------------

  test("401 when unauthenticated (no cookie)", async () => {
    const res = await fetch(`${BASE}/api/bins`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lon: 9.19, lat: 45.46, state: "Full", type: "Plastic" }),
    });
    const err = await expectApiError(res);
    expect(err.status).toBe(401);
    expect(err.code).toBe("UNAUTHENTICATED");
  });

  // ---- happy path -------------------------------------------------------

  test("201 creates a bin and its first review, spending the new_bins counter", async () => {
    const { cookie } = await sessionFor("alice");

    const res = await postBin(
      { lon: 9.1919, lat: 45.4641, state: "Full", type: "Plastic" },
      cookie,
    );
    expect(res.status).toBe(201);

    const data = await unwrap<{ message: string }>(res);
    expect(data.message).toBe("New trashbin added successfully!");

    expect(await binCount()).toBe(1);
    expect(await reviewCount()).toBe(1);

    const c = await counters("alice");
    expect(c.new_bins).toBe(4);   // 5 → 4
  });

  test("the created review carries the reported state", async () => {
    const { cookie } = await sessionFor("alice");

    const res = await postBin(
      { lon: 9.1919, lat: 45.4641, state: "Broken", type: "Plastic" },
      cookie,
    );
    expect(res.status).toBe(201);

    const [rev] = await connection`
      SELECT s.state FROM bin_review br
      JOIN bin_state s ON s.state_id = br.reported_state
      LIMIT 1
    `;
    expect(rev!.state).toBe("Broken");
  });

  // ---- body validation --------------------------------------------------

  test("400 on malformed JSON body", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin("{not json", cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    // TODO: the route currently uses fail("Invalid JSON body", 400) — no
    // code. Once that gains "INVALID_JSON", add:
    //   expect(err.code).toBe("INVALID_JSON");
  });

  test("400 on missing lon", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin({ lat: 45, state: "Full", type: "Plastic" }, cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/lon/i);
  });

  test("400 on non-numeric lon", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin({ lon: "abc", lat: 45, state: "Full", type: "Plastic" }, cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/lon/i);
  });

  test("400 on null lon (JSON has no NaN/Infinity, so null is the non-number case)", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin({ lon: null, lat: 45, state: "Full", type: "Plastic" }, cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
  });

  test("400 on missing lat", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin({ lon: 9.19, state: "Full", type: "Plastic" }, cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/lat/i);
  });

  test("400 on empty state", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin({ lon: 9.19, lat: 45, state: "", type: "Plastic" }, cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/state/i);
  });

  test("400 on whitespace-only state", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin({ lon: 9.19, lat: 45, state: "   ", type: "Plastic" }, cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
  });

  test("400 on missing type", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin({ lon: 9.19, lat: 45, state: "Full" }, cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/type/i);
  });

  test("400 on empty type", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin({ lon: 9.19, lat: 45, state: "Full", type: " " }, cookie);
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/type/i);
  });

  // ---- FK failures roll back the transaction ----------------------------

  test("400 on unknown bin type (transaction rolls back, counter not spent)", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin(
      { lon: 9.19, lat: 45, state: "Full", type: "DoesNotExist" },
      cookie,
    );
    const err = await expectApiError(res);
    expect(err.status).toBe(400);

    // Whole transaction rolled back — no bin, no review, no counter spent
    expect(await binCount()).toBe(0);
    expect(await reviewCount()).toBe(0);
    expect((await counters("alice")).new_bins).toBe(5);
  });

  test("400 on unknown state (transaction rolls back, counter not spent)", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin(
      { lon: 9.19, lat: 45, state: "NotAState", type: "Plastic" },
      cookie,
    );
    const err = await expectApiError(res);
    expect(err.status).toBe(400);

    expect(await binCount()).toBe(0);
    expect(await reviewCount()).toBe(0);
    expect((await counters("alice")).new_bins).toBe(5);
  });

  // ---- daily limit ------------------------------------------------------

  test("429 when the daily new-bins counter is 0", async () => {
    const userId = await createUser("alice", { newBins: 0 });
    const { token } = await createSession(userId);
    const cookie = `unibin_session=${token}`;

    const res = await postBin(
      { lon: 9.19, lat: 45, state: "Full", type: "Plastic" },
      cookie,
    );
    const err = await expectApiError(res);
    expect(err.status).toBe(429);
    expect(err.message).toMatch(/limit/i);
  });

  // ---- startUserRequest: reset before spend -----------------------------

  test("startUserRequest resets a stale counter before reportNewBin spends it", async () => {
    // Counter is 0 from "yesterday" — startUserRequest fires the daily
    // reset (0 → 5), then reportNewBin spends one (5 → 4).
    const userId = await createUser("alice", { newBins: 0 });
    await connection`
      UPDATE trash_user
      SET last_data_usage_reset = now() - INTERVAL '1 day'
      WHERE user_id = ${userId}
    `;
    const { token } = await createSession(userId);
    const cookie = `unibin_session=${token}`;

    const res = await postBin(
      { lon: 9.19, lat: 45, state: "Full", type: "Plastic" },
      cookie,
    );
    expect(res.status).toBe(201);

    const c = await counters("alice");
    expect(c.new_bins).toBe(4);   // reset → 5, spend → 4
  });

  test("a failed validation does not spend the counter", async () => {
    const { cookie } = await sessionFor("alice");
    const res = await postBin(
      { lon: "not-a-number", lat: 45, state: "Full", type: "Plastic" },
      cookie,
    );
    const err = await expectApiError(res);
    expect(err.status).toBe(400);
    expect((await counters("alice")).new_bins).toBe(5);
  });

  // ---- duplicate bin at the same position -------------------------------

  test("400 when an Active bin already exists at that position (no counter spent)", async () => {
    const userId = await createUser("alice");
    await createBin(userId, 9.19, 45, "Plastic", "Active");
    const { token } = await createSession(userId);
    const cookie = `unibin_session=${token}`;

    const res = await postBin(
      { lon: 9.19, lat: 45, state: "Full", type: "Plastic" },
      cookie,
    );
    const err = await expectApiError(res);
    expect(err.status).toBe(400);   // currently 400 — see note in the answer

    // The existing bin stays, no counter spent
    expect(await binCount()).toBe(1);
    expect((await counters("alice")).new_bins).toBe(5);
  });

  // TODO: The route currently treats "Trashbin reactivated" as 400 (falls
  // through to `fail(res, 400)`). Semantically it should be 200 — a
  // reactivated bin IS a success. Add a test when the mapping is fixed:
  //
  // test("200 when an Inactive bin is reactivated", async () => {
  //   const userId = await createUser("alice");
  //   await createBin(userId, 9.19, 45, "Plastic", "Inactive");
  //   const { token } = await createSession(userId);
  //   const cookie = `unibin_session=${token}`;
  //
  //   const res = await postBin(
  //     { lon: 9.19, lat: 45, state: "Full", type: "Plastic" },
  //     cookie,
  //   );
  //   expect(res.status).toBe(200);
  //   const data = await unwrap<{ message: string }>(res);
  //   expect(data.message).toBe("Trashbin reactivated");
  // });
});
