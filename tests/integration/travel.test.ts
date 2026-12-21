import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { InjectOptions, LightMyRequestResponse } from "fastify";
import { buildApp } from "../../apps/api/src/composition.ts";
import { authPath } from "../../packages/contracts/account.ts";
import { outboxTestKey, testDatabase } from "../support/account-environment.ts";

const origin = "https://go-russia.test";
const firstDay = "2027-06-12";
const secondDay = "2027-06-13";
const api = "/api/v1";
const tripsPath = api + "/trips";
const citiesPath = api + "/catalog/cities";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type City = { id: string; name: string };
type Place = City & { description: string };
type Trip = { id: string; city: City; startDate: string; endDate: string; version: string };
type Access = { role: "creator" | "participant"; memberId: string };
type Member = { id: string; name: string; kind: "account" | "named"; isCreator: boolean };
type Roster = { locked: boolean; members: Member[] };
type Plan = { days: { date: string; entries: { id: string; place: Place }[] }[] };
type Expense = {
  id: string;
  title: string;
  amountKop: string;
  payerId: string;
  shares: { memberId: string; shareKop: string }[];
};
type Expenses = {
  rosterLocked: boolean;
  totalKop: string;
  expenses: Expense[];
  balances: { memberId: string; balanceKop: string }[];
  transfers: { fromMemberId: string; toMemberId: string; amountKop: string }[];
};
type TripDetails = { trip: Trip; access: Access; plan: Plan; roster: Roster; expenses: Expenses };
type CreatedTrip = { trip: Trip; access: Access };
type ListedTrip = { trip: Trip; role: Access["role"] };
type Version = { version: string };
type Created = Version & { id: string };
type Failure = { error: { code: string; fields?: Record<string, string> } };
type RequestOptions = Omit<InjectOptions, "url" | "method">;

function status(response: LightMyRequestResponse, expected: number) {
  assert.equal(response.statusCode, expected, response.body);
}

function read<T>(response: LightMyRequestResponse) {
  status(response, 200);
  assert.equal(response.headers["cache-control"], "no-store");
  return response.json<T>();
}

function error(response: LightMyRequestResponse, expectedStatus: number, code?: string) {
  status(response, expectedStatus);
  const failure = response.json<Failure>();
  assert.equal(typeof failure.error?.code, "string");
  if (code) assert.equal(failure.error.code, code);
  return failure.error;
}

function fieldError(response: LightMyRequestResponse, field: string, reason: string) {
  const failure = error(response, 400);
  if (failure.code === "VALIDATION_FAILED") assert.equal(failure.fields?.[field], reason);
  else assert.equal(failure.code, reason);
}

function empty(response: LightMyRequestResponse) {
  status(response, 204);
  assert.equal(response.body, "");
}

function written<T extends Version>(response: LightMyRequestResponse, expectedStatus: 200 | 201, previous: string) {
  status(response, expectedStatus);
  const result = response.json<T>();
  assert.equal(result.version, (BigInt(previous) + 1n).toString());
  assert.equal(response.headers["x-trip-version"], result.version);
  return result;
}

