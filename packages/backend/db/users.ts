//####################################################################################################################################
//------------------------------------------------## User Related Functions ##--------------------------------------------------------
//####################################################################################################################################
//WARN: PAY ATTENTION to SQL Injections

import { connection } from "./connection";
import { isValidTimezone, startUserRequest } from "./timezones"


// This function must check the user's daily limits and then if the user is inside the limits it should insert the record into the db
export async function reviewUser(title: string, body: string, vote: number, reviewed_user: string, reviewing_user: string) {
  let advice = "empty";
  //The vote variable must be passed using a number from 0 to 100:
  if (!Number.isFinite(vote) || vote < 0 || vote > 100) {
    advice = "Invalid vote value";
  } else if (reviewed_user === reviewing_user) {
    advice = "Users can't review themselves";
  } else {
    vote = vote / 100;
    const [check] = await connection`
      SELECT users_reviewed_today
      FROM trash_user
      WHERE username=${reviewing_user}
    `;
    if (!check) {
      advice = "No user found";
    } else if (check.users_reviewed_today <= 0) {
      console.log("You reached your daily limit for users reviews");
      advice = "You reached your daily limit for users reviews";
    } else {
      try {
        const reviewedId = await connection.begin(async (tx) => {
          const [query] = await tx`
            INSERT INTO user_review (title, body, vote, reviewed_user, reviewing_user)
            SELECT
              ${title}::TEXT,
              ${body}::TEXT,
              ${vote}::NUMERIC(5, 4),
              (SELECT user_id FROM trash_user WHERE username=${reviewed_user}),
              (SELECT user_id FROM trash_user WHERE username=${reviewing_user})
            RETURNING reviewed_user
          `;
          if (!query) throw new Error("Nothing was inserted");

          const [spent] = await tx`
            UPDATE trash_user
            SET users_reviewed_today = users_reviewed_today - 1
            WHERE username=${reviewing_user} AND users_reviewed_today > 0
            RETURNING user_id
          `;
          if (!spent) throw new Error("USER_REVIEW_LIMIT_REACHED");

          return query.reviewed_user;
        });

        // After the commit: a rank error must not undo a saved review
        try {
          await computeUserRank(reviewedId);
        } catch (e) {
          console.error("Rank update failed:", e);
        }
        advice = "User reviewed successfully!";
      } catch (e: any) {
        if (e.message === "USER_REVIEW_LIMIT_REACHED") {
          advice = "You reached your daily limit for users reviews";
        } else {
          console.error("Review user failed: ", e);
          advice = "Something went wrong";
        }
      }
    }
  }
  return advice;
}

// This function updates the bin state based off of the recent bin reviews
// export async function updateBinState(bin_long: number, bin_lat: number, type: number) {
  // Is it really necessary?
// }

