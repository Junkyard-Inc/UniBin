// Cookies helpers for session management
//
// Secure is omitted in development so the cookie works over http://localhost.
// SameSite=Lax blocks cross-site POSTs from carrying the cookie (the main CSRF vector for cookie auth).
// HttpOnly means JS on the frontend never sees the token.

export const SESSION_COOKIE = "unibin_session";

export function getCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function setSessionCookie(
  res: Response,
  token: string,
  maxAgeSeconds = 7 * 24 * 60 * 60,
): Response {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const cookie =
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; ` +
    `Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
  const headers = new Headers(res.headers);
  headers.append("Set-Cookie", cookie);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export function clearSessionCookie(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`,
  );
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
