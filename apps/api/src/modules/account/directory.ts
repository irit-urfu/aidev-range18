import type { PoolClient } from "pg";
import { readEmail } from "./validation.ts";

export async function findVerifiedAccount(db: Pick<PoolClient, "query">, input: string) {
  const email = readEmail(input);
  if (!email) return null;
  const { rows } = await db.query<{ accountId: string; name: string }>(
    'SELECT id AS "accountId", name FROM accounts WHERE email_key = $1 AND verified_at IS NOT NULL',
    [email.toLowerCase()],
  );
  return rows[0] ?? null;
}
