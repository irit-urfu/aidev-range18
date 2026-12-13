import { authPath } from "../../../../packages/contracts/account.ts";
import type { AccountName, ApiError, Registration } from "../../../../packages/contracts/account.ts";

export class AccountRequestError extends Error {
  code: string;
  fields: Record<string, string>;

  constructor(error?: ApiError["error"]) {
    super(error?.code ?? "SERVICE_UNAVAILABLE");
    this.code = this.message;
    this.fields = error?.fields ?? {};
  }
}

export async function request<Result>(
  path: string, method: "GET" | "POST" | "PUT" | "DELETE", body?: object, headers?: Record<string, string>,
): Promise<Result> {
  const response = await fetch(path, {
    method,
    headers: { ...(body && { "Content-Type": "application/json" }), ...headers },
    body: body && JSON.stringify(body),
    credentials: "same-origin",
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => undefined) as ApiError | undefined;
    throw new AccountRequestError(payload?.error);
  }
  return response.status === 204 ? undefined as Result : await response.json() as Result;
}

export const accountApi = {
  register: (data: Registration) => request<{ emailConfirmationRequired: true }>(authPath.register, "POST", data),
  confirm: (token: string) => request<void>(authPath.confirm, "POST", { token }),
  login: (email: string, password: string) => request<AccountName>(authPath.login, "POST", { email, password }),
  session: () => request<AccountName>(authPath.session, "GET"),
  logout: () => request<void>(authPath.logout, "POST"),
};
