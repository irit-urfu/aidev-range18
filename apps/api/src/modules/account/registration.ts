import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { Registration } from "../../../../../packages/contracts/account.ts";
import { decryptMail, encryptMail, hashPassword, newToken, tokenHash } from "./secrets.ts";
import { inTransaction } from "./transaction.ts";

export interface ConfirmationMail {
  to: string;
  url: string;
}

export interface RegistrationOptions {
  pool: Pool;
  publicOrigin: string;
  outboxKey: Buffer;
  sendMail: (mail: ConfirmationMail) => Promise<void>;
  now: () => Date;
}

const confirmationLifetime = 24 * 60 * 60_000;
const retryInterval = 60_000;

export function accountRegistration({ pool, publicOrigin, outboxKey, sendMail, now }: RegistrationOptions) {
  if (outboxKey.length !== 32) {
    throw new Error("The outbox key must contain 32 bytes");
  }

  async function register({ name, email, password }: Registration): Promise<boolean> {
    const accountId = randomUUID();
    const passwordHash = await hashPassword(password);
    const token = newToken();
    const link = new URL("/confirm-email", publicOrigin);
    link.hash = new URLSearchParams({ token }).toString();
    const encrypted = encryptMail({ to: email, url: link.href }, outboxKey);

    return inTransaction(pool, async (db) => {
      const { rowCount } = await db.query(
        `INSERT INTO accounts (id, name, email, email_key, password_hash)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email_key) DO NOTHING`,
        [accountId, name, email, email.toLowerCase(), passwordHash],
      );
      if (!rowCount) {
        return false;
      }

      const created = now();
      await db.query(
        "INSERT INTO email_confirmations (token_hash, account_id, expires_at) VALUES ($1, $2, $3)",
        [tokenHash(token), accountId, new Date(created.getTime() + confirmationLifetime)],
      );
      await db.query(
        `INSERT INTO email_outbox (id, account_id, ciphertext, status, next_attempt_at)
         VALUES ($1, $2, $3, 'pending', $4)`,
        [randomUUID(), accountId, encrypted, created],
      );
      return true;
    });
  }

  async function confirm(token: string): Promise<boolean> {
    return inTransaction(pool, async (db) => {
      const hash = tokenHash(token);
      const { rows } = await db.query<{ account_id: string; expires_at: Date; used_at: Date | null }>(
        "SELECT account_id, expires_at, used_at FROM email_confirmations WHERE token_hash = $1 FOR UPDATE",
        [hash],
      );
      const confirmation = rows[0];
      const checkedAt = now();
      if (!confirmation || confirmation.used_at || confirmation.expires_at <= checkedAt) {
        return false;
      }
      await db.query("UPDATE email_confirmations SET used_at = $1 WHERE token_hash = $2", [checkedAt, hash]);
      await db.query("UPDATE accounts SET verified_at = $1 WHERE id = $2", [checkedAt, confirmation.account_id]);
      return true;
    });
  }

  async function runMailOnce(): Promise<boolean> {
    return inTransaction(pool, async (db) => {
      const { rows } = await db.query<{ id: string; ciphertext: Buffer }>(
        `SELECT id, ciphertext FROM email_outbox
         WHERE status = 'pending' AND next_attempt_at <= $1
         ORDER BY next_attempt_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [now()],
      );
      const mail = rows[0];
      if (!mail) {
        return false;
      }
      try {
        await sendMail(decryptMail<ConfirmationMail>(mail.ciphertext, outboxKey));
      } catch {
        await db.query("UPDATE email_outbox SET next_attempt_at = $1 WHERE id = $2", [
          new Date(now().getTime() + retryInterval), mail.id,
        ]);
        return false;
      }
      await db.query("UPDATE email_outbox SET status = 'sent', ciphertext = NULL WHERE id = $1", [mail.id]);
      return true;
    });
  }

  return { register, confirm, runMailOnce };
}
