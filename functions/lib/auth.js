export const SESSION_COOKIE_NAME = "geek_profile_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str) {
  if (typeof str !== "string" || !/^[A-Za-z0-9_-]+$/.test(str)) {
    return null;
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  if (a.byteLength !== b.byteLength) return false;
  if (typeof crypto?.subtle?.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function timingSafePasswordEquals(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  if (provided.length === 0 || expected.length === 0) return false;

  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);

  return constantTimeEqualBytes(new Uint8Array(providedHash), new Uint8Array(expectedHash));
}

async function getSigningKey(env) {
  const adminPassword = typeof env?.ADMIN_PASSWORD === "string" ? env.ADMIN_PASSWORD : "";
  const sessionSecret = typeof env?.SESSION_SECRET === "string" ? env.SESSION_SECRET.trim() : "";

  if (!adminPassword && !sessionSecret) {
    throw new Error("Missing signing secret");
  }

  // Always mix ADMIN_PASSWORD into the derived key so rotating ADMIN_PASSWORD revokes prior sessions.
  const secretBase = `${sessionSecret}:${adminPassword}:geek-profile-session-v1`;
  const rawKey = await crypto.subtle.digest("SHA-256", encoder.encode(secretBase));
  return crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function createSessionToken(env, nowMs = Date.now()) {
  const key = await getSigningKey(env);
  const nonceBytes = new Uint8Array(12);
  crypto.getRandomValues(nonceBytes);

  const iat = Math.floor(nowMs / 1000);
  const payload = {
    iat,
    exp: iat + SESSION_TTL_SECONDS,
    nonce: bytesToBase64Url(nonceBytes),
  };

  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export async function verifySessionToken(token, env, nowMs = Date.now()) {
  if (typeof token !== "string" || !token.includes(".")) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;

  const providedSig = base64UrlToBytes(sigB64);
  const payloadBytes = base64UrlToBytes(payloadB64);
  if (!providedSig || !payloadBytes) return false;

  try {
    const key = await getSigningKey(env);
    const expectedSigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
    const expectedSig = new Uint8Array(expectedSigBuf);

    if (!constantTimeEqualBytes(providedSig, expectedSig)) return false;

    const payload = JSON.parse(decoder.decode(payloadBytes));
    const nowSec = Math.floor(nowMs / 1000);
    return (
      payload &&
      typeof payload.exp === "number" &&
      Number.isFinite(payload.exp) &&
      payload.exp > nowSec
    );
  } catch {
    return false;
  }
}

export function parseCookies(cookieHeader) {
  const out = Object.create(null);
  if (typeof cookieHeader !== "string" || !cookieHeader) return out;

  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

export function buildSessionCookie(token, isHttps) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearSessionCookie(isHttps) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    "Max-Age=0",
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export async function hashIp(ip) {
  const normalized = typeof ip === "string" && ip.trim() ? ip.trim() : "unknown";
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`geek-profile-ip:${normalized}`));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}
