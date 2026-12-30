import { test, expect, describe } from 'bun:test';
import {
  useCleanDb,
  createUser,
  createBin,
  createReview,
  counters,
  binCount,
  reviewCount,
} from './helpers';
import {
  connection,
  reportNewBin,
  reportGroupOfBins,
  reviewBin,
  reviewFeedback,
  removeBin,
  getNearBinsPosition,
  getBinID,
  getBinRevID,
  getLatestBinRevID,
  getBinState,
  searchBinsByType,
  reviewUser,
  registerNewUser,
  userLogin,
  computeUserRank,
  getUserID,
  getUserRevID,
  getLatestUserRevID,
  isValidTimezone,
  resetDailyUserData,
  updateUserTimezone,
  startUserRequest,
  getBinData,
  getBinDetails,
  getBinRevData,
  getUserPublicData,
  getUserDataSelf,
  getUserRevData,
  createSession,
  getSessionUser,
  deleteSession,
  deleteExpiredSessions,
  getUserAuthByUsername,
} from '../db';

useCleanDb();

const DUOMO = { lng: 9.1919, lat: 45.4641 };
const ROME  = { lng: 12.4964, lat: 41.9028 };

// ---------------------------------------------------------------------------
// Local helpers (only the queries the tests need; nothing is exported from helpers.ts)
// ---------------------------------------------------------------------------
type NearBin = {
  type: string;
  longitude: number;
  latitude: number;
  distance: number;
};

async function binStatusOf(binId: number) {
  const [r] = await connection`
    SELECT s.status FROM trashbin b
    JOIN bin_status s ON s.status_id = b.status
    WHERE b.bin_id = ${binId}
  `;
  return r!.status;
}

async function latestBinReview(binId: number) {
  const [rev] = await connection`
    SELECT bin_rev_id, reviewed_at, useful, not_useful, reliable
    FROM bin_review
    WHERE reviewed_bin = ${binId}
    ORDER BY reviewed_at DESC, bin_rev_id DESC
    LIMIT 1
  `;
  return rev;
}

// Sets expires_at = now() - N hours for every session belonging to `username`.
async function backdateUserSessions(username: string, hours: number) {
  await connection`
    UPDATE user_session s
    SET expires_at = now() - make_interval(hours => ${hours}::int)
    FROM trash_user u
    WHERE u.user_id = s.user_id AND u.username = ${username}
  `;
}

// Sets revoked_at = now() for every session belonging to `username`.
async function revokeUserSessions(username: string) {
  await connection`
    UPDATE user_session s
    SET revoked_at = now()
    FROM trash_user u
    WHERE u.user_id = s.user_id AND u.username = ${username}
  `;
}

// Moves the voter's most recent feedback row `minutesAgo` into the past.
// Used to open the 1-minute rate-limit window without sleeping.
async function backdateLastFeedback(voter: string, minutesAgo: number) {
  await connection`
    UPDATE bin_review_feedback f
    SET submitted_at = now() - make_interval(mins => ${minutesAgo}::int)
    FROM trash_user u
    WHERE u.user_id = f.voter
      AND u.username = ${voter}
      AND f.submitted_at = (
        SELECT MAX(submitted_at)
        FROM bin_review_feedback f2
        WHERE f2.voter = u.user_id
      )
  `;
}

async function backdateUser(username: string, days: number) {
  await connection`
    UPDATE trash_user
    SET last_data_usage_reset = now() - make_interval(days => ${days}::int)
    WHERE username = ${username}
  `;
}

async function userTimezone(username: string) {
  const [r] = await connection`
    SELECT user_timezone FROM trash_user WHERE username = ${username}
  `;
  return r!.user_timezone;
}

// Narrows a `NearBin[] | null` down to `NearBin[]`, failing the test with a
// clear message when the function unexpectedly returned null. Saves repeating
// `bins!` in every assertion.
function expectBins(bins: NearBin[] | null): NearBin[] {
  if (bins === null) throw new Error("expected a non-null bin list, got null");
  return bins;
}

// ===========================================================================
// reportNewBin(longitude, latitude, state, type, reporting_user)
// ===========================================================================
describe("reportNewBin", () => {
  test("inserts an Active bin and a first review, spending only the new-bins counter", async () => {
    await createUser("alice");

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(res).toBe("New trashbin added successfully!");

    expect(await binCount()).toBe(1);
    expect(await reviewCount()).toBe(1);

    const [bin] = await connection`
      SELECT bs.status FROM trashbin b JOIN bin_status bs ON bs.status_id = b.status
    `;
    expect(bin!.status).toBe("Active");

    const c = await counters("alice");
    expect(c.new_bins).toBe(4);      // spent
    expect(c.bin_reviews).toBe(5);   // NOT spent — decrease_usage=false
  });

  test("stores longitude and latitude in the right order", async () => {
    await createUser("alice");
    await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");

    const [row] = await connection`
      SELECT ST_X(location::geometry) AS lng, ST_Y(location::geometry) AS lat
      FROM trashbin
    `;
    expect(row!.lng).toBeCloseTo(DUOMO.lng, 4);
    expect(row!.lat).toBeCloseTo(DUOMO.lat, 4);
  });

  test("the first review carries the reported state", async () => {
    await createUser("alice");
    await reportNewBin(DUOMO.lng, DUOMO.lat, "Broken", "Plastic", "alice");

    const [r] = await connection`
      SELECT s.state FROM bin_review br
      JOIN bin_state s ON s.state_id = br.reported_state
    `;
    expect(r!.state).toBe("Broken");
  });

  test("refuses when the daily new-bins limit is reached", async () => {
    await createUser("alice", { newBins: 0 });

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(res).toBe("You reached your daily limit for new bins report");
    expect(await binCount()).toBe(0);
  });

  test("the last allowed report succeeds and the next one is refused", async () => {
    await createUser("alice", { newBins: 1 });

    const first = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(first).toBe("New trashbin added successfully!");
    expect((await counters("alice")).new_bins).toBe(0);

    const second = await reportNewBin(ROME.lng, ROME.lat, "Full", "Plastic", "alice");
    expect(second).toBe("You reached your daily limit for new bins report");
    expect(await binCount()).toBe(1);
  });

  test("a user with 0 review credits can still report a new bin", async () => {
    // Reporting a new bin only spends new_bins_reported_today — the review
    // counter is not touched (decrease_usage=false in reportNewBin).
    await createUser("alice", { binReviews: 0 });

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(res).toBe("New trashbin added successfully!");

    expect(await binCount()).toBe(1);
    expect(await reviewCount()).toBe(1);

    const c = await counters("alice");
    expect(c.new_bins).toBe(4);     // spent
    expect(c.bin_reviews).toBe(0);  // untouched — was 0, still 0
  });

  test("fails for an unknown bin type and changes nothing", async () => {
    await createUser("alice");

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "DoesNotExist", "alice");
    expect(res).toBe("Something went wrong");
    expect(await binCount()).toBe(0);
    expect((await counters("alice")).new_bins).toBe(5);
  });

  test("removes the new bin when the first review fails (unknown state)", async () => {
    await createUser("alice");

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "NotAState", "Plastic", "alice");
    expect(res).toBe("Something went wrong");
    expect(await binCount()).toBe(0);
    expect(await reviewCount()).toBe(0);

    const c = await counters("alice");
    expect(c.new_bins).toBe(5);
    expect(c.bin_reviews).toBe(5);
  });

  test("does not create a duplicate when an active bin already exists there", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(res).toBe("Trashbin already exists");
    expect(await binCount()).toBe(1);
    expect(await reviewCount()).toBe(0);
    expect((await counters("alice")).new_bins).toBe(5); // nothing spent
  });

  test("allows a bin of a different type at the same position", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Glass", "alice");
    expect(res).toBe("New trashbin added successfully!");
    expect(await binCount()).toBe(2);
  });

  test("reactivates an Inactive bin instead of inserting a new one", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Inactive");

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(res).toBe("Trashbin reactivated");
    expect(await binCount()).toBe(1);
    expect(await binStatusOf(bin)).toBe("Active");
  });

  // NEW: explicit check that reactivation does not spend a counter
  test("does not spend any counter when reactivating a bin", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Inactive");

    const before = await counters("alice");
    await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    const after = await counters("alice");

    expect(after.new_bins).toBe(before.new_bins);
    expect(after.bin_reviews).toBe(before.bin_reviews);
  });

  // NEW: documents that "Removed by Admin" falls into the else branch
  test("returns 'Trashbin already exists' for a bin removed by an admin", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Removed by Admin");

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(res).toBe("Trashbin already exists");
    expect(await binStatusOf(bin)).toBe("Removed by Admin");
    expect(await binCount()).toBe(1);
  });

  test("returns 'No user found' for an unknown username", async () => {
    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "ghost");
    expect(res).toBe("No user found");
    expect(await binCount()).toBe(0);
  });

  test("treats a bin about 0.4 m away as the same bin", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");

    // 0.000004 degrees of latitude ≈ 0.44 m
    const res = await reportNewBin(DUOMO.lng, DUOMO.lat + 0.000004, "Full", "Plastic", "alice");
    expect(res).toBe("Trashbin already exists");
    expect(await binCount()).toBe(1);
  });

  test("treats a bin about 50 m away as a different bin", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");

    // 0.00045 degrees of latitude ≈ 50 m
    const res = await reportNewBin(DUOMO.lng, DUOMO.lat + 0.00045, "Full", "Plastic", "alice");
    expect(res).toBe("New trashbin added successfully!");
    expect(await binCount()).toBe(2);
  });
});

