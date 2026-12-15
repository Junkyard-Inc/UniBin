//####################################################################################################################################
//--------------------------------------------## Timezone and DataUsage Related Functions ##------------------------------------------
//####################################################################################################################################
//WARN: PAY ATTENTION to SQL Injections

import { connection } from "./connection";

// True if Postgres knows this IANA name (e.g. "Europe/Rome").
// An invalid name inside AT TIME ZONE would make the reset query fail for everyone.
export async function isValidTimezone(tz: string): Promise<boolean> {
  const [r] = await connection`
    SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = ${tz}) AS ok
  `;
  return r!.ok;
}

// Restores the daily counters to the user's rank limits for every user whose last
// reset happened on an earlier calendar day IN THEIR OWN TIMEZONE.
// Advice: safe to call any number of times.
// With a username it resets only that user.
// Returns how many users were reset.
export async function resetDailyUserData(username?: string): Promise<number> {
  // This could be done in three ways:
  // 1. checking a given arbitrary time server-side and reset all the users at the same time
  // 2. we could add a time-zone to user entity and reset everytime a certain time-zone reaches midnight
  // 3. we could execute the reset everytime the user does something while also checking the date
  const rows = await connection`
      UPDATE trash_user u
      SET new_bins_reported_today = r.daily_new_bins_report,
          bins_reported_today     = r.daily_bins_report,
          users_reviewed_today    = r.daily_users_review,
          last_data_usage_reset   = now()
      FROM user_rank r
      WHERE r.rank_id = u.rank
        AND (u.last_data_usage_reset AT TIME ZONE u.user_timezone)::date
            < (now() AT TIME ZONE u.user_timezone)::date
        AND (${username ?? null}::text IS NULL OR u.username = ${username ?? null})
      RETURNING u.user_id
    `;
    return rows.length;
}

// Changes the user's timezone.
// Returns a message describing the outcome.
export async function updateUserTimezone(username: string, timezone: string) {
  const [user] = await connection`
    SELECT user_timezone FROM trash_user WHERE username = ${username}
  `;
  if (!user) return "No user found";
  if (user.user_timezone === timezone) return "Timezone unchanged"; // the usual case: one query only
  if (!(await isValidTimezone(timezone))) return "Invalid timezone";

  await resetDailyUserData(username); // settle a pending reset under the OLD zone first
  await connection`
    UPDATE trash_user
    SET user_timezone = ${timezone},
        last_data_usage_reset = now()   -- no free extra reset right after switching
    WHERE username = ${username}
  `;
  return "Timezone updated";
}

//TODO: Understand where to use this function

// Call this once at the start of every request that reads or spends usage data.
// A rejected or invalid timezone is ignored on purpose: it must never fail the request.
// Routes: call startUserRequest first in every route that touches usage data
export async function startUserRequest(username: string, timezone?: string) {
  if (timezone) {
    await updateUserTimezone(username, timezone);
  }
  await resetDailyUserData(username);
}
