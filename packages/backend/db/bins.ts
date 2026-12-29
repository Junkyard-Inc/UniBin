//####################################################################################################################################
//------------------------------------------------## Bin Related Functions ##---------------------------------------------------------
//####################################################################################################################################
//WARN: PAY ATTENTION to SQL Injections

import { connection, type Db } from "./connection"
import { bin_radius } from "./constants"
import { type NearBin } from "./types";
import { computeUserRank, getUserID } from "./users"

// This function must check the user's daily limits then it should let the user insert the record into the db
export async function reportNewBin(longitude: number, latitude: number, state: string, type: string, reporting_user: string) {

  const [check] = await connection`
    SELECT new_bins_reported_today
    FROM trash_user
    WHERE username=${reporting_user}
  `;
  let advice = "empty";
  if (!check) {
    advice = "No user found";
  } else if (check.new_bins_reported_today <= 0) {
    advice = "You reached your daily limit for new bins report";
  } else {
    const bin = await getBinID(longitude, latitude, type);
    if (!bin) { // bin does not exist
      try {
        await connection.begin(async (tx) => {
          const [newBin] = await tx`
            INSERT INTO trashbin (location, type, status, reporting_user)
            SELECT
              ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
              (SELECT type_id FROM bin_type WHERE type=${type}),
              (SELECT status_id FROM bin_status WHERE status='Active'),
              (SELECT user_id FROM trash_user WHERE username=${reporting_user})
            RETURNING bin_id
          `;
          if (!newBin) throw new Error("Nothing was inserted");

          // first review: does not spend one review counter
          await insertBinReview(tx, newBin.bin_id, reporting_user, state, false);

          // spends one new-bin counter
          const [spent] = await tx`
            UPDATE trash_user
            SET new_bins_reported_today = new_bins_reported_today - 1
            WHERE username=${reporting_user} AND new_bins_reported_today > 0
            RETURNING user_id
          `;
          if (!spent) throw new Error("NEW_BIN_LIMIT_REACHED");
        });
        advice = "New trashbin added successfully!";
      } catch (e: any) {
        if (e.message === "NEW_BIN_LIMIT_REACHED") {
          advice = "You reached your daily limit for new bins report";
        } else if (e.message === "REVIEW_LIMIT_REACHED") {
          advice = "You reached your daily limit for bins reviews";
        } else {
          console.error("Report new bin failed:", e);
          advice = "Something went wrong";
        }
      }
    } else { // Bin exists but is inactive
      //checking first if the bin is already in the db with status "Inactive"
      const [binStat] = await connection`
        SELECT bs.status
        FROM trashbin bn
        JOIN bin_status bs ON bs.status_id = bn.status
        WHERE bn.bin_id = ${bin.bin_id}
      `;

      if (binStat.status === "Inactive") { // TODO: how do I handle Removed by Admin?
        try {
          await connection`
            UPDATE trashbin
            SET status = (SELECT status_id FROM bin_status WHERE status = 'Active')
            WHERE bin_id = ${bin.bin_id}
            `;
          advice = "Trashbin reactivated";
        } catch (e) {
          console.error("Report new bin failed:", e);
          advice = "Something went wrong";
        }
      } else { // Bin already exists and is active
        advice = "Trashbin already exists";
      }
    }
  }
  return advice;
}

