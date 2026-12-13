import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { buildApp } from "../../apps/api/src/composition.ts";
import { authPath } from "../../packages/contracts/account.ts";
import { outboxTestKey, testDatabase } from "../support/account-environment.ts";

const origin = "https://go-russia.test";
const credentials = { email: "anna@example.test", password: "A synthetic password 42" };
const invalidCredentials = { error: { code: "INVALID_CREDENTIALS" } };
const sessionRequired = { error: { code: "SESSION_REQUIRED" } };

async function setup(t: TestContext, verified = true, account = credentials) {
  const { pool, close } = await testDatabase();
  t.after(close);
  let time = Date.parse("2026-01-01T10:00:00Z");
  let link: string | undefined;
  const { app, runMailOnce } = buildApp({
    pool, publicOrigin: origin, outboxKey: outboxTestKey(),
    sendMail: async (message) => { link = message.url; },
    now: () => new Date(time),
  });
  t.after(() => app.close());

  const registered = await app.inject({
    method: "POST", url: authPath.register, headers: { origin }, payload: { name: "Анна", ...account },
  });
  assert.equal(registered.statusCode, 201);
  if (verified) {
    assert.equal(await runMailOnce(), true);
    assert.ok(link);
    const token = new URLSearchParams(new URL(link).hash.slice(1)).get("token");
    const result = await app.inject({ method: "POST", url: authPath.confirm, headers: { origin }, payload: { token } });
    assert.equal(result.statusCode, 204);
  }

  return {
    app, pool,
    now: () => new Date(time),
    advance: (ms: number) => { time += ms; },
    login: (payload = account, remoteAddress = "192.0.2.1") =>
      app.inject({ method: "POST", url: authPath.login, headers: { origin }, payload, remoteAddress }),
    session: (cookie?: string) =>
      app.inject({ method: "GET", url: authPath.session, headers: cookie ? { cookie } : {} }),
    logout: (cookie?: string) =>
      app.inject({ method: "POST", url: authPath.logout, headers: cookie ? { origin, cookie } : { origin } }),
  };
}

function sessionCookie(headers: { ["set-cookie"]?: string | string[] }) {
  const provided = headers["set-cookie"];
  const header = typeof provided === "string" ? provided : provided?.[0];
  assert.ok(header);
  const cookie = header.split(";")[0];
  assert.match(cookie, /^session=[A-Za-z0-9_-]{43}$/);
  assert.match(header, /; HttpOnly/i);
  assert.match(header, /; Secure/i);
  assert.match(header, /; SameSite=Lax/i);
  assert.match(header, /; Path=\/(?:;|$)/i);
  assert.doesNotMatch(header, /; Domain=/i);
  return cookie;
}

test("A-05: причины отказа при входе и отсутствие cookie для неподтверждённой почты", async (t) => {
  const fx = await setup(t, false);
  const unverified = await fx.login();
  assert.equal(unverified.statusCode, 403);
  assert.deepEqual(unverified.json(), { error: { code: "EMAIL_UNVERIFIED" } });
  assert.equal(unverified.headers["set-cookie"], undefined);

  for (const payload of [
    { ...credentials, password: "Incorrect password" },
    { ...credentials, email: "unknown@example.test" },
  ]) {
    const invalid = await fx.login(payload);
    assert.equal(invalid.statusCode, 401);
    assert.deepEqual(invalid.json(), invalidCredentials);
    assert.equal(invalid.headers["set-cookie"], undefined);
  }
  assert.equal((await fx.pool.query("SELECT * FROM sessions")).rowCount, 0);
});

test("A-05, A-06: вход создаёт независимые сессии, выход отзывает только текущую", async (t) => {
  const fx = await setup(t);
  const firstLogin = await fx.login();
  assert.equal(firstLogin.statusCode, 200);
  assert.deepEqual(firstLogin.json(), { name: "Анна" });
  const first = sessionCookie(firstLogin.headers);
  const secondLogin = await fx.login({ ...credentials, email: " ANNA@example.test " });
  assert.equal(secondLogin.statusCode, 200);
  const second = sessionCookie(secondLogin.headers);
  assert.notEqual(first, second);

  const before = await fx.session(first);
  assert.equal(before.statusCode, 200);
  assert.deepEqual(before.json(), { name: "Анна" });
  assert.equal(before.headers["cache-control"], "no-store");
  const out = await fx.logout(first);
  assert.equal(out.statusCode, 204);
  assert.match(String(out.headers["set-cookie"]), /session=;.*Expires=Thu, 01 Jan 1970/i);
  assert.equal((await fx.logout(first)).statusCode, 204);
  assert.equal((await fx.logout()).statusCode, 204);
  const revoked = await fx.session(first);
  assert.equal(revoked.statusCode, 401);
  assert.deepEqual(revoked.json(), sessionRequired);
  assert.equal((await fx.session(second)).statusCode, 200);
});

