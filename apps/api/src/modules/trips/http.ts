import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import type { ExpenseInput, MemberInput } from "../../../../../packages/contracts/travel.ts";
import { bodyObject } from "../account/validation.ts";
import { addExpense, deleteExpense, hasExpenses, readExpenses, requireExpenseOwner, updateExpense } from "../expenses/storage.ts";
import { addPlanEntry, deletePlanEntry, listCities, listPlaces, readPlan, reorderPlan } from "../plan/storage.ts";
import { addMember, isRosterLocked, readRoster, removeMember, writeRosterLock } from "../roster/storage.ts";
import { readGuestPlan } from "../shared/guest-plan.ts";
import { tripCoordinator } from "./coordinator.ts";
import { invalid, TravelError, tripMissing } from "./errors.ts";

type Principal = { accountId: string; name: string };
const trips = "/api/v1/trips";
const trip = trips + "/:tripId";
const hexId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function isId(value: unknown): value is string {
  return typeof value === "string" && hexId.test(value);
}

function fieldId(value: unknown, field: string) {
  if (!isId(value)) return invalid(field, "INVALID_ID");
  return value.toLowerCase();
}

function routeId(request: FastifyRequest, name: string) {
  const value = bodyObject(request.params)[name];
  if (!isId(value)) return tripMissing();
  return value.toLowerCase();
}

function calendarDate(value: unknown, field: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
    return invalid(field, "INVALID_DATE");
  }
  const utc = new Date(value + "T00:00:00.000Z");
  if (Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== value) return invalid(field, "INVALID_DATE");
  return value;
}

function versionOf(request: FastifyRequest) {
  const value = request.headers["x-trip-version"];
  return typeof value === "string" ? value : undefined;
}

function attemptKey(request: FastifyRequest) {
  const header = request.headers["idempotency-key"];
  if (!isId(header)) return invalid("idempotencyKey", "INVALID_IDEMPOTENCY_KEY");
  return header.toLowerCase();
}

function changed(reply: FastifyReply, result: { version: string }, status = 200) {
  return reply.code(status).header("X-Trip-Version", result.version).send(result);
}

function expenseInput(body: unknown): ExpenseInput {
  const { title, amountKop, memberIds, payerId, exactKop } = bodyObject(body);
  if (payerId !== undefined) invalid("payerId", "PAYER_IMMUTABLE");
  if (typeof title !== "string" || !title.trim() || title.includes("\0")) return invalid("title", "REQUIRED_TITLE");
  if (typeof amountKop !== "string" || !/^\d+$/.test(amountKop) || BigInt(amountKop) <= 0n) {
    return invalid("amountKop", "INVALID_AMOUNT");
  }
  if (!Array.isArray(memberIds) || !memberIds.length) return invalid("memberIds", "EMPTY_SPLIT");
  if (!memberIds.every(isId)) return invalid("memberIds", "INVALID_MEMBER");
  const ids = memberIds.map((id) => id.toLowerCase());
  if (new Set(ids).size !== ids.length) return invalid("memberIds", "INVALID_MEMBER");
  const input = { title: title.trim(), amountKop, memberIds: ids };
  if (exactKop === undefined) return input;
  if (!Array.isArray(exactKop) || exactKop.length !== ids.length ||
      !exactKop.every((value) => typeof value === "string" && /^\d+$/.test(value) && BigInt(value) > 0n) ||
      exactKop.reduce((sum, value) => sum + BigInt(value), 0n) !== BigInt(amountKop)) {
    return invalid("exactKop", "INVALID_SHARES");
  }
  return { ...input, exactKop };
}

function memberInput(body: unknown): MemberInput {
  const input = bodyObject(body);
  if (input.kind === "account" && typeof input.email === "string") return { kind: "account", email: input.email };
  if (input.kind === "named" && typeof input.name === "string") return { kind: "named", name: input.name };
  return invalid("kind", "INVALID_MEMBER_KIND");
}