//WARN: Still very experimental needs ATTENTION
// This function lets a user report multiple bins in the same position
export async function reportGroupOfBins(longitude: number, latitude: number, states: string[], types: string[], reporting_user: string) {
  if (states.length !== types.length) {
    return "states array does not match types array length";
  }
  if (types.length === 0) {
    return "Array length not valid";
  }
  // Same type at the same position is the same bin, so it can't appear twice
  if (new Set(types).size !== types.length) {
    return "Duplicate bin types in the same position";
  }

  // Refuse the whole group up front if the user can't afford it
  const [check] = await connection`
    SELECT new_bins_reported_today AS new_bins
    FROM trash_user
    WHERE username = ${reporting_user}
  `;
  if (!check) {
    return "No user found";
  }
  if (check.new_bins < types.length) {
    return "Not enough daily reports left for this group";
  }

  let added = 0;
  let reactivated = 0;
  let existing = 0;

  for (let i = 0; i < types.length; i++) {
    const res = await reportNewBin(longitude, latitude, states[i]!, types[i]!, reporting_user);

    if (res === "New trashbin added successfully!") {
      added++;
    } else if (res === "Trashbin reactivated") {
      reactivated++;
    } else if (res === "Trashbin already exists") {
      existing++; // not an error, keep going
    } else {
      return `Stopped at bin ${i + 1} (${types[i]}): ${res}. ${added + reactivated} bin(s) before it were saved.`;
    }
  }

  return `Group reported: ${added} added, ${reactivated} reactivated, ${existing} already existed`;
}

// This function must check first the user's daily limits, second if the user is near the bin and then if that is true it should insert the record into the db
export async function reviewBin(bin_long: number, bin_lat: number, type: string, reviewing_user: string, reported_state: string) {
  const bin = await getBinID(bin_long, bin_lat, type);
  if (!bin) return "Cannot find bin";

  const [check] = await connection`
    SELECT bins_reviewed_today FROM trash_user WHERE username=${reviewing_user}
  `;
  if (!check) return "No user found";

  const same_state = await getBinState(bin.bin_id);
  if (!same_state) return "Cannot find latest bin state";

  // Same state as the latest review: upvote instead of inserting
  if (same_state === reported_state) {
    // Fetch the latest review + the author's username in one query.
    const [latestRev] = await connection`
      SELECT br.bin_rev_id,
             br.reviewed_at,
             u.username AS author
      FROM bin_review br
      JOIN trash_user u ON u.user_id = br.reviewing_user
      WHERE br.reviewed_bin = ${bin.bin_id}
      ORDER BY br.reviewed_at DESC, br.bin_rev_id DESC
      LIMIT 1
    `;
    if (!latestRev) return "Cannot find latest bin review";

    // You can't upvote your own review, give a clearer message than
    // reviewFeedback's generic "User already voted, or not allowed".
    if (latestRev.author === reviewing_user) {
      return "You already reported this state";
    }

    const feedback = await reviewFeedback(bin_long, bin_lat, type, latestRev.author,reviewing_user,true,latestRev.reviewed_at);
    // reviewFeedback returns "Vote registered" on success, or one of its
    // own messages (rate limit, not allowed, etc.) — pass them through.
    if (feedback === "Vote registered") return "Trashbin state confirmed";
    return feedback;
  }

  // Different state (same_state !== reported_state): insert a new review
  if (!check) return "No user found";
  if (check.bins_reviewed_today <= 0) return "You reached your daily limit for bins reviews";

  try {
    await connection.begin((tx) => insertBinReview(tx, bin.bin_id, reviewing_user, reported_state, true));
    return "Trashbin reviewed successfully!";
  } catch (e: any) {
    if (e.message === "REVIEW_LIMIT_REACHED") return "You reached your daily limit for bins reviews";
    console.error("Review bin failed:", e);
    return "Something went wrong";
  }
}

// Does the writes and throws on any problem.
// The caller decides the transaction.
// Heper function used in reviewBin() and reportNewBin()
async function insertBinReview(db: Db, binId: number, reviewing_user: string, reported_state: string, decrease_usage: boolean) {
  const [review] = await db`
    INSERT INTO bin_review (reviewed_bin, reviewing_user, reported_state)
    SELECT
      ${binId}::int,
      (SELECT user_id FROM trash_user WHERE username=${reviewing_user}),
      (SELECT state_id FROM bin_state WHERE state=${reported_state})
    RETURNING bin_rev_id
  `;
  if (!review) throw new Error("Review was not inserted");

  if (decrease_usage) {
    const [spent] = await db`
      UPDATE trash_user
      SET bins_reviewed_today = bins_reviewed_today - 1
      WHERE username=${reviewing_user} AND bins_reviewed_today > 0
      RETURNING user_id
      `;
    if (!spent) throw new Error("REVIEW_LIMIT_REACHED");
  }
}

