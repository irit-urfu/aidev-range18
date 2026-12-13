import type { FastifyInstance, FastifyReply } from "fastify";
import { authPath } from "../../../../../packages/contracts/account.ts";
import type { ApiError } from "../../../../../packages/contracts/account.ts";
import { isToken } from "./secrets.ts";
import { bodyObject, readRegistration } from "./validation.ts";
import type { accountRegistration } from "./registration.ts";

export function sendError(reply: FastifyReply, status: number, code: string, fields?: Record<string, string>) {
  const payload: ApiError = { error: { code, fields } };
  return reply.code(status).send(payload);
}

export function registerAccountHttp(
  api: FastifyInstance,
  publicOrigin: string,
  registration: ReturnType<typeof accountRegistration>,
) {
  api.addHook("onRequest", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (request.method === "POST" && request.headers.origin !== publicOrigin) {
      return sendError(reply, 403, "ORIGIN_NOT_ALLOWED");
    }
  });

  api.setErrorHandler((error, _request, reply) => {
    const status = bodyObject(error).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      return sendError(reply, 400, "VALIDATION_FAILED");
    }
    return sendError(reply, 503, "SERVICE_UNAVAILABLE");
  });

  api.post(authPath.register, async (request, reply) => {
    const input = readRegistration(request.body);
    if ("fields" in input) {
      return sendError(reply, 400, "VALIDATION_FAILED", input.fields);
    }
    if (!(await registration.register(input.value))) {
      return sendError(reply, 409, "EMAIL_TAKEN");
    }
    return reply.code(201).send({ emailConfirmationRequired: true });
  });

  api.post(authPath.confirm, async (request, reply) => {
    const { token } = bodyObject(request.body);
    if (!isToken(token) || !(await registration.confirm(token))) {
      return sendError(reply, 400, "INVALID_CONFIRMATION_LINK");
    }
    return reply.code(204).send();
  });
  api.post(authPath.login, async (_request, reply) => reply.code(501).send());
  api.get(authPath.session, async (_request, reply) => reply.code(501).send());
  api.post(authPath.logout, async (_request, reply) => reply.code(501).send());
}
