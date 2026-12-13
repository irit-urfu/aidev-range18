import type { FastifyInstance, FastifyReply } from "fastify";
import { authPath } from "../../../../../packages/contracts/account.ts";
import type { ApiError } from "../../../../../packages/contracts/account.ts";
import { isToken } from "./secrets.ts";
import { bodyObject, readEmail, readRegistration } from "./validation.ts";
import type { accountRegistration } from "./registration.ts";
import type { accountSessions } from "./sessions.ts";

const cookieName = "session";
const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

export function sendError(reply: FastifyReply, status: number, code: string, fields?: Record<string, string>) {
  const payload: ApiError = { error: { code, fields } };
  return reply.code(status).send(payload);
}

export function registerAccountHttp(
  api: FastifyInstance,
  publicOrigin: string,
  registration: ReturnType<typeof accountRegistration>,
  sessions: ReturnType<typeof accountSessions>,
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
    if (typeof token !== "string") {
      return sendError(reply, 400, "VALIDATION_FAILED", { token: "INVALID_TOKEN" });
    }
    if (!isToken(token) || !(await registration.confirm(token))) {
      return sendError(reply, 400, "INVALID_CONFIRMATION_LINK");
    }
    return reply.code(204).send();
  });
  api.post(authPath.login, async (request, reply) => {
    const input = bodyObject(request.body);
    const email = readEmail(input.email);
    const password = input.password;
    if (!email || typeof password !== "string" || [...password].length > 128) {
      return sendError(reply, 400, "VALIDATION_FAILED");
    }
    const result = await sessions.login(email, password);
    switch (result.kind) {
      case "authenticated":
        return reply.setCookie(cookieName, result.token, { ...cookieOptions, expires: result.expiresAt })
          .send({ name: result.name });
      case "unverified":
        return sendError(reply, 403, "EMAIL_UNVERIFIED");
      case "rate-limited":
        return sendError(reply, 429, "LOGIN_RATE_LIMITED");
      case "invalid-credentials":
        return sendError(reply, 401, "INVALID_CREDENTIALS");
    }
  });

  api.get(authPath.session, async (request, reply) => {
    const principal = await sessions.getVerifiedPrincipal(request.cookies[cookieName]);
    if (!principal) {
      return sendError(reply, 401, "SESSION_REQUIRED");
    }
    return reply.send({ name: principal.name });
  });

  api.post(authPath.logout, async (request, reply) => {
    await sessions.logout(request.cookies[cookieName]);
    return reply.clearCookie(cookieName, cookieOptions).code(204).send();
  });
}