async function setup(t: TestContext) {
  const { pool, close } = await testDatabase();
  let link: string | undefined;
  const { app, runMailOnce } = buildApp({
    pool, publicOrigin: origin, outboxKey: outboxTestKey(),
    sendMail: async (message) => { link = message.url; },
    now: () => new Date("2027-06-01T10:00:00Z"),
  });
  t.after(async () => {
    try { await app.close(); }
    finally { await close(); }
  });

  function client(cookie?: string) {
    return (method: InjectOptions["method"], url: string, options: RequestOptions = {}) =>
      app.inject({
        ...options, method, url,
        headers: { origin, ...(cookie ? { cookie } : {}), ...options.headers },
      });
  }
  const guest = client();

  async function account(name: string, email: string, verified = true) {
    const password = "A synthetic password 42";
    status(await guest("POST", authPath.register, { payload: { name, email, password } }), 201);
    if (!verified) return { email, request: guest };
    link = undefined;
    assert.equal(await runMailOnce(), true);
    assert.ok(link, "confirmation email was delivered");
    const token = new URLSearchParams(new URL(link).hash.slice(1)).get("token");
    assert.ok(token);
    empty(await guest("POST", authPath.confirm, { payload: { token } }));
    const login = await guest("POST", authPath.login, { payload: { email, password } });
    status(login, 200);
    const setCookie = login.headers["set-cookie"];
    const session = (Array.isArray(setCookie) ? setCookie : [setCookie])
      .find((header) => header?.startsWith("session="));
    assert.ok(session);
    return { email, request: client(session.split(";")[0]) };
  }

  const owner = await account("Анна", "anna@example.test");
  async function catalog() {
    const response = await owner.request("GET", citiesPath);
    status(response, 200);
    return response.json<{ cities: City[] }>().cities;
  }
  const kazan = (await catalog()).find(({ name }) => name === "Казань");
  const cityId = kazan?.id ?? randomUUID();
  if (!kazan) {
    await pool.query("INSERT INTO cities (id, name, catalog_prepared) VALUES ($1, 'Казань', true)", [cityId]);
  }
  for (const [name, description] of [
    ["Казанский кремль", "Синтетическое описание кремля"],
    ["Озеро Кабан", "Синтетическое описание озера"],
  ]) {
    await pool.query(`INSERT INTO places (id, city_id, name, description, published)
      SELECT $1, $2, $3, $4, true WHERE NOT EXISTS (SELECT 1 FROM places WHERE city_id = $2 AND name = $3)`,
    [randomUUID(), cityId, name, description]);
  }
  const city = (await catalog()).find(({ id }) => id === cityId);
  assert.ok(city, "prepared Kazan is available from the catalog");
  assert.match(city.id, uuid);

  function createRequest(startDate = firstDay, endDate = secondDay, selectedCity = cityId, key = randomUUID()) {
    return owner.request("POST", tripsPath, {
      headers: { "idempotency-key": key }, payload: { cityId: selectedCity, startDate, endDate },
    });
  }

  async function createTrip() {
    return createdTrip(await createRequest());
  }

  async function share(tripId: string) {
    const token = randomBytes(32).toString("base64url");
    await pool.query("INSERT INTO shared_plan_links (token_hash, trip_id) VALUES ($1, $2)", [
      createHash("sha256").update(token).digest(), tripId,
    ]);
    return { token, path: `${api}/shared/${token}/plan` };
  }

  return { pool, guest, owner: owner.request, account, city, createRequest, createTrip, share };
}

function createdTrip(response: LightMyRequestResponse) {
  status(response, 201);
  const result = response.json<CreatedTrip>();
  assert.match(result.trip.id, uuid);
  assert.match(result.access.memberId, uuid);
  assert.equal(response.headers["x-trip-version"], result.trip.version);
  return result;
}

type Fixture = Awaited<ReturnType<typeof setup>>;

function mutation(version: string, payload?: object, key?: string): RequestOptions {
  const headers: Record<string, string> = { "x-trip-version": version };
  if (key) headers["idempotency-key"] = key;
  return { headers, payload };
}

function tripPath(trip: Trip) {
  return `${tripsPath}/${trip.id}`;
}

async function places(fx: Fixture, path: string) {
  const response = await fx.owner("GET", `${path}/places`);
  const { places: available } = read<{ places: Place[] }>(response);
  const kremlin = available.find(({ name }) => name === "Казанский кремль");
  assert.ok(kremlin);
  assert.match(kremlin.id, uuid);
  const another = available.find(({ id }) => id !== kremlin.id);
  assert.ok(another, "Kazan has another published place");
  return { kremlin, another };
}

async function addAccount(fx: Fixture, path: string, version: string, email: string) {
  return written<Created>(await fx.owner("POST", `${path}/roster/members`,
    mutation(version, { kind: "account", email })), 201, version);
}

async function addNamed(fx: Fixture, path: string, version: string, name = "Лена") {
  return written<Created>(await fx.owner("POST", `${path}/roster/members`,
    mutation(version, { kind: "named", name })), 201, version);
}

async function setLock(fx: Fixture, path: string, version: string, locked: boolean) {
  const result = written<Version & { roster: Roster }>(await fx.owner("PUT", `${path}/roster/lock`,
    mutation(version, { locked })), 200, version);
  assert.equal(result.roster.locked, locked);
  return result;
}

async function group(fx: Fixture) {
  const { trip, access } = await fx.createTrip();
  const path = tripPath(trip);
  const participant = await fx.account("Михаил", "mikhail@example.test");
  const mikhail = await addAccount(fx, path, trip.version, participant.email);
  const lena = await addNamed(fx, path, mikhail.version);
  const memberIds = [access.memberId, mikhail.id, lena.id];
  return { path, trip, memberIds, participant, version: lena.version };
}

