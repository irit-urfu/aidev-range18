import type { Pool } from "pg";
import { isToken, newToken, tokenHash, verifyPassword } from "./secrets.ts";
import { inTransaction } from "./transaction.ts";

const sessionLifetime = 7 * 24 * 60 * 60_000;
const attemptWindow = 10 * 60_000;
const lockoutLength = 5 * 60_000;
const maxAttempts = 10;

type LoginResult =
  | { kind: "authenticated"; name: string; token: string; expiresAt: Date }
  | { kind: "rate-limited" | "invalid-credentials" | "unverified" };

export function accountSessions(pool: Pool, now: () => Date) {
  async function login(email: string, password: string): Promise<LoginResult> {
    const key = email.toLowerCase();
    return inTransaction(pool, async (db) => {
      await db.query("INSERT INTO login_attempts (email_key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
      const { rows: [attempts] } = await db.query<{ failures: Date[]; blocked_until: Date | null }>(
        "SELECT failures, blocked_until FROM login_attempts WHERE email_key = $1 FOR UPDATE",
        [key],
      );
      const checkedAt = now();
      if (attempts.blocked_until && attempts.blocked_until > checkedAt) {
        return { kind: "rate-limited" };
      }

      const { rows: [account] } = await db.query<{
        id: string; name: string; password_hash: string; verified_at: Date | null;
      }>("SELECT id, name, password_hash, verified_at FROM accounts WHERE email_key = $1", [key]);
      const matches = await verifyPassword(password, account?.password_hash);
      if (!account || !matches) {
        const cutoff = checkedAt.getTime() - attemptWindow;
        const failures = attempts.blocked_until ? [] : attempts.failures.filter((time) => time.getTime() > cutoff);
        failures.push(checkedAt);
        const blockedUntil = failures.length >= maxAttempts ? new Date(checkedAt.getTime() + lockoutLength) : null;
        await db.query("UPDATE login_attempts SET failures = $2, blocked_until = $3 WHERE email_key = $1", [
          key, failures, blockedUntil,
        ]);
        return { kind: "invalid-credentials" };
      }
      if (!account.verified_at) {
        return { kind: "unverified" };
      }

      const token = newToken();
      const expiresAt = new Date(now().getTime() + sessionLifetime);
      await db.query("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)", [
        tokenHash(token), account.id, expiresAt,
      ]);
      await db.query("UPDATE login_attempts SET failures = '{}', blocked_until = NULL WHERE email_key = $1", [key]);
      return { kind: "authenticated", name: account.name, token, expiresAt };
    });
  }

  async function getVerifiedPrincipal(token?: string) {
    if (!isToken(token)) {
      return null;
    }
    const { rows } = await pool.query<{ accountId: string; name: string }>(
      `SELECT accounts.id AS "accountId", accounts.name FROM sessions
       JOIN accounts ON accounts.id = sessions.account_id
       WHERE sessions.token_hash = $1 AND sessions.expires_at > $2
         AND sessions.revoked_at IS NULL AND accounts.verified_at IS NOT NULL`,
      [tokenHash(token), now()],
    );
    return rows[0] ?? null;
  }

  async function logout(token?: string) {
    if (isToken(token)) {
      await pool.query("UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL", [
        now(), tokenHash(token),
      ]);
    }
  }

  return { login, getVerifiedPrincipal, logout };
}
