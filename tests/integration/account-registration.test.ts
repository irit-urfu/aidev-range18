import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { buildApp } from "../../apps/api/src/composition.ts";
import { outboxTestKey, testDatabase, testSmtp } from "../support/account-environment.ts";

const origin = "https://go-russia.test";
const credentials = { name: "Анна", email: "anna@example.test", password: "A synthetic password 42" };

async function setup(t: TestContext) {
  const db = await testDatabase();
  t.after(db.close);
  const smtp = await testSmtp();
  t.after(smtp.close);
  let time = Date.parse("2026-01-01T10:00:00Z");
  const { app, runMailOnce } = buildApp({
    pool: db.pool,
    publicOrigin: origin,
    outboxKey: outboxTestKey(),
    sendMail: smtp.sendMail,
    now: () => new Date(time),
  });
  t.after(() => app.close());

  function register(payload: Record<string, unknown> = credentials) {
    return app.inject({ method: "POST", url: "/api/v1/auth/register", headers: { origin }, payload });
  }

  function confirm(token: string) {
    return app.inject({ method: "POST", url: "/api/v1/auth/confirm-email", headers: { origin }, payload: { token } });
  }

  async function sentToken() {
    assert.equal(await runMailOnce(), true);
    const url = new URL(smtp.mail.at(-1)!.url);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/confirm-email");
    assert.equal(url.search, "");
    const token = new URLSearchParams(url.hash.slice(1)).get("token");
    assert.ok(token);
    return token;
  }

  return { ...db, app, smtp, register, confirm, sentToken, runMailOnce, advance: (ms: number) => { time += ms; } };
}

test("A-01: регистрация создаёт неподтверждённый аккаунт и SMTP-письмо", async (t) => {
  const fx = await setup(t);
  const response = await fx.register();
  assert.equal(response.statusCode, 201);
  assert.deepEqual(response.json(), { emailConfirmationRequired: true });
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(response.headers["set-cookie"], undefined);
  const result = await fx.pool.query("SELECT name, email, password_hash, verified_at FROM accounts");
  assert.equal(result.rowCount, 1);
  assert.equal(result.rows[0].name, credentials.name);
  assert.equal(result.rows[0].email, credentials.email);
  assert.equal(result.rows[0].verified_at, null);
  const salt = /^\$argon2id\$v=19\$m=65536,t=3,p=1\$([A-Za-z0-9+/]+)\$/.exec(result.rows[0].password_hash)?.[1];
  assert.ok(salt);
  assert.ok(Buffer.from(salt, "base64").length >= 16);
  const token = await fx.sentToken();
  assert.equal(fx.smtp.mail.length, 1);
  assert.equal(fx.smtp.mail[0].to, credentials.email);
  const { rows } = await fx.pool.query("SELECT token_hash FROM email_confirmations");
  assert.deepEqual(rows[0].token_hash, createHash("sha256").update(token).digest());
  assert.equal(await fx.runMailOnce(), false);
  assert.equal((await fx.register({ ...credentials, email: "olga@example.test" })).statusCode, 201);
  const second = await fx.pool.query("SELECT password_hash FROM accounts WHERE email_key = $1", ["olga@example.test"]);
  const secondSalt = second.rows[0].password_hash.split("$")[4] as string;
  assert.ok(Buffer.from(secondSalt, "base64").length >= 16);
  assert.notEqual(secondSalt, salt);
  assert.notEqual(second.rows[0].password_hash, result.rows[0].password_hash);
});

test("A-02: точные границы полей и невалидные JSON и адреса", async (t) => {
  const fx = await setup(t);
  const longEmail = "a".repeat(64) + "@" + "b".repeat(63) + "." + "c".repeat(63) + "." + "d".repeat(61);
  for (const payload of [
    { ...credentials, name: " " },
    { ...credentials, name: "я".repeat(81) },
    { ...credentials, password: 42 },
    { ...credentials, email: longEmail + "d" },
    { ...credentials, email: "a..b@example.test" },
    { ...credentials, email: "a@-example.test" },
    { ...credentials, email: "a@example" },
    { name: "Анна", email: credentials.email },
  ]) {
    const response = await fx.register(payload);
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "VALIDATION_FAILED");
  }
  const badJson = await fx.app.inject({
    method: "POST", url: "/api/v1/auth/register",
    headers: { origin, "content-type": "application/json" }, payload: "{",
  });
  assert.equal(badJson.statusCode, 400);
  assert.equal(badJson.json().error.code, "VALIDATION_FAILED");
  for (const payload of [{}, { token: 42 }]) {
    const invalidConfirmation = await fx.app.inject({
      method: "POST", url: "/api/v1/auth/confirm-email", headers: { origin }, payload,
    });
    assert.equal(invalidConfirmation.statusCode, 400);
    assert.deepEqual(invalidConfirmation.json(), {
      error: { code: "VALIDATION_FAILED", fields: { token: "INVALID_TOKEN" } },
    });
  }
  assert.equal((await fx.pool.query("SELECT id FROM accounts")).rowCount, 0);

  const shortPassword = await fx.register({ ...credentials, password: "🔑".repeat(7) });
  assert.equal(shortPassword.statusCode, 400);
  assert.deepEqual(shortPassword.json(), { error: { code: "VALIDATION_FAILED", fields: { password: "INVALID_PASSWORD" } } });

  const minimum = await fx.register({ ...credentials, name: " я ", password: "🔑".repeat(8) });
  assert.equal(minimum.statusCode, 201);
  const longFields = await fx.register({ name: "я".repeat(80), email: longEmail, password: "p".repeat(256) });
  assert.equal(longFields.statusCode, 201);
  const { rows } = await fx.pool.query("SELECT name FROM accounts ORDER BY length(name)");
  assert.deepEqual(rows.map(({ name }) => name), ["я", "я".repeat(80)]);
});