// This function must let a new user register to the site
//  First we check if the username already exists
//  Then we check if the email is correct
//  Then we check the password and if it respects the criteria we hash it
export async function registerNewUser(email: string, username: string, password: string, timezone?: string) {
  let em_flag = false; // if email is already in use =true
  let usr_flag = false; // if username already in use =true
  let pw_len_flag = false; // if password is too short =true
  let pw_num_flag = false; // if password does not contain any number =true
  let pw_spec_flag = false; // if password does not contain any special character =true
  let advice = "";

  // An invalid or missing timezone must not block the registration
  const tz = timezone && (await isValidTimezone(timezone)) ? timezone : "Europe/Rome";

  // This removes spaces and anything that is NOT a letter, number, @, ., -, or _
  const clean_email = email.replace(/[^a-zA-Z0-9@._-]/g, '').toLowerCase();

  const [email_check] = await connection`
    SELECT EXISTS(
      SELECT user_id
      FROM trash_user
      WHERE email=${clean_email}
    ) AS email_exists
  `;

  em_flag = email_check.email_exists;
  //if (email_check.length !== 0) {
    //em_flag = true;
  //}

  const [usr_check] = await connection`
    SELECT EXISTS(
      SELECT user_id
      FROM trash_user
      WHERE username=${username}
    ) AS usrname_exists
  `;

  usr_flag = usr_check.usrname_exists;
  //if (usr_check.length !== 0) {
    //usr_flag = true;
  //}


  if (password.length < 8) {
    pw_len_flag = true;
  }

  // This checks if the password contanins numbers
  if (!/\d/.test(password)) {
    pw_num_flag = true;
  }

  // This checks if the password contanins special characters
  if (!/[!?.,;:_£$%€@#*-]/.test(password)) {
    pw_spec_flag = true;
  }

  if (!em_flag && !usr_flag && !pw_len_flag && !pw_num_flag && !pw_spec_flag) {
    const hash = await Bun.password.hash(password); // argon2id by default
    try {
      const [query] = await connection`
        INSERT INTO trash_user (email, username, password, rank, role, new_bins_reported_today, bins_reviewed_today, users_reviewed_today, user_timezone)
        SELECT
          ${clean_email}::TEXT,
          ${username}::TEXT,
          ${hash}::TEXT,
          (SELECT rank_id FROM user_rank WHERE rank_name='Rifiuto Della Società'),
          (SELECT role_id FROM user_role WHERE role='Registered User'),
          (SELECT daily_new_bins_report FROM user_rank WHERE rank_name='Rifiuto Della Società'),
          (SELECT daily_bins_report FROM user_rank WHERE rank_name='Rifiuto Della Società'),
          (SELECT daily_users_review FROM user_rank WHERE rank_name='Rifiuto Della Società'),
          ${tz}::TEXT
        RETURNING user_id
      `;
      if (!query) {
        throw new Error("Nothing was inserted");
      }
      advice = "User added successfully!";
    } catch (e) {
      console.error("User registration failed: ", e);
      advice = "Something went wrong";
    }
    return advice;
  } else {
    if (em_flag) {
      advice = advice + "email already in use|";
    }
    if (usr_flag) {
      advice = advice + "username already in use|";
    }
    if (pw_len_flag) {
      advice = advice + "password too short|";
    }
    if (pw_num_flag) {
      advice = advice + "password must contain at least one number|";
    }
    if (pw_spec_flag) {
      advice = advice + "password must contain at least one special character|";
    }
  }
  return advice;
}

// This function must let an already registered user to login
export async function userLogin(username: string, password: string, timezone?: string) {
  const [query] = await connection`
    SELECT username, password
    FROM trash_user
    WHERE username=${username}
  `;
  if (!query) {
    return "Invalid credentials";
    //return "No such username"; This would reveal an attacker important informations
  }
  const pw_ok = await Bun.password.verify(password, query.password); // true / false
  if (!pw_ok) {
    return "Invalid credentials";
    //return "Incorrect password" This would reveal an attacker important informations
  }
  // Only after the password is verified, apply the timezone and the daily reset
  await startUserRequest(username, timezone);
  return "Auth successfull";
}

//TODO: Understand where to use this function

// This function must calculate a user's rank based off of certain criteria
// This function is called when a user gets reviewed or when a bin bin review by the same user gets a feedback
export async function computeUserRank(userID: number) {
  // What is evaluated:
  // (N of reported bins still active/N of total reported bins)*100 (check if null)
  // (N of unreliable bins reviews/N of total bins review)*100 (check if null)
  // average vote across all of user's review that the user received (percent) (check if null)
  //
  // BONUSES:
  // user "seniority"
  // number of users reviewed
  // number of feedback given to bin reviews
  //
  // The user starts at 0 pts = "Rifiuto Della Società"
  // The three percent values are multiplied by 100, so they can go from 0-100 to 0-10000
  // So the maximum score only with three percent values is 30000
  //
  // Use years of activity and users reviews only as bonus and malus, if the first three percent values are high,
  // the two values are multiplied using a multiplier (E.g. 1.2, 1.5, 1.8), otherwise the two values are multiplied using a divider (E.g. 0.7, 0.5, 0.3)
  // For every year that the user has been active on the platfrom +1000 points
  // For every user reviewed +100 pts
  // For every feedback the user has given to a bin review +1 point
  // The points from years of activity and reviews are then multiplied using the bonus/malus multiplier and then added to the total points count
  //
  // Multipliers divided by points (<6000: 0.1; <12000: 0.4; <18000: 0.7; <24000: 1; <30000: 1.3)

  let total_pts: number = 0;
  let multiplier: number = 0;

  const [seniority] = await connection`
    SELECT EXTRACT(YEAR FROM age(CURRENT_DATE, date_of_activation))::int AS years
    FROM trash_user
    WHERE user_id = ${userID}
    `;
  // The COUNT(*) and AVG() querys return 0 if nothing is found,
  // but this returns another value, so this check is mandatory
  if (!seniority) return "Calculation failed";

  const [n_users_reviewed] = await connection`
    SELECT COUNT(*)::int AS total
    FROM user_review
    WHERE reviewing_user = ${userID}
    `;

  const [n_bin_rev_feedback] = await connection`
    SELECT COUNT(*)::int as total
    FROM bin_review_feedback
    WHERE voter = ${userID}
    `;

  const [bin_rep] = await connection`
    SELECT COUNT(*)::int AS total
    FROM trashbin
    WHERE reporting_user = ${userID}
    `;

  if (bin_rep.total !== 0) {
    const [bin_rep_act] = await connection`
      SELECT COUNT(*)::int AS total
      FROM trashbin
      JOIN bin_status bs ON bs.status_id = trashbin.status
      WHERE reporting_user = ${userID} AND bs.status = 'Active'
      `;
    total_pts += ((bin_rep_act.total / bin_rep.total) * 100) * 100;
  }

  const [bin_rev] = await connection`
    SELECT COUNT(*)::int AS total
    FROM bin_review
    WHERE reviewing_user = ${userID}
    `;

  if (bin_rev.total !== 0) {
    const [bin_rev_rel] = await connection`
      SELECT COUNT(*)::int AS total
      FROM bin_review
      WHERE reviewing_user = ${userID} AND reliable = true
      `;
    total_pts += ((bin_rev_rel.total/bin_rev.total)*100)*100
  }

  const [usr_rev_avg] = await connection`
    SELECT ROUND(AVG(vote), 4)::float AS average
    FROM user_review
    WHERE reviewed_user = ${userID}
    `;

  if (usr_rev_avg.average !== null) {
    total_pts += (usr_rev_avg.average * 100) * 100;
  }

  if (total_pts >= 0 && total_pts < 6000) {
    multiplier = 0.1;
  } else if (total_pts >= 6000 && total_pts < 12000) {
    multiplier = 0.4;
  } else if (total_pts >= 12000 && total_pts < 18000) {
    multiplier = 0.7;
  } else if (total_pts >= 18000 && total_pts < 24000) {
    multiplier = 1.0;
  } else if (total_pts >= 24000) {
    multiplier = 1.3;
  }

  total_pts += (seniority.years * 1000) * multiplier;
  total_pts += (n_users_reviewed.total * 100) * multiplier;
  total_pts += (n_bin_rev_feedback.total) * multiplier;

  /*const points = await connection`
    SELECT minimum_score
    FROM user_rank
    ORDER BY minimum_score ASC
    `;*/

  console.log("total points:", total_pts);

  const ranks = await connection`
    SELECT rank_id, minimum_score
    FROM user_rank
    ORDER BY minimum_score ASC
  `;
  let rankId: number | null = null;
  for (const r of ranks) {
    if (total_pts >= r.minimum_score) rankId = r.rank_id;
  }

  //for (let i = 0; i < 5; i++) {
    //if (total_pts >= points[i]?.minimum_score) {
      //usrRank = userRanks[i] ?? "";
    //}
  //}

  // This UPDATE only sets the rank.
  // It no longer overwrites the daily counters:
  // they are restored only by resetDailyUserData, from the user's current rank.
  if (rankId !== null) {
    await connection`
      UPDATE trash_user
      SET rank = ${rankId}
      WHERE user_id = ${userID}
    `;
  } else {
    return "Calculation failed";
  }
  return "Calculation successful"
}

// Returns the user ID given specific parameters
export async function getUserID(username: string): Promise<{ user_id: number } | null> {
  const [user] = await connection`
      SELECT user_id
      FROM trash_user
      WHERE username = ${username}
    `;
  return user ?? null;
}

// Returns the user review ID given specific parameters
export async function getUserRevID(reviewed_user: string, reviewing_user: string, date_time: Date): Promise<number | null> {
  const rows = await connection`
    SELECT ur.user_rev_id
    FROM user_review ur
    JOIN trash_user reviewed  ON reviewed.user_id  = ur.reviewed_user
    JOIN trash_user reviewing ON reviewing.user_id = ur.reviewing_user
    WHERE reviewed.username  = ${reviewed_user}
      AND reviewing.username = ${reviewing_user}
      AND ur.date_time >= ${date_time}
      AND ur.date_time <  ${new Date(date_time.getTime() + 1)}
    ORDER BY ur.date_time DESC
    LIMIT 1
  `;
  return rows[0]?.user_rev_id ?? null;
}

export async function getLatestUserRevID(reviewed_user: string): Promise<number | null> {
  const revedUsr = await getUserID(reviewed_user);

  if (!revedUsr) return null;

  const [rev] = await connection`
    SELECT user_rev_id
    FROM user_review
    WHERE reviewed_user = ${revedUsr.user_id}
    ORDER BY date_time DESC, user_rev_id DESC
    LIMIT 1
  `;

  return rev?.user_rev_id ?? null;
}

// This function returns all the public user data given a specific ID
export async function getUserPublicData(userID: number): Promise<{username: string, rank_name: string} | null> {
  // returns: username, picture(WIP), rank
  const [usr] = await connection`
    SELECT u.username, ur.rank_name
    FROM trash_user u
    JOIN user_rank ur ON ur.rank_id = u.rank
    WHERE u.user_id = ${userID}
    LIMIT 1
  `;

  return usr ?? null;
}

// This function returns all the info that a logged user can see of himself
export async function getUserDataSelf(userID: number): Promise<{
  email: string,
  username: string,
  rank_name: string,
  new_bins_reported_today: number,
  bins_reviewed_today: number,
  users_reviewed_today: number
} | null> {
  // returns everything except: password, role, last_data_usage_reset, user_timezone, date_of_activation
  const [usr] = await connection`
    SELECT u.email, u.username, ur.rank_name, u.new_bins_reported_today, u.bins_reviewed_today, u.users_reviewed_today
    FROM trash_user u
    JOIN user_rank ur ON ur.rank_id = u.rank
    WHERE u.user_id = ${userID}
    LIMIT 1
  `;

  return usr ?? null;
}

// This function returns all the public user review data given a specific ID
export async function getUserRevData(revID: number): Promise<{
  title: string,
  body: string,
  vote_percent: number,
  date_time: Date,
  reviewed_username: string,
  reviewing_username: string
} | null> {
  const [usr_rev] = await connection`
    SELECT ur.title, ur.body, (ur.vote::float * 100) as vote_percent, ur.date_time, reviewed.username AS reviewed_username, reviewing.username AS reviewing_username
    FROM user_review ur
    JOIN trash_user reviewed ON reviewed.user_id = ur.reviewed_user
    JOIN trash_user reviewing ON reviewing.user_id = ur.reviewing_user
    WHERE ur.user_rev_id = ${revID}
    LIMIT 1
  `;

  return usr_rev ?? null;
}

export async function getUserAuthByUsername(username: string): Promise<{
  id: number;
  username: string;
  email: string;
  role: string;
  rank_name: string;
} | null> {
  const [row] = await connection`
    SELECT u.user_id AS id,
           u.username,
           u.email,
           r.role,
           ur.rank_name
    FROM trash_user u
    JOIN user_role r  ON r.role_id = u.role
    JOIN user_rank ur ON ur.rank_id = u.rank
    WHERE u.username = ${username}
  `;
  return row ?? null;
}
