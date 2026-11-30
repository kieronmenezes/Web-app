import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

/** Encrypts small secrets (a host's Hostaway API key) before they're stored. Key derived from SESSION_SECRET. */
function key() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return createHash("sha256").update("trustihost-secrets:" + s).digest();
}
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}
export function decrypt(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    const [iv, tag, data] = token.split(".").map((p) => Buffer.from(p, "base64url"));
    const d = createDecipheriv("aes-256-gcm", key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch {
    return null; // SESSION_SECRET changed: the host needs to enter the key again
  }
}