test("М-01 · подготовленный город, создание из каталога, приватность и одновременный повтор", async (t) => {
  const fx = await setup(t);
  const outsider = await fx.account("Михаил", "mikhail@example.test");
  const unprepared = randomUUID();
  await fx.pool.query("INSERT INTO cities (id, name, catalog_prepared) VALUES ($1, $2, false)", [unprepared, "Тестоград"]);
  const catalog = await fx.owner("GET", citiesPath);
  status(catalog, 200);
  assert.ok(!catalog.json<{ cities: City[] }>().cities.some(({ id }) => id === unprepared));

  const key = randomUUID();
  fieldError(await fx.createRequest(firstDay, "2027-06-11", fx.city.id, key), "endDate", "DATE_ORDER");
  fieldError(await fx.createRequest(firstDay, firstDay, unprepared, key), "cityId", "CITY_UNAVAILABLE");
  assert.deepEqual(read<{ trips: ListedTrip[] }>(await fx.owner("GET", tripsPath)).trips, []);
  const requests = await Promise.all([
    fx.createRequest(firstDay, firstDay, fx.city.id, key),
    fx.createRequest(firstDay, firstDay, fx.city.id, key),
  ]);
  const first = createdTrip(requests[0]);
  const replay = createdTrip(requests[1]);
  assert.deepEqual(replay, first);
  assert.deepEqual(first.trip, { id: first.trip.id, city: fx.city, startDate: firstDay, endDate: firstDay, version: "1" });
  assert.equal(first.access.role, "creator");
  error(await fx.createRequest(firstDay, secondDay, fx.city.id, key), 409, "IDEMPOTENCY_CONFLICT");

  const details = read<TripDetails>(await fx.owner("GET", tripPath(first.trip)));
  assert.deepEqual(details.trip, first.trip);
  assert.deepEqual(details.access, first.access);
  assert.deepEqual(details.roster, {
    locked: false, members: [{ id: first.access.memberId, name: "Анна", kind: "account", isCreator: true }],
  });
  assert.deepEqual(details.plan.days, [{ date: firstDay, entries: [] }]);
  assert.deepEqual(read<{ trips: ListedTrip[] }>(await fx.owner("GET", tripsPath)).trips,
    [{ trip: first.trip, role: "creator" }]);
  const second = createdTrip(await fx.createRequest(firstDay, firstDay));
  assert.notEqual(second.trip.id, first.trip.id);

  assert.deepEqual(read<{ trips: ListedTrip[] }>(await outsider.request("GET", tripsPath)).trips, []);
  error(await outsider.request("GET", tripPath(first.trip)), 404);
  for (const path of [citiesPath, tripsPath, tripPath(first.trip)]) error(await fx.guest("GET", path), 401);
  const createOptions = {
    headers: { "idempotency-key": randomUUID() }, payload: { cityId: fx.city.id, startDate: firstDay, endDate: firstDay },
  };
  error(await fx.guest("POST", tripsPath, createOptions), 401);
  error(await fx.owner("POST", tripsPath, { ...createOptions, headers: { ...createOptions.headers, origin: "https://other.test" } }), 403);
  const listed = read<{ trips: ListedTrip[] }>(await fx.owner("GET", tripsPath));
  assert.deepEqual(new Set(listed.trips.map(({ trip }) => trip.id)), new Set([first.trip.id, second.trip.id]));
  assert.equal(listed.trips.length, 2);
});

test("М-01 · сбой записи создателя откатывает поездку, состав и ключ попытки", async (t) => {
  const fx = await setup(t);
  await fx.pool.query("ALTER TABLE members ADD CONSTRAINT test_reject_creator CHECK (position <> 1)");
  const key = randomUUID();
  error(await fx.createRequest(firstDay, firstDay, fx.city.id, key), 503);
  assert.deepEqual(read<{ trips: ListedTrip[] }>(await fx.owner("GET", tripsPath)).trips, []);
  for (const table of ["trips", "rosters", "members", "idempotent_requests"]) {
    assert.equal((await fx.pool.query(`SELECT 1 FROM ${table}`)).rowCount, 0, table);
  }
  await fx.pool.query("ALTER TABLE members DROP CONSTRAINT test_reject_creator");
  assert.equal(createdTrip(await fx.createRequest(firstDay, firstDay, fx.city.id, key)).trip.version, "1");
});

