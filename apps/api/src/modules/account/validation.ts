import { minimumPasswordLength } from "../../../../../packages/contracts/account.ts";
import type { Registration } from "../../../../../packages/contracts/account.ts";

const emailAtom = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+$/;
const dnsLabel = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const minimumPasswordPattern = new RegExp(`^.{${minimumPasswordLength}}`, "su");

export function bodyObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function readEmail(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return;
  }
  const email = value.trim();
  const [local, domain, extra] = email.split("@");
  if (email.length > 254 || !domain || extra !== undefined || local.length > 64) {
    return;
  }
  const labels = domain.split(".");
  if (local.split(".").every((atom) => emailAtom.test(atom))
    && labels.length >= 2 && labels.every((label) => dnsLabel.test(label))) {
    return email;
  }
}

export function readRegistration(input: unknown): { value: Registration } | { fields: Record<string, string> } {
  const body = bodyObject(input);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = readEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  const fields: Record<string, string> = {};
  const nameLength = [...name].length;
  if (nameLength < 1 || nameLength > 80 || name.includes("\0")) {
    fields.name = "INVALID_NAME";
  }
  if (!email) {
    fields.email = "INVALID_EMAIL";
  }
  if (!minimumPasswordPattern.test(password)) {
    fields.password = "INVALID_PASSWORD";
  }
  if (Object.keys(fields).length || !email) {
    return { fields };
  }
  return { value: { name, email, password } };
}
