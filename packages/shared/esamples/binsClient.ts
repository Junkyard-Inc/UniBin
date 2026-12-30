// Reference client for the /api/bins/* routes.
//
// This file is intentionally verbose. It documents the full contract
// between frontend and backend so a future contributor can see, in one
// place, what each call looks like on the wire.
//
// It is NOT imported anywhere — it's a reference document.

import { unwrap, ApiError } from "../src/api";
import type { NearBin } from "../src/bins";

// ---------------------------------------------------------------------------
// Domain type (mirrors what a real frontend would have in binContracts.ts)
// ---------------------------------------------------------------------------

export interface BinInterface {
  type: string;
  lat: number;
  lng: number;
  searchDistance: number;
}

// `NearBin` (imported from shared/bins) is the WIRE shape. `BinInterface` is
// the DOMAIN shape. A mapper bridges them — see `toBin` below. Keeping the
// two separate means the UI never has to care about `longitude` vs `lng`.

const toBin = (d: NearBin): BinInterface => ({
  type: d.type,
  lat: d.latitude,
  lng: d.longitude,
  searchDistance: d.distance,     // wire `distance` → domain `searchDistance`
});

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

/**
 * Every method follows the same four steps:
 *   1. build the URL (URLSearchParams so special chars are encoded safely)
 *   2. fetch() — no Authorization header; the session cookie rides along
 *      automatically for same-origin requests
 *   3. unwrap(res) — throws ApiError on non-2xx or malformed body,
 *      returns the typed payload on 2xx
 *   4. map wire DTO → domain type (so callers see what the UI wants)
 *
 * On error, unwrap throws ApiError with `.status`, `.code`, `.message`.
 * The caller (component or hook) catches and decides what to show:
 *   - UNAUTHENTICATED → prompt login
 *   - RATE_LIMIT      → "You've used today's quota"
 *   - VALIDATION      → show the field-level message
 *   - NOT_FOUND       → treat as "empty" in list contexts
 *   - other           → generic "Something went wrong"
 */