// ===========================================================================
// reportGroupOfBins(longitude, latitude, states[], types[], reporting_user)
// ===========================================================================
describe("reportGroupOfBins", () => {
  test("rejects mismatched states/types array lengths", async () => {
    await createUser("alice");
    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full"],
      ["Plastic", "Glass"],
      "alice",
    );
    expect(res).toBe("states array does not match types array length");
  });

  test("rejects empty arrays", async () => {
    await createUser("alice");
    const res = await reportGroupOfBins(DUOMO.lng, DUOMO.lat, [], [], "alice");
    expect(res).toBe("Array length not valid");
  });

  test("rejects duplicate bin types at the same position", async () => {
    await createUser("alice");
    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full", "Empty"],
      ["Plastic", "Plastic"],
      "alice",
    );
    expect(res).toBe("Duplicate bin types in the same position");
  });

  test("refuses when newBins is insufficient", async () => {
    await createUser("alice", { newBins: 1 }); // binReviews stays at 5
    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full", "Empty"],
      ["Plastic", "Glass"],
      "alice",
    );
    expect(res).toBe("Not enough daily reports left for this group");
    expect(await binCount()).toBe(0);
  });

  test("binReviews no longer limits a group report — only new_bins does", async () => {
    await createUser("alice", { binReviews: 1 });   // binReviews=1, newBins=5
    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full", "Empty"],
      ["Plastic", "Glass"],
      "alice",
    );
    // Both bins are new → only new_bins is spent (5 → 3)
    expect(res).toBe("Group reported: 2 added, 0 reactivated, 0 already existed");
    expect(await binCount()).toBe(2);

    const c = await counters("alice");
    expect(c.new_bins).toBe(3);
    expect(c.bin_reviews).toBe(1);   // untouched — was 1, still 1
  });

  test("returns 'No user found' for an unknown user", async () => {
    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full"],
      ["Plastic"],
      "ghost",
    );
    expect(res).toBe("No user found");
  });

  test("reports multiple new bins at one position and spends the right counters", async () => {
    await createUser("alice");
    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full", "Empty"],
      ["Plastic", "Glass"],
      "alice",
    );
    expect(res).toBe("Group reported: 2 added, 0 reactivated, 0 already existed");
    expect(await binCount()).toBe(2);
    expect(await reviewCount()).toBe(2);

    const c = await counters("alice");
    expect(c.new_bins).toBe(3);
    expect(c.bin_reviews).toBe(5);   // unchanged — only new_bins is spent per bin
  });

  test("counts already-existing bins, keeps going, and only spends what was added", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");

    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full", "Empty"],
      ["Plastic", "Glass"],
      "alice",
    );
    expect(res).toBe("Group reported: 1 added, 0 reactivated, 1 already existed");
    expect(await binCount()).toBe(2);

    // Only the second (Glass) bin actually spent a counter.
    const c = await counters("alice");
    expect(c.new_bins).toBe(4);
    expect(c.bin_reviews).toBe(5);   // unchanged
  });

  test("counts reactivated bins and does not spend counters for them", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Inactive");

    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full"],
      ["Plastic"],
      "alice",
    );
    expect(res).toBe("Group reported: 0 added, 1 reactivated, 0 already existed");

    const c = await counters("alice");
    expect(c.new_bins).toBe(5);
    expect(c.bin_reviews).toBe(5);
  });

  test("stops and reports the partial result when a bin fails", async () => {
    await createUser("alice");
    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["NotAState", "Full"],
      ["Plastic", "Glass"],
      "alice",
    );
    expect(res).toContain("Stopped at bin 1");
    expect(res).toContain("Something went wrong");
    // The first bin's transaction rolled back; the loop exits before trying the second.
    expect(await binCount()).toBe(0);
    expect(await reviewCount()).toBe(0);
    expect((await counters("alice")).new_bins).toBe(5);
    expect((await counters("alice")).bin_reviews).toBe(5);
  });
});

// ===========================================================================
// reviewBin(bin_long, bin_lat, type, reviewing_user, reported_state)
// ===========================================================================
describe("reviewBin", () => {
  // ---- Different-state path (the original "insert a new review" flow) ---

  test("inserts a review with the reported state and spends one counter", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full");   // seed so getBinState returns a state

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "alice", "Broken");
    expect(res).toBe("Trashbin reviewed successfully!");

    // The new Broken review exists on the bin
    const [brokenRow] = await connection`
      SELECT COUNT(*)::int AS total FROM bin_review
      WHERE reviewed_bin = ${bin}
        AND reported_state = (SELECT state_id FROM bin_state WHERE state = 'Broken')
    `;
    expect(brokenRow!.total).toBe(1);

    // Counter spent (5 → 4); createReview doesn't touch the counter
    expect((await counters("alice")).bin_reviews).toBe(4);
  });

  test("refuses when the daily limit is reached", async () => {
    const u = await createUser("alice", { binReviews: 0 });
    const bin = await createBin(u);
    await createReview(bin, u, "Full");   // seed a state

    // Different state → hits the limit gate
    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "alice", "Broken");
    expect(res).toBe("You reached your daily limit for bins reviews");

    // Only the seeded review exists
    const [rc] = await connection`
      SELECT COUNT(*)::int AS total FROM bin_review WHERE reviewed_bin = ${bin}
    `;
    expect(rc!.total).toBe(1);
  });

  test("returns 'Cannot find bin' when no bin exists at that position", async () => {
    await createUser("alice");

    const res = await reviewBin(ROME.lng, ROME.lat, "Plastic", "alice", "Full");
    expect(res).toBe("Cannot find bin");
    expect(await reviewCount()).toBe(0);
  });

  test("picks the bin of the requested type when two share a position", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    const glass = await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");
    await createReview(glass, u, "Full");   // seed Glass so it has a state

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Glass", "alice", "Broken");
    expect(res).toBe("Trashbin reviewed successfully!");

    const [row] = await connection`
      SELECT reviewed_bin FROM bin_review
      WHERE reported_state = (SELECT state_id FROM bin_state WHERE state = 'Broken')
      ORDER BY bin_rev_id DESC
      LIMIT 1
    `;
    expect(row!.reviewed_bin).toBe(glass);
  });

  test("returns 'No user found' for an unknown reviewing user", async () => {
    const u = await createUser("alice");
    await createBin(u); // bin exists, only the user is missing

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "ghost", "Full");
    expect(res).toBe("No user found");
    expect(await reviewCount()).toBe(0);
  });

  // ---- Same-state path (the new "upvote" flow) --------------------------

  test("upvotes the latest review when the reported state matches", async () => {
    const author = await createUser("alice");
    await createUser("bob");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");

    const before = await latestBinReview(bin);

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "bob", "Full");
    expect(res).toBe("Trashbin state confirmed");

    // No new review inserted
    const [rc] = await connection`
      SELECT COUNT(*)::int AS total FROM bin_review WHERE reviewed_bin = ${bin}
    `;
    expect(rc!.total).toBe(1);

    // The existing review was upvoted
    const after = await latestBinReview(bin);
    expect(after.useful).toBe(before.useful + 1);
    expect(after.not_useful).toBe(before.not_useful);
  });

  test("returns 'You already reported this state' for a self-confirm", async () => {
    const author = await createUser("alice");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "alice", "Full");
    expect(res).toBe("You already reported this state");

    // No state change, no upvote
    const after = await latestBinReview(bin);
    const [rc] = await connection`
      SELECT COUNT(*)::int AS total FROM bin_review WHERE reviewed_bin = ${bin}
    `;
    expect(rc!.total).toBe(1);
  });

  test("passes through reviewFeedback's rate-limit message on a second upvote", async () => {
    const author = await createUser("alice");
    await createUser("bob");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");

    // First upvote succeeds
    expect(await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "bob", "Full"))
      .toBe("Trashbin state confirmed");

    // Second within one minute hits the rate limiter in reviewFeedback
    expect(await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "bob", "Full"))
      .toBe("User already gave a feedback less than one minute ago");
  });

  test("a user at their daily limit can still upvote a matching state", async () => {
    // Upvotes bypass the daily review counter — only the different-state
    // branch is gated by it.
    const author = await createUser("alice");
    await createUser("bob", { binReviews: 0 });   // bob has 0 reviews left
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "bob", "Full");
    expect(res).toBe("Trashbin state confirmed");

    // bob's counter is still 0 — the upvote didn't consume it
    expect((await counters("bob")).bin_reviews).toBe(0);

    // No new review
    const [rc] = await connection`
      SELECT COUNT(*)::int AS total FROM bin_review WHERE reviewed_bin = ${bin}
    `;
    expect(rc!.total).toBe(1);
  });

  test("a user at their daily limit cannot insert a different state", async () => {
    const author = await createUser("alice");
    await createUser("bob", { binReviews: 0 });
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "bob", "Broken");
    expect(res).toBe("You reached your daily limit for bins reviews");

    const [rc] = await connection`
      SELECT COUNT(*)::int AS total FROM bin_review WHERE reviewed_bin = ${bin}
    `;
    expect(rc!.total).toBe(1);
  });

  // ---- Precondition: bin has no reviews yet -----------------------------

  test("returns 'Cannot find latest bin state' for a bin with no reviews", async () => {
    // Documents the precondition: a bin must have at least one review
    // (created via reportNewBin) before reviewBin can act on it.
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");  // bare bin, no review

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "alice", "Full");
    expect(res).toBe("Cannot find latest bin state");
    expect(await reviewCount()).toBe(0);
  });
});

