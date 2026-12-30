import { registerNewUser, userLogin } from "../db/users";
import { getUserAuthByUsername, getUserDataSelf } from "../db/users";
import { createSession, deleteSession } from "../db/sessions";
import { withErrors } from "../middleware/errors";
import { requireUser } from "../middleware/auth";
import { ok, fail, parseJson } from "../lib/response";
import { str } from "../lib/validate";
import {
  clearSessionCookie,
  getCookie,
  setSessionCookie,
  SESSION_COOKIE,
} from "../lib/cookies";
import { ErrorCodes } from "@unibin/shared";

// The cookie itself is not inside the request, but the browser puts it inside the header automatically, that's what getCookie does
export const authRoutes = {
  // POST /api/auth/register
  "/api/auth/register": {
    POST: withErrors(async (req) => {
      const body = await parseJson<{
        email: string;
        username: string;
        password: string;
        timezone?: string;
      }>(req);
      if (!body) return fail("Invalid JSON body", 400, ErrorCodes.INVALID_JSON);

      const email = str(body.email ?? null, "email");
      const username = str(body.username ?? null, "username");
      const password = str(body.password ?? null, "password");

      const res = await registerNewUser(email, username, password, body.timezone);

      if (res === "User added successfully!") {
        const authUser = await getUserAuthByUsername(username);
        if (!authUser) return fail("User lookup failed", 500, ErrorCodes.INTERNAL);

        const { token } = await createSession(authUser.id);
        const response = ok({ user: authUser }, 201);
        return setSessionCookie(response, token);
      }

      if (res.includes("email already in use")) {
        return fail("Email already in use", 409, ErrorCodes.EMAIL_TAKEN);
      }
      if (res.includes("username already in use")) {
        return fail("Username already in use", 409, ErrorCodes.USERNAME_TAKEN);
      }
      if (res.includes("password")) {
        return fail(res, 400, "VALIDATION");
      }
      return fail("Registration failed", 500, ErrorCodes.INTERNAL);
    }),
  },

  // POST /api/auth/login
  //
  // Register auto-logins: after registerNewUser succeeds, it looks the user up and sets a session cookie.
  // That saves the frontend a login round-trip.
  //
  // Login returns 401 INVALID_CREDENTIALS for both wrong password and unknown username.
  // Same message, no user enumeration.
  "/api/auth/login": {
    POST: withErrors(async (req) => {
      const body = await parseJson<{
        username: string;
        password: string;
        timezone?: string;
      }>(req);
      if (!body) return fail("Invalid JSON body", 400, ErrorCodes.INVALID_JSON);

      const username = str(body.username ?? null, "username");
      const password = str(body.password ?? null, "password");

      const res = await userLogin(username, password, body.timezone);
      if (res !== "Auth successfull") {
        return fail("Invalid credentials", 401, ErrorCodes.INVALID_CREDENTIALS);
      }

      const authUser = await getUserAuthByUsername(username);
      if (!authUser) return fail("User lookup failed", 500, ErrorCodes.INTERNAL);

      // Rotate: kill the old session if this browser already has one.
      const oldToken = getCookie(req, SESSION_COOKIE);
      if (oldToken) await deleteSession(oldToken);

      const { token } = await createSession(authUser.id);
      const response = ok({ user: authUser });
      return setSessionCookie(response, token);
    }),
  },

  // POST /api/auth/logout
  "/api/auth/logout": {
    POST: withErrors(async (req) => {
      const token = getCookie(req, SESSION_COOKIE);
      if (token) await deleteSession(token);
      return clearSessionCookie(ok({ message: "Logged out" }));
    }),
  },

  // GET /api/auth/me
  "/api/auth/me": {
    GET: withErrors(async (req) => {
      const user = await requireUser(req);
      const self = await getUserDataSelf(user.id);
      if (!self) return fail("User not found", 404, ErrorCodes.NOT_FOUND);
      return ok({ ...self, id: user.id, role: user.role });
    }),
  },
};