export const binsClient = {
  // ── GET /api/bins/near ───────────────────────────────────────────────
  // All active bins within `radius` metres of (lon, lat), nearest first.
  //
  // Query: lon, lat, rad (rad defaults to 1000 on the server if omitted).
  // 200:   NearBin[] — may be []
  // 400:   VALIDATION (missing / non-numeric / out-of-range lon or lat)
  async getBins(longitude: number, latitude: number, radius: number): Promise<BinInterface[]> {
    const qs = new URLSearchParams({
      lon: `${longitude}`,
      lat: `${latitude}`,
      rad: `${radius}`,
    });
    const res = await fetch(`/api/bins/near?${qs}`);
    const data = await unwrap<NearBin[]>(res);
    return data.map(toBin);
  },

  // ── GET /api/bins/search ─────────────────────────────────────────────
  // Same as /near but filtered to specific bin types.
  //
  // Query: lon, lat, rad, types = comma-separated list (e.g. "Plastic,Glass").
  // 200:   NearBin[] — may be []
  // 400:   VALIDATION (empty `types`, or bad lon/lat)
  //
  // Note: `types` is a single query param with comma-joined values, NOT
  // repeated `type=` params. The URLSearchParams API handles the encoding.
  async getBinsByType(
    longitude: number, latitude: number, radius: number, types: string[],
  ): Promise<BinInterface[]> {
    const qs = new URLSearchParams({
      lon: `${longitude}`,
      lat: `${latitude}`,
      rad: `${radius}`,
      types: types.join(","),       // ← comma-separated, not repeated
    });
    const res = await fetch(`/api/bins/search?${qs}`);
    const data = await unwrap<NearBin[]>(res);
    return data.map(toBin);
  },

  // ── GET /api/bins/details ────────────────────────────────────────────
  // Public details of ONE bin at (lon, lat) of the given type.
  //
  // Query: lon, lat, type
  // 200:   BinDetailsDto — see BinDetailsDto in binContracts.ts
  // 404:   NOT_FOUND (no bin at that position with that type)
  // 400:   VALIDATION
  //
  // The endpoint adds `position` (from the query params) to the response
  // so the caller gets a complete BinDetails without a second lookup.
  async getBinDetails(longitude: number, latitude: number, type: string) {
    const qs = new URLSearchParams({
      lon: `${longitude}`,
      lat: `${latitude}`,
      type,
    });
    const res = await fetch(`/api/bins/details?${qs}`);
    // BinDetailsDto — the wire shape (snake_case fields)
    const data = await unwrap<{
      reporting_user: string;
      reviewing_user: string;
      state: string;
      last_reviewed_at: string;   // ISO string over JSON → Date in the mapper
      reliable: boolean;
      type: string;
      position: { latitude: number; longitude: number };
    }>(res);
    return {
      reportingUser: data.reporting_user,
      reviewingUser: data.reviewing_user,
      state: data.state,
      lastReviewedAt: new Date(data.last_reviewed_at),
      reliable: data.reliable,
      type: data.type,
      position: data.position,
    };
  },

  // ── GET /api/bins/:id/state ──────────────────────────────────────────
  // The latest reported state of a bin, by its numeric bin_id.
  //
  // Note the ID is a NUMBER (from `bin_id`), not the composite string
  // `getBinId()` builds. If your code only has (lon, lat, type), call
  // /details and read `state` from that — or first expose `bin_id` in
  // the NearBin / BinDetailsDto so you can call this directly.
  async getBinState(binId: number): Promise<string> {
    const res = await fetch(`/api/bins/${binId}/state`);
    const data = await unwrap<{ state: string }>(res);
    return data.state;
  },

  // ── POST /api/bins ───────────────────────────────────────────────────
  // Report one or more new bins at a position. Requires a session cookie.
  //
  // The server reads the reporting user from the session, NOT from the
  // request body — you no longer send `reporting_user`.
  //
  // Body: { longitude, latitude, states[], types[] } — parallel arrays,
  //       same length. Each (state, type) pair is one reported bin.
  // 201:  { message }  e.g. "Group reported: 2 added, 0 reactivated, 0 already existed"
  // 404:  NOT_FOUND    (no user tied to the session)
  // 429:  RATE_LIMIT   (daily new-bins or review counter is 0)
  // 400:  VALIDATION   (arrays mismatch, duplicate type, unknown state/type)
  //
  // NOTE: NOT YET IMPLEMENTED in this project — route plan below.
  async createBins(
    longitude: number, latitude: number, states: string[], types: string[],
  ): Promise<string> {
    const res = await fetch(`/api/bins`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ longitude, latitude, states, types }),
    });
    const data = await unwrap<{ message: string }>(res);
    return data.message;
  },

  // ── POST /api/bins/:id/reviews ───────────────────────────────────────
  // Review an existing bin with a new state. Requires a session cookie.
  //
  // Body: { state } — the new reported state ("Full" | "Empty" | "Broken" | …)
  // 201:  { message }  one of:
  //         "Trashbin reviewed successfully!"  — new review inserted
  //         "Trashbin state confirmed"         — upvoted the latest review
  // 404:  NOT_FOUND    (no bin with that id)
  // 429:  RATE_LIMIT   (daily review counter is 0, or 1-minute rate limit)
  // 400:  VALIDATION
  //
  // NOTE: NOT YET IMPLEMENTED — route plan below.
  async reviewBin(binId: number, state: string): Promise<string> {
    const res = await fetch(`/api/bins/${binId}/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state }),
    });
    const data = await unwrap<{ message: string }>(res);
    return data.message;
  },

  // ── DELETE /api/bins/:id ─────────────────────────────────────────────
  // Trigger the removal workflow for a bin. Requires a session cookie.
  //
  // The server checks that the bin's latest review is "Removed", older
  // than the staleness window, and reliable. If not, returns 400 with
  // the reason. Admin / trusted workflow; not for regular users.
  //
  // NOTE: NOT YET IMPLEMENTED — route plan below.
  async removeBin(binId: number): Promise<string> {
    const res = await fetch(`/api/bins/${binId}`, { method: "DELETE" });
    const data = await unwrap<{ message: string }>(res);
    return data.message;
  },
};

// ---------------------------------------------------------------------------
// Example: using it from a React hook
// ---------------------------------------------------------------------------
//
//   function useBins(lng: number, lat: number, radius: number) {
//     const [state, setState] = useState<{
//       status: "idle" | "loading" | "ok" | "error";
//       data: BinInterface[];
//       error: string | null;
//     }>({ status: "idle", data: [], error: null });
//
//     useEffect(() => {
//       let cancelled = false;
//       setState(s => ({ ...s, status: "loading" }));
//
//       binsClient.getBins(lng, lat, radius)
//         .then(data => {
//           if (!cancelled) setState({ status: "ok", data, error: null });
//         })
//         .catch(e => {
//           if (cancelled) return;
//           const msg = e instanceof ApiError ? e.message : "Network error";
//           setState({ status: "error", data: [], error: msg });
//         });
//
//       return () => { cancelled = true; };
//     }, [lng, lat, radius]);
//
//     return state;
//   }
//
// The component then just renders `state.data` and shows `state.error`
// when `status === "error"`. No fetch, no unwrap, no DTO in the component.