// ===========================================================================
// reviewFeedback(bin_long, bin_lat, bin_type, author, voter, vote, date_time)
// ===========================================================================
describe("reviewFeedback", () => {
  // --- happy path --------------------------------------------------------
  test("registers a useful vote and bumps the useful counter", async () => {
    const author = await createUser("alice");
    await createUser("bob");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");
    const rev = await latestBinReview(bin);

    const res = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", true, rev.reviewed_at,
    );
    expect(res).toBe("Vote registered");

    const after = await latestBinReview(bin);
    expect(after.useful).toBe(rev.useful + 1);
    expect(after.not_useful).toBe(rev.not_useful);
  });

  test("registers a not-useful vote and bumps the not_useful counter", async () => {
    const author = await createUser("alice");
    await createUser("bob");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");
    const rev = await latestBinReview(bin);

    const res = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", false, rev.reviewed_at,
    );
    expect(res).toBe("Vote registered");

    const after = await latestBinReview(bin);
    expect(after.useful).toBe(rev.useful);
    expect(after.not_useful).toBe(rev.not_useful + 1);
  });

  test("a voter with no previous feedback is not blocked", async () => {
    const author = await createUser("alice");
    const voter  = await createUser("bob");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");
    const rev = await latestBinReview(bin);

    // The rate-limit SELECT returns zero rows for bob → `check` is undefined,
    // which the guard must tolerate (the previous bugged version crashed here).
    const res = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", true, rev.reviewed_at,
    );
    expect(res).toBe("Vote registered");

    const [fb] = await connection`
      SELECT COUNT(*)::int AS total FROM bin_review_feedback WHERE voter = ${voter}
    `;
    expect(fb!.total).toBe(1);
  });

  // --- self-vote / unknown ----------------------------------------------
  test("refuses to let a user vote their own review", async () => {
    const author = await createUser("alice");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");
    const rev = await latestBinReview(bin);

    const res = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "alice", true, rev.reviewed_at,
    );
    expect(res).toBe("User already voted, or not allowed");

    const after = await latestBinReview(bin);
    expect(after.useful).toBe(rev.useful);   // unchanged
    expect(after.not_useful).toBe(rev.not_useful);
  });

  test("returns 'Review not found' when there is no matching review", async () => {
    await createUser("alice");
    await createUser("bob");
    const res = await reviewFeedback(
      ROME.lng, ROME.lat, "Plastic", "alice", "bob", true, new Date(),
    );
    expect(res).toBe("Review not found");
  });

  test("returns 'Review not found' when the author does not exist", async () => {
    await createUser("bob");
    const res = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "ghost", "bob", true, new Date(),
    );
    expect(res).toBe("Review not found");
  });

  test("returns 'User already voted, or not allowed' for an unknown voter", async () => {
    const author = await createUser("alice");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");
    const rev = await latestBinReview(bin);

    // check: no prior feedback → guard passes; INSERT: voter not in trash_user → NOT_ALLOWED
    const res = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "ghost", true, rev.reviewed_at,
    );
    expect(res).toBe("User already voted, or not allowed");
  });

  // --- new rate-limit behaviour -----------------------------------------
  // Replaces the old "prevents voting twice on the same review" test: within
  // the one-minute window, the rate-limit guard fires before the duplicate
  // check, so the message is the rate-limit one.
  test("rejects a second vote on the same review within one minute (rate limit)", async () => {
    const author = await createUser("alice");
    const voter  = await createUser("bob");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");
    const rev = await latestBinReview(bin);

    const first = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", true, rev.reviewed_at,
    );
    expect(first).toBe("Vote registered");

    const second = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", false, rev.reviewed_at,
    );
    expect(second).toBe("User already gave a feedback less than one minute ago");

    const after = await latestBinReview(bin);
    expect(after.useful).toBe(rev.useful + 1);
    expect(after.not_useful).toBe(rev.not_useful);   // second vote did not land

    const [fb] = await connection`
      SELECT COUNT(*)::int AS total FROM bin_review_feedback WHERE voter = ${voter}
    `;
    expect(fb!.total).toBe(1);
  });

  test("rejects a second vote on the same review after one minute (duplicate)", async () => {
    const author = await createUser("alice");
    await createUser("bob");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");
    const rev = await latestBinReview(bin);

    await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", true, rev.reviewed_at,
    );
    await backdateLastFeedback("bob", 2);   // rate-limit window has passed

    const second = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", false, rev.reviewed_at,
    );
    expect(second).toBe("User already voted, or not allowed");

    const after = await latestBinReview(bin);
    expect(after.useful).toBe(rev.useful + 1);
    expect(after.not_useful).toBe(rev.not_useful);
  });

  test("blocks a vote on a DIFFERENT review within one minute", async () => {
    const author = await createUser("alice");
    await createUser("bob");
    const bin1 = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    const bin2 = await createBin(author, ROME.lng, ROME.lat, "Glass");
    await createReview(bin1, author, "Full");
    await createReview(bin2, author, "Full");
    const rev1 = await latestBinReview(bin1);
    const rev2 = await latestBinReview(bin2);

    const first = await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", true, rev1.reviewed_at,
    );
    expect(first).toBe("Vote registered");

    // Voting on a *different* review is still blocked by the per-voter window.
    const second = await reviewFeedback(
      ROME.lng, ROME.lat, "Glass", "alice", "bob", true, rev2.reviewed_at,
    );
    expect(second).toBe("User already gave a feedback less than one minute ago");

    const r2 = await latestBinReview(bin2);
    expect(r2.useful).toBe(rev2.useful);   // untouched
  });

  test("allows a vote on a different review after one minute", async () => {
    const author = await createUser("alice");
    await createUser("bob");
    const bin1 = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    const bin2 = await createBin(author, ROME.lng, ROME.lat, "Glass");
    await createReview(bin1, author, "Full");
    await createReview(bin2, author, "Full");
    const rev1 = await latestBinReview(bin1);
    const rev2 = await latestBinReview(bin2);

    await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", true, rev1.reviewed_at,
    );
    await backdateLastFeedback("bob", 2);

    const second = await reviewFeedback(
      ROME.lng, ROME.lat, "Glass", "alice", "bob", true, rev2.reviewed_at,
    );
    expect(second).toBe("Vote registered");

    const r2 = await latestBinReview(bin2);
    expect(r2.useful).toBe(rev2.useful + 1);
  });

  test("the rate limit is per voter, not per review", async () => {
    // Documents that `bob` voting does not lock out `carol`.
    const author = await createUser("alice");
    await createUser("bob");
    await createUser("carol");
    const bin = await createBin(author, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, author, "Full");
    const rev = await latestBinReview(bin);

    expect(await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "bob", true, rev.reviewed_at,
    )).toBe("Vote registered");

    expect(await reviewFeedback(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", "carol", true, rev.reviewed_at,
    )).toBe("Vote registered");

    const after = await latestBinReview(bin);
    expect(after.useful).toBe(rev.useful + 2);
  });
});

// ===========================================================================
// getNearBinsPosition(usr_long, usr_lat, radius)
// ===========================================================================
describe("getNearBinsPosition", () => {
  test("returns only bins inside the radius", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat);
    await createBin(u, ROME.lng, ROME.lat);

    const bins = expectBins(await getNearBinsPosition(DUOMO.lng, DUOMO.lat, 2000));
    expect(bins.length).toBe(1);
    expect(bins[0]!.latitude).toBeCloseTo(DUOMO.lat, 4);
    expect(bins[0]!.longitude).toBeCloseTo(DUOMO.lng, 4);
  });

  test("orders results by distance", async () => {
    const u = await createUser();
    await createBin(u, 9.193, 45.4641);       // ≈ 85 m east of Duomo
    await createBin(u, DUOMO.lng, DUOMO.lat); // at the center

    const bins = expectBins(await getNearBinsPosition(DUOMO.lng, DUOMO.lat, 1000));
    expect(bins.length).toBe(2);
    expect(bins[0]!.distance).toBeLessThan(bins[1]!.distance);
  });

  // UPDATED: empty result is now null, not []
  test("returns null when nothing is nearby", async () => {
    expect(await getNearBinsPosition(0, 0, 1000)).toBeNull();
  });

  // UPDATED: an Inactive bin is filtered out, so the result is null, not []
  test("returns null when the only nearby bin is Inactive", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Inactive");

    expect(await getNearBinsPosition(DUOMO.lng, DUOMO.lat, 2000)).toBeNull();
  });

  // NEW: documents the full row shape, not just coordinates
  test("returns type and distance in metres alongside the coordinates", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");

    const bins = expectBins(await getNearBinsPosition(DUOMO.lng, DUOMO.lat, 2000));
    const [bin] = bins;
    expect(bin!.type).toBe("Glass");
    expect(bin!.distance).toBeCloseTo(0, 1);       // ≈ 0 m from itself
    expect(typeof bin!.distance).toBe("number");    // ::float, not a string
  });
});

// ===========================================================================
// getBinState(bin_id)
// ===========================================================================
describe("getBinState", () => {
  test("returns null when the bin does not exist", async () => {
    expect(await getBinState(9999)).toBeNull();
  });

  test("returns null when the bin has no reviews", async () => {
    const u = await createUser();
    const bin = await createBin(u);           // bin exists, but no review yet

    expect(await getBinState(bin)).toBeNull();
  });

  test("returns the state of the only review", async () => {
    const u = await createUser();
    const bin = await createBin(u);
    await createReview(bin, u, "Aflame");

    expect(await getBinState(bin)).toBe("Aflame");
  });

  test("returns the state of the most recent review", async () => {
    const u = await createUser();
    const bin = await createBin(u);
    // daysAgo: bigger = older. Insertion order is NOT the source of truth.
    await createReview(bin, u, "Full",   10);
    await createReview(bin, u, "Empty",   5);
    await createReview(bin, u, "Broken",  1); // latest

    expect(await getBinState(bin)).toBe("Broken");
  });

  test("uses reviewed_at, not insertion order", async () => {
    const u = await createUser();
    const bin = await createBin(u);
    await createReview(bin, u, "Broken", 1);  // newer, inserted first
    await createReview(bin, u, "Full",  10);  // older, inserted second

    expect(await getBinState(bin)).toBe("Broken");
  });

  test("only looks at the given bin, not other bins at the same position", async () => {
    const u = await createUser();
    const plastic = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    const glass   = await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");
    await createReview(plastic, u, "Full");
    await createReview(glass,   u, "Empty");

    expect(await getBinState(plastic)).toBe("Full");
    expect(await getBinState(glass)).toBe("Empty");
  });

  test("counts reviews by any user, not just the reporting_user", async () => {
    // The function doesn't join on the author; a review by another user
    // still updates the state it returns.
    const owner = await createUser("alice");
    const other = await createUser("bob");
    const bin = await createBin(owner, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, owner, "Full",  5);
    await createReview(bin, other, "Broken", 1); // latest, different author

    expect(await getBinState(bin)).toBe("Broken");
  });

  test("still returns the latest state of an Inactive bin", async () => {
    // The function filters on bin_id only — no status check.
    const u = await createUser();
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Inactive");
    await createReview(bin, u, "Removed");

    expect(await getBinState(bin)).toBe("Removed");
  });

  test("after reviewBin, the reported state becomes the latest state", async () => {
    // End-to-end: drive state through the real API, then read it back.
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full", 10); // a pre-existing older review

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "alice", "Broken");
    expect(res).toBe("Trashbin reviewed successfully!");

    expect(await getBinState(bin)).toBe("Broken");
  });
});