test("М-02 · план по дням, отдельные записи одного места, перестановка и конфликт версии", async (t) => {
  const fx = await setup(t);
  const { trip } = await fx.createTrip();
  const path = tripPath(trip);
  const planPath = `${path}/plan`;
  const entries = `${planPath}/entries`;
  const ordering = `${planPath}/days/${firstDay}/order`;
  const { kremlin } = await places(fx, path);
  const initial = read<Version & { plan: Plan }>(await fx.owner("GET", planPath));
  assert.deepEqual(initial, {
    version: trip.version, plan: { days: [{ date: firstDay, entries: [] }, { date: secondDay, entries: [] }] },
  });
  const participant = await fx.account("Михаил", "mikhail@example.test");
  const joined = await addAccount(fx, path, trip.version, participant.email);
  const input = { placeId: kremlin.id, date: firstDay };
  const key = randomUUID();
  error(await participant.request("POST", entries, mutation(joined.version, input, key)), 403);
  error(await participant.request("GET", `${path}/places`), 403);
  const add = mutation(joined.version, input, key);
  error(await fx.owner("POST", entries, { ...add, headers: { ...add.headers, origin: "https://other.test" } }), 403);
  fieldError(await fx.owner("POST", entries, mutation(joined.version, { ...input, date: "2027-06-14" }, key)),
    "date", "DAY_OUTSIDE_TRIP");
  const first = written<Created>(await fx.owner("POST", entries, mutation(joined.version, input, key)), 201, joined.version);
  const nextKey = randomUUID();
  error(await fx.owner("POST", entries, mutation(joined.version, input, nextKey)), 409, "STALE_VERSION");
  const fresh = read<Version & { plan: Plan }>(await fx.owner("GET", planPath));
  assert.equal(fresh.version, first.version);
  assert.deepEqual(fresh.plan.days[0].entries, [{ id: first.id, place: kremlin }]);
  const second = written<Created>(await fx.owner("POST", entries, mutation(fresh.version, input, nextKey)), 201, fresh.version);
  assert.notEqual(second.id, first.id);

  fieldError(await fx.owner("PUT", ordering, mutation(second.version, { entryIds: [first.id] })), "entryIds", "INVALID_ENTRY_ORDER");
  const order = written<Version>(await fx.owner("PUT", ordering,
    mutation(second.version, { entryIds: [second.id, first.id] })), 200, second.version);
  const reordered = read<Version & { plan: Plan }>(await participant.request("GET", planPath));
  assert.deepEqual(reordered, { version: order.version, plan: { days: [
    { date: firstDay, entries: [{ id: second.id, place: kremlin }, { id: first.id, place: kremlin }] },
    { date: secondDay, entries: [] },
  ] } });
  const retry = await fx.owner("POST", entries, mutation(joined.version, input, key));
  status(retry, 201);
  assert.deepEqual(retry.json<Created>(), { id: first.id, version: order.version });
  assert.equal(retry.headers["x-trip-version"], order.version);
  error(await fx.owner("DELETE", `${entries}/${first.id}`, mutation(second.version)), 409, "STALE_VERSION");
  const deleted = written<Version>(await fx.owner("DELETE", `${entries}/${first.id}`, mutation(order.version)), 200, order.version);
  const final = read<Version & { plan: Plan }>(await participant.request("GET", planPath));
  assert.deepEqual(final, { version: deleted.version, plan: { days: [
    { date: firstDay, entries: [{ id: second.id, place: kremlin }] }, { date: secondDay, entries: [] },
  ] } });
  error(await fx.owner("POST", entries, mutation(deleted.version, input, key)), 404);
});

test("М-03 · порядок и исключение участников, выход до фиксации, защита фиксированного состава", async (t) => {
  const fx = await setup(t);
  const { path, trip, memberIds: [anna, mikhail, lena], participant, version } = await group(fx);
  const rosterPath = `${path}/roster`;
  const memberPath = `${rosterPath}/members`;
  const leave = `${rosterPath}/leave`;
  const unverified = await fx.account("Борис", "boris@example.test", false);
  const expectedMembers: Member[] = [
    { id: anna, name: "Анна", kind: "account", isCreator: true },
    { id: mikhail, name: "Михаил", kind: "account", isCreator: false },
    { id: lena, name: "Лена", kind: "named", isCreator: false },
  ];
  assert.deepEqual(read<Version & { roster: Roster }>(await participant.request("GET", rosterPath)),
    { version, roster: { locked: false, members: expectedMembers } });
  const joined = read<TripDetails>(await participant.request("GET", path));
  assert.deepEqual(joined.access, { role: "participant", memberId: mikhail });
  assert.deepEqual(read<{ trips: ListedTrip[] }>(await participant.request("GET", tripsPath)).trips,
    [{ trip: { ...trip, version }, role: "participant" }]);
  error(await fx.owner("POST", memberPath, mutation(version, { kind: "named", name: "  лена " })), 409, "DUPLICATE_MEMBER");
  for (const email of ["unknown@example.test", unverified.email]) {
    fieldError(await fx.owner("POST", memberPath, mutation(version, { kind: "account", email })), "email", "ACCOUNT_NOT_FOUND");
  }
  error(await participant.request("DELETE", `${memberPath}/${lena}`, mutation(version)), 403, "CREATOR_REQUIRED");
  error(await fx.owner("DELETE", `${memberPath}/${anna}`, mutation(version)), 403, "CREATOR_PROTECTED");
  error(await fx.owner("POST", leave, mutation(version)), 403);

  const removed = written<Version>(await fx.owner("DELETE", `${memberPath}/${lena}`, mutation(version)), 200, version);
  error(await participant.request("POST", leave, mutation(version)), 409, "STALE_VERSION");
  empty(await participant.request("POST", leave, mutation(removed.version)));
  assert.deepEqual(read<{ trips: ListedTrip[] }>(await participant.request("GET", tripsPath)).trips, []);
  for (const privatePath of [path, rosterPath, `${path}/plan`, `${path}/expenses`]) {
    error(await participant.request("GET", privatePath), 404);
  }
  error(await participant.request("POST", leave, mutation(removed.version)), 404);
  const afterLeave = read<Version & { roster: Roster }>(await fx.owner("GET", rosterPath));
  assert.deepEqual(afterLeave, { version: (BigInt(removed.version) + 1n).toString(), roster: {
    locked: false, members: [expectedMembers[0]],
  } });

  const returned = await addAccount(fx, path, afterLeave.version, participant.email.toUpperCase());
  const restored = await addNamed(fx, path, returned.version);
  const membersInOrder = [anna, returned.id, restored.id];
  const locked = await setLock(fx, path, restored.version, true);
  assert.deepEqual(locked.roster.members.map(({ id }) => id), membersInOrder);
  error(await fx.owner("POST", memberPath, mutation(locked.version, { kind: "named", name: "Ира" })), 409, "ROSTER_LOCKED");
  error(await fx.owner("DELETE", `${memberPath}/${restored.id}`, mutation(locked.version)), 409, "ROSTER_LOCKED");
  error(await participant.request("POST", leave, mutation(locked.version)), 409, "ROSTER_LOCKED");
  assert.deepEqual(read<Version & { roster: Roster }>(await participant.request("GET", rosterPath)), locked);
  const unlocked = await setLock(fx, path, locked.version, false);
  assert.deepEqual(unlocked.roster.members, locked.roster.members);
});

