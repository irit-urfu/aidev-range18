import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "../../apps/api/src/composition.ts";
import { mountWebsite } from "../../apps/api/src/website.ts";
import { outboxTestKey, testDatabase, testSmtp } from "./account-environment.ts";
import { demoSharedToken, seedMvpDemo } from "./mvp-fixtures.ts";

export const standOrigin = "https://127.0.0.1:4177";

export async function startAccountWebStand() {
  const certificateDir = await mkdtemp(join(tmpdir(), "go-russia-tls-"));
  const cleanup = [() => rm(certificateDir, { recursive: true, force: true })];
  async function stop() {
    for (const release of cleanup.reverse()) {
      await release();
    }
  }

  try {
    const keyPath = join(certificateDir, "key.pem");
    const certPath = join(certificateDir, "cert.pem");
    const configPath = join(certificateDir, "openssl.cnf");
    await writeFile(configPath, "[req]\ndistinguished_name = local_name\n[local_name]\n");
    execFileSync(process.env.LAB9_OPENSSL ?? "openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
      "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
      "-keyout", keyPath, "-out", certPath, "-config", configPath,
    ], { stdio: "pipe" });

    const database = await testDatabase();
    cleanup.push(database.close);
    await seedMvpDemo(database.pool);
    const smtp = await testSmtp();
    cleanup.push(smtp.close);
    const { app, runMailOnce } = buildApp({
      pool: database.pool, publicOrigin: standOrigin, outboxKey: outboxTestKey(), sendMail: smtp.sendMail,
    });
    cleanup.push(() => app.close());

    const requestPaths: string[] = [];
    app.addHook("onRequest", async (request) => {
      const path = request.url.split("?")[0].replace(/^(\/(?:api\/v1\/)?shared\/)[^/]+/, "$1[redacted]");
      requestPaths.push(path);
    });
    app.get("/__test/mail", async (_request, reply) => {
      return reply.header("Cache-Control", "no-store").send(smtp.mail);
    });
    app.get("/__test/request-paths", async () => requestPaths);
    mountWebsite(app, fileURLToPath(new URL("../../apps/web/dist/", import.meta.url)));
    await app.ready();

    const server = createServer({
      key: await readFile(keyPath), cert: await readFile(certPath), minVersion: "TLSv1.2",
    }, (request, response) => app.routing(request, response));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(4177, "127.0.0.1", resolve);
    });
    cleanup.push(async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    });

    let delivery: Promise<boolean> | undefined;
    const timer = setInterval(() => {
      delivery ??= runMailOnce()
        .catch(() => { console.error("Сбой чтения почтовой очереди"); return false; })
        .finally(() => { delivery = undefined; });
    }, 75);
    cleanup.push(async () => {
      clearInterval(timer);
      await delivery;
    });
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}

if (import.meta.main) {
  const stop = await startAccountWebStand();
  console.log(standOrigin + "/register");
  console.log(standOrigin + "/__test/mail");
  console.log(standOrigin + "/shared/" + demoSharedToken);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => { void stop(); });
  }
}
