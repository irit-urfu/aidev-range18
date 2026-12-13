import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { buildApp } from "../../apps/api/src/composition.ts";
import { outboxTestKey, testDatabase } from "../support/account-environment.ts";

test("миграция поездок сохраняет аккаунт и действующую сессию из ДЗ 9", async (t) => {
  const { pool, close } = await testDatabase("002-account-sessions.sql");
  const now = new Date("2027-06-01T10:00:00Z");
  const origin = "https://go-russia.test";
  const { app } = buildApp({
    pool, publicOrigin: origin, outboxKey: outboxTestKey(), sendMail: async () => {},
    now: () => now,
  });
  t.after(async () => {
    try { await app.close(); }
    finally { await close(); }
  });
  const accountId = randomUUID();
  const token = randomBytes(32).toString("base64url");
  await pool.query(`
    INSERT INTO accounts (id, name, email, email_key, password_hash, verified_at)
    VALUES ($1, 'Анна', 'upgrade@example.test', 'upgrade@example.test', 'existing-hash', $2)
  `, [accountId, now]);
  await pool.query("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)", [
    createHash("sha256").update(token).digest(), accountId, new Date(now.getTime() + 60_000),
  ]);
  const headers = { origin, cookie: "session=" + token };
  const previous = await app.inject({ method: "GET", url: "/api/v1/auth/session", headers });
  assert.equal(previous.statusCode, 200);

  const migration = new URL("../../db/migrations/003-travel.sql", import.meta.url);
  await pool.query(await readFile(migration, "utf8"));
  const current = await app.inject({ method: "GET", url: "/api/v1/auth/session", headers });
  assert.equal(current.statusCode, 200);
  assert.deepEqual(current.json(), previous.json());
  const list = await app.inject({ method: "GET", url: "/api/v1/trips", headers });
  assert.equal(list.statusCode, 200);
  assert.deepEqual(list.json(), { trips: [] });
});