export function registerTravelHttp(
  api: FastifyInstance, pool: Pool, publicOrigin: string,
  getPrincipal: (session?: string) => Promise<Principal | null>, now: () => Date,
) {
  const coordinator = tripCoordinator(pool);

  api.addHook("onRequest", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (request.method !== "GET" && request.method !== "HEAD" && request.headers.origin !== publicOrigin) {
      return reply.code(403).send({ error: { code: "ORIGIN_NOT_ALLOWED" } });
    }
  });
  api.setErrorHandler((error, _request, reply) => {
    if (error instanceof TravelError) {
      return reply.code(error.status).send({ error: { code: error.message, fields: error.fields } });
    }
    const status = bodyObject(error).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      return reply.code(400).send({ error: { code: "VALIDATION_FAILED" } });
    }
    return reply.code(503).send({ error: { code: "SERVICE_UNAVAILABLE" } });
  });

  function secured(action: (request: FastifyRequest, reply: FastifyReply, principal: Principal) => Promise<unknown>) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      const principal = await getPrincipal(request.cookies.session);
      if (!principal) throw new TravelError(401, "SESSION_REQUIRED");
      return action(request, reply, principal);
    };
  }

  api.get("/api/v1/catalog/cities", secured(async () => ({ cities: await listCities(pool) })));
  api.get(trips, secured(async (_request, _reply, principal) => coordinator.list(principal)));
  api.post(trips, secured(async (request, reply, principal) => {
    const input = bodyObject(request.body);
    const result = await coordinator.create(principal, {
      cityId: fieldId(input.cityId, "cityId"),
      startDate: calendarDate(input.startDate, "startDate"),
      endDate: calendarDate(input.endDate, "endDate"),
    }, attemptKey(request));
    return reply.code(201).header("X-Trip-Version", result.trip.version).send(result);
  }));
  api.get(trip, secured((request, _reply, principal) => coordinator.read(routeId(request, "tripId"), principal, false,
    async (db, snapshot, access) => {
      const roster = await readRoster(db, snapshot.id);
      return { trip: snapshot, access, roster, plan: await readPlan(db, snapshot), expenses: await readExpenses(db, snapshot.id, roster) };
    })));
  api.delete(trip, secured(async (request, reply, principal) => {
    const tripId = routeId(request, "tripId");
    await coordinator.deleteTrip(tripId, principal, versionOf(request), async (db) => {
      if (await hasExpenses(db, tripId)) throw new TravelError(409, "TRIP_HAS_EXPENSES");
    });
    return reply.code(204).send();
  }));

  api.get(trip + "/places", secured((request, _reply, principal) => coordinator.read(routeId(request, "tripId"), principal, true,
    async (db, snapshot) => ({ places: await listPlaces(db, snapshot.city.id) }))));
  api.get(trip + "/plan", secured((request, _reply, principal) => coordinator.read(routeId(request, "tripId"), principal, false,
    async (db, snapshot) => ({ version: snapshot.version, plan: await readPlan(db, snapshot) }))));
  api.post(trip + "/plan/entries", secured(async (request, reply, principal) => {
    const { date, placeId } = bodyObject(request.body);
    const input = { placeId: fieldId(placeId, "placeId"), date: calendarDate(date, "date") };
    const result = await coordinator.withTripCreation(routeId(request, "tripId"), principal, true, versionOf(request),
      "plan_entries", attemptKey(request), input, (db, snapshot) => addPlanEntry(db, snapshot, input.placeId, input.date));
    return changed(reply, result, 201);
  }));
  api.put(trip + "/plan/days/:date/order", secured(async (request, reply, principal) => {
    const result = await coordinator.withTripWrite(routeId(request, "tripId"), principal, true, versionOf(request), async (db, snapshot) => {
      const date = calendarDate(bodyObject(request.params).date, "date");
      const { entryIds } = bodyObject(request.body);
      if (!Array.isArray(entryIds) || !entryIds.every(isId)) return invalid("entryIds", "INVALID_ENTRY_ORDER");
      await reorderPlan(db, snapshot, date, entryIds.map((id) => id.toLowerCase()));
      return {};
    });
    return changed(reply, result);
  }));
  api.delete(trip + "/plan/entries/:entryId", secured(async (request, reply, principal) => {
    const result = await coordinator.withTripWrite(routeId(request, "tripId"), principal, true, versionOf(request), async (db, snapshot) => {
      await deletePlanEntry(db, snapshot.id, routeId(request, "entryId"));
      return {};
    });
    return changed(reply, result);
  }));

  api.get(trip + "/roster", secured((request, _reply, principal) => coordinator.read(routeId(request, "tripId"), principal, false,
    async (db, snapshot) => ({ version: snapshot.version, roster: await readRoster(db, snapshot.id) }))));
  api.post(trip + "/roster/members", secured(async (request, reply, principal) => {
    const result = await coordinator.withTripWrite(routeId(request, "tripId"), principal, true, versionOf(request),
      (db, snapshot) => addMember(db, snapshot.id, memberInput(request.body)));
    return changed(reply, result, 201);
  }));
  api.delete(trip + "/roster/members/:memberId", secured(async (request, reply, principal) => {
    const result = await coordinator.withTripWrite(routeId(request, "tripId"), principal, true, versionOf(request), async (db, snapshot) => {
      await removeMember(db, snapshot.id, routeId(request, "memberId"));
      return {};
    });
    return changed(reply, result);
  }));
  api.post(trip + "/roster/leave", secured(async (request, reply, principal) => {
    await coordinator.withTripWrite(routeId(request, "tripId"), principal, false, versionOf(request), async (db, snapshot, access) => {
      await removeMember(db, snapshot.id, access.memberId);
      return {};
    });
    return reply.code(204).send();
  }));
  api.put(trip + "/roster/lock", secured(async (request, reply, principal) => {
    const result = await coordinator.withTripWrite(routeId(request, "tripId"), principal, true, versionOf(request), async (db, snapshot) => {
      const { locked } = bodyObject(request.body);
      if (typeof locked !== "boolean") return invalid("locked", "INVALID_LOCK_STATE");
      if (!locked && await hasExpenses(db, snapshot.id)) throw new TravelError(409, "TRIP_HAS_EXPENSES");
      const current = await isRosterLocked(db, snapshot.id);
      if (current !== locked) await writeRosterLock(db, snapshot.id, locked ? now() : null);
      return { roster: await readRoster(db, snapshot.id) };
    });
    return changed(reply, result);
  }));

  api.get(trip + "/expenses", secured((request, _reply, principal) => coordinator.read(routeId(request, "tripId"), principal, false,
    async (db, snapshot) => ({ version: snapshot.version, ...await readExpenses(db, snapshot.id, await readRoster(db, snapshot.id)) }))));
  api.post(trip + "/expenses", secured(async (request, reply, principal) => {
    const input = expenseInput(request.body);
    const result = await coordinator.withTripCreation(routeId(request, "tripId"), principal, false, versionOf(request),
      "expenses", attemptKey(request), input, async (db, snapshot, access) => {
        if (!(await isRosterLocked(db, snapshot.id))) throw new TravelError(409, "ROSTER_UNLOCKED");
        return addExpense(db, snapshot.id, access.memberId, input);
      });
    return changed(reply, result, 201);
  }));
  api.put(trip + "/expenses/:expenseId", secured(async (request, reply, principal) => {
    const result = await coordinator.withTripWrite(routeId(request, "tripId"), principal, false, versionOf(request), async (db, snapshot, access) => {
      const id = routeId(request, "expenseId");
      await requireExpenseOwner(db, snapshot.id, id, access.memberId);
      await updateExpense(db, snapshot.id, id, expenseInput(request.body));
      return {};
    });
    return changed(reply, result);
  }));
  api.delete(trip + "/expenses/:expenseId", secured(async (request, reply, principal) => {
    const result = await coordinator.withTripWrite(routeId(request, "tripId"), principal, false, versionOf(request), async (db, snapshot, access) => {
      const id = routeId(request, "expenseId");
      await requireExpenseOwner(db, snapshot.id, id, access.memberId);
      await deleteExpense(db, snapshot.id, id);
      if (!(await hasExpenses(db, snapshot.id))) await writeRosterLock(db, snapshot.id, null);
      return {};
    });
    return changed(reply, result);
  }));

  api.get<{ Params: { token: string } }>("/api/v1/shared/:token/plan", async (request, reply) => {
    reply.header("Referrer-Policy", "no-referrer");
    return coordinator.inSnapshot((db) => readGuestPlan(db, request.params.token));
  });
}