test("М-04 · добавление расхода, точные доли и расчёт из одного снимка", async (t) => {
  const fx = await setup(t);
  const { path, memberIds: [anna, mikhail, lena], participant, version } = await group(fx);
  const expensesPath = `${path}/expenses`;
  const lunch = { title: "Обед", amountKop: "480000", memberIds: [lena, mikhail, anna] };
  const key = randomUUID();
  error(await fx.owner("POST", expensesPath, mutation(version, lunch, key)), 409, "ROSTER_UNLOCKED");
  const locked = await setLock(fx, path, version, true);
  const outsider = await fx.account("Олег", "oleg@example.test");
  error(await outsider.request("GET", expensesPath), 404);
  error(await outsider.request("POST", expensesPath, mutation(locked.version, lunch, key)), 404);
  const anotherTrip = await fx.createTrip();
  const invalidCases = [
    { input: { ...lunch, amountKop: "0" }, field: "amountKop", reason: "INVALID_AMOUNT" },
    { input: { ...lunch, amountKop: "480000.001" }, field: "amountKop", reason: "INVALID_AMOUNT" },
    { input: { ...lunch, title: "   " }, field: "title", reason: "REQUIRED_TITLE" },
    { input: { ...lunch, memberIds: [] }, field: "memberIds", reason: "EMPTY_SPLIT" },
    { input: { ...lunch, memberIds: [anna, anna] }, field: "memberIds", reason: "INVALID_MEMBER" },
    { input: { ...lunch, memberIds: [anna, anotherTrip.access.memberId] }, field: "memberIds", reason: "INVALID_MEMBER" },
  ];
  for (const { input, field, reason } of invalidCases) {
    const refusal = error(await fx.owner("POST", expensesPath, mutation(locked.version, input, key)), 400, "VALIDATION_FAILED");
    assert.equal(refusal.fields?.[field], reason);
  }

  const created = written<Created>(await fx.owner("POST", expensesPath, mutation(locked.version, lunch, key)), 201, locked.version);
  const repeated = await fx.owner("POST", expensesPath, mutation(locked.version, lunch, key));
  status(repeated, 201);
  assert.deepEqual(repeated.json<Created>(), created);
  error(await fx.owner("POST", expensesPath, mutation(created.version, { ...lunch, title: "Ужин" }, key)), 409, "IDEMPOTENCY_CONFLICT");
  error(await fx.owner("PUT", `${path}/roster/lock`, mutation(created.version, { locked: false })), 409, "TRIP_HAS_EXPENSES");

  const view = read<Version & Expenses>(await participant.request("GET", expensesPath));
  assert.deepEqual(view, {
    version: created.version, rosterLocked: true, totalKop: "480000",
    expenses: [{ id: created.id, title: lunch.title, amountKop: lunch.amountKop, payerId: anna, shares: [
      { memberId: anna, shareKop: "160000" }, { memberId: mikhail, shareKop: "160000" }, { memberId: lena, shareKop: "160000" },
    ] }],
    balances: [{ memberId: anna, balanceKop: "320000" }, { memberId: mikhail, balanceKop: "-160000" }, { memberId: lena, balanceKop: "-160000" }],
    transfers: [
      { fromMemberId: mikhail, toMemberId: anna, amountKop: "160000" }, { fromMemberId: lena, toMemberId: anna, amountKop: "160000" },
    ],
  });

  const rides = { title: "Такси", amountKop: "100001", memberIds: [lena, anna] };
  const ride = written<Created>(await participant.request("POST", expensesPath,
    mutation(created.version, rides, randomUUID())), 201, created.version);
  const aggregate = read<TripDetails>(await fx.owner("GET", path));
  assert.equal(aggregate.trip.version, ride.version);
  assert.equal(aggregate.roster.locked, aggregate.expenses.rosterLocked);
  const { version: expensesVersion, ...latest } = read<Version & Expenses>(await fx.owner("GET", expensesPath));
  assert.equal(expensesVersion, aggregate.trip.version);
  assert.deepEqual(aggregate.expenses, latest);
  assert.equal(latest.totalKop, "580001");
  assert.equal(latest.expenses.length, 2);
  assert.deepEqual(latest.expenses.find(({ id }) => id === ride.id), {
    id: ride.id, title: rides.title, amountKop: rides.amountKop, payerId: mikhail,
    shares: [{ memberId: anna, shareKop: "50001" }, { memberId: lena, shareKop: "50000" }],
  });
  assert.deepEqual(latest.balances, [
    { memberId: anna, balanceKop: "269999" }, { memberId: mikhail, balanceKop: "-59999" }, { memberId: lena, balanceKop: "-210000" },
  ]);
  assert.deepEqual(latest.transfers, [
    { fromMemberId: mikhail, toMemberId: anna, amountKop: "59999" },
    { fromMemberId: lena, toMemberId: anna, amountKop: "210000" },
  ]);
});