// TODO: The user can only vote a review once (should the user need to change its vote?)
// Increase the "useful\not_useful" counters of a given bin review
// if 'vote' is true the user found the review useful, otherwise if 'vote' is false the user found the review not useful
export async function reviewFeedback(bin_long: number, bin_lat: number, bin_type: string, author: string, voter: string, vote: boolean, date_time: Date) {
  const revId = await getBinRevID(bin_long, bin_lat, bin_type, author, date_time);
    if (revId === null) {
      return "Review not found";
    }

    let authorId: number;
  try {
      // Transaction aware query execution
      authorId = await connection.begin(async (tx) => {

        // The user can give one feedback every minute, this process is used to slown down spam
        const [check] = await tx`
          SELECT (submitted_at < now() - INTERVAL '1 minute') AS can_vote -- Is older than one minute?
          FROM bin_review_feedback
          WHERE voter = (SELECT user_id FROM trash_user WHERE username = ${voter})
          ORDER BY submitted_at DESC
          LIMIT 1
        `;
        // We don't check if the query returns nothing, because that would mean that the user never gave a feedback
        if (check && !check.can_vote) {
          throw new Error("FEEDBACK_TOO_SOON");
        }

        const [feedback] = await tx`
          INSERT INTO bin_review_feedback (bin_review_id, voter, useful)
          SELECT ${revId}::int, u.user_id, ${vote}::boolean
          FROM trash_user u
          WHERE u.username = ${voter}
            AND u.user_id <> (SELECT reviewing_user FROM bin_review WHERE bin_rev_id = ${revId})
          ON CONFLICT (bin_review_id, voter) DO NOTHING
          RETURNING voter
        `;
        if (!feedback) {
          throw new Error("NOT_ALLOWED");
        }

        const [updated] = await tx`
          UPDATE bin_review
          SET useful = useful + (CASE WHEN ${vote}::boolean THEN 1 ELSE 0 END),
              not_useful = not_useful + (CASE WHEN ${vote}::boolean THEN 0 ELSE 1 END)
          WHERE bin_rev_id = ${revId}
          RETURNING reviewing_user
        `;
        if (!updated) {
          throw new Error("Unable to update feedback counter");
        }
        return updated.reviewing_user;
      });
    } catch (e: any) {
      if (e.message === "NOT_ALLOWED") {
        return "User already voted, or not allowed";
      }
      if (e.message === "FEEDBACK_TOO_SOON") {
        return "User already gave a feedback less than one minute ago";
      }
      console.error("Vote failed:", e);
      return "Unable to update useful counter";
    }

    // After the commit: a rank error must not undo the vote
    try {
      await computeUserRank(authorId);
    } catch (e) {
      console.error("Rank update failed:", e);
    }
    return "Vote registered";
}