// ===========================================================================
// removeBin(bin_long, bin_lat, type)
// ===========================================================================
describe("removeBin", () => {
  // UPDATED: the current code throws, and the catch returns "Bin removal unsuccessful"
  test("returns 'Bin removal unsuccessful' when the bin has no reviews", async () => {
    const u = await createUser();
    await createBin(u);

    const res = await removeBin(DUOMO.lng, DUOMO.lat, "Plastic");
    expect(res).toBe("Bin removal unsuccessful");
  });

  test("returns 'Bin removal unsuccessful' when the bin does not exist", async () => {
    expect(await removeBin(ROME.lng, ROME.lat, "Plastic")).toBe("Bin removal unsuccessful");
  });

  test("marks the bin Inactive when the latest review is an old, reliable 'Removed'", async () => {
    const u = await createUser();
    const bin = await createBin(u);
    await createReview(bin, u, "Removed", 40); // older than the 30-day window

    const res = await removeBin(DUOMO.lng, DUOMO.lat, "Plastic");
    expect(res).toBe("Removal successful");
    expect(await binStatusOf(bin)).toBe("Inactive");
  });

  test("keeps the bin Active when the 'Removed' review is recent", async () => {
    const u = await createUser();
    const bin = await createBin(u);
    await createReview(bin, u, "Removed", 1); // within the 30-day window

    const res = await removeBin(DUOMO.lng, DUOMO.lat, "Plastic");
    expect(res).toBe("Bin not removed");
    expect(await binStatusOf(bin)).toBe("Active");
  });

  test("looks only at the LATEST review: an old 'Removed' is overridden by a newer 'Full'", async () => {
    const u = await createUser();
    const bin = await createBin(u);
    await createReview(bin, u, "Removed", 60);
    await createReview(bin, u, "Full", 40);

    await removeBin(DUOMO.lng, DUOMO.lat, "Plastic");
    expect(await binStatusOf(bin)).toBe("Active");
  });

  test("keeps the bin Active when the review is not reliable", async () => {
    const u = await createUser();
    const bin = await createBin(u);
    await createReview(bin, u, "Removed", 40, { useful: 1, notUseful: 5 });

    await removeBin(DUOMO.lng, DUOMO.lat, "Plastic");
    expect(await binStatusOf(bin)).toBe("Active");
  });

  test("only touches the bin of the requested type", async () => {
    const u = await createUser();
    const plastic = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    const glass   = await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");
    await createReview(glass, u, "Removed", 40);
    await createReview(plastic, u, "Full", 40);

    await removeBin(DUOMO.lng, DUOMO.lat, "Glass");
    expect(await binStatusOf(glass)).toBe("Inactive");
    expect(await binStatusOf(plastic)).toBe("Active");
  });

  test("returns the specific message when the bin is already Inactive", async () => {
    const u = await createUser();
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Inactive");
    await createReview(bin, u, "Removed", 40); // would otherwise be a valid removal

    const res = await removeBin(DUOMO.lng, DUOMO.lat, "Plastic");
    expect(res).toBe("Bin not removed (already inactive or removed by admin)");
  });
});

// ===========================================================================
// getBinID(longitude, latitude, type)
// ===========================================================================
describe("getBinID", () => {
  test("returns the bin ID for a given position and type", async () => {
    const u = await createUser();
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    const found = await getBinID(DUOMO.lng, DUOMO.lat, "Plastic");
    expect(found).not.toBeNull();
    expect(found!.bin_id).toBe(bin);
  });

  test("returns null when no bin exists at that position", async () => {
    expect(await getBinID(ROME.lng, ROME.lat, "Plastic")).toBeNull();
  });

  test("returns null when the type does not match", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    expect(await getBinID(DUOMO.lng, DUOMO.lat, "Glass")).toBeNull();
  });

  test("picks the bin of the requested type when two share a position", async () => {
    const u = await createUser();
    const glass = await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    const found = await getBinID(DUOMO.lng, DUOMO.lat, "Glass");
    expect(found).not.toBeNull();
    expect(found!.bin_id).toBe(glass);
  });

  test("treats a position within 1 m as the same bin", async () => {
    const u = await createUser();
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    const found = await getBinID(DUOMO.lng, DUOMO.lat + 0.000004, "Plastic");
    expect(found).not.toBeNull();
    expect(found!.bin_id).toBe(bin);
  });
});

// ===========================================================================
// getBinRevID(bin_long, bin_lat, bin_type, reviewing_user, date_time)
// ===========================================================================
describe("getBinRevID", () => {
  test("returns the review ID when date_time matches the review's timestamp", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full");

    const [rev] = await connection`SELECT bin_rev_id, reviewed_at FROM bin_review LIMIT 1`;
    const found = await getBinRevID(
      DUOMO.lng, DUOMO.lat, "Plastic", "alice", rev.reviewed_at,
    );
    expect(found).toBe(rev.bin_rev_id);
  });

  test("returns null for an unknown user", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full");

    const [rev] = await connection`SELECT reviewed_at FROM bin_review LIMIT 1`;
    expect(
      await getBinRevID(DUOMO.lng, DUOMO.lat, "Plastic", "ghost", rev.reviewed_at),
    ).toBeNull();
  });

  test("returns null when the bin does not exist", async () => {
    await createUser("alice");
    expect(
      await getBinRevID(ROME.lng, ROME.lat, "Plastic", "alice", new Date()),
    ).toBeNull();
  });

  test("returns null when date_time does not match any review", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full");

    const longAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
    expect(
      await getBinRevID(DUOMO.lng, DUOMO.lat, "Plastic", "alice", longAgo),
    ).toBeNull();
  });
});

// ===========================================================================
// getLatestBinRevID(bin_long, bin_lat, bin_type)
// ===========================================================================
describe("getLatestBinRevID", () => {
  test("returns null when the bin does not exist", async () => {
    expect(await getLatestBinRevID(ROME.lng, ROME.lat, "Plastic")).toBeNull();
  });

  test("returns null when the bin has no reviews", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    expect(await getLatestBinRevID(DUOMO.lng, DUOMO.lat, "Plastic")).toBeNull();
  });

  test("returns the most recent review ID", async () => {
    const u = await createUser();
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full", 10); // 10 days ago

    // direct insert so the newer review is guaranteed newer (today, no offset)
    const [latest] = await connection`
      INSERT INTO bin_review (reviewed_bin, reviewing_user, reported_state)
      VALUES (
        ${bin}, ${u},
        (SELECT state_id FROM bin_state WHERE state = 'Empty')
      )
      RETURNING bin_rev_id
    `;

    expect(await getLatestBinRevID(DUOMO.lng, DUOMO.lat, "Plastic"))
      .toBe(latest!.bin_rev_id);
  });

  test("picks the review of the requested bin type", async () => {
    const u = await createUser();
    const plastic = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    const glass   = await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");
    await createReview(plastic, u, "Full");
    await createReview(glass, u, "Broken");

    const [plasticRev] = await connection`
      SELECT bin_rev_id FROM bin_review WHERE reviewed_bin = ${plastic}
    `;
    expect(await getLatestBinRevID(DUOMO.lng, DUOMO.lat, "Plastic"))
      .toBe(plasticRev!.bin_rev_id);
  });
});

// ===========================================================================
// searchBinsByType(usr_long, usr_lat, radius, bin_types[])
// Single-type search = pass an array with one element.
// ===========================================================================
describe("searchBinsByType", () => {
  // -------------------------------------------------------------------------
  // Single-element array (the old "single" behaviour)
  // -------------------------------------------------------------------------
  test("a single-element array filters to that one type", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 2000, ["Plastic"]),
    );
    expect(bins.length).toBe(1);
    expect(bins[0]!.type).toBe("Plastic");
  });

  test("returns null when the single requested type has no nearby bin", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");

    expect(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 2000, ["Plastic"]),
    ).toBeNull();
  });

  test("the type filter is case-sensitive", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    expect(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 2000, ["plastic"]),
    ).toBeNull();
  });

  test("distinguishes bins of different types at the same position", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Paper");

    const glass = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 500, ["Glass"]),
    );
    expect(glass.length).toBe(1);
    expect(glass[0]!.type).toBe("Glass");

    const paper = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 500, ["Paper"]),
    );
    expect(paper.length).toBe(1);
    expect(paper[0]!.type).toBe("Paper");
  });

  // -------------------------------------------------------------------------
  // Multi-element array (the old "multiple" behaviour)
  // -------------------------------------------------------------------------
  test("returns bins of every requested type", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createBin(u, 9.193, 45.4641, "Glass");
    await createBin(u, 9.195, 45.4641, "Paper");
    await createBin(u, 9.196, 45.4641, "Batteries");   // not requested

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000,
                             ["Plastic", "Glass", "Paper"]),
    );
    expect(bins.length).toBe(3);
    expect(bins.map((b) => b.type).sort())
      .toEqual(["Glass", "Paper", "Plastic"]);
  });

  test("orders all results by distance across types", async () => {
    const u = await createUser();
    await createBin(u, 9.195, 45.4641, "Plastic"); // ≈ 240 m
    await createBin(u, 9.193, 45.4641, "Glass");   // ≈ 85 m

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000, ["Plastic", "Glass"]),
    );
    expect(bins.length).toBe(2);
    expect(bins[0]!.type).toBe("Glass");           // closer one first
    expect(bins[1]!.type).toBe("Plastic");
    expect(bins[0]!.distance).toBeLessThan(bins[1]!.distance);
  });

  // -------------------------------------------------------------------------
  // Shared edge cases
  // -------------------------------------------------------------------------
  test("returns null for an empty type list", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    expect(await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000, [])).toBeNull();
  });

  test("returns null when none of the types match any nearby bin", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Paper");

    expect(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000, ["Plastic", "Glass"]),
    ).toBeNull();
  });

  test("returns null when a requested type does not exist at all", async () => {
    expect(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 2000, ["DoesNotExist"]),
    ).toBeNull();
  });

  test("ignores unknown types without failing the query", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000,
                             ["Plastic", "DoesNotExist"]),
    );
    expect(bins.length).toBe(1);
    expect(bins[0]!.type).toBe("Plastic");
  });

  test("duplicate types in the list do not duplicate rows", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000,
                             ["Plastic", "Plastic"]),
    );
    expect(bins.length).toBe(1);
  });

  test("respects the radius", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");   // inside
    await createBin(u, ROME.lng,  ROME.lat,  "Glass");     // outside

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 2000, ["Plastic", "Glass"]),
    );
    expect(bins.length).toBe(1);
    expect(bins[0]!.type).toBe("Plastic");
  });

  test("excludes Inactive bins", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");
    await createBin(u, 9.193, 45.4641, "Glass", "Inactive");

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000, ["Plastic", "Glass"]),
    );
    expect(bins.length).toBe(1);
    expect(bins[0]!.type).toBe("Plastic");
  });

  test("returns null when the only nearby bin is Inactive", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Inactive");

    expect(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 2000, ["Plastic"]),
    ).toBeNull();
  });

  test("returns every matching bin in radius, ordered by distance", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");        // center, closest
    await createBin(u, 9.193, 45.4641, "Plastic");              // ≈ 85 m east
    await createBin(u, 9.195, 45.4641, "Plastic");              // ≈ 240 m east
    await createBin(u, 9.193, 45.4641, "Glass");                // wrong type, ignored

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000, ["Plastic"]),
    );
    expect(bins.length).toBe(3);
    expect(bins[0]!.distance).toBeLessThanOrEqual(bins[1]!.distance);
    expect(bins[1]!.distance).toBeLessThanOrEqual(bins[2]!.distance);
    expect(bins.every((b) => b.type === "Plastic")).toBe(true);
  });

  test("returns the full row shape", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");

    const bins = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 2000, ["Glass"]),
    );
    const [bin] = bins;
    expect(bin!.type).toBe("Glass");
    expect(bin!.longitude).toBeCloseTo(DUOMO.lng, 4);
    expect(bin!.latitude).toBeCloseTo(DUOMO.lat, 4);
    expect(typeof bin!.distance).toBe("number");   // ::float, not a string
    expect(bin!.distance).toBeCloseTo(0, 1);       // ≈ 0 m from itself
  });

  // -------------------------------------------------------------------------
  // Cross-checks (replaces the old single vs. multiple consistency tests)
  // -------------------------------------------------------------------------
  test("a single-element call returns the same row as in the multi-element call", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createBin(u, 9.193, 45.4641, "Glass");

    const single = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000, ["Plastic"]),
    );
    const multi = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000, ["Plastic", "Glass"]),
    );

    const plasticInMulti = multi.find((b) => b.type === "Plastic")!;
    expect(single.length).toBe(1);
    expect(single[0]!.longitude).toBeCloseTo(plasticInMulti.longitude, 6);
    expect(single[0]!.latitude).toBeCloseTo(plasticInMulti.latitude, 6);
    expect(single[0]!.distance).toBeCloseTo(plasticInMulti.distance, 4);
  });

  test("when the requested types cover all active bins, agrees with getNearBinsPosition", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createBin(u, 9.193, 45.4641, "Glass");

    const all = expectBins(await getNearBinsPosition(DUOMO.lng, DUOMO.lat, 1000));
    const twoTypes = expectBins(
      await searchBinsByType(DUOMO.lng, DUOMO.lat, 1000, ["Plastic", "Glass"]),
    );

    expect(twoTypes.length).toBe(all.length);
    expect(twoTypes.map((b) => b.type).sort())
      .toEqual(all.map((b) => b.type).sort());

    // Same coordinates and distance for each row.
    for (const a of all) {
      const m = twoTypes.find((b) => b.type === a.type)!;
      expect(m.longitude).toBeCloseTo(a.longitude, 6);
      expect(m.latitude).toBeCloseTo(a.latitude, 6);
      expect(m.distance).toBeCloseTo(a.distance, 4);
    }
  });
});

