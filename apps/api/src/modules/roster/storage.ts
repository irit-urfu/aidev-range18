import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { Member, MemberInput, Roster, TripAccess } from "../../../../../packages/contracts/travel.ts";
import { findVerifiedAccount } from "../account/directory.ts";
import { invalid, TravelError } from "../trips/errors.ts";

type Queryable = Pick<PoolClient, "query">;

const rosterMembers = `
  SELECT id, display_name AS name, CASE WHEN account_id IS NULL THEN 'named' ELSE 'account' END AS kind,
    position = 1 AS "isCreator"
  FROM members WHERE trip_id = $1 ORDER BY position
`;

export async function createCreatorMember(db: Queryable, tripId: string, principal: { accountId: string; name: string }) {
  const memberId = randomUUID();
  await db.query("INSERT INTO rosters (trip_id) VALUES ($1)", [tripId]);
  await db.query(`
    INSERT INTO members (id, trip_id, account_id, display_name, name_key, position)
    VALUES ($1, $2, $3, $4, $5, 1)
  `, [memberId, tripId, principal.accountId, principal.name, principal.name.trim().toLowerCase()]);
  return memberId;
}

export async function getMembership(db: Queryable, tripId: string, accountId: string): Promise<TripAccess | null> {
  const { rows } = await db.query<TripAccess>(`
    SELECT id AS "memberId", CASE WHEN position = 1 THEN 'creator' ELSE 'participant' END AS role
    FROM members WHERE trip_id = $1 AND account_id = $2
  `, [tripId, accountId]);
  return rows[0] ?? null;
}

export async function isRosterLocked(db: Queryable, tripId: string) {
  const { rows } = await db.query<{ locked: boolean }>(
    "SELECT locked_at IS NOT NULL AS locked FROM rosters WHERE trip_id = $1", [tripId],
  );
  return rows[0].locked;
}

export async function readRoster(db: Queryable, tripId: string): Promise<Roster> {
  const locked = await isRosterLocked(db, tripId);
  const { rows } = await db.query<Member>(rosterMembers, [tripId]);
  return { locked, members: rows };
}

async function requireOpen(db: Queryable, tripId: string) {
  if (await isRosterLocked(db, tripId)) throw new TravelError(409, "ROSTER_LOCKED");
}

export async function addMember(db: Queryable, tripId: string, input: MemberInput) {
  await requireOpen(db, tripId);
  const account = input.kind === "account" ? await findVerifiedAccount(db, input.email) : null;
  if (input.kind === "account" && !account) invalid("email", "ACCOUNT_NOT_FOUND");
  const name = input.kind === "named" ? input.name.trim() : account!.name;
  if (!name || name.includes("\0")) invalid("name", "REQUIRED_NAME");
  const id = randomUUID();
  const result = await db.query(`
    INSERT INTO members (id, trip_id, account_id, display_name, name_key, position)
    SELECT $1, trip_id, $3, $4, $5, next_position FROM rosters WHERE trip_id = $2
    ON CONFLICT DO NOTHING
  `, [id, tripId, account?.accountId ?? null, name, name.toLowerCase()]);
  if (!result.rowCount) {
    const field = input.kind === "account" ? "email" : "name";
    throw new TravelError(409, "DUPLICATE_MEMBER", { [field]: "DUPLICATE_MEMBER" });
  }
  await db.query("UPDATE rosters SET next_position = next_position + 1 WHERE trip_id = $1", [tripId]);
  return { id };
}

export async function removeMember(db: Queryable, tripId: string, memberId: string) {
  await requireOpen(db, tripId);
  const { rows } = await db.query<{ creator: boolean }>(
    "SELECT position = 1 AS creator FROM members WHERE trip_id = $1 AND id = $2", [tripId, memberId],
  );
  if (!rows[0]) throw new TravelError(404, "MEMBER_NOT_FOUND");
  if (rows[0].creator) throw new TravelError(403, "CREATOR_PROTECTED");
  await db.query("DELETE FROM members WHERE trip_id = $1 AND id = $2", [tripId, memberId]);
}

export async function writeRosterLock(db: Queryable, tripId: string, lockedAt: Date | null) {
  await db.query("UPDATE rosters SET locked_at = $1 WHERE trip_id = $2", [lockedAt, tripId]);
}
