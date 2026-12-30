import type { BunRequest } from "bun";
import { getUserID, getUserPublicData, reviewUser } from "../db/users";
import { updateUserTimezone } from "../db/timezones";
import { withErrors } from "../middleware/errors";
import { requireUser } from "../middleware/auth";
import { ok, fail, parseJson } from "../lib/response";
import { str } from "../lib/validate";
import { ErrorCodes } from "@unibin/shared";

export const usersRoutes = {
  // GET /api/users/:username — public profile
  "/api/users/:username": {
    GET: withErrors(async (req: BunRequest<"/api/users/:username">) => {
      const username = str(req.params.username, "username");
      const user = await getUserID(username);
      if (!user) return fail("User not found", 404, ErrorCodes.NOT_FOUND);

      const data = await getUserPublicData(user.user_id);
      if (!data) return fail("User not found", 404, ErrorCodes.NOT_FOUND);
      return ok(data);
    }),
  },

  // POST /api/users/:username/reviews — review another user
  "/api/users/:username/reviews": {
    POST: withErrors(async (req: BunRequest<"/api/users/:username/reviews">) => {
      const reviewer = await requireUser(req);
      const reviewed = str(req.params.username, "username");

      const body = await parseJson<{ title: string; body: string; vote: number }>(req);
      if (!body) return fail("Invalid JSON body", 400, ErrorCodes.INVALID_JSON);

      const title = str(body.title ?? null, "title");
      const text  = str(body.body ?? null, "body");
      if (typeof body.vote !== "number") {
        return fail("vote must be a number", 400, ErrorCodes.VALIDATION);
      }

      const res = await reviewUser(title, text, body.vote, reviewed, reviewer.username);

      if (res === "User reviewed successfully!") return ok({ message: res }, 201);
      if (res === "You reached your daily limit for users reviews") {
        return fail(res, 429, "RATE_LIMIT");
      }
      if (res === "Users can't review themselves") return fail(res, 400, ErrorCodes.VALIDATION);
      if (res === "Invalid vote value") return fail(res, 400, ErrorCodes.VALIDATION);
      if (res === "No user found") return fail(res, 404, ErrorCodes.NOT_FOUND);
      return fail("Review failed", 500, ErrorCodes.INTERNAL);
    }),
  },

  // PATCH /api/users/me/timezone
  //
  // This route updates the user's timezone
  "/api/users/me/timezone": {
    PATCH: withErrors(async (req) => {
      const user = await requireUser(req);
      const body = await parseJson<{ timezone: string }>(req);
      if (!body) return fail("Invalid JSON body", 400, ErrorCodes.INVALID_JSON);

      const timezone = str(body.timezone ?? null, "timezone");
      const res = await updateUserTimezone(user.username, timezone);

      if (res === "Timezone updated" || res === "Timezone unchanged") {
        return ok({ message: res });
      }
      if (res === "Invalid timezone") return fail(res, 400, ErrorCodes.VALIDATION);
      if (res === "No user found") return fail(res, 404, ErrorCodes.NOT_FOUND);
      return fail("Timezone update failed", 500, ErrorCodes.INTERNAL);
    }),
  },
};