// ===========================================================================
// getBinData()
// ===========================================================================

describe("getBinData", () => {
  test("returns the public row for a known bin", async () => {
    const alice = await createUser("alice");
    const bin = await createBin(alice, DUOMO.lng, DUOMO.lat, "Plastic");

    const d = await getBinData(bin);
    expect(d).not.toBeNull();
    expect(d!.type).toBe("Plastic");
    expect(d!.username).toBe("alice");
    expect(d!.longitude).toBeCloseTo(DUOMO.lng, 4);
    expect(d!.latitude).toBeCloseTo(DUOMO.lat, 4);
    expect(d!.created_at).toBeInstanceOf(Date);
  });

  test("returns null for an unknown bin (missing destructuring returns [] instead)", async () => {
    expect(await getBinData(9999)).toBeNull();
  });

  test("does not expose email or password", async () => {
    const alice = await createUser("alice");
    const bin = await createBin(alice, DUOMO.lng, DUOMO.lat, "Plastic");

    const d = await getBinData(bin);
    expect(d).not.toHaveProperty("email");
    expect(d).not.toHaveProperty("password");
  });
});

// ===========================================================================
// getBinDetails()
// ===========================================================================

describe("getBinDetails", () => {
  test("returns camelCase aliases, not lowercased ones", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const bin = await createBin(alice, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, bob, "Full");

    const d = await getBinDetails(bin);
    expect(d).not.toBeNull();
    // These fail unless the SQL aliases are double-quoted
    expect(d!.reportingUser).toBe("alice");
    expect(d!.reviewingUser).toBe("bob");
    expect(d!.lastReviewedAt).toBeInstanceOf(Date);
    expect(d!.state).toBe("Full");
    expect(d!.reliable).toBe(true);
    expect(d!.type).toBe("Plastic");
  });

  test("returns null for an unknown bin", async () => {
    expect(await getBinDetails(9999)).toBeNull();
  });

  test("picks the latest review", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full",   10);
    await createReview(bin, u, "Broken",  1);

    expect((await getBinDetails(bin))!.state).toBe("Broken");
  });
});

// ===========================================================================
// getBinRevData()
// ===========================================================================

describe("getBinRevData", () => {
  test("returns the review data for a known review", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const bin = await createBin(alice, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, bob, "Broken");

    const [rev] = await connection`SELECT bin_rev_id FROM bin_review LIMIT 1`;
    const d = await getBinRevData(rev!.bin_rev_id);

    expect(d).not.toBeNull();
    expect(d!.longitude).toBeCloseTo(DUOMO.lng, 4);
    expect(d!.latitude).toBeCloseTo(DUOMO.lat, 4);
    expect(d!.reviewing_user).toBe("bob");
    expect(d!.reported_state).toBe("Broken");
    expect(d!.useful).toBe(1);
    expect(d!.not_useful).toBe(1);
    expect(d!.reliable).toBe(true);
    expect(d!.reviewed_at).toBeInstanceOf(Date);
  });

  test("returns null for an unknown review", async () => {
    expect(await getBinRevData(9999)).toBeNull();
  });

  test("reflects vote counters", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, u, "Full", 0, { useful: 1, notUseful: 5 });

    const [rev] = await connection`SELECT bin_rev_id FROM bin_review LIMIT 1`;
    const d = await getBinRevData(rev!.bin_rev_id);
    expect(d!.useful).toBe(1);
    expect(d!.not_useful).toBe(5);
    expect(d!.reliable).toBe(false);
  });
});

// ###########################################################################
// ## User Related Functions
// ###########################################################################

// ===========================================================================
// reviewUser(title, body, vote, reviewed_user, reviewing_user)
// ===========================================================================
describe("reviewUser", () => {
  test("stores the vote as a fraction and spends one counter", async () => {
    await createUser("alice");
    await createUser("bob");

    // vote is passed as 0-100
    const res = await reviewUser("Great", "Very helpful", 75, "bob", "alice");
    expect(res).toBe("User reviewed successfully!");

    const [row] = await connection`SELECT vote::float AS vote FROM user_review`;
    expect(row!.vote).toBeCloseTo(0.75, 4);
    expect((await counters("alice")).user_reviews).toBe(4);
  });

  test("accepts the maximum vote of 100", async () => {
    await createUser("alice");
    await createUser("bob");

    expect(await reviewUser("Perfect", "10/10", 100, "bob", "alice"))
      .toBe("User reviewed successfully!");
  });

  test("accepts the edge values 0 and 100", async () => {
    await createUser("alice");
    await createUser("bob");

    expect(await reviewUser("low",  "x", 0,   "bob", "alice")).toBe("User reviewed successfully!");
    expect(await reviewUser("high", "x", 100, "bob", "alice")).toBe("User reviewed successfully!");
  });

  test("rounds the vote to 4 decimals", async () => {
    await createUser("alice");
    await createUser("bob");

    await reviewUser("x", "y", 33.333, "bob", "alice"); // 0.33333 -> 0.3333
    const [row] = await connection`SELECT vote::float AS vote FROM user_review`;
    expect(row!.vote).toBeCloseTo(0.3333, 4);
  });

  test("refuses when the daily limit is reached", async () => {
    await createUser("alice", { userReviews: 0 });
    await createUser("bob");

    const res = await reviewUser("x", "y", 50, "bob", "alice");
    expect(res).toBe("You reached your daily limit for users reviews");

    const [r] = await connection`SELECT COUNT(*)::int AS total FROM user_review`;
    expect(r!.total).toBe(0);
    expect((await counters("alice")).user_reviews).toBe(0);
  });

  test("fails when the reviewed user does not exist", async () => {
    await createUser("alice");

    expect(await reviewUser("x", "y", 50, "ghost", "alice")).toBe("Something went wrong");
  });

  test("returns 'No user found' for an unknown reviewing user", async () => {
    await createUser("bob"); // only the reviewed user exists

    const res = await reviewUser("x", "y", 50, "bob", "ghost");
    expect(res).toBe("No user found");

    const [r] = await connection`SELECT COUNT(*)::int AS total FROM user_review`;
    expect(r!.total).toBe(0);
  });

  // --- vote validation --------------------------------------------------
  test("rejects a vote above 100", async () => {
    await createUser("alice");
    await createUser("bob");

    expect(await reviewUser("x", "y", 101, "bob", "alice")).toBe("Invalid vote value");
    expect((await counters("alice")).user_reviews).toBe(5); // not spent
  });

  test("rejects a negative vote", async () => {
    await createUser("alice");
    await createUser("bob");

    expect(await reviewUser("x", "y", -1, "bob", "alice")).toBe("Invalid vote value");
  });

  test("rejects a vote that is not a number", async () => {
    await createUser("alice");
    await createUser("bob");

    expect(await reviewUser("x", "y", NaN,      "bob", "alice")).toBe("Invalid vote value");
    expect(await reviewUser("x", "y", Infinity, "bob", "alice")).toBe("Invalid vote value");
  });

  // --- ordering of checks -----------------------------------------------
  test("validates the vote before looking up the user", async () => {
    // An invalid vote wins over an unknown reviewer.
    expect(await reviewUser("x", "y", 500, "bob", "ghost")).toBe("Invalid vote value");
  });

  test("validates the vote before the self-review check", async () => {
    await createUser("alice");
    expect(await reviewUser("x", "y", 500, "alice", "alice")).toBe("Invalid vote value");
  });

  test("a user can't review themselves", async () => {
    await createUser("alice");

    const res = await reviewUser("x", "y", 50, "alice", "alice");
    expect(res).toBe("Users can't review themselves");

    const [r] = await connection`SELECT COUNT(*)::int AS total FROM user_review`;
    expect(r!.total).toBe(0);
    expect((await counters("alice")).user_reviews).toBe(5); // not spent
  });
});

