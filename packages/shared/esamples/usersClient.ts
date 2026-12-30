// Reference client for the /api/users/* routes.
//
// Covers: public profile lookup, reviewing another user, changing your
// own timezone. Writes require a session cookie (see authClient.ts).

import { unwrap, ApiError } from "../src/api";

// ---------------------------------------------------------------------------
// Domain types
// ---------------------------------------------------------------------------

export interface UserPublicData {
  username: string;
  rank_name: string;
}

export interface UserReview {
  title: string;
  body: string;
  vote_percent: number;    // 0-100 — the raw `vote` column is 0-1 in the DB
  date_time: Date;
  reviewed_username: string;
  reviewing_username: string;
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

export const usersClient = {
  // ── GET /api/users/:username ─────────────────────────────────────────
  // Public profile: username + rank name. No email, no counters —
  // those are private to the user themselves (see /api/auth/me).
  //
  // 200:  { username, rank_name }
  // 404:  NOT_FOUND (no user with that username)
  //
  // The username is in the URL path, not the query string — `encodeURIComponent`
  // is applied by the fetch plumbing for path segments? No, by default fetch
  // does NOT encode the path. Wrap the param yourself if usernames can
  // contain special characters:
  //
  //   fetch(`/api/users/${encodeURIComponent(username)}`)
  //
  // Today usernames are `[a-zA-Z0-9_-]+` so this is safe either way, but
  // encode anyway — the cost is one function call and the class of bug
  // you avoid is subtle (a username with a `/` breaks the route).
  async getPublicProfile(username: string): Promise<UserPublicData> {
    const res = await fetch(`/api/users/${encodeURIComponent(username)}`);
    return unwrap<UserPublicData>(res);
  },

  // ── POST /api/users/:username/reviews ────────────────────────────────
  // Review another user. Requires a session cookie — the REVIEWER is
  // taken from the session, not from the body (you no longer send
  // `reviewing_user`).
  //
  // Body: { title, body, vote }  — `vote` is 0-100 (the server divides by 100
  //                                to store 0-1 in the DB's NUMERIC column)
  // 201:  { message: "User reviewed successfully!" }
  // 429:  RATE_LIMIT   (daily user-review counter is 0)
  // 400:  VALIDATION   (vote out of range, self-review, missing fields)
  // 404:  NOT_FOUND    (reviewed user doesn't exist)
  //
  // The 400 "self-review" case: the server rejects `reviewed_user === reviewing_user`.
  // The client should ALSO check client-side and hide the "Review" button on
  // your own profile — but never trust the client to be the only gate.
  async reviewUser(
    username: string,
    title: string,
    body: string,
    vote: number,   // 0-100
  ): Promise<string> {
    const res = await fetch(`/api/users/${encodeURIComponent(username)}/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, body, vote }),
    });
    const data = await unwrap<{ message: string }>(res);
    return data.message;
  },

  // ── PATCH /api/users/me/timezone ─────────────────────────────────────
  // Update YOUR OWN timezone. The user is "me" — no username in the URL.
  // Requires a session cookie.
  //
  // Body: { timezone }  — must be a valid IANA name ("Europe/Rome",
  //                       "America/New_York", …). Server validates against
  //                       `pg_timezone_names`.
  // 200:  { message: "Timezone updated" | "Timezone unchanged" }
  // 400:  VALIDATION   (invalid IANA name)
  //
  // This matters for the daily-counter reset: the user's counters reset
  // at THEIR local midnight, not UTC's. If the timezone is wrong, the
  // reset fires at the wrong time — a user in Rome sees their counters
  // reset at 11:00 instead of 00:00, etc.
  //
  // The auth flow (login/register) already sends the browser's detected
  // timezone in the body — this endpoint is for subsequent changes (the
  // user travels, or their device reports a different zone after an OS
  // update). Usually called once, after detecting a zone change.
  async updateMyTimezone(timezone: string): Promise<string> {
    const res = await fetch(`/api/users/me/timezone`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ timezone }),
    });
    const data = await unwrap<{ message: string }>(res);
    return data.message;
  },
};

// ---------------------------------------------------------------------------
// Example: getting a user's review history
// ---------------------------------------------------------------------------
//
// NOTE: /api/users/:username/reviews GET is NOT YET IMPLEMENTED.
// The route plan (when it lands) is:
//
//   GET /api/users/:username/reviews?limit=20&offset=0
//   → 200 { reviews: UserReview[], total: number }
//
// A possible client method (sketch):
//
//   async getUserReviews(username: string, limit = 20, offset = 0): Promise<{
//     reviews: UserReview[];
//     total: number;
//   }> {
//     const qs = new URLSearchParams({ limit: `${limit}`, offset: `${offset}` });
//     const res = await fetch(`/api/users/${encodeURIComponent(username)}/reviews?${qs}`);
//     const data = await unwrap<{
//       reviews: Array<UserReview & { date_time: string }>;  // ISO over JSON
//       total: number;
//     }>(res);
//     return {
//       total: data.total,
//       reviews: data.reviews.map(r => ({ ...r, date_time: new Date(r.date_time) })),
//     };
//   },
//
// The pagination params are placeholders — the exact shape (cursor vs
// offset, page size cap) will be decided when the route is implemented.
