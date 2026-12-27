import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { City, Place, Plan, TripHeader } from "../../../../../packages/contracts/travel.ts";
import { invalid, TravelError } from "../trips/errors.ts";

type Queryable = Pick<PoolClient, "query">;

export async function listCities(db: Queryable) {
  const { rows } = await db.query<City>("SELECT id, name FROM cities WHERE catalog_prepared ORDER BY name, id");
  return rows;
}

export async function hasPublishedCity(db: Queryable, cityId: string) {
  const result = await db.query("SELECT 1 FROM cities WHERE id = $1 AND catalog_prepared", [cityId]);
  return Boolean(result.rowCount);
}

export async function listPlaces(db: Queryable, cityId: string) {
  const { rows } = await db.query<Place>(
    "SELECT id, name, description FROM places WHERE city_id = $1 AND published ORDER BY name, id",
    [cityId],
  );
  return rows;
}

export async function readPlan(db: Queryable, trip: TripHeader): Promise<Plan> {
  const { rows } = await db.query<{
    date: string; id: string | null; placeId: string | null; name: string | null; description: string | null;
  }>(`
    SELECT to_char(day, 'YYYY-MM-DD') AS date, e.id, p.id AS "placeId", p.name, p.description
    FROM generate_series($2::date::timestamp, $3::date::timestamp, '1 day'::interval) AS day
    LEFT JOIN plan_entries e ON e.trip_id = $1 AND e.visit_date = day::date
    LEFT JOIN places p ON e.place_id = p.id
    ORDER BY day, e.position
  `, [trip.id, trip.startDate, trip.endDate]);
  const days = new Map<string, Plan["days"][number]>();
  for (const row of rows) {
    let day = days.get(row.date);
    if (!day) {
      day = { date: row.date, entries: [] };
      days.set(row.date, day);
    }
    if (row.id && row.placeId && row.name !== null && row.description !== null) {
      day.entries.push({ id: row.id, place: { id: row.placeId, name: row.name, description: row.description } });
    }
  }
  return { days: [...days.values()] };
}

export async function addPlanEntry(db: Queryable, trip: TripHeader, placeId: string, date: string) {
  if (date < trip.startDate || date > trip.endDate) invalid("date", "DAY_OUTSIDE_TRIP");
  const place = await db.query("SELECT 1 FROM places WHERE id = $1 AND city_id = $2 AND published", [placeId, trip.city.id]);
  if (!place.rowCount) invalid("placeId", "PLACE_UNAVAILABLE");
  const id = randomUUID();
  await db.query(`
    INSERT INTO plan_entries (id, trip_id, place_id, visit_date, position)
    SELECT $1, $2, $3, $4, COALESCE(max(position), 0) + 1
    FROM plan_entries WHERE trip_id = $2 AND visit_date = $4
  `, [id, trip.id, placeId, date]);
  return { id };
}

export async function reorderPlan(db: Queryable, trip: TripHeader, date: string, entryIds: string[]) {
  if (date < trip.startDate || date > trip.endDate) invalid("date", "DAY_OUTSIDE_TRIP");
  const submitted = new Set(entryIds);
  const { rows } = await db.query<{ id: string }>("SELECT id FROM plan_entries WHERE trip_id = $1 AND visit_date = $2", [trip.id, date]);
  if (submitted.size !== entryIds.length || submitted.size !== rows.length || rows.some(({ id }) => !submitted.has(id))) {
    invalid("entryIds", "INVALID_ENTRY_ORDER");
  }
  await db.query(`
    UPDATE plan_entries AS entry SET position = incoming.position
    FROM unnest($3::uuid[]) WITH ORDINALITY AS incoming(id, position)
    WHERE entry.trip_id = $1 AND entry.visit_date = $2 AND entry.id = incoming.id
  `, [trip.id, date, entryIds]);
}

export async function deletePlanEntry(db: Queryable, tripId: string, entryId: string) {
  const result = await db.query("DELETE FROM plan_entries WHERE trip_id = $1 AND id = $2", [tripId, entryId]);
  if (!result.rowCount) throw new TravelError(404, "PLAN_ENTRY_NOT_FOUND");
}