// ===========================================================================
// registerNewUser(email, username, password, timezone?)
// ===========================================================================
describe("registerNewUser", () => {
  test("creates a user with a hashed password and the lowest rank's limits", async () => {
    const res = await registerNewUser("new@test.com", "newbie", "Passw0rd!");
    expect(res).toBe("User added successfully!");

    const [u] = await connection`
      SELECT t.password, t.new_bins_reported_today AS nb, t.bins_reviewed_today AS br,
             t.users_reviewed_today AS ur, r.rank_name,
             r.daily_new_bins_report AS lim_nb, r.daily_bins_report AS lim_br,
             r.daily_users_review AS lim_ur
      FROM trash_user t JOIN user_rank r ON r.rank_id = t.rank
      WHERE t.username = 'newbie'
    `;
    expect(u!.password).not.toBe("Passw0rd!");
    expect(await Bun.password.verify("Passw0rd!", u!.password)).toBe(true);
    expect(u!.rank_name).toBe("Rifiuto Della Società");
    expect(u!.nb).toBe(u!.lim_nb);
    expect(u!.br).toBe(u!.lim_br);
    expect(u!.ur).toBe(u!.lim_ur);
  });

  test("sets the activation date to today", async () => {
    await registerNewUser("new@test.com", "newbie", "Passw0rd!");
    const [r] = await connection`
      SELECT date_of_activation = CURRENT_DATE AS is_today
      FROM trash_user WHERE username = 'newbie'
    `;
    expect(r!.is_today).toBe(true);
  });

  test("reports every password problem at once", async () => {
    const res = await registerNewUser("a@b.com", "bob", "abc");
    expect(res).toContain("password too short");
    expect(res).toContain("password must contain at least one number");
    expect(res).toContain("password must contain at least one special character");
  });

  test("rejects a password without a special character", async () => {
    const res = await registerNewUser("a@b.com", "bob", "Password123");
    expect(res).toContain("special character");
    expect(res).not.toContain("too short");
  });

  test("rejects an email that is already registered", async () => {
    await createUser("taken"); // creates taken@test.com

    expect(await registerNewUser("taken@test.com", "other", "Passw0rd!"))
      .toContain("email already in use");
  });

  test("rejects a username that is already registered", async () => {
    await createUser("taken");

    expect(await registerNewUser("fresh@test.com", "taken", "Passw0rd!"))
      .toContain("username already in use");
  });

  test("email match is case-insensitive", async () => {
    await createUser("taken");                        // taken@test.com
    expect(await registerNewUser("TAKEN@TEST.COM", "other", "Passw0rd!"))
      .toContain("email already in use");
  });

  test("does not insert anything when validation fails", async () => {
    await registerNewUser("a@b.com", "bob", "abc");
    const [r] = await connection`SELECT COUNT(*)::int AS total FROM trash_user`;
    expect(r!.total).toBe(0);
  });
});

// ===========================================================================
// userLogin(username, password, timezone?)
// ===========================================================================
describe("userLogin", () => {
  test("accepts the correct password", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    expect(await userLogin("alice", "Passw0rd!")).toBe("Auth successfull");
  });

  // UPDATED: the current code returns "Invalid credentials" for both wrong
  // password and unknown user — no user enumeration.
  test("rejects a wrong password with 'Invalid credentials'", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    expect(await userLogin("alice", "wrong")).toBe("Invalid credentials");
  });

  test("rejects an unknown username with 'Invalid credentials'", async () => {
    expect(await userLogin("ghost", "whatever")).toBe("Invalid credentials");
  });

  test("usernames are case sensitive", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    expect(await userLogin("Alice", "Passw0rd!")).toBe("Invalid credentials");
  });
});

// ===========================================================================
// isValidTimezone(tz)
// ===========================================================================
describe("isValidTimezone", () => {
  test("accepts a well-known IANA name", async () => {
    expect(await isValidTimezone("Europe/Rome")).toBe(true);
    expect(await isValidTimezone("America/New_York")).toBe(true);
  });

  test("rejects a malformed name", async () => {
    expect(await isValidTimezone("Not/AZone")).toBe(false);
    expect(await isValidTimezone("")).toBe(false);
  });
});

// ===========================================================================
// resetDailyUserData(username?)
// ===========================================================================
describe("resetDailyUserData", () => {
  async function limits() {
    const [r] = await connection`
      SELECT daily_new_bins_report AS nb, daily_bins_report AS br, daily_users_review AS ur
      FROM user_rank WHERE rank_name = 'Rifiuto Della Società'
    `;
    return r!;
  }

  test("restores the rank limits for a user whose last reset was yesterday", async () => {
    await createUser("alice", { newBins: 0, binReviews: 0, userReviews: 0 });
    await backdateUser("alice", 1);

    expect(await resetDailyUserData()).toBe(1);

    const c = await counters("alice");
    const l = await limits();
    expect([c.new_bins, c.bin_reviews, c.user_reviews]).toEqual([l.nb, l.br, l.ur]);
  });

  test("does not touch a user already reset today", async () => {
    await createUser("alice", { newBins: 3, binReviews: 3, userReviews: 3 });

    expect(await resetDailyUserData()).toBe(0);
    expect((await counters("alice")).new_bins).toBe(3);
  });

  test("is idempotent: a second run changes nothing", async () => {
    await createUser("alice", { newBins: 0 });
    await backdateUser("alice", 1);

    await resetDailyUserData();
    expect(await resetDailyUserData()).toBe(0);
  });

  test("with a username, resets only that user", async () => {
    await createUser("alice", { newBins: 0 });
    await createUser("bob",   { newBins: 0 });
    await backdateUser("alice", 1);
    await backdateUser("bob",   1);

    await resetDailyUserData("alice");

    expect((await counters("alice")).new_bins).toBeGreaterThan(0);
    expect((await counters("bob")).new_bins).toBe(0);
  });

  test("uses each user's own rank limits", async () => {
    await createUser("alice", { newBins: 0 });
    await backdateUser("alice", 1);
    await connection`
      UPDATE trash_user
      SET rank = (SELECT rank_id FROM user_rank WHERE rank_name = 'Re Dei Monnezzari')
      WHERE username = 'alice'
    `;

    await resetDailyUserData("alice");

    const [top] = await connection`
      SELECT daily_new_bins_report AS nb FROM user_rank WHERE rank_name = 'Re Dei Monnezzari'
    `;
    expect((await counters("alice")).new_bins).toBe(top!.nb);
  });

  test("the reset follows the user's own midnight", async () => {
    await createUser("alice", { newBins: 0 });
    await connection`UPDATE trash_user SET user_timezone = 'Pacific/Kiritimati'`;

    // last reset exactly at the start of today in the user's zone: not due
    await connection`
      UPDATE trash_user
      SET last_data_usage_reset =
        date_trunc('day', now() AT TIME ZONE user_timezone) AT TIME ZONE user_timezone
    `;
    expect(await resetDailyUserData()).toBe(0);

    // one second before that midnight: due
    await connection`
      UPDATE trash_user
      SET last_data_usage_reset = last_data_usage_reset - INTERVAL '1 second'
    `;
    expect(await resetDailyUserData()).toBe(1);
  });
});

// ===========================================================================
// computeUserRank(userID)
// ===========================================================================
describe("computeUserRank", () => {
  async function rankOf(userId: number) {
    const [r] = await connection`
      SELECT r.rank_name, r.daily_new_bins_report AS nb, r.daily_bins_report AS br,
             r.daily_users_review AS ur,
             t.new_bins_reported_today AS t_nb, t.bins_reviewed_today AS t_br,
             t.users_reviewed_today AS t_ur
      FROM trash_user t JOIN user_rank r ON r.rank_id = t.rank
      WHERE t.user_id = ${userId}
    `;
    return r!;
  }

  // Inserts a user_review where `reviewed` received a 100% vote
  async function giveFullVote(reviewed: number, reviewer: number) {
    await connection`
      INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
      VALUES ('t', 'b', 1.0, ${reviewed}, ${reviewer})
    `;
  }

  test("a user with no activity stays at the lowest rank (0 pts)", async () => {
    const u = await createUser("alice");
    await computeUserRank(u);
    expect((await rankOf(u)).rank_name).toBe("Rifiuto Della Società");
  });

  test("half of the bins inactive gives 5000 pts: still the lowest rank", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");
    await createBin(u, ROME.lng,  ROME.lat,  "Plastic", "Inactive");

    await computeUserRank(u);
    expect((await rankOf(u)).rank_name).toBe("Rifiuto Della Società");
  });

  test("one active bin (10000 pts) reaches Troll Delle Discariche", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");

    await computeUserRank(u);
    expect((await rankOf(u)).rank_name).toBe("Troll Delle Discariche");
  });

  test("active bin + reliable review (20000 pts) reaches Monnezzaro Jr", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");
    await createReview(bin, u, "Full");

    await computeUserRank(u);
    expect((await rankOf(u)).rank_name).toBe("Monnezzaro Jr");
  });

  test("an unreliable review does not add points", async () => {
    const u = await createUser("alice");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");
    await createReview(bin, u, "Full", 0, { useful: 1, notUseful: 5 });

    await computeUserRank(u);
    expect((await rankOf(u)).rank_name).toBe("Troll Delle Discariche");
  });

  test("all three percentages at 100% (30000 pts) reach Monnezzaro", async () => {
    const u = await createUser("alice");
    const other = await createUser("bob");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");
    await createReview(bin, u, "Full");
    await giveFullVote(u, other);

    await computeUserRank(u);
    expect((await rankOf(u)).rank_name).toBe("Monnezzaro");
  });

  test("seniority bonus pushes a 30000 pts user to Re Dei Monnezzari", async () => {
    // 30000 + 5 years * 1000 * 1.3 = 36500 pts
    const u = await createUser("alice", { yearsActive: 5 });
    const other = await createUser("bob");
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Active");
    await createReview(bin, u, "Full");
    await giveFullVote(u, other);

    await computeUserRank(u);
    expect((await rankOf(u)).rank_name).toBe("Re Dei Monnezzari");
  });

  test("seniority alone is scaled down by the low multiplier", async () => {
    // 0 pts from percentages -> multiplier 0.1 -> 5 * 1000 * 0.1 = 500 pts
    const u = await createUser("alice", { yearsActive: 5 });
    await computeUserRank(u);
    expect((await rankOf(u)).rank_name).toBe("Rifiuto Della Società");
  });

  // UPDATED: computeUserRank now only sets the rank; the counters are
  // restored by resetDailyUserData, not here.
  test("does not touch the daily counters (only the rank changes)", async () => {
    const u = await createUser("alice", { newBins: 1, binReviews: 1, userReviews: 1 });
    await createBin(u);

    await computeUserRank(u);

    const r = await rankOf(u);
    expect(r.rank_name).toBe("Troll Delle Discariche"); // rank changed
    expect(r.t_nb).toBe(1);                              // counters did not
    expect(r.t_br).toBe(1);
    expect(r.t_ur).toBe(1);
  });

  test("returns 'Calculation successful' when the rank is updated", async () => {
    const u = await createUser("alice");
    await createBin(u);

    expect(await computeUserRank(u)).toBe("Calculation successful");
  });

  test("returns 'Calculation failed' for an unknown user", async () => {
    // seniority is undefined → early `return "Calculation failed"`
    expect(await computeUserRank(9999)).toBe("Calculation failed");
  });

  test("bin review feedbacks contribute to the rank (weighted by multiplier)", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    const carol = await createUser("carol");

    // Alice: 1 active bin → (1/1)*100*100 = 10000 pts
    await createBin(alice, DUOMO.lng, DUOMO.lat, "Plastic");

    // Bob reviews alice with vote 0.4999 → 0.4999*100*100 = 4999 pts
    await connection`
      INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
      VALUES ('t', 'b', 0.4999, ${alice}, ${bob})
    `;
    // Base = 10000 + 4999 = 14999 → multiplier = 0.7 (range 12000–18000)

    // Carol creates two bins + reviews so alice has something to feedback on
    // (a voter cannot vote the same review twice, so we need two reviews)
    const carolBin1 = await createBin(carol, ROME.lng, ROME.lat, "Plastic");
    await createReview(carolBin1, carol, "Full");
    const [rev1] = await connection`
      SELECT bin_rev_id FROM bin_review WHERE reviewed_bin = ${carolBin1} LIMIT 1
    `;

    // Alice gives 1 feedback → 14999 + 0.7 = 14999.7 → still Troll (7500–15000)
    await connection`
      INSERT INTO bin_review_feedback (bin_review_id, voter, useful)
      VALUES (${rev1!.bin_rev_id}, ${alice}, true)
    `;

    await computeUserRank(alice);
    expect((await rankOf(alice)).rank_name).toBe("Troll Delle Discariche");

    // Alice gives a 2nd feedback → 14999 + 1.4 = 15000.4 → crosses to Monnezzaro Jr
    const carolBin2 = await createBin(carol, 9.193, 45.4641, "Glass");
    await createReview(carolBin2, carol, "Full");
    const [rev2] = await connection`
      SELECT bin_rev_id FROM bin_review WHERE reviewed_bin = ${carolBin2} LIMIT 1
    `;

    await connection`
      INSERT INTO bin_review_feedback (bin_review_id, voter, useful)
      VALUES (${rev2!.bin_rev_id}, ${alice}, true)
    `;

    await computeUserRank(alice);
    expect((await rankOf(alice)).rank_name).toBe("Monnezzaro Jr");
  });

  test("handles a user with feedback rows without error", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    const bin = await createBin(bob, DUOMO.lng, DUOMO.lat, "Plastic");
    await createReview(bin, bob, "Full");
    const [rev] = await connection`
      SELECT bin_rev_id FROM bin_review WHERE reviewed_bin = ${bin} LIMIT 1
    `;
    await connection`
      INSERT INTO bin_review_feedback (bin_review_id, voter, useful)
      VALUES (${rev!.bin_rev_id}, ${alice}, true)
    `;

    expect(await computeUserRank(alice)).toBe("Calculation successful");
  });
});

