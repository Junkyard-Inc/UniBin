import { connection } from "./connection";

export type AuthUser = {
  id: number;
  username: string;
  email: string;
  role: string;       // "Admin" | "Registered User"
  rank_name: string;
};

function hashToken(token: string): string {
  return new Bun.CryptoHasher("sha256").update(token).digest("hex");
}

export async function createSession(userId: number,): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomUUID();
  const tokenHash = hashToken(token);
  const [row] = await connection`
    INSERT INTO user_session (token_hash, user_id, expires_at)
    VALUES (${tokenHash}, ${userId}, now() + INTERVAL '7 days')
    RETURNING expires_at
  `;
  return { token, expiresAt: row!.expires_at };
}

export async function getSessionUser(token: string): Promise<AuthUser | null> {
  const tokenHash = hashToken(token);
  const [row] = await connection`
    SELECT u.user_id AS id,
           u.username,
           u.email,
           r.role,
           ur.rank_name
    FROM user_session s
    JOIN trash_user u  ON u.user_id = s.user_id
    JOIN user_role  r  ON r.role_id = u.role
    JOIN user_rank  ur ON ur.rank_id = u.rank
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > now()
      AND s.revoked_at IS NULL
  `;
  return row ?? null;
}

export async function deleteSession(token: string): Promise<void> {
  await connection`DELETE FROM user_session WHERE token_hash = ${hashToken(token)}`;
}

export async function deleteExpiredSessions(): Promise<void> {
  await connection`DELETE FROM user_session WHERE expires_at <= now()`;
}
