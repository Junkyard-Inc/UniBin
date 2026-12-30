# UniBin API — client reference

This folder documents **how the frontend talks to the backend**.
Nothing here is imported by real code — the files are reference examples
that show the route contract, the wire format, and the client-side patterns.

## The wire format

Every response (success or error) is a JSON object with an `ok` boolean:

    2xx →  { "ok": true,  "data": <T> } (body varies per route)
    4xx →  { "ok": false, "error": "message", "code": "ERROR_CODE" }
    5xx →  { "ok": false, "error": "Internal server error", "code": "INTERNAL" }

`data` is the "payload" of the endpoint — a bin list, a details object, a `{ message }`, whatever. 
Never a bare string, never a bare array.
The `error` is the human-readable message (shown in dev tools, logs).
The `code` is the machine-readable discriminator (branch on this in code):

| code                   | meaning                                              |
|------------------------|------------------------------------------------------|
| `VALIDATION`           | query params or body failed validation (400)         |
| `NOT_FOUND`            | resource doesn't exist (404)                         |
| `INVALID_JSON`         | request body wasn't valid JSON (400)                 |
| `INVALID_CREDENTIALS`  | wrong username/password (401)                        |
| `UNAUTHENTICATED`      | no valid session cookie (401)                        |
| `FORBIDDEN`            | authenticated but not allowed (403)                  |
| `EMAIL_TAKEN`          | registration: email already exists (409)             |
| `USERNAME_TAKEN`       | registration: username already exists (409)          |
| `RATE_LIMIT`           | daily counter or per-minute limit reached (429)      |
| `INTERNAL`             | server-side failure (500)                            |

## The `unwrap` helper

`@unibin/shared` ships a helper that hides the wrapper and throws on error:

    import { unwrap, ApiError } from "@unibin/shared";

    const res = await fetch(`/api/bins/near?lon=9.19&lat=45.46&rad=1000`);
    const data = await unwrap<NearBin[]>(res); // throws ApiError if !res.ok

`unwrap` does two things:

1. reads `res.json()`, checks `body.ok`
2. if `ok === true`, returns `body.data` (typed)
3. if `ok === false`, throws `ApiError(message, status, code)`

So happy-path code doesn't touch `.ok` / `.data` — just `await unwrap<T>(res)`.
Error-path code catches `ApiError`:

    try {
      const data = await unwrap<NearBin[]>(res);
      // …render data
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "RATE_LIMIT")    
          showToast("Slow down");
        if (e.code === "UNAUTHENTICATED") 
          openLoginModal();
        else                            
          showToast(e.message);
      } else throw e;
    }

## Auth: cookie-based, no Authorization header

The backend issues an `HttpOnly; SameSite=Lax` session cookie on `POST /api/auth/login` (and `POST /api/auth/register` — auto-login).
The browser sends it automatically on every same-origin fetch, so **no client-side token handling is needed**. 
JS can't read the cookie (`HttpOnly`), which is the point.

If the frontend and backend are ever on different origins, add `credentials: "include"` to every fetch, but that's a "don't do this unless necessary" path (CORS + SameSite=None + Secure are all needed together and easy to get wrong). 
The dev proxy in `frontend/index.ts` keeps them same-origin on purpose.

## Timezone

The daily-counter reset fires at the user's **local** midnight, not UTC.
The stored zone comes from `trash_user.timezone` and is refreshed in two places:

- **Register** — `registerNewUser(..., timezone?)` validates and stores it
  (falls back to `Europe/Rome` on invalid/missing).
- **Login** — `userLogin(..., timezone?)` → `startUserRequest` →
  `updateUserTimezone`. The server validates, settles any pending reset
  under the OLD zone, then stores the new zone. An invalid zone is
  silently ignored (login still succeeds); an omitted zone leaves the
  stored one unchanged.

The frontend should send the browser's current zone on both calls:

    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone

If you omit it on login, the stored zone just stays whatever it was, no error, no update. 
That's the only consequence of forgetting.

## Route table

Read-only (no auth needed):

| Method | Path                          | Query                                     | Returns          |
|--------|-------------------------------|-------------------------------------------|------------------|
| GET    | /api/health                   | —                                         | { db }           |
| GET    | /api/bins/near                | lon, lat, rad?                            | NearBin[]        |
| GET    | /api/bins/search              | lon, lat, rad?, types (comma-sep)         | NearBin[]        |
| GET    | /api/bins/details             | lon, lat, type                            | BinDetailsDto    |
| GET    | /api/bins/:id/state           | —                                         | { state }        |
| GET    | /api/users/:username          | —                                         | { username, rank_name } |

Authenticated (session cookie required):

| Method | Path                          | Body                                      | Returns          |
|--------|-------------------------------|-------------------------------------------|------------------|
| GET    | /api/auth/me                  | —                                         | SelfData         |
| POST   | /api/auth/logout              | —                                         | { message }      |
| POST   | /api/users/:username/reviews  | { title, body, vote }                     | { message }      |
| PATCH  | /api/users/me/timezone        | { timezone }                              | { message }      |
| POST   | /api/bins                     | { longitude, latitude, states[], types[] }| { message }      |
| POST   | /api/bins/:id/reviews         | { state }                                 | { message }      |
| DELETE | /api/bins/:id                 | —                                         | { message }      |

Planned (routes not yet implemented — client stubs are in the examples):

| Method | Path                          | Body                                      |
|--------|-------------------------------|-------------------------------------------|
| POST   | /api/reviews/:id/feedback     | { useful: boolean }                       |

Public (no auth):

| Method | Path                          | Body                                      |
|--------|-------------------------------|-------------------------------------------|
| POST   | /api/auth/register            | { email, username, password, timezone? }  |
| POST   | /api/auth/login               | { username, password, timezone? }         |

## The three-layer pattern

Every resource on the frontend follows the same three layers:

    component  ──▶  service (binsService.ts)  ──▶  fetch  ──▶  backend
       │                    │
       ▼                    ▼
    "render             unwrap → domain object
     the list"         (BinInterface, BinDetails, …)

- **Service** = thin functions, one per backend route. Knows the URL,
  query params, body shape. Returns the domain type. This is what
  `binsService.ts` already implements.
- **Component** = reads the domain type, calls the service, renders.
  Never sees `fetch`, never sees the wire DTO.
- **Domain types** (in `binContracts.ts`) = what the component
  actually uses: `lat`/`lng` instead of `latitude`/`longitude`,
  `Date` instead of the ISO string from JSON.

The examples in this folder show each layer concretely, with the WHY behind each choice.