/* Increase the "not useful counter" of a given bin review
export async function notUsefulBinRev(bin_long: number, bin_lat: number, bin_type: string, voter: string, date_time: Date) {
  const revId = await getBinRevID(bin_long, bin_lat, bin_type, voter, date_time);
  if (revId === null) {
    return "Review not found";
  }

  const [feedback] = await connection`
    INSERT INTO bin_review_feedback(bin_review_id, voter, useful)
    SELECT ${revId}::int, u.user_id, false
    FROM trash_user u
    WHERE u.username = ${voter}
      AND u.user_id <> (SELECT reviewing_user FROM bin_review WHERE bin_rev_id = ${revId}) -- Checks if user is trying to vote its own review
    ON CONFLICT (bin_review_id, voter) DO NOTHING -- Checks if user is trying to vote twice on the same review
    RETURNING voter
  `;
  if (!feedback) {
    return "User already voted, or not allowed";
  }

  const [update_fb] = await connection`
    UPDATE bin_review SET not_useful = not_useful + 1
    WHERE bin_rev_id = ${revId}
    RETURNING reviewing_user
  `;

  if (update_fb) {
    try {
      await computeUserRank(update_fb.reviewing_user); // the author's reliability changed
    } catch (e) {
      console.error("Rank update failed:", e);
    }

    return "Vote registered";
  } else {
    await connection`
      DELETE FROM bin_review_feedback
      WHERE bin_review_id = ${revId} AND voter = ${feedback.voter}
    `;
    return "Unable to update not_useful counter"
  }
} */

// This function must "remove" a bin from the db if the latest reported state is
export async function removeBin(bin_long: number, bin_lat: number, type: string) {
  // This query gets the latest review of a given trashbin
  try {
    const bin = await getBinID(bin_long, bin_lat, type);
    if (!bin) {
      throw new Error("Cannot find bin");
    }
    const [rev_bin] = await connection`
      SELECT br.reviewed_bin, br.reliable, bs.state_id, bs.state, br.reviewed_at, (br.reviewed_at < now() - INTERVAL '30 days') AS is_stale
      FROM bin_review br
      JOIN bin_state bs ON bs.state_id = br.reported_state
      WHERE br.reviewed_bin = ${bin.bin_id}
      ORDER BY br.reviewed_at DESC, br.bin_rev_id DESC
      LIMIT 1
    `;
      /*const [rev_bin] = await connection`
        WITH selected_bin AS (
          SELECT bn.bin_id
          FROM trashbin bn
          JOIN bin_type bt ON bt.type_id = bn.type
          WHERE bt.type = ${type} AND ST_DWithin(
            bn.location,
            ST_SetSRID(ST_MakePoint(${bin_long}, ${bin_lat}), 4326)::geography,
            1
          ) -- Gets all the bins in that position and in a radius of one meter
          ORDER BY bn.location <-> ST_SetSRID(ST_MakePoint(${bin_long}, ${bin_lat}), 4326)::geography -- Operand <-> returns the distance between two spatial values
          LIMIT 1
        )
        SELECT br.reviewed_bin, br.reliable, bs.state_id, bs.state, br.reviewed_at, (br.reviewed_at < now() - INTERVAL '30 days') AS is_stale
        FROM bin_review br
        JOIN selected_bin sb ON sb.bin_id = br.reviewed_bin
        JOIN bin_state bs ON bs.state_id = br.reported_state
        ORDER BY br.reviewed_at DESC
        LIMIT 1
      `;*/
      // is_stale is used to check if the review the query found is older than 30 days
    if (!rev_bin) {
      throw new Error("Unable to find bin review");
      //return "An error has occured";
    }
    if (!(rev_bin.is_stale && rev_bin.state === "Removed" && rev_bin.reliable)) {
      //throw new Error("Bin not removed");
      return "Bin not removed";
    }

    const [update] = await connection`
      UPDATE trashbin
      SET status = (SELECT status_id FROM bin_status WHERE status='Inactive')
      WHERE bin_id = ${rev_bin.reviewed_bin}
        AND status = (SELECT status_id FROM bin_status WHERE status = 'Active') -- So that we don't overwrite "Removed by Admin"
      RETURNING bin_id, reporting_user
    `;

    if (!update) {
      //throw new Error("Unable to update trashbin table");
      return "Bin not removed (already inactive or removed by admin)";
    }

    // A rank error must not turn a successful removal into a failure
    try {
      // Getting reporting_user from the update query so that I do not have to make another redundant query
      await computeUserRank(update.reporting_user);
    } catch (e) {
      console.error("Rank update failed:", e);
    }

    return "Removal successful";
  } catch (e) {
    console.error("Bin removal failed: ", e);
    return "Bin removal unsuccessful";
  }
}