// ===========================================================================
// getUserID / getUserRevID / getLatestUserRevID
// ===========================================================================
describe("getUserID", () => {
  test("returns the user_id for a known username", async () => {
    const id = await createUser("alice");
    const found = await getUserID("alice");
    expect(found).not.toBeNull();
    expect(found!.user_id).toBe(id);
  });

  test("returns null for an unknown username", async () => {
    expect(await getUserID("ghost")).toBeNull();
  });
});

describe("getUserRevID", () => {
  test("returns the review ID for the matching timestamp", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    await connection`
      INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
      VALUES ('t', 'b', 0.5, ${bob}, ${alice})
    `;

    const [rev] = await connection`SELECT user_rev_id, date_time FROM user_review LIMIT 1`;
    expect(await getUserRevID("bob", "alice", rev.date_time)).toBe(rev.user_rev_id);
  });

  test("returns null when the reviewing user does not exist", async () => {
    await createUser("bob");
    expect(await getUserRevID("bob", "ghost", new Date())).toBeNull();
  });

  test("returns null when date_time does not match any review", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    await connection`
      INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
      VALUES ('t', 'b', 0.5, ${bob}, ${alice})
    `;

    const longAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
    expect(await getUserRevID("bob", "alice", longAgo)).toBeNull();
  });
});

describe("getLatestUserRevID", () => {
  test("returns null when the user does not exist", async () => {
    expect(await getLatestUserRevID("ghost")).toBeNull();
  });

  test("returns null when the user has no reviews", async () => {
    await createUser("bob");
    expect(await getLatestUserRevID("bob")).toBeNull();
  });

  test("returns the most recent review ID", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    await connection`
      INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
      VALUES ('old', 'b', 0.5, ${bob}, ${alice})
    `;
    const [newer] = await connection`
      INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
      VALUES ('new', 'b', 0.5, ${bob}, ${alice})
      RETURNING user_rev_id
    `;

    expect(await getLatestUserRevID("bob")).toBe(newer!.user_rev_id);
  });
});

// ===========================================================================
// getUserPublicData()
// ===========================================================================

describe("getUserPublicData", () => {
  test("returns username + rank for a known user", async () => {
    const id = await createUser("alice");

    const u = await getUserPublicData(id);
    expect(u).not.toBeNull();
    expect(u!.username).toBe("alice");
    expect(u!.rank_name).toBe("Rifiuto Della Società");
  });

  test("returns null for an unknown user", async () => {
    expect(await getUserPublicData(9999)).toBeNull();
  });

  test("does not expose email or password", async () => {
    const id = await createUser("alice");
    const u = await getUserPublicData(id);
    expect(u).not.toHaveProperty("email");
    expect(u).not.toHaveProperty("password");
  });
});

// ===========================================================================
// getUserDataSelf()
// ===========================================================================

describe("getUserDataSelf", () => {
  test("returns the self-view data with the current counters", async () => {
    const id = await createUser("alice", { newBins: 3, binReviews: 2, userReviews: 4 });

    const u = await getUserDataSelf(id);
    expect(u).not.toBeNull();
    expect(u!.username).toBe("alice");
    expect(u!.email).toBe("alice@test.com");
    expect(u!.rank_name).toBe("Rifiuto Della Società");
    expect(u!.new_bins_reported_today).toBe(3);
    expect(u!.bins_reviewed_today).toBe(2);
    expect(u!.users_reviewed_today).toBe(4);
  });

  test("returns null for an unknown user", async () => {
    expect(await getUserDataSelf(9999)).toBeNull();
  });

  test("does not expose password or role", async () => {
    const id = await createUser("alice");
    const u = await getUserDataSelf(id);
    expect(u).not.toHaveProperty("password");
    expect(u).not.toHaveProperty("role");
    expect(u).not.toHaveProperty("last_data_usage_reset");
    expect(u).not.toHaveProperty("user_timezone");
  });
});

// ===========================================================================
// getUserRevData()
// ===========================================================================

describe("getUserRevData", () => {
  test("returns the review with a numeric vote_percent (not a string)", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    const [rev] = await connection`
      INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
      VALUES ('Great', 'Helpful', 0.75, ${bob}, ${alice})
      RETURNING user_rev_id
    `;

    const d = await getUserRevData(rev!.user_rev_id);
    expect(d).not.toBeNull();
    expect(d!.title).toBe("Great");
    expect(d!.body).toBe("Helpful");
    // Without ::float, `vote * 100` returns numeric → string "75.0000"
    expect(typeof d!.vote_percent).toBe("number");
    expect(d!.vote_percent).toBeCloseTo(75, 2);
    expect(d!.date_time).toBeInstanceOf(Date);
    expect(d!.reviewed_username).toBe("bob");
    expect(d!.reviewing_username).toBe("alice");
  });

  test("returns null for an unknown review", async () => {
    expect(await getUserRevData(9999)).toBeNull();
  });

  test("resolves both usernames via JOIN", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    const [rev] = await connection`
      INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
      VALUES ('t', 'b', 0.5, ${bob}, ${alice})
      RETURNING user_rev_id
    `;

    const d = await getUserRevData(rev!.user_rev_id);
    expect(typeof d!.reviewed_username).toBe("string");
    expect(typeof d!.reviewing_username).toBe("string");
    expect(d!.reviewed_username).toBe("bob");
    expect(d!.reviewing_username).toBe("alice");
  });
});

// ###########################################################################
// ## Timezone Related Functions
// ###########################################################################

// ===========================================================================
// updateUserTimezone(username, timezone)
// ===========================================================================
describe("timezone", () => {
  test("new users get the default timezone", async () => {
    await registerNewUser("a@test.com", "alice", "Passw0rd!");
    expect(await userTimezone("alice")).toBe("Europe/Rome");
  });

  test("registration stores a valid timezone", async () => {
    await registerNewUser("a@test.com", "alice", "Passw0rd!", "America/New_York");
    expect(await userTimezone("alice")).toBe("America/New_York");
  });

  test("registration falls back to the default for an invalid timezone", async () => {
    const res = await registerNewUser("a@test.com", "alice", "Passw0rd!", "Not/AZone");
    expect(res).toBe("User added successfully!"); // an invalid zone does not block registration
    expect(await userTimezone("alice")).toBe("Europe/Rome");
  });

  test("updates the timezone", async () => {
    await createUser("alice");

    expect(await updateUserTimezone("alice", "Asia/Tokyo")).toBe("Timezone updated");
    expect(await userTimezone("alice")).toBe("Asia/Tokyo");
  });

  test("rejects an invalid timezone and keeps the old one", async () => {
    await createUser("alice");

    expect(await updateUserTimezone("alice", "Not/AZone")).toBe("Invalid timezone");
    expect(await userTimezone("alice")).toBe("Europe/Rome");
  });

  test("reports unchanged and unknown users", async () => {
    await createUser("alice");

    expect(await updateUserTimezone("alice", "Europe/Rome")).toBe("Timezone unchanged");
    expect(await updateUserTimezone("ghost", "Asia/Tokyo")).toBe("No user found");
  });

  test("a change does not give a free reset", async () => {
    await createUser("alice", { newBins: 0 });

    await updateUserTimezone("alice", "Pacific/Honolulu");
    expect(await resetDailyUserData()).toBe(0);
    expect((await counters("alice")).new_bins).toBe(0);
  });

  test("a change settles a pending reset under the old zone first", async () => {
    await createUser("alice", { newBins: 0 });
    await backdateUser("alice", 1);

    await updateUserTimezone("alice", "Asia/Tokyo");
    expect((await counters("alice")).new_bins).toBeGreaterThan(0);
  });

  test("login stores the timezone only after a correct password", async () => {
    await createUser("alice", { password: "Passw0rd!" });

    await userLogin("alice", "wrong",      "Asia/Tokyo");
    expect(await userTimezone("alice")).toBe("Europe/Rome");

    await userLogin("alice", "Passw0rd!", "Asia/Tokyo");
    expect(await userTimezone("alice")).toBe("Asia/Tokyo");
  });

  test("login still works with no timezone", async () => {
    await createUser("alice", { password: "Passw0rd!" });
    expect(await userLogin("alice", "Passw0rd!")).toBe("Auth successfull");
  });
});

