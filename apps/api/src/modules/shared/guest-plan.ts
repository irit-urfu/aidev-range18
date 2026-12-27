import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import type { GuestPlan } from "../../../../../packages/contracts/travel.ts";
import { readPlan } from "../plan/storage.ts";
import { getTrip } from "../trips/coordinator.ts";
import { TravelError } from "../trips/errors.ts";

export async function readGuestPlan(db: PoolClient, token: string): Promise<GuestPlan> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(token)) throw new TravelError(404, "SHARED_PLAN_UNAVAILABLE");
  const { rows } = await db.query<{ trip_id: string }>("SELECT trip_id FROM shared_plan_links WHERE token_hash = $1", [
    createHash("sha256").update(token).digest(),
  ]);
  const trip = rows[0] && await getTrip(db, rows[0].trip_id);
  if (!trip) throw new TravelError(404, "SHARED_PLAN_UNAVAILABLE");
  const plan = await readPlan(db, trip);
  return {
    cityName: trip.city.name, startDate: trip.startDate, endDate: trip.endDate,
    days: plan.days.map(({ date, entries }) => ({ date, places: entries.map(({ place }) => ({ name: place.name })) })),
  };
}