test("A-02: конкурирующий дубликат создаёт один аккаунт и одно письмо в очереди", async (t) => {
  const fx = await setup(t);
  const responses = await Promise.all([fx.register(), fx.register({ ...credentials, email: " ANNA@example.test " })]);
  assert.deepEqual(responses.map(({ statusCode }) => statusCode).sort(), [201, 409]);
  assert.equal(responses.find(({ statusCode }) => statusCode === 409)!.json().error.code, "EMAIL_TAKEN");
  assert.equal((await fx.pool.query("SELECT id FROM accounts")).rowCount, 1);
  assert.equal((await fx.pool.query("SELECT id FROM email_outbox")).rowCount, 1);
});

test("A-03: одноразовое подтверждение выдерживает конкурентный запрос", async (t) => {
  const fx = await setup(t);
  assert.equal((await fx.register()).statusCode, 201);
  const token = await fx.sentToken();
  const confirmations = await Promise.all([fx.confirm(token), fx.confirm(token)]);
  assert.deepEqual(confirmations.map(({ statusCode }) => statusCode).sort(), [204, 400]);
  assert.equal(confirmations.find(({ statusCode }) => statusCode === 400)!.json().error.code, "INVALID_CONFIRMATION_LINK");
  assert.equal((await fx.confirm(token)).statusCode, 400);
  const result = await fx.pool.query("SELECT verified_at, used_at FROM accounts CROSS JOIN email_confirmations");
  assert.ok(result.rows[0].verified_at instanceof Date);
  assert.deepEqual(result.rows[0].used_at, result.rows[0].verified_at);
});

test("A-03: неизвестный токен и точная граница срока дают общий отказ", async (t) => {
  const fx = await setup(t);
  assert.equal((await fx.register()).statusCode, 201);
  const token = await fx.sentToken();
  fx.advance(24 * 60 * 60_000);
  for (const candidate of [token, "x".repeat(43)]) {
    const response = await fx.confirm(candidate);
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "INVALID_CONFIRMATION_LINK");
  }
  assert.equal((await fx.pool.query("SELECT verified_at FROM accounts")).rows[0].verified_at, null);
});

test("A-04: откат транзакции при отказе записи в очередь", async (t) => {
  const fx = await setup(t);
  await fx.pool.query(`
    CREATE FUNCTION fail_email_outbox() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'synthetic write failure'; END; $$;
    CREATE TRIGGER fail_email_outbox BEFORE INSERT ON email_outbox
      FOR EACH ROW EXECUTE FUNCTION fail_email_outbox();
  `);
  const response = await fx.register();
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { error: { code: "SERVICE_UNAVAILABLE" } });
  for (const table of ["accounts", "email_confirmations", "email_outbox"]) {
    assert.equal((await fx.pool.query("SELECT * FROM " + table)).rowCount, 0);
  }
});

test("A-04: временный сбой SMTP оставляет зашифрованное письмо для повтора", async (t) => {
  const fx = await setup(t);
  assert.equal((await fx.register()).statusCode, 201);
  const pending = (await fx.pool.query("SELECT status, ciphertext FROM email_outbox")).rows[0];
  assert.equal(pending.status, "pending");
  assert.ok(Buffer.isBuffer(pending.ciphertext));
  fx.smtp.failNext();
  assert.equal(await fx.runMailOnce(), false);
  assert.equal(await fx.runMailOnce(), false);
  assert.equal(fx.smtp.mail.length, 0);
  const retry = (await fx.pool.query("SELECT status, ciphertext FROM email_outbox")).rows[0];
  assert.deepEqual(retry, pending);
  fx.advance(60_000);
  const token = await fx.sentToken();
  assert.equal(retry.ciphertext.includes(Buffer.from(token)), false);
  assert.equal((await fx.confirm(token)).statusCode, 204);
  assert.deepEqual((await fx.pool.query("SELECT status, ciphertext FROM email_outbox")).rows[0], {
    status: "sent", ciphertext: null,
  });
});

test("A-08: регистрация и подтверждение требуют Origin стенда", async (t) => {
  const fx = await setup(t);
  for (const [url, payload] of [["register", credentials], ["confirm-email", { token: "x".repeat(43) }]] as const) {
    for (const headers of [{}, { origin: "https://other.test" }]) {
      const response = await fx.app.inject({ method: "POST", url: "/api/v1/auth/" + url, headers, payload });
      assert.equal(response.statusCode, 403);
      assert.equal(response.json().error.code, "ORIGIN_NOT_ALLOWED");
    }
  }
  assert.equal((await fx.pool.query("SELECT id FROM accounts")).rowCount, 0);
});