// ===========================================================================
// startUserRequest(username, timezone?)
// ===========================================================================
describe("startUserRequest", () => {
  test("resets a due user even without a timezone", async () => {
    await createUser("alice", { newBins: 0 });
    await backdateUser("alice", 1);

    await startUserRequest("alice");
    expect((await counters("alice")).new_bins).toBeGreaterThan(0);
  });

  test("applies a new timezone and resets under the old one first", async () => {
    await createUser("alice", { newBins: 0 });
    await backdateUser("alice", 1);

    await startUserRequest("alice", "Asia/Tokyo");

    expect(await userTimezone("alice")).toBe("Asia/Tokyo");
    expect((await counters("alice")).new_bins).toBeGreaterThan(0);
  });

  test("an invalid timezone is ignored and the reset still runs", async () => {
    await createUser("alice", { newBins: 0 });
    await backdateUser("alice", 1);

    await startUserRequest("alice", "Not/AZone");

    expect(await userTimezone("alice")).toBe("Europe/Rome");
    expect((await counters("alice")).new_bins).toBeGreaterThan(0);
  });

  test("does nothing harmful for a user who is not due", async () => {
    await createUser("alice", { newBins: 2 });

    await startUserRequest("alice", "Europe/Rome");
    expect((await counters("alice")).new_bins).toBe(2);
  });
});

// ===========================================================================
// Still stubs
// ===========================================================================
describe("not implemented yet", () => {
  (test.todo as any)("getBinData returns the public data of a requested bin");
  (test.todo as any)("getBinRevData returns the public data of a requested bin review");
  (test.todo as any)("bins search with filters");
});

// ###########################################################################
// ## Session Related Functions
// ###########################################################################

// ===========================================================================
// createSession(userId)
// ===========================================================================
describe("createSession", () => {
  test("returns a UUID token and an expiry ~7 days in the future", async () => {
    const userId = await createUser("alice");
    const before = Date.now();
    const session = await createSession(userId);
    const after = Date.now();

    expect(typeof session.token).toBe("string");
    expect(session.token).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    expect(session.expiresAt).toBeInstanceOf(Date);
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    expect(session.expiresAt.getTime() - before).toBeGreaterThanOrEqual(sevenDays - 5000);
    expect(session.expiresAt.getTime() - after).toBeLessThanOrEqual(sevenDays + 5000);
  });

  test("stores the SHA-256 hash, not the raw token", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);

    // The raw token must NOT be present in the table
    const rows = await connection`
      SELECT 1 FROM user_session WHERE token_hash = ${session.token}
    `;
    expect(rows.length).toBe(0);

    // The stored hash is 64 hex chars (SHA-256), not a 36-char UUID
    const [row] = await connection`
      SELECT LENGTH(token_hash) AS len FROM user_session LIMIT 1
    `;
    expect(row!.len).toBe(64);
  });

  test("two sessions for the same user get different tokens", async () => {
    const userId = await createUser("alice");
    const a = await createSession(userId);
    const b = await createSession(userId);
    expect(a.token).not.toBe(b.token);
  });

  test("fails with a foreign-key error for a nonexistent user", async () => {
    await expect(createSession(9999)).rejects.toThrow();
  });
});

// ===========================================================================
// getSessionUser(token)
// ===========================================================================
describe("getSessionUser", () => {
  test("returns the full AuthUser for a valid token", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);

    const user = await getSessionUser(session.token);
    expect(user).not.toBeNull();
    expect(user!.id).toBe(userId);
    expect(user!.username).toBe("alice");
    expect(user!.email).toBe("alice@test.com");
    expect(user!.role).toBe("Registered User");
    expect(user!.rank_name).toBe("Rifiuto Della Società");
  });

  test("returns the correct user for each token (no cross-user mix-up)", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    const aliceSession = await createSession(alice);
    const bobSession   = await createSession(bob);

    expect((await getSessionUser(aliceSession.token))!.id).toBe(alice);
    expect((await getSessionUser(bobSession.token))!.id).toBe(bob);
  });

  test("returns all fields with the right runtime types", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);
    const user = await getSessionUser(session.token);

    expect(typeof user!.id).toBe("number");
    expect(typeof user!.username).toBe("string");
    expect(typeof user!.email).toBe("string");
    expect(typeof user!.role).toBe("string");
    expect(typeof user!.rank_name).toBe("string");
  });

  test("returns null for an unknown token", async () => {
    expect(await getSessionUser("00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  test("returns null for an empty token", async () => {
    expect(await getSessionUser("")).toBeNull();
  });

  test("does not accept the stored hash as a token (double-hash mismatch)", async () => {
    // Using the DB's stored hash as if it were the raw token should NOT work —
    // getSessionUser hashes it again and the lookup misses.
    const userId = await createUser("alice");
    await createSession(userId);

    const [row] = await connection`SELECT token_hash FROM user_session LIMIT 1`;
    expect(await getSessionUser(row!.token_hash)).toBeNull();
  });

  test("returns null after the session expires", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);
    await backdateUserSessions("alice", 1);

    expect(await getSessionUser(session.token)).toBeNull();
  });

  test("returns null after the session is revoked", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);
    await revokeUserSessions("alice");

    expect(await getSessionUser(session.token)).toBeNull();
  });

  test("reflects the current role, not the one at session creation", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);

    await connection`
      UPDATE trash_user
      SET role = (SELECT role_id FROM user_role WHERE role = 'Admin')
      WHERE user_id = ${userId}
    `;

    const user = await getSessionUser(session.token);
    expect(user!.role).toBe("Admin");
  });

  test("reflects the current rank, not the one at session creation", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);

    await connection`
      UPDATE trash_user
      SET rank = (SELECT rank_id FROM user_rank WHERE rank_name = 'Re Dei Monnezzari')
      WHERE user_id = ${userId}
    `;

    const user = await getSessionUser(session.token);
    expect(user!.rank_name).toBe("Re Dei Monnezzari");
  });

  test("deleting the user cascades to their sessions", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);

    await connection`DELETE FROM trash_user WHERE user_id = ${userId}`;

    const [row] = await connection`SELECT COUNT(*)::int AS total FROM user_session`;
    expect(row!.total).toBe(0);
    expect(await getSessionUser(session.token)).toBeNull();
  });
});

// ===========================================================================
// deleteSession(token)
// ===========================================================================
describe("deleteSession", () => {
  test("removes the session — the token no longer works", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);

    expect(await getSessionUser(session.token)).not.toBeNull();

    await deleteSession(session.token);

    expect(await getSessionUser(session.token)).toBeNull();
  });

  test("does not remove other sessions", async () => {
    const userId = await createUser("alice");
    const a = await createSession(userId);
    const b = await createSession(userId);

    await deleteSession(a.token);

    expect(await getSessionUser(a.token)).toBeNull();
    expect(await getSessionUser(b.token)).not.toBeNull();
  });

  test("is idempotent — deleting a nonexistent token does not throw", async () => {
    await expect(
      deleteSession("00000000-0000-0000-0000-000000000000"),
    ).resolves.toBeUndefined();
  });
});

// ===========================================================================
// deleteExpiredSessions()
// ===========================================================================
describe("deleteExpiredSessions", () => {
  test("removes only expired sessions, keeps valid ones", async () => {
    const alice = await createUser("alice");
    const bob   = await createUser("bob");
    const aliceSession = await createSession(alice);
    const bobSession   = await createSession(bob);

    await backdateUserSessions("alice", 1);   // alice's session expires_at is now in the past

    await deleteExpiredSessions();

    expect(await getSessionUser(aliceSession.token)).toBeNull();   // gone
    expect(await getSessionUser(bobSession.token)).not.toBeNull(); // kept
  });

  test("is a no-op when nothing is expired", async () => {
    const userId = await createUser("alice");
    const session = await createSession(userId);

    await deleteExpiredSessions();

    expect(await getSessionUser(session.token)).not.toBeNull();
  });

  test("actually deletes the rows from the table, not just filters them", async () => {
    const userId = await createUser("alice");
    await createSession(userId);
    await backdateUserSessions("alice", 1);

    await deleteExpiredSessions();

    const [row] = await connection`SELECT COUNT(*)::int AS total FROM user_session`;
    expect(row!.total).toBe(0);
  });
});

// ===========================================================================
// getUserAuthByUsername(username)
// ===========================================================================
describe("getUserAuthByUsername", () => {
  test("returns the full AuthUser for an existing user", async () => {
    const userId = await createUser("alice");

    const user = await getUserAuthByUsername("alice");
    expect(user).not.toBeNull();
    expect(user!.id).toBe(userId);
    expect(user!.username).toBe("alice");
    expect(user!.email).toBe("alice@test.com");
    expect(user!.role).toBe("Registered User");
    expect(user!.rank_name).toBe("Rifiuto Della Società");
  });

  test("returns null for an unknown username", async () => {
    expect(await getUserAuthByUsername("ghost")).toBeNull();
  });

  test("reflects the current role after promotion to Admin", async () => {
    const userId = await createUser("alice");
    await connection`
      UPDATE trash_user
      SET role = (SELECT role_id FROM user_role WHERE role = 'Admin')
      WHERE user_id = ${userId}
    `;

    expect((await getUserAuthByUsername("alice"))!.role).toBe("Admin");
  });

  test("reflects the current rank after promotion", async () => {
    const userId = await createUser("alice");
    await connection`
      UPDATE trash_user
      SET rank = (SELECT rank_id FROM user_rank WHERE rank_name = 'Monnezzaro')
      WHERE user_id = ${userId}
    `;

    expect((await getUserAuthByUsername("alice"))!.rank_name).toBe("Monnezzaro");
  });
});
