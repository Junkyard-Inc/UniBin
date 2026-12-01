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
} from '../db';

useCleanDb();

const DUOMO = { lng: 9.1919, lat: 45.4641 };
const ROME  = { lng: 12.4964, lat: 41.9028 };

// ---------------------------------------------------------------------------
// Local helpers (only the queries the tests need; nothing is exported from helpers.ts)
// ---------------------------------------------------------------------------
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

// ===========================================================================
// reportNewBin(longitude, latitude, state, type, reporting_user)
// ===========================================================================
describe("reportNewBin", () => {
  test("inserts an Active bin, a first review, and spends one of each counter", async () => {
    await createUser("alice"); // counters: 5 / 5 / 5

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(res).toBe("New trashbin added successfully!");

    expect(await binCount()).toBe(1);
    expect(await reviewCount()).toBe(1);

    const [bin] = await connection`
      SELECT bs.status FROM trashbin b JOIN bin_status bs ON bs.status_id = b.status
    `;
    expect(bin!.status).toBe("Active");

    const c = await counters("alice");
    expect(c.new_bins).toBe(4);
    expect(c.bin_reviews).toBe(4);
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

  // UPDATED: the transaction throws REVIEW_LIMIT_REACHED, which is now mapped
  // to the specific review-limit message (not the generic "Something went wrong").
  test("inserts nothing when the review limit is reached", async () => {
    await createUser("alice", { binReviews: 0 });

    const res = await reportNewBin(DUOMO.lng, DUOMO.lat, "Full", "Plastic", "alice");
    expect(res).toBe("You reached your daily limit for bins reviews");
    expect(await binCount()).toBe(0);
    expect(await reviewCount()).toBe(0);

    const c = await counters("alice");
    expect(c.new_bins).toBe(5);    // not spent
    expect(c.bin_reviews).toBe(0);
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

  test("refuses when binReviews is insufficient", async () => {
    await createUser("alice", { binReviews: 1 }); // newBins stays at 5
    const res = await reportGroupOfBins(
      DUOMO.lng, DUOMO.lat,
      ["Full", "Empty"],
      ["Plastic", "Glass"],
      "alice",
    );
    expect(res).toBe("Not enough daily reports left for this group");
    expect(await binCount()).toBe(0);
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
    expect(c.bin_reviews).toBe(3);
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
    expect(c.bin_reviews).toBe(4);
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
  test("inserts a review with the reported state and spends one counter", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "alice", "Broken");
    expect(res).toBe("Trashbin reviewed successfully!");

    const [row] = await connection`
      SELECT s.state FROM bin_review r
      JOIN bin_state s ON s.state_id = r.reported_state
    `;
    expect(row!.state).toBe("Broken");
    expect((await counters("alice")).bin_reviews).toBe(4);
  });

  test("refuses when the daily limit is reached", async () => {
    const u = await createUser("alice", { binReviews: 0 });
    await createBin(u);

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "alice", "Full");
    expect(res).toBe("You reached your daily limit for bins reviews");
    expect(await reviewCount()).toBe(0);
  });

  test("fails when no bin exists at that position", async () => {
    await createUser("alice");

    const res = await reviewBin(ROME.lng, ROME.lat, "Plastic", "alice", "Full");
    expect(res).toBe("Something went wrong");
    expect(await reviewCount()).toBe(0);
  });

  test("picks the bin of the requested type when two share a position", async () => {
    const u = await createUser("alice");
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");
    const glass = await createBin(u, DUOMO.lng, DUOMO.lat, "Glass");

    await reviewBin(DUOMO.lng, DUOMO.lat, "Glass", "alice", "Full");

    const [row] = await connection`SELECT reviewed_bin FROM bin_review`;
    expect(row!.reviewed_bin).toBe(glass);
  });

  test("returns 'No user found' for an unknown reviewing user", async () => {
    const u = await createUser("alice");
    await createBin(u); // bin exists, only the user is missing

    const res = await reviewBin(DUOMO.lng, DUOMO.lat, "Plastic", "ghost", "Full");
    expect(res).toBe("No user found");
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

    const bins = await getNearBinsPosition(DUOMO.lng, DUOMO.lat, 2000);
    expect(bins.length).toBe(1);
    expect(bins[0]!.latitude).toBeCloseTo(DUOMO.lat, 4);
    expect(bins[0]!.longitude).toBeCloseTo(DUOMO.lng, 4);
  });

  test("orders results by distance", async () => {
    const u = await createUser();
    await createBin(u, 9.193, 45.4641);       // ≈ 85 m east of Duomo
    await createBin(u, DUOMO.lng, DUOMO.lat); // at the center

    const bins = await getNearBinsPosition(DUOMO.lng, DUOMO.lat, 1000);
    expect(bins.length).toBe(2);
    expect(bins[0]!.distance_m).toBeLessThan(bins[1]!.distance_m);
  });

  test("returns an empty array when nothing is nearby", async () => {
    expect(await getNearBinsPosition(0, 0, 1000)).toEqual([]);
  });

  test("does not return Inactive bins", async () => {
    const u = await createUser();
    await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic", "Inactive");

    const bins = await getNearBinsPosition(DUOMO.lng, DUOMO.lat, 2000);
    expect(bins.length).toBe(0);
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
    expect(found.bin_id).toBe(bin);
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
    expect(found.bin_id).toBe(glass);
  });

  test("treats a position within 1 m as the same bin", async () => {
    const u = await createUser();
    const bin = await createBin(u, DUOMO.lng, DUOMO.lat, "Plastic");

    const found = await getBinID(DUOMO.lng, DUOMO.lat + 0.000004, "Plastic");
    expect(found.bin_id).toBe(bin);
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
// Still stubs
// ===========================================================================
describe("not implemented yet", () => {
  (test.todo as any)("getBinData returns the public data of a requested bin");
  (test.todo as any)("getBinRevData returns the public data of a requested bin review");
  (test.todo as any)("bins search with filters");
});