// Returns the trashbin ID given specific parameters
export async function getBinID(longitude: number, latitude: number, type: string): Promise<{ bin_id: number } | null> {
  const [bin] = await connection`
    SELECT bn.bin_id
    FROM trashbin bn
    JOIN bin_type bt ON bt.type_id = bn.type
    WHERE bt.type = ${type} AND ST_DWithin(
      bn.location,
      ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
      ${bin_radius}::INT
    ) -- Gets all the bins in that position and in a given radius of bin_radius meters
    ORDER BY bn.location <-> ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography -- Operand <-> returns the distance between two spatial values
    LIMIT 1
  `;
  return bin ?? null;
}

// Returns the bin review ID given specific parameters
export async function getBinRevID(bin_long: number, bin_lat: number, bin_type:string, reviewing_user: string, date_time: Date): Promise<number | null>{
  const trashbin = await getBinID(bin_long, bin_lat, bin_type);
  const user = await getUserID(reviewing_user);
  if (!trashbin || !user) return null;

  const [rev] = await connection`
    SELECT bin_rev_id
    FROM bin_review
    WHERE reviewed_bin = ${trashbin.bin_id}
      AND reviewing_user = ${user.user_id}
      AND reviewed_at >= ${date_time}
      AND reviewed_at <  ${new Date(date_time.getTime() + 1)}
    ORDER BY reviewed_at DESC
    LIMIT 1
  `;
  return rev?.bin_rev_id ?? null;
}

export async function getLatestBinRevID(bin_long: number, bin_lat: number, bin_type: string): Promise<number | null> {
  const trashbin = await getBinID(bin_long, bin_lat, bin_type);
  if (!trashbin) return null;

  const [rev] = await connection`
    SELECT bin_rev_id
    FROM bin_review
    WHERE reviewed_bin = ${trashbin.bin_id}
    ORDER BY reviewed_at DESC, bin_rev_id DESC -- if two reviews share the same reviewed_at value the id tells me the real latets
    LIMIT 1
  `;

  return rev?.bin_rev_id ?? null;
}

// This function returns the latest bin_state stored in the latest bin review given the bin_id
export async function getBinState(bin_id: number): Promise<string | null> {
  const [bin_state] = await connection`
    SELECT bs.state
    FROM bin_state bs
    JOIN bin_review br ON br.reported_state = bs.state_id
    WHERE br.reviewed_bin = ${bin_id}
    ORDER BY br.reviewed_at DESC, bin_rev_id DESC
    LIMIT 1
  `;

  return bin_state?.state ?? null;
}

// This function returns all the public trashbin data given a specific ID
export async function getBinData(binID: number): Promise<{
  longitude: number,
  latitude: number,
  type: string,
  username: string,
  created_at: Date
} | null> {

  const [bin] = await connection`
    SELECT ST_X(b.location::geometry) AS longitude, ST_Y(b.location::geometry) AS latitude, bt.type, u.username, b.created_at
    FROM trashbin b
    JOIN bin_type bt ON bt.type_id = b.type
    JOIN trash_user u ON u.user_id = b.reporting_user
    WHERE b.bin_id = ${binID}
    LIMIT 1
  `;

  return bin ?? null;
}

