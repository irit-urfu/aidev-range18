import { argon2, createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { promisify } from "node:util";

const deriveArgon2 = promisify(argon2);

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function tokenHash(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

async function passwordTag(password: string, salt: Buffer): Promise<Buffer> {
  return deriveArgon2("argon2id", {
    message: Buffer.from(password),
    nonce: salt,
    parallelism: 1,
    memory: 65536,
    passes: 3,
    tagLength: 32,
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const tag = await passwordTag(password, salt);
  return "$argon2id$v=19$m=65536,t=3,p=1$"
    + salt.toString("base64").replace(/=+$/, "") + "$" + tag.toString("base64").replace(/=+$/, "");
}

export function encryptMail(payload: object, key: Buffer): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
}

export function decryptMail<Mail>(encrypted: Buffer, key: Buffer): Mail {
  const decipher = createDecipheriv("aes-256-gcm", key, encrypted.subarray(0, 12));
  decipher.setAuthTag(encrypted.subarray(12, 28));
  const clear = Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]);
  return JSON.parse(clear.toString("utf8")) as Mail;
}
