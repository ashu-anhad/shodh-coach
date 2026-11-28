import { hash, verify } from "@node-rs/argon2";

/** argon2id with the library's default (OWASP-recommended) cost. */
export const hashPassword = (password: string) => hash(password);

let dummy: Promise<string> | undefined;

/**
 * Checks a password. When the account does not exist (or has no password) it still does the same amount of work,
 * so response time does not reveal which emails are registered.
 */
export async function verifyPassword(storedHash: string | null | undefined, password: string): Promise<boolean> {
  if (!storedHash) {
    dummy ??= hash("not-a-real-password-for-timing");
    await verify(await dummy, password).catch(() => false);
    return false;
  }
  try { return await verify(storedHash, password); } catch { return false; }
}
