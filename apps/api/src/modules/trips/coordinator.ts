import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { TripAccess, TripHeader, TripInput, TripList } from "../../../../../packages/contracts/travel.ts";
import { inTransaction } from "../account/transaction.ts";
import { hasPublishedCity } from "../plan/storage.ts";
import { createCreatorMember, getMembership } from "../roster/storage.ts";
import { invalid, TravelError, tripMissing } from "./errors.ts";

type Principal = { accountId: string; name: string };
type Queryable = Pick<PoolClient, "query">;
type TripRow = { id: string; city_id: string; city_name: string; start_date: string; end_date: string; version: string };

const columns = `t.id, t.city_id, c.name AS city_name,
  to_char(t.start_date, 'YYYY-MM-DD') AS start_date, to_char(t.end_date, 'YYYY-MM-DD') AS end_date, t.version`;

function header(row: TripRow): TripHeader {
  return {
    id: row.id, city: { id: row.city_id, name: row.city_name },
    startDate: row.start_date, endDate: row.end_date, version: row.version,
  };
}

export async function getTrip(db: Queryable, tripId: string) {
  const { rows } = await db.query<TripRow>(
    `SELECT ${columns} FROM trips t JOIN cities c ON c.id = t.city_id WHERE t.id = $1`, [tripId],
  );
  return rows[0] ? header(rows[0]) : null;
}

function fingerprint(input: object) {
  return createHash("sha256").update(JSON.stringify(input)).digest();
}

function requireVersion(version: string | undefined, trip: TripHeader) {
  if (!version || !/^[1-9]\d*$/.test(version)) invalid("version", "INVALID_VERSION");
  if (version !== trip.version) throw new TravelError(409, "STALE_VERSION");
}

async function advanceVersion(db: Queryable, tripId: string) {
  const { rows } = await db.query<{ version: string }>(
    "UPDATE trips SET version = version + 1 WHERE id = $1 RETURNING version", [tripId],
  );
  return rows[0].version;
}

type Attempt = { resource_id: string; fingerprint: Buffer };

async function findAttempt(db: Queryable, accountId: string, scope: string, key: string, hash: Buffer) {
  const { rows } = await db.query<Attempt>(
    "SELECT resource_id, fingerprint FROM idempotent_requests WHERE actor_account_id = $1 AND scope = $2 AND operation_key = $3",
    [accountId, scope, key],
  );
  const attempt = rows[0];
  if (attempt && !attempt.fingerprint.equals(hash)) throw new TravelError(409, "IDEMPOTENCY_CONFLICT");
  return attempt?.resource_id;
}

async function saveAttempt(db: Queryable, accountId: string, scope: string, key: string, hash: Buffer, resourceId: string) {
  const result = await db.query(`
    INSERT INTO idempotent_requests (actor_account_id, scope, operation_key, fingerprint, resource_id)
    VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING
  `, [accountId, scope, key, hash, resourceId]);
  return Boolean(result.rowCount);
}

