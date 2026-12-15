import { SQL } from "bun";

export const connection = new SQL(process.env.DATABASE_URL!);
export type Db = typeof connection; // Used for the helper function insertBinReview() to avoid conflicts with connection
