import { connection } from "../db";
import { fail } from "../lib/response";

export type User = { id: number; username: string; role: string; rank: number };

const sessions = new Map<string, number>();   // token → user_id (in-memory; replace with DB table later)

export function createSession(userId: number): string {
  const token = crypto.randomUUID();
  sessions.set(token, userId);
  return token;
}

export async function getUserFromRequest(req: Request): Promise<User | null> {
  const auth = req.headers.get("Authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;

  const userId = sessions.get(token);
  if (!userId) return null;

  const [u] = await connection`
    SELECT user_id, username, role, rank FROM trash_user WHERE user_id = ${userId}
  `;
  return u ? { id: u.user_id, username: u.username, role: u.role, rank: u.rank } : null;
}

export function requireUser(req: Request): User {
  // Attach the user in a WeakMap from a wrapper, or re-fetch; for a first pass,
  // the route can call `getUserFromRequest` and 401 if null.
  throw new Error("replace with the real lookup — see note below");
  /*
    The cleanest first pass is not a requireUser throw but an explicit check in each write handler:

    const user = await getUserFromRequest(req);
    if (!user) return fail("Authentication required", 401);

    Once login sets a cookie and getUserFromRequest reads it, every write route gets a one-line gate.
    The requireUser helper can come later.
  */
}
