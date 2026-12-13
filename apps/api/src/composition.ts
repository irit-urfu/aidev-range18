import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { registerAccountHttp } from "./modules/account/http.ts";
import { accountRegistration } from "./modules/account/registration.ts";
import type { RegistrationOptions } from "./modules/account/registration.ts";
import { accountSessions } from "./modules/account/sessions.ts";

export interface AccountOptions extends Omit<RegistrationOptions, "now"> {
  now?: () => Date;
}

export function buildApp(options: AccountOptions) {
  const app = Fastify();
  const now = options.now ?? (() => new Date());
  const registration = accountRegistration({ ...options, now });
  const sessions = accountSessions(options.pool, now);
  app.register(async (api) => {
    await api.register(cookie);
    registerAccountHttp(api, options.publicOrigin, registration, sessions);
  });
  return { app, runMailOnce: registration.runMailOnce };
}
