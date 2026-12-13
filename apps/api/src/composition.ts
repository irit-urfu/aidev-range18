import Fastify from "fastify";
import type { Pool } from "pg";

export interface ConfirmationMail {
  to: string;
  url: string;
}

export interface AccountOptions {
  pool: Pool;
  publicOrigin: string;
  outboxKey: Buffer;
  sendMail: (mail: ConfirmationMail) => Promise<void>;
  now?: () => Date;
}

export function buildApp(options: AccountOptions) {
  const app = Fastify();
  app.post("/api/v1/auth/register", async (_request, reply) => reply.code(501).send());
  app.post("/api/v1/auth/confirm-email", async (_request, reply) => reply.code(501).send());

  return { app, runMailOnce: async () => false };
}
