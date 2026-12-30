import { getCookie, SESSION_COOKIE } from "../lib/cookies";
import { getSessionUser, type AuthUser } from "../db/sessions";
import { ErrorCodes, type ErrorCode } from "@unibin/shared";

export class AuthError extends Error {
  constructor(
    message = "Authentication required",
    public status = 401,
    public code: ErrorCode = ErrorCodes.UNAUTHENTICATED,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export async function getUserFromRequest(req: Request): Promise<AuthUser | null> {
  const token = getCookie(req, SESSION_COOKIE);
  if (!token) return null;
  return getSessionUser(token);
}

export async function requireUser(req: Request): Promise<AuthUser> {
  const user = await getUserFromRequest(req);
  if (!user) throw new AuthError();
  return user;
}

export async function requireAdmin(req: Request): Promise<AuthUser> {
  const user = await requireUser(req);
  if (user.role !== "Admin") {
    throw new AuthError("Admin access required", 403, ErrorCodes.FORBIDDEN);
  }
  return user;
}
