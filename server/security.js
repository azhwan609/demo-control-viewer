import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export function createPasswordHash(password, saltHex = randomBytes(16).toString("hex")) {
  const hashHex = scryptSync(String(password), Buffer.from(saltHex, "hex"), 64).toString("hex");
  return { saltHex, hashHex };
}

export function verifyPassword(password, saltHex, expectedHashHex) {
  if (typeof password !== "string" || !saltHex || !expectedHashHex) return false;
  if (password.length > 256 || !/^[a-f0-9]{32,128}$/iu.test(saltHex) || !/^[a-f0-9]{128}$/iu.test(expectedHashHex)) return false;
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(expectedHashHex, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

export function createSessionToken(secret, now = Date.now()) {
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) throw new Error("SESSION_SECRET باید حداقل ۳۲ بایت باشد.");
  const expiresAt = String(now + SESSION_TTL_MS);
  const signature = createHmac("sha256", secret).update(expiresAt).digest("base64url");
  return `${expiresAt}.${signature}`;
}

export function verifySessionToken(token, secret, now = Date.now()) {
  if (typeof token !== "string" || typeof secret !== "string" || Buffer.byteLength(secret) < 32) return false;
  const [expiresAt, suppliedSignature, extra] = token.split(".");
  if (extra !== undefined || !/^\d{13}$/u.test(expiresAt ?? "") || !/^[A-Za-z0-9_-]{43}$/u.test(suppliedSignature ?? "")) return false;
  const expiry = Number(expiresAt);
  if (!Number.isSafeInteger(expiry) || expiry <= now || expiry > now + SESSION_TTL_MS + 1000) return false;
  const expected = createHmac("sha256", secret).update(expiresAt).digest();
  const supplied = Buffer.from(suppliedSignature, "base64url");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function cookieValue(cookieHeader, name) {
  if (typeof cookieHeader !== "string") return null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return decodeURIComponent(part.slice(separator + 1).trim());
  }
  return null;
}
