import { $ } from "bun";
import path from "node:path";
import { SQL } from 'bun';

const COMPOSE_FILE = path.resolve(import.meta.dir, "../docker/dev.db.docker-compose.yml");
const ENV_FILE = path.resolve(import.meta.dir, "../../../.env");

const compose = ["docker", "compose", "-f", COMPOSE_FILE, "--env-file", ENV_FILE];

const DB_NAME = process.env.DB_NAME ?? "unibin_db_dev";
const DB_USER = process.env.DB_USER ?? "dev";
const DB_PORT = process.env.DB_PORT ?? "5432";
const DB_HOST = process.env.DB_HOST ?? "127.0.0.1";

const binTypes: readonly string[] = ["General Waste", "Food Waste", "Plastic", "Paper", "Glass", "Clothing", "Green Waste", "Stale Oil", "Batteries", "Cigarette Butts"];
const binStates: readonly string[] = ["Full", "Empty", "Broken", "Removed", "Aflame"];
const binStatus: readonly string[] = ["Active", "Inactive", "Removed by Admin"];
const userRanks: readonly string[] = ["Re Dei Monnezzari", "Monnezzaro", "Monnezzaro Jr", "Troll Delle Discariche", "Rifiuto Della Società"];
const usrRanksPoints: readonly number[] = [35000, 30000, 15000, 7500, 0]
const userRoles: readonly string[] = ["Admin", "Registered User"];

// Starts the container (if already started does nothing)
console.log("Starting Postgres container...");
await $`${compose} up -d db`;

// Waits for postgres to be ready (max 30s)
console.log("Waiting for Postgres...");
let ready = false;
for (let i = 0; i < 30; i++) {
  const r = await $`${compose} exec -T db pg_isready -U ${DB_USER}`
    .quiet()
    .nothrow();
  if (r.exitCode === 0) {
    ready = true;
    break;
  }
  await Bun.sleep(1000);
}
if (!ready) {
  console.error("Postgres timeout.");
  process.exit(1);
}

// Checks if the db already exists
const check = `SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'`;
const exists =
  (
    await $`${compose} exec -T db psql -U ${DB_USER} -d postgres -tAc ${check}`.text()
  ).trim() === "1";

// If db is missing it gets created
if (exists) {
  console.log(`Database '${DB_NAME}' already exists.`);
} else {
  console.log(`Creating database '${DB_NAME}'...`);
  await $`${compose} exec -T db psql -U ${DB_USER} -d postgres -c ${`CREATE DATABASE "${DB_NAME}"`}`;
  console.log("Database created.");
}