test("A-05: после подтверждения можно войти с паролем длиннее 128 символов", async (t) => {
  const password = "p".repeat(255) + " ";
  const fx = await setup(t, true, { ...credentials, password });
  const accepted = await fx.login();
  assert.equal(accepted.statusCode, 200);
  const refused = await fx.login({ ...credentials, password: password.trimEnd() });
  assert.equal(refused.statusCode, 401);
  assert.deepEqual(refused.json(), invalidCredentials);
});

test("A-06: отсутствие, повреждение, истечение и неподтверждённый аккаунт", async (t) => {
  const fx = await setup(t);
  const login = await fx.login();
  assert.equal(login.statusCode, 200);
  const cookie = sessionCookie(login.headers);
  fx.advance(7 * 24 * 60 * 60_000 - 1);
  assert.equal((await fx.session(cookie)).statusCode, 200);
  fx.advance(1);
  for (const candidate of [undefined, "session=broken", cookie]) {
    const response = await fx.session(candidate);
    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.json(), sessionRequired);
  }

  const rawToken = randomBytes(32).toString("base64url");
  await fx.pool.query("UPDATE accounts SET verified_at = NULL");
  await fx.pool.query(
    "INSERT INTO sessions (token_hash, account_id, expires_at) SELECT $1, id, $2 FROM accounts",
    [createHash("sha256").update(rawToken).digest(), new Date(fx.now().getTime() + 60_000)],
  );
  const refused = await fx.session("session=" + rawToken);
  assert.equal(refused.statusCode, 401);
  assert.deepEqual(refused.json(), sessionRequired);
});

test("A-07: лимит для нормализованной почты выдерживает одновременные запросы с разных IP", async (t) => {
  const fx = await setup(t);
  const bad = { ...credentials, password: "Incorrect password" };
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await fx.login(bad, "192.0.2." + (attempt + 1));
    assert.equal(response.statusCode, 401);
  }
  const concurrent = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    fx.login({ ...bad, email: " ANNA@example.test " }, "198.51.100." + (index + 1))));
  assert.deepEqual(concurrent.map(({ statusCode }) => statusCode).sort(), [401, 401, 401, 401, 429, 429]);

  fx.advance(5 * 60_000 - 1);
  const blocked = await fx.login(credentials, "203.0.113.1");
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["set-cookie"], undefined);
  assert.deepEqual(blocked.json(), { error: { code: "LOGIN_RATE_LIMITED" } });
  fx.advance(1);
  assert.equal((await fx.login()).statusCode, 200);
});

test("A-07: окно попыток, неизвестный email и сброс после успешного входа", async (t) => {
  const fx = await setup(t);
  const bad = { ...credentials, password: "Incorrect password" };
  const unknown = { ...bad, email: "unknown@example.test" };
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await fx.login(unknown, "192.0.2." + (attempt + 1));
    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.json(), invalidCredentials);
  }
  assert.equal((await fx.login(unknown, "203.0.113.1")).statusCode, 429);

  for (let attempt = 0; attempt < 9; attempt++) {
    assert.equal((await fx.login(bad)).statusCode, 401);
  }
  fx.advance(10 * 60_000);
  assert.equal((await fx.login(bad)).statusCode, 401);
  assert.equal((await fx.login()).statusCode, 200);
  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal((await fx.login(bad)).statusCode, 401);
  }
  assert.equal((await fx.login(bad)).statusCode, 429);
});

test("A-08: Origin защищает вход и выход, сбой БД даёт 503 без деталей", async (t) => {
  const fx = await setup(t);
  const login = await fx.login();
  assert.equal(login.statusCode, 200);
  const cookie = sessionCookie(login.headers);
  for (const headers of [{ cookie }, { cookie, origin: "https://other.test" }]) {
    const blockedLogin = await fx.app.inject({ method: "POST", url: authPath.login, headers, payload: credentials });
    const blockedLogout = await fx.app.inject({ method: "POST", url: authPath.logout, headers });
    for (const response of [blockedLogin, blockedLogout]) {
      assert.equal(response.statusCode, 403);
      assert.deepEqual(response.json(), { error: { code: "ORIGIN_NOT_ALLOWED" } });
    }
  }
  assert.equal((await fx.session(cookie)).statusCode, 200);
  assert.equal((await fx.pool.query("SELECT token_hash FROM sessions")).rowCount, 1);

  await fx.pool.query("DROP TABLE sessions");
  const unavailable = await fx.session(cookie);
  assert.equal(unavailable.statusCode, 503);
  assert.deepEqual(unavailable.json(), { error: { code: "SERVICE_UNAVAILABLE" } });
});