test("М-05 · меняет только плательщик, параллельное изменение и удаление последнего расхода", async (t) => {
  const fx = await setup(t);
  const { path, memberIds, participant, version } = await group(fx);
  const [anna, mikhail, lena] = memberIds;
  const expensesPath = `${path}/expenses`;
  const locked = await setLock(fx, path, version, true);
  const original = { title: "Обед", amountKop: "480000", memberIds };
  const created = written<Created>(await participant.request("POST", expensesPath,
    mutation(locked.version, original, randomUUID())), 201, locked.version);
  const expensePath = `${expensesPath}/${created.id}`;
  const update = { title: "Обед и чай", amountKop: "300000", memberIds: [anna, lena] };
  error(await fx.owner("PUT", expensePath, mutation(created.version, update)), 403, "EXPENSE_OWNER_REQUIRED");
  error(await fx.owner("DELETE", expensePath, mutation(created.version)), 403, "EXPENSE_OWNER_REQUIRED");
  const before = read<Version & Expenses>(await fx.owner("GET", expensesPath));
  assert.equal(before.version, created.version);
  assert.equal(before.totalKop, original.amountKop);
  assert.equal(before.expenses[0].title, original.title);

  const alternatives = [update, { ...update, title: "Обед и десерт" }];
  const updates = await Promise.all(alternatives.map((input) => participant.request("PUT", expensePath, mutation(created.version, input))));
  assert.deepEqual(updates.map(({ statusCode }) => statusCode).sort(), [200, 409]);
  const winner = updates.findIndex(({ statusCode }) => statusCode === 200);
  const updated = written<Version>(updates[winner], 200, created.version);
  error(updates[1 - winner], 409, "STALE_VERSION");
  const afterEdit = read<Version & Expenses>(await fx.owner("GET", expensesPath));
  assert.deepEqual(afterEdit, {
    version: updated.version, rosterLocked: true, totalKop: "300000",
    expenses: [{ id: created.id, title: alternatives[winner].title, amountKop: "300000", payerId: mikhail, shares: [
      { memberId: anna, shareKop: "150000" }, { memberId: lena, shareKop: "150000" },
    ] }],
    balances: [
      { memberId: anna, balanceKop: "-150000" }, { memberId: mikhail, balanceKop: "300000" }, { memberId: lena, balanceKop: "-150000" },
    ],
    transfers: [
      { fromMemberId: anna, toMemberId: mikhail, amountKop: "150000" },
      { fromMemberId: lena, toMemberId: mikhail, amountKop: "150000" },
    ],
  });
  error(await participant.request("DELETE", expensePath, mutation(created.version)), 409, "STALE_VERSION");

  await fx.pool.query("ALTER TABLE rosters ADD CONSTRAINT test_reject_unlock CHECK (locked_at IS NOT NULL)");
  error(await participant.request("DELETE", expensePath, mutation(updated.version)), 503);
  assert.deepEqual(read<Version & Expenses>(await fx.owner("GET", expensesPath)), afterEdit);
  assert.equal((await fx.pool.query("SELECT 1 FROM expense_members WHERE expense_id = $1", [created.id])).rowCount, 2);
  await fx.pool.query("ALTER TABLE rosters DROP CONSTRAINT test_reject_unlock");

  const removed = written<Version>(await participant.request("DELETE", expensePath, mutation(updated.version)), 200, updated.version);
  const aggregate = read<TripDetails>(await fx.owner("GET", path));
  assert.equal(aggregate.trip.version, removed.version);
  assert.equal(aggregate.roster.locked, false);
  assert.deepEqual(aggregate.expenses, {
    rosterLocked: false, totalKop: "0", expenses: [], transfers: [],
    balances: memberIds.map((memberId) => ({ memberId, balanceKop: "0" })),
  });
  assert.equal((await fx.pool.query("SELECT 1 FROM expense_members WHERE expense_id = $1", [created.id])).rowCount, 0);
  const key = randomUUID();
  error(await participant.request("POST", expensesPath, mutation(removed.version, original, key)), 409, "ROSTER_UNLOCKED");
  const relocked = await setLock(fx, path, removed.version, true);
  const next = written<Created>(await participant.request("POST", expensesPath,
    mutation(relocked.version, original, key)), 201, relocked.version);
  assert.notEqual(next.id, created.id);
});