const schema = `
  CREATE EXTENSION IF NOT EXISTS postgis;

  CREATE TABLE IF NOT EXISTS user_role(
    role_id SERIAL PRIMARY KEY,
    role  TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS user_rank(
    rank_id SERIAL PRIMARY KEY,
    rank_name TEXT NOT NULL UNIQUE,
    daily_new_bins_report SMALLINT NOT NULL,
    daily_bins_report SMALLINT NOT NULL,
    daily_users_review  SMALLINT NOT NULL,
    minimum_score INT NOT NULL
  );

  -- user is a reserved word in Postgresql, so this table won't be called just user
  CREATE TABLE IF NOT EXISTS trash_user(
    user_id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    username  TEXT NOT NULL UNIQUE,
    password  TEXT NOT NULL,
    profile_picture TEXT,
    rank  INT NOT NULL,
    role  INT NOT NULL,
    new_bins_reported_today SMALLINT NOT NULL DEFAULT 0,
    bins_reviewed_today SMALLINT NOT NULL DEFAULT 0,
    users_reviewed_today SMALLINT NOT NULL DEFAULT 0,
    last_data_usage_reset TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    user_timezone TEXT NOT NULL DEFAULT 'Europe/Rome',
    date_of_activation  DATE NOT NULL DEFAULT now(),

    FOREIGN KEY (rank) REFERENCES user_rank(rank_id),
    FOREIGN KEY (role) REFERENCES user_role(role_id)
  );

  CREATE TABLE IF NOT EXISTS user_review(
    user_rev_id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    body  TEXT NOT NULL,
    vote  NUMERIC(5, 4) NOT NULL, -- Stores a percent value (e.g. 15.50% -> 0.1550)
    date_time TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), -- Stores the timestamp (date + time) with the timezone with automatic daylight saving time conversion
    reviewed_user INT NOT NULL,
    reviewing_user  INT NOT NULL,

    FOREIGN KEY (reviewed_user) REFERENCES trash_user(user_id),
    FOREIGN KEY (reviewing_user) REFERENCES trash_user(user_id)
  );

  CREATE TABLE IF NOT EXISTS bin_type(
    type_id SERIAL PRIMARY KEY,
    type  TEXT NOT NULL UNIQUE
  );

  -- State describes the current state of the trashbin (used in reviews)
  CREATE TABLE IF NOT EXISTS bin_state(
    state_id  SERIAL PRIMARY KEY,
    state TEXT NOT NULL UNIQUE
  );

  -- Status describes the current status of the trashbin (active, removed, ecc.)
  CREATE TABLE IF NOT EXISTS bin_status(
    status_id SERIAL PRIMARY KEY,
    status TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS trashbin(
    bin_id SERIAL PRIMARY KEY,
    location  GEOGRAPHY(Point, 4326) NOT NULL, -- First longitude then latitude
    type INT NOT NULL,
    status INT NOT NULL,
    reporting_user INT NOT NULL,
    general_info TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),

    FOREIGN KEY (type) REFERENCES bin_type(type_id),
    FOREIGN KEY (status) REFERENCES bin_status(status_id),
    FOREIGN KEY (reporting_user) REFERENCES trash_user(user_id)
  );

  CREATE TABLE IF NOT EXISTS bin_review(
    bin_rev_id  SERIAL PRIMARY KEY,
    reviewed_bin  INT NOT NULL,
    reviewing_user  INT NOT NULL,
    reported_state  INT NOT NULL,
    useful  INT NOT NULL DEFAULT 1,
    not_useful  INT NOT NULL DEFAULT 1,
    reliable BOOLEAN GENERATED ALWAYS AS(
      CASE
        WHEN (( CAST(useful AS NUMERIC) /(useful+not_useful))*100) >= 50 THEN true -- The casting is necessary so that there is no integer division, which would ruin the calculation
        ELSE false
      END
    ) STORED,
    reviewed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),

    FOREIGN KEY (reviewed_bin) REFERENCES trashbin(bin_id),
    FOREIGN KEY (reviewing_user) REFERENCES trash_user(user_id),
    FOREIGN KEY (reported_state) REFERENCES bin_state(state_id)
  );

  CREATE TABLE IF NOT EXISTS bin_review_feedback(
    bin_review_id  INT NOT NULL REFERENCES bin_review(bin_rev_id),
    voter  INT NOT NULL REFERENCES trash_user(user_id),
    useful  BOOLEAN NOT NULL, -- If true it means useful, if false means not useful
    submitted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),

    PRIMARY KEY(bin_review_id, voter) -- One vote per user per bin review
  );

  CREATE TABLE IF NOT EXISTS user_session(
    token_hash  TEXT PRIMARY KEY, -- SHA-256 of the raw cookie token
    user_id     INT NOT NULL REFERENCES trash_user(user_id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ
  );

  /*
   This query builds a B-tree index on the user_id column of user_session.
   Without it, WHERE user_id = 123 (or a JOIN on user_id) is a sequential scan
   Postgres reads every row of the table and checks.
   With it, the lookup is O(log n).
   Postgres walks the B-tree and jumps straight to the matching rows.

   This was not done for the pther tables for 2 major reasons:
   1. Postgres creates indexes automatically for PK and UNIQUE
   2. Foreign keys are NOT auto-indexed in Postgres
   */
  CREATE INDEX IF NOT EXISTS idx_user_session_user_id ON user_session(user_id);

  CREATE INDEX IF NOT EXISTS idx_user_session_expires_at ON user_session(expires_at);

  -- FK columns that take part in hot WHERE / JOINs
  CREATE INDEX IF NOT EXISTS idx_bin_review_reviewed_bin ON bin_review(reviewed_bin);
  CREATE INDEX IF NOT EXISTS idx_bin_review_reviewing_user ON bin_review(reviewing_user);
  CREATE INDEX IF NOT EXISTS idx_user_review_reviewed_user ON user_review(reviewed_user);
  CREATE INDEX IF NOT EXISTS idx_user_review_reviewing_user ON user_review(reviewing_user);
  CREATE INDEX IF NOT EXISTS idx_trashbin_reporting_user ON trashbin(reporting_user);
  CREATE INDEX IF NOT EXISTS idx_bin_review_feedback_voter ON bin_review_feedback(voter);

  -- Spatial index for ST_DWithin queries (getNearBinsPosition, searchBinsByType, getBinID)
  CREATE INDEX IF NOT EXISTS idx_trashbin_location ON trashbin USING GIST (location);
  `;
console.log("Applying schema and filling with needed data...");
await $`${compose} exec -T db psql -U ${DB_USER} -d ${DB_NAME} -v ON_ERROR_STOP=1 -c ${schema}`;
console.log("Schema applied.");

console.log("Seeding data...");
const connection = new SQL(process.env.DATABASE_URL!);

// ON CONFLICT can only be used when the field is unique
for (const value of binTypes) {
  await connection`
    INSERT INTO bin_type (type)
    VALUES (${value})
    ON CONFLICT (type) DO NOTHING
    `;
}

for (const value of binStates) {
  await connection`
    INSERT INTO bin_state (state)
    VALUES (${value})
    ON CONFLICT (state) DO NOTHING
    `;
}

for (const value of binStatus) {
  await connection`
    INSERT INTO bin_status (status)
    VALUES (${value})
    ON CONFLICT (status) DO NOTHING
    `;
}

let dailyNewBinsReport: number = 25;
let dailyBinsReport: number = 25;
let dailyUsersReview: number = 25;
let i = 0;

for (const value of userRanks) {
  await connection`
    INSERT INTO user_rank (rank_name, daily_new_bins_report, daily_bins_report, daily_users_review, minimum_score)
    VALUES (${value}, ${dailyNewBinsReport}, ${dailyBinsReport}, ${dailyUsersReview}, ${usrRanksPoints[i]})
    ON CONFLICT (rank_name) DO NOTHING
    `;
  dailyNewBinsReport -= 5;
  dailyBinsReport -= 5;
  dailyUsersReview -= 5;
  i++;
}

for (const value of userRoles) {
  await connection`
    INSERT INTO user_role (role)
    VALUES (${value})
    ON CONFLICT (role) DO NOTHING
    `;
}

await connection.close();
console.log("Data seeded.");

console.log(
  `\nReady: postgres://${DB_USER}:***@${DB_HOST}:${DB_PORT}/${DB_NAME}`
);
