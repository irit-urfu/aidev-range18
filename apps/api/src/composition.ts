import Fastify from "fastify";
import { registerAccountHttp } from "./modules/account/http.ts";
import { accountRegistration } from "./modules/account/registration.ts";
import type { RegistrationOptions } from "./modules/account/registration.ts";

export interface AccountOptions extends Omit<RegistrationOptions, "now"> {
  now?: () => Date;
}

export function buildApp(options: AccountOptions) {
  const app = Fastify();
  const now = options.now ?? (() => new Date());
  const registration = accountRegistration({ ...options, now });
  app.register(async (api) => {
    registerAccountHttp(api, options.publicOrigin, registration);
  });
  return { app, runMailOnce: registration.runMailOnce };
}