test("М-06 · общая ссылка показывает свежий план без состава и расходов", async (t) => {
  const fx = await setup(t);
  const { path, trip, memberIds, version } = await group(fx);
  const { kremlin, another } = await places(fx, path);
  const entries = `${path}/plan/entries`;
  const first = written<Created>(await fx.owner("POST", entries,
    mutation(version, { placeId: kremlin.id, date: firstDay }, randomUUID())), 201, version);
  const locked = await setLock(fx, path, first.version, true);
  const expense = { title: "Закрытый обед", amountKop: "480000", memberIds };
  const expensePath = `${path}/expenses`;
  const saved = written<Created>(await fx.owner("POST", expensePath,
    mutation(locked.version, expense, randomUUID())), 201, locked.version);
  const shared = await fx.share(trip.id);
  const expected = { cityName: "Казань", startDate: firstDay, endDate: secondDay, days: [
    { date: firstDay, places: [{ name: kremlin.name }] }, { date: secondDay, places: [] },
  ] };
  assert.deepEqual(read(await fx.guest("GET", shared.path)), expected);
  error(await fx.guest("GET", `${api}/shared/${randomBytes(32).toString("base64url")}/plan`), 404, "SHARED_PLAN_UNAVAILABLE");

  for (const privatePath of [path, `${path}/places`, `${path}/plan`, `${path}/roster`, expensePath]) {
    error(await fx.guest("GET", privatePath, { headers: { cookie: `session=${shared.token}` } }), 401);
  }
  const input = { placeId: another.id, date: secondDay };
  const key = randomUUID();
  const add = mutation(saved.version, input, key);
  error(await fx.guest("POST", entries, { ...add, headers: { ...add.headers, cookie: `session=${shared.token}` } }), 401);
  error(await fx.guest("DELETE", path, mutation(saved.version)), 401);
  written<Created>(await fx.owner("POST", entries, add), 201, saved.version);
  assert.deepEqual(read(await fx.guest("GET", shared.path)), { ...expected, days: [
    expected.days[0], { date: secondDay, places: [{ name: another.name }] },
  ] });
});

test("М-07 · расходы и роль защищают поездку, удаление каскадно закрывает прежние адреса", async (t) => {
  const fx = await setup(t);
  const { path, trip, memberIds, participant, version } = await group(fx);
  const other = await fx.createTrip();
  const { kremlin } = await places(fx, path);
  const entry = written<Created>(await fx.owner("POST", `${path}/plan/entries`,
    mutation(version, { placeId: kremlin.id, date: firstDay }, randomUUID())), 201, version);
  const shared = await fx.share(trip.id);
  read(await fx.guest("GET", shared.path));
  error(await participant.request("DELETE", path, mutation(entry.version)), 403);
  error(await fx.owner("DELETE", path, mutation(version)), 409, "STALE_VERSION");
  const locked = await setLock(fx, path, entry.version, true);
  const expense = { title: "Завтрак", amountKop: "90000", memberIds };
  const expensesPath = `${path}/expenses`;
  const saved = written<Created>(await fx.owner("POST", expensesPath,
    mutation(locked.version, expense, randomUUID())), 201, locked.version);
  error(await fx.owner("DELETE", path, mutation(saved.version)), 409, "TRIP_HAS_EXPENSES");
  const protectedTrip = read<TripDetails>(await participant.request("GET", path));
  assert.equal(protectedTrip.trip.version, saved.version);
  assert.equal(protectedTrip.expenses.totalKop, "90000");
  read(await fx.guest("GET", shared.path));

  const removed = written<Version>(await fx.owner("DELETE", `${expensesPath}/${saved.id}`,
    mutation(saved.version)), 200, saved.version);
  empty(await fx.owner("DELETE", path, mutation(removed.version)));
  const unknown = await fx.guest("GET", `${api}/shared/${randomBytes(32).toString("base64url")}/plan`);
  const oldLink = await fx.guest("GET", shared.path);
  error(oldLink, 404, "SHARED_PLAN_UNAVAILABLE");
  error(unknown, 404, "SHARED_PLAN_UNAVAILABLE");
  assert.deepEqual(oldLink.json(), unknown.json());
  error(await fx.owner("GET", path), 404);
  error(await participant.request("GET", path), 404);
  assert.deepEqual(read<{ trips: ListedTrip[] }>(await participant.request("GET", tripsPath)).trips, []);
  assert.deepEqual(read<{ trips: ListedTrip[] }>(await fx.owner("GET", tripsPath)).trips, [{ trip: other.trip, role: "creator" }]);
  for (const table of ["members", "rosters", "plan_entries", "shared_plan_links"]) {
    assert.equal((await fx.pool.query(`SELECT 1 FROM ${table} WHERE trip_id = $1`, [trip.id])).rowCount, 0, table);
  }
});

