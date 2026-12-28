import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { useCleanDb, createUser, createBin, createReview, counters } from "./helpers";
import { serveConfig } from "../routes";

useCleanDb();

// Port 0 → OS picks an ephemeral port.
// `server.port` reads it once bound.
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, ...serveConfig });
const BASE = `http://127.0.0.1:${server.port}`;

afterAll(async () => {
  await server.stop(true);
  // NOTE: do NOT call connection.close() here — the pool is shared
  // with db.test.ts.
  // See the lifecycle note below.
});

// ---------------------------------------------------------------------------
// Local helpers
// ---------------------------------------------------------------------------

async function get(path: string, token?: string) {
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
  const res = await fetch(`${BASE}${path}`, { headers });
  return { res, body: await res.json() as any };
}

async function post(path: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  return { res, body: await res.json() as any };
}

// ... api()/get()/post()/del() helpers and test suites

describe("GET /api/health", () => {
  test("returns ok with db connected", async () => {
    const { res, body } = await get("/api/health");
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
  });
});

describe("GET /api/bins", () => {
  test("lists nearby bins", async () => {
    const u = await createUser();
    await createBin(u, 9.1919, 45.4641, "Plastic");

    const res = await fetch(`${BASE}/api/bins?lon=9.1919&lat=45.4641&rad=2000`);
    expect(res.status).toBe(200);
    const bins = await res.json() as any[];
    expect(bins.length).toBe(1);
  });
});

describe("404 fallback", () => {
  test("unknown path returns JSON 404, not HTML", async () => {
    const { res, body } = await get("/api/does/not/exist");
    expect(res.status).toBe(404);
    expect(body.ok).toBe(false);
    expect(body.code).toBe("NOT_FOUND");
  });
});
