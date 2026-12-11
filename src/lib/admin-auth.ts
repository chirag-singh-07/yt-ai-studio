import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_SESSION_COOKIE = "ai_shorts_admin_session";
export const ADMIN_SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;

function getSessionSecret() {
  return process.env.SESSION_SECRET?.trim() || null;
}

export function isAdminAuthConfigured() {
  return Boolean(
    process.env.APP_ADMIN_EMAIL?.trim() &&
    process.env.APP_ADMIN_PASSWORD &&
    getSessionSecret(),
  );
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function verifyAdminCredentials(email: string, password: string) {
  const configuredEmail = process.env.APP_ADMIN_EMAIL?.trim();
  const configuredPassword = process.env.APP_ADMIN_PASSWORD;
  if (!configuredEmail || !configuredPassword || !getSessionSecret()) return false;

  return (
    safeEqual(email.trim().toLocaleLowerCase("en"), configuredEmail.toLocaleLowerCase("en")) &&
    safeEqual(password, configuredPassword)
  );
}

export function createAdminSessionToken(now = Date.now()) {
  const secret = getSessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not configured.");

  const expiresAt = String(Math.floor(now / 1000) + ADMIN_SESSION_MAX_AGE_SECONDS);
  const signature = createHmac("sha256", secret).update(expiresAt).digest("base64url");
  return `${expiresAt}.${signature}`;
}

export function isAdminSessionValid(token: string | undefined, now = Date.now()) {
  const secret = getSessionSecret();
  if (!secret || !isAdminAuthConfigured() || !token || token.length > 128) return false;

  const [expiresAt, signature, extra] = token.split(".");
  if (
    extra !== undefined ||
    !expiresAt ||
    !/^\d+$/.test(expiresAt) ||
    !signature ||
    !/^[A-Za-z0-9_-]+$/.test(signature)
  ) {
    return false;
  }

  const expiration = Number(expiresAt);
  const nowSeconds = Math.floor(now / 1000);
  if (
    !Number.isSafeInteger(expiration) ||
    expiration <= nowSeconds ||
    expiration > nowSeconds + ADMIN_SESSION_MAX_AGE_SECONDS
  ) {
    return false;
  }

  const expected = createHmac("sha256", secret).update(expiresAt).digest();
  const supplied = Buffer.from(signature, "base64url");
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}
