import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { registerAccountHttp } from "./modules/account/http.ts";
import { accountRegistration } from "./modules/account/registration.ts";
import type { RegistrationOptions } from "./modules/account/registration.ts";
import { accountSessions } from "./modules/account/sessions.ts";
import { registerTravelHttp } from "./modules/trips/http.ts";

export interface AccountOptions extends Omit<RegistrationOptions, "now"> {
  now?: () => Date;
}

export function buildApp(options: AccountOptions) {
  const app = Fastify();
  const now = options.now ?? (() => new Date());
  const registration = accountRegistration({ ...options, now });
  const sessions = accountSessions(options.pool, now);
  app.register(cookie);
  app.register(async (api) => {
    registerAccountHttp(api, options.publicOrigin, registration, sessions);
  });
  app.register(async (api) => {
    registerTravelHttp(api, options.pool, options.publicOrigin, sessions.getVerifiedPrincipal, now);
  });
  return { app, runMailOnce: registration.runMailOnce };
}
