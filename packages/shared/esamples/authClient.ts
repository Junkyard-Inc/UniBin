// Reference client for the /api/auth/* flow.
//
// Auth is COOKIE-BASED, not token-based. There is nothing to store in
// localStorage or a React context beyond the user object — the browser
// holds the session cookie and sends it automatically.
//
// The full lifecycle:
//
//   1. User submits register or login form
//   2. Client POSTs to /api/auth/register or /api/auth/login
//   3. Backend creates a session row and sets a Set-Cookie header
//   4. Browser stores the HttpOnly cookie
//   5. Every subsequent fetch to the same origin includes the cookie
//   6. Backend reads the cookie → looks up session → attaches user
//   7. On logout, backend deletes the session row and clears the cookie
//
// This file shows the client side of every step.

import { unwrap, ApiError } from "../src/api";

// ---------------------------------------------------------------------------
// Domain type
// ---------------------------------------------------------------------------

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  role: string;          // "Admin" | "Registered User"
  rank_name: string;
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

export const authClient = {
  // ── POST /api/auth/register ──────────────────────────────────────────
  // Create a new user account AND auto-log in (the server sets a session
  // cookie on the response). No separate login call needed.
  //
  // Body: { email, username, password, timezone? }
  //       timezone is optional — defaults to "Europe/Rome" if omitted.
  //       Pass `Intl.DateTimeFormat().resolvedOptions().timeZone` to use
  //       the user's actual zone for the daily-counter midnight rollover.
  //
  // 201: { user: AuthUser }      + Set-Cookie: unibin_session=<uuid>; HttpOnly; SameSite=Lax
  // 409: EMAIL_TAKEN | USERNAME_TAKEN
  // 400: VALIDATION (password < 8 chars, missing number, missing symbol)
  //
  // After this resolves, the user is authenticated. The browser has the
  // cookie; the next call to /api/auth/me will succeed.
  async register(email: string, username: string, password: string): Promise<AuthUser> {
    const res = await fetch(`/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        username,
        password,
        // Best-effort — falls back to the server default if undetected
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    });
    const data = await unwrap<{ user: AuthUser }>(res);
    return data.user;
  },

  // ── POST /api/auth/login ─────────────────────────────────────────────
  // Authenticate with existing credentials. Sets a fresh session cookie.
  //
  // Body: { username, password, timezone? }
  //
  // timezone is OPTIONAL but should be sent — this is how the backend
  // learns about timezone changes since the last login (user traveled,
  // device TZ changed, OS update). The server calls
  // startUserRequest(username, timezone) → updateUserTimezone(), which:
  //   - validates the zone (invalid → silently ignored, login still succeeds)
  //   - settles any pending daily-counter reset under the OLD zone first
  //   - stores the new zone, so the next midnight rollover uses it
  // If omitted, the stored zone is not updated (remains what it was).
  //
  // 200:  { user: AuthUser } + Set-Cookie
  // 401:  INVALID_CREDENTIALS (wrong password OR unknown username —
  //       deliberately indistinguishable, no user enumeration)
  //
  // Any prior session cookie this browser had is invalidated server-side
  // before the new one is created (prevents stale sessions after re-login).
  async login(username: string, password: string): Promise<AuthUser> {
    const res = await fetch(`/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username,
        password,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    });
    const data = await unwrap<{ user: AuthUser }>(res);
    return data.user;
  },

  // ── POST /api/auth/logout ────────────────────────────────────────────
  // Delete the current session server-side and clear the cookie.
  //
  // No body. The cookie identifies which session to delete.
  // 200:  { message: "Logged out" } + Set-Cookie: unibin_session=; Max-Age=0
  //
  // Safe to call even if the session is already dead — returns 200 either
  // way. The cookie on the client is cleared regardless.
  async logout(): Promise<void> {
    await fetch(`/api/auth/logout`, { method: "POST" });
    // If the server round-trip failed for any reason, the cookie may still
    // be set in the browser. As a belt-and-braces the frontend's AuthContext
    // should ALSO clear its local `user` state after this call.
  },

  // ── GET /api/auth/me ─────────────────────────────────────────────────
  // The current logged-in user, resolved from the session cookie.
  //
  // No body, no params — identity comes from the cookie.
  // 200:  { user, email, username, rank_name, counters… }
  // 401:  UNAUTHENTICATED (no cookie, expired session, revoked session)
  //
  // Use this at app boot to decide "am I logged in?" — call it once on
  // mount. A 401 just means "not logged in" (not an error to show a toast
  // for) — set the user state to null and move on.
  //
  // For a "loading" state at boot, call this inside a Suspense boundary or
  // hold a `bootstrapping: boolean` in AuthContext until the first /me
  // resolves. Avoid rendering a "Sign in" button for a split second before
  // /me returns 200 for an already-logged-in user.
  async me(): Promise<AuthUser | null> {
    const res = await fetch(`/api/auth/me`);
    try {
      const data = await unwrap<AuthUser & { counters: unknown }>(res);
      return data;
    } catch (e) {
      if (e instanceof ApiError && e.code === "UNAUTHENTICATED") return null;
      throw e;
    }
  },
};

// ---------------------------------------------------------------------------
// Example: the AuthContext shape these calls plug into
// ---------------------------------------------------------------------------
//
//   interface AuthContextValue {
//     user: AuthUser | null;
//     bootstrapping: boolean;      // true until the initial /me settles
//     login(username: string, password: string): Promise<void>;
//     register(email: string, username: string, password: string): Promise<void>;
//     logout(): Promise<void>;
//   }
//
//   function AuthProvider({ children }) {
//     const [user, setUser] = useState<AuthUser | null>(null);
//     const [bootstrapping, setBootstrapping] = useState(true);
//
//     // On mount: try /me once. 401 → not logged in; 200 → logged in.
//     useEffect(() => {
//       authClient.me()
//         .then(u => setUser(u))
//         .catch(() => { /* network error on boot — treat as not logged in */ })
//         .finally(() => setBootstrapping(false));
//     }, []);
//
//     const login = async (username, password) => {
//       const u = await authClient.login(username, password);
//       setUser(u);
//     };
//
//     const register = async (email, username, password) => {
//       const u = await authClient.register(email, username, password);
//       setUser(u);
//     };
//
//     const logout = async () => {
//       await authClient.logout();
//       setUser(null);
//     };
//
//     return (
//       <AuthContext.Provider value={{ user, bootstrapping, login, register, logout }}>
//         {children}
//       </AuthContext.Provider>
//     );
//   }
//
// A component then does:
//
//   const { user, login } = useAuth();
//   if (!user) return <LoginButton onClick={openLoginModal} />;
//   return <UserMenu user={user} />;
//
// And a route that requires auth redirects on `user === null`:
//
//   <Route path="/admin" element={user?.role === "Admin" ? <AdminPage /> : <Navigate to="/" />} />
//
// The frontend never reads the cookie — it's HttpOnly. `user` is the single
// source of truth for "am I logged in?" — populated by login/register, or
// cleared by logout, or hydrated on mount by /me.