// This function returns the details of a bin from the DB in the shape the frontend's
// BinDetailsDto expects (camelCase aliases).
// `position` is added by the route from the query params (this function only reads the row).
export async function getBinDetails(binID: number): Promise<{
  reportingUser: string;
  reviewingUser: string;
  state: string;
  lastReviewedAt: Date;
  reliable: boolean;
  type: string;
} | null> {
  const [bin] = await connection`
    SELECT
      ru.username AS "reportingUser",
      rvu.username AS "reviewingUser",
      bs.state,
      br.reviewed_at AS "lastReviewedAt",
      br.reliable,
      bt.type
    FROM trashbin b
    JOIN bin_type   bt  ON bt.type_id = b.type
    JOIN trash_user ru  ON ru.user_id = b.reporting_user
    JOIN bin_review br  ON br.bin_rev_id = (
      SELECT bin_rev_id
      FROM bin_review
      WHERE reviewed_bin = b.bin_id
      ORDER BY reviewed_at DESC, bin_rev_id DESC
      LIMIT 1
    )
    JOIN trash_user rvu ON rvu.user_id = br.reviewing_user
    JOIN bin_state  bs  ON bs.state_id = br.reported_state
    WHERE b.bin_id = ${binID}
  `;

  return bin ?? null;
}

// This function returns all the public bin review data given a specific ID
export async function getBinRevData(revID: number): Promise<{
  longitude: number,
  latitude: number,
  reviewing_user: string,
  reported_state: string,
  useful: number,
  not_useful: number,
  reliable: boolean,
  reviewed_at: Date
} | null> {

  const [bin_rev] = await connection`
    SELECT
      ST_X(b.location::geometry) AS longitude,
      ST_Y(b.location::geometry) AS latitude,
      u.username AS reviewing_user,
      st.state AS reported_state,
      br.useful,
      br.not_useful,
      br.reliable,
      br.reviewed_at
    FROM bin_review br
    JOIN trashbin b ON b.bin_id = br.reviewed_bin
    JOIN trash_user u ON u.user_id = br.reviewing_user
    JOIN bin_state st ON st.state_id = br.reported_state
    WHERE bin_rev_id = ${revID}
  `;

  return bin_rev ?? null;
}

//------------------------------------------------## Bin Search Functions ##----------------------------------------------------------

// This function must return the position of all the nearby bins given a certain radius around the user
export async function getNearBinsPosition(usr_long: number, usr_lat: number, radius: number): Promise<NearBin[] | null> {
  // Returning an array containing longitude, latitude and distance from the position of nearby bins
  const bins = await connection`
    SELECT bt.type,
           ST_X(bn.location::geometry) AS longitude,
           ST_Y(bn.location::geometry) AS latitude,
           ST_Distance(bn.location, ST_SetSRID(ST_MakePoint(${usr_long}, ${usr_lat}), 4326)::geography)::float AS distance_m
    FROM trashbin bn
    JOIN bin_type bt   ON bt.type_id = bn.type
    JOIN bin_status bs ON bs.status_id = bn.status
    WHERE bs.status = 'Active'
      AND ST_DWithin(bn.location, ST_SetSRID(ST_MakePoint(${usr_long}, ${usr_lat}), 4326)::geography, ${radius})
    ORDER BY distance_m
  `;

  return bins.length > 0 ? bins : null;
}

// This function returns an array of bins in a certain area given multiple bin types
// TO search one single type of bin just pass a string array with just one element bin_types.length = 1
export async function searchBinsByType(usr_long: number, usr_lat: number, radius: number, bin_types: string[]): Promise<NearBin[] | null> {
  if (bin_types.length === 0) return null;

  const bins = await connection`
    SELECT bt.type,
           ST_X(bn.location::geometry) AS longitude,
           ST_Y(bn.location::geometry) AS latitude,
           ST_Distance(bn.location, ST_SetSRID(ST_MakePoint(${usr_long}, ${usr_lat}), 4326)::geography)::float AS distance_m
    FROM trashbin bn
    JOIN bin_type bt   ON bt.type_id = bn.type
    JOIN bin_status bs ON bs.status_id = bn.status
    WHERE bs.status = 'Active'
      AND bt.type = ANY(${bin_types}::TEXT[])
      AND ST_DWithin(bn.location, ST_SetSRID(ST_MakePoint(${usr_long}, ${usr_lat}), 4326)::geography, ${radius})
    ORDER BY distance_m
  `;

  return bins.length > 0 ? bins : null;
}
