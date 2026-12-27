import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Pool } from "pg";
import { hashPassword } from "../../apps/api/src/modules/account/secrets.ts";
import { inTransaction } from "../../apps/api/src/modules/account/transaction.ts";
import { createCreatorMember } from "../../apps/api/src/modules/roster/storage.ts";

export const demoSharedToken = "lab10-kazan-public-plan";

export async function seedMvpDemo(pool: Pool) {
  const catalog = await readFile(new URL("../../db/fixtures/001-catalog.sql", import.meta.url), "utf8");
  const [ownerHash, memberHash] = await Promise.all([
    hashPassword("Учебный пароль 42"), hashPassword("Учебный пароль 42"),
  ]);
  const ownerId = randomUUID();
  const tripId = randomUUID();
  await inTransaction(pool, async (db) => {
    await db.query(catalog);
    await db.query(`
      INSERT INTO accounts (id, name, email, email_key, password_hash, verified_at)
      VALUES ($1, 'Анна', 'anna.demo@example.test', 'anna.demo@example.test', $2, now()),
        ($3, 'Михаил', 'mikhail.demo@example.test', 'mikhail.demo@example.test', $4, now())
    `, [ownerId, ownerHash, randomUUID(), memberHash]);
    await db.query(`
      INSERT INTO trips (id, city_id, creator_account_id, start_date, end_date)
      VALUES ($1, '23000000-0000-4000-8000-000000000001', $2, '2027-06-12', '2027-06-14')
    `, [tripId, ownerId]);
    await createCreatorMember(db, tripId, { accountId: ownerId, name: "Анна" });
    await db.query(`
      INSERT INTO plan_entries (id, trip_id, place_id, visit_date, position)
      VALUES ($1, $2, '23000000-0000-4000-8000-000000000011', '2027-06-12', 1)
    `, [randomUUID(), tripId]);
    await db.query("INSERT INTO shared_plan_links (token_hash, trip_id) VALUES ($1, $2)", [
      createHash("sha256").update(demoSharedToken).digest(), tripId,
    ]);
  });
}
