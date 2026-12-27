import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { createTransport } from "nodemailer";
import { Pool } from "pg";
import { SMTPServer } from "smtp-server";

export async function testDatabase(throughMigration?: string) {
  const url = new URL(process.env.LAB9_TEST_DATABASE_URL ?? "postgres://localhost/unset");
  if (!decodeURIComponent(url.pathname).endsWith("_test")) {
    throw new Error("LAB9_TEST_DATABASE_URL must point to a dedicated database ending in _test");
  }

  const schema = "account_" + randomUUID().replaceAll("-", "");
  const admin = new Pool({ connectionString: url.href });
  const pool = new Pool({ connectionString: url.href, options: "-c search_path=" + schema });

  async function close() {
    await pool.end();
    try {
      await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    } finally {
      await admin.end();
    }
  }

  try {
    await admin.query("CREATE SCHEMA " + schema);
    const migrations = new URL("../../db/migrations/", import.meta.url);
    const files = (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort();
    for (const file of files) {
      if (throughMigration && file > throughMigration) break;
      await pool.query(await readFile(new URL(file, migrations), "utf8"));
    }
  } catch (error) {
    await close();
    throw error;
  }

  return { pool, close };
}

export function outboxTestKey() {
  return randomBytes(32);
}

export async function testSmtp() {
  const mail: { to: string; url: string }[] = [];
  let rejectNext = false;
  const server = new SMTPServer({
    disabledCommands: ["AUTH", "STARTTLS"],
    onData(stream, session, done) {
      const chunks: Buffer[] = [];
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("error", done);
      stream.on("end", () => {
        if (rejectNext) {
          rejectNext = false;
          done(Object.assign(new Error("synthetic SMTP outage"), { responseCode: 451 }));
          return;
        }
        const content = Buffer.concat(chunks).toString("utf8").replace(/=\r?\n/g, "").replaceAll("=3D", "=");
        const url = content.match(/https:\/\/[^\s]+\/confirm-email#token=[A-Za-z0-9_-]+/)?.[0];
        if (!url) {
          done(new Error("confirmation URL missing"));
          return;
        }
        mail.push({ to: session.envelope.rcptTo[0].address, url });
        done();
      });
    },
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.server.address() as AddressInfo).port;
  const transport = createTransport({ host: "127.0.0.1", port, ignoreTLS: true });

  return {
    mail,
    failNext() { rejectNext = true; },
    async sendMail(message: { to: string; url: string }) {
      await transport.sendMail({
        from: "GO Russia <confirmation@example.test>",
        to: message.to,
        subject: "Подтвердите электронную почту",
        text: "Подтвердите электронную почту:\n" + message.url,
        textEncoding: "quoted-printable",
      });
    },
    async close() {
      transport.close();
      await new Promise<void>((resolve) => server.close(resolve));
    },
  };
}
