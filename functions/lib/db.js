export const CONFIG_ROW_ID = "main";
export const RATE_LIMIT_WINDOW_SEC = 10 * 60; // 10 minutes
export const RATE_LIMIT_MAX_ATTEMPTS = 5;
export const RATE_LIMIT_BLOCK_SEC = 10 * 60; // 10 minutes

const CREATE_CONFIG_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS geek_profile_config (
  id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`;

const CREATE_RATE_LIMIT_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS geek_profile_rate_limits (
  ip_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL DEFAULT 0
)`;

export async function ensureSchema(db) {
  await db.batch([
    db.prepare(CREATE_CONFIG_TABLE_SQL),
    db.prepare(CREATE_RATE_LIMIT_TABLE_SQL),
  ]);
}

export async function getStoredProfile(db) {
  await ensureSchema(db);
  const row = await db
    .prepare("SELECT config_json, updated_at FROM geek_profile_config WHERE id = ?")
    .bind(CONFIG_ROW_ID)
    .first();

  if (!row || typeof row.config_json !== "string") {
    return null;
  }

  try {
    const data = JSON.parse(row.config_json);
    return {
      data,
      updatedAt: row.updated_at || null,
    };
  } catch {
    return null;
  }
}

export async function saveStoredProfile(db, data) {
  await ensureSchema(db);
  const updatedAt = new Date().toISOString();
  const json = JSON.stringify(data);

  await db
    .prepare(
      `INSERT INTO geek_profile_config (id, config_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         config_json = excluded.config_json,
         updated_at = excluded.updated_at`
    )
    .bind(CONFIG_ROW_ID, json, updatedAt)
    .run();

  return { updatedAt };
}

export async function deleteStoredProfile(db) {
  await ensureSchema(db);
  await db
    .prepare("DELETE FROM geek_profile_config WHERE id = ?")
    .bind(CONFIG_ROW_ID)
    .run();
}

export async function checkRateLimit(db, ipHash, nowSec = Math.floor(Date.now() / 1000)) {
  await ensureSchema(db);
  const row = await db
    .prepare("SELECT attempts, window_start, blocked_until FROM geek_profile_rate_limits WHERE ip_hash = ?")
    .bind(ipHash)
    .first();

  if (!row) {
    return { allowed: true, retryAfter: 0 };
  }

  if (row.blocked_until && row.blocked_until > nowSec) {
    return { allowed: false, retryAfter: row.blocked_until - nowSec };
  }

  return { allowed: true, retryAfter: 0 };
}

export async function recordFailedAttempt(db, ipHash, nowSec = Math.floor(Date.now() / 1000)) {
  await ensureSchema(db);
  const row = await db
    .prepare("SELECT attempts, window_start, blocked_until FROM geek_profile_rate_limits WHERE ip_hash = ?")
    .bind(ipHash)
    .first();

  let attempts = 1;
  let windowStart = nowSec;
  if (row && nowSec - row.window_start < RATE_LIMIT_WINDOW_SEC) {
    attempts = (row.attempts || 0) + 1;
    windowStart = row.window_start;
  }

  const blocked = attempts >= RATE_LIMIT_MAX_ATTEMPTS;
  const blockedUntil = blocked ? nowSec + RATE_LIMIT_BLOCK_SEC : 0;

  await db
    .prepare(
      `INSERT INTO geek_profile_rate_limits (ip_hash, attempts, window_start, blocked_until)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(ip_hash) DO UPDATE SET
         attempts = excluded.attempts,
         window_start = excluded.window_start,
         blocked_until = excluded.blocked_until`
    )
    .bind(ipHash, attempts, windowStart, blockedUntil)
    .run();

  return {
    blocked,
    retryAfter: blocked ? RATE_LIMIT_BLOCK_SEC : 0,
    remaining: Math.max(0, RATE_LIMIT_MAX_ATTEMPTS - attempts),
  };
}

export async function clearRateLimit(db, ipHash) {
  await ensureSchema(db);
  await db
    .prepare("DELETE FROM geek_profile_rate_limits WHERE ip_hash = ?")
    .bind(ipHash)
    .run();
}