test("М-07 · одновременное удаление поездки и добавление первого расхода дают один результат", async (t) => {
  const fx = await setup(t);
  const { path, memberIds, participant, version } = await group(fx);
  const locked = await setLock(fx, path, version, true);
  const expense = { title: "Завтрак", amountKop: "90000", memberIds };
  const [remove, add] = await Promise.all([
    fx.owner("DELETE", path, mutation(locked.version)),
    participant.request("POST", `${path}/expenses`, mutation(locked.version, expense, randomUUID())),
  ]);
  if (remove.statusCode === 204) {
    empty(remove);
    error(add, 404);
    error(await fx.owner("GET", path), 404);
  } else {
    const saved = written<Created>(add, 201, locked.version);
    error(remove, 409);
    const view = read<TripDetails>(await fx.owner("GET", path));
    assert.equal(view.trip.version, saved.version);
    assert.equal(view.expenses.totalKop, expense.amountKop);
    assert.deepEqual(view.expenses.expenses.map(({ id }) => id), [saved.id]);
  }
});

test("Точные доли · создание, повтор, отказ без записи и изменение режима", async (t) => {
  const fx = await setup(t);
  const { path, memberIds: [anna, mikhail], participant, version } = await group(fx);
  const locked = await setLock(fx, path, version, true);
  const url = path + "/expenses";
  const key = randomUUID();
  const base = { title: "Билеты", amountKop: "100000", memberIds: [mikhail, anna] };
  const input = { ...base, exactKop: ["30000", "70000"] };
  const created = written<Created>(await fx.owner("POST", url, mutation(locked.version, input, key)), 201, locked.version);
  const get = async () => read<Version & Expenses>(await participant.request("GET", url));
  const snapshot = await get();
  assert.deepEqual(snapshot.expenses[0].shares, [
    { memberId: anna, shareKop: "70000" }, { memberId: mikhail, shareKop: "30000" },
  ]);
  assert.deepEqual(snapshot.transfers, [{ fromMemberId: mikhail, toMemberId: anna, amountKop: "30000" }]);
  assert.deepEqual(snapshot.balances.map((b) => b.balanceKop), ["30000", "-30000", "0"]);
  assert.deepEqual((await fx.owner("POST", url, mutation(locked.version, input, key))).json(), created);
  const changed = { ...base, exactKop: ["1", "99999"] };
  error(await fx.owner("POST", url, mutation(created.version, changed, key)), 409, "IDEMPOTENCY_CONFLICT");
  const item = url + "/" + created.id;
  error(await participant.request("PUT", item, mutation(created.version, changed)), 403, "EXPENSE_OWNER_REQUIRED");
  for (const exactKop of [null, {}, ["100000"], ["1", "1", "99998"], ["0", "100000"],
    ["1", "99998"], ["2", "99999"], [1, "99999"], ["1.5", "99998.5"], ["-1", "100001"]]) {
    const failure = error(await fx.owner("PUT", item, mutation(created.version, { ...base, exactKop })), 400, "VALIDATION_FAILED");
    assert.equal(failure.fields?.exactKop, "INVALID_SHARES");
  }
  assert.deepEqual(await get(), snapshot);
  const edited = written<Version>(await fx.owner("PUT", item, mutation(created.version, changed)), 200, created.version);
  assert.equal((await get()).transfers[0].amountKop, "1");
  written<Version>(await fx.owner("PUT", item, mutation(edited.version, base)), 200, edited.version);
  assert.equal((await get()).transfers[0].amountKop, "50000");
});