export function tripCoordinator(pool: Pool) {
  async function getTripAccess(db: Queryable, tripId: string, principal: Principal) {
    const trip = await getTrip(db, tripId);
    const access = trip && await getMembership(db, tripId, principal.accountId);
    if (!trip || !access) return tripMissing();
    return { trip, access };
  }

  async function inSnapshot<Result>(action: (db: PoolClient) => Promise<Result>) {
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      return action(db);
    });
  }

  async function read<Result>(
    tripId: string, principal: Principal, creator: boolean,
    action: (db: PoolClient, trip: TripHeader, access: TripAccess) => Promise<Result>,
  ) {
    return inSnapshot(async (db) => {
      const { trip, access } = await getTripAccess(db, tripId, principal);
      if (creator && access.role !== "creator") throw new TravelError(403, "CREATOR_REQUIRED");
      return action(db, trip, access);
    });
  }

  async function withWriteLock<Result>(
    tripId: string, principal: Principal, creator: boolean,
    action: (db: PoolClient, trip: TripHeader, access: TripAccess) => Promise<Result>,
  ) {
    return inTransaction(pool, async (db) => {
      const locked = await db.query("SELECT id FROM trips WHERE id = $1 FOR UPDATE", [tripId]);
      if (!locked.rowCount) tripMissing();
      const { trip, access } = await getTripAccess(db, tripId, principal);
      if (creator && access.role !== "creator") throw new TravelError(403, "CREATOR_REQUIRED");
      return action(db, trip, access);
    });
  }

  async function withTripWrite<Result extends object>(
    tripId: string, principal: Principal, creator: boolean, version: string | undefined,
    action: (db: PoolClient, trip: TripHeader, access: TripAccess) => Promise<Result>,
  ) {
    return withWriteLock(tripId, principal, creator, async (db, trip, access) => {
      requireVersion(version, trip);
      const result = await action(db, trip, access);
      return { ...result, version: await advanceVersion(db, tripId) };
    });
  }

  async function withTripCreation(
    tripId: string, principal: Principal, creator: boolean, version: string | undefined,
    table: "plan_entries" | "expenses", key: string, input: object,
    action: (db: PoolClient, trip: TripHeader, access: TripAccess) => Promise<{ id: string }>,
  ) {
    return withWriteLock(tripId, principal, creator, async (db, trip, access) => {
      if (!version || !/^[1-9]\d*$/.test(version)) invalid("version", "INVALID_VERSION");
      const scope = table + ":" + tripId;
      const hash = fingerprint(input);
      const previous = await findAttempt(db, principal.accountId, scope, key, hash);
      if (previous) {
        const found = await db.query(`SELECT 1 FROM ${table} WHERE id = $1 AND trip_id = $2`, [previous, tripId]);
        if (!found.rowCount) throw new TravelError(404, "RESOURCE_NOT_FOUND");
        return { id: previous, version: trip.version };
      }
      requireVersion(version, trip);
      const result = await action(db, trip, access);
      await saveAttempt(db, principal.accountId, scope, key, hash, result.id);
      return { ...result, version: await advanceVersion(db, tripId) };
    });
  }

  async function create(principal: Principal, input: TripInput, key: string) {
    const hash = fingerprint(input);
    return inTransaction(pool, async (db) => {
      const candidate = randomUUID();
      if (!(await saveAttempt(db, principal.accountId, "trips", key, hash, candidate))) {
        const previous = await findAttempt(db, principal.accountId, "trips", key, hash);
        if (!previous) throw new Error("Missing trip attempt");
        return getTripAccess(db, previous, principal);
      }
      if (!(await hasPublishedCity(db, input.cityId))) invalid("cityId", "CITY_UNAVAILABLE");
      if (input.endDate < input.startDate) invalid("endDate", "DATE_ORDER");
      await db.query("INSERT INTO trips (id, city_id, creator_account_id, start_date, end_date) VALUES ($1, $2, $3, $4, $5)", [
        candidate, input.cityId, principal.accountId, input.startDate, input.endDate,
      ]);
      await createCreatorMember(db, candidate, principal);
      return getTripAccess(db, candidate, principal);
    });
  }

  async function list(principal: Principal): Promise<TripList> {
    const { rows } = await pool.query<TripRow & { role: TripAccess["role"] }>(`
      SELECT ${columns}, CASE WHEN m.position = 1 THEN 'creator' ELSE 'participant' END AS role
      FROM members m JOIN trips t ON t.id = m.trip_id JOIN cities c ON c.id = t.city_id
      WHERE m.account_id = $1 ORDER BY t.start_date, t.id
    `, [principal.accountId]);
    return { trips: rows.map((row) => ({ trip: header(row), role: row.role })) };
  }

  async function deleteTrip(
    tripId: string, principal: Principal, version: string | undefined, beforeDelete: (db: PoolClient) => Promise<void>,
  ) {
    await withWriteLock(tripId, principal, true, async (db, trip) => {
      requireVersion(version, trip);
      await beforeDelete(db);
      await db.query("DELETE FROM trips WHERE id = $1", [tripId]);
    });
  }

  return { create, list, read, inSnapshot, withTripWrite, withTripCreation, deleteTrip };
}
