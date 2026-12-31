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

const CREATE_STATS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS geek_profile_stats (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
)`;

const CREATE_GUESTBOOK_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS geek_profile_guestbook (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL,
  message TEXT NOT NULL,
  tag TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
)`;

function isMissingTableError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  return msg.includes("no such table");
}

export async function ensureSchema(db) {
  await db.batch([
    db.prepare(CREATE_CONFIG_TABLE_SQL),
    db.prepare(CREATE_RATE_LIMIT_TABLE_SQL),
    db.prepare(CREATE_STATS_TABLE_SQL),
    db.prepare(CREATE_GUESTBOOK_TABLE_SQL),
  ]);
}

async function withSchemaRetry(db, op) {
  try {
    return await op();
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
    await ensureSchema(db);
    return op();
  }
}

export async function getStoredProfile(db) {
  const row = await withSchemaRetry(db, () =>
    db
      .prepare("SELECT config_json, updated_at FROM geek_profile_config WHERE id = ?")
      .bind(CONFIG_ROW_ID)
      .first()
  );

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
  const updatedAt = new Date().toISOString();
  const json = JSON.stringify(data);

  await withSchemaRetry(db, () =>
    db
      .prepare(
        `INSERT INTO geek_profile_config (id, config_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           config_json = excluded.config_json,
           updated_at = excluded.updated_at`
      )
      .bind(CONFIG_ROW_ID, json, updatedAt)
      .run()
  );

  return { updatedAt };
}

export async function deleteStoredProfile(db) {
  await withSchemaRetry(db, () =>
    db
      .prepare("DELETE FROM geek_profile_config WHERE id = ?")
      .bind(CONFIG_ROW_ID)
      .run()
  );
}

export async function checkRateLimit(db, ipHash, nowSec = Math.floor(Date.now() / 1000)) {
  const row = await withSchemaRetry(db, () =>
    db
      .prepare("SELECT attempts, window_start, blocked_until FROM geek_profile_rate_limits WHERE ip_hash = ?")
      .bind(ipHash)
      .first()
  );

  if (!row) {
    return { allowed: true, retryAfter: 0 };
  }

  if (row.blocked_until && row.blocked_until > nowSec) {
    return { allowed: false, retryAfter: row.blocked_until - nowSec };
  }

  return { allowed: true, retryAfter: 0 };
}

export async function recordFailedAttempt(db, ipHash, nowSec = Math.floor(Date.now() / 1000)) {
  const row = await withSchemaRetry(db, () =>
    db
      .prepare(
        `INSERT INTO geek_profile_rate_limits (ip_hash, attempts, window_start, blocked_until)
         VALUES (?, 1, ?, 0)
         ON CONFLICT(ip_hash) DO UPDATE SET
           attempts = CASE
             WHEN (? - geek_profile_rate_limits.window_start) < ? THEN geek_profile_rate_limits.attempts + 1
             ELSE 1
           END,
           window_start = CASE
             WHEN (? - geek_profile_rate_limits.window_start) < ? THEN geek_profile_rate_limits.window_start
             ELSE ?
           END,
           blocked_until = CASE
             WHEN (CASE
               WHEN (? - geek_profile_rate_limits.window_start) < ? THEN geek_profile_rate_limits.attempts + 1
               ELSE 1
             END) >= ? THEN ? + ?
             ELSE 0
           END
         RETURNING attempts, blocked_until`
      )
      .bind(
        ipHash,
        nowSec,
        nowSec,
        RATE_LIMIT_WINDOW_SEC,
        nowSec,
        RATE_LIMIT_WINDOW_SEC,
        nowSec,
        nowSec,
        RATE_LIMIT_WINDOW_SEC,
        RATE_LIMIT_MAX_ATTEMPTS,
        nowSec,
        RATE_LIMIT_BLOCK_SEC
      )
      .first()
  );

  const attempts = Number(row?.attempts || 1);
  const blockedUntil = Number(row?.blocked_until || 0);
  const blocked = blockedUntil > nowSec || attempts >= RATE_LIMIT_MAX_ATTEMPTS;

  return {
    blocked,
    retryAfter: blocked ? Math.max(1, blockedUntil - nowSec || RATE_LIMIT_BLOCK_SEC) : 0,
    remaining: Math.max(0, RATE_LIMIT_MAX_ATTEMPTS - attempts),
  };
}

export async function clearRateLimit(db, ipHash) {
  await withSchemaRetry(db, () =>
    db
      .prepare("DELETE FROM geek_profile_rate_limits WHERE ip_hash = ?")
      .bind(ipHash)
      .run()
  );
}

/**
 * Atomic sliding-window quota check & increment for public interactions (likes, guestbook).
 */
export async function consumeActionQuota(
  db,
  bucketKey,
  maxCount,
  windowSec,
  nowSec = Math.floor(Date.now() / 1000)
) {
  const row = await withSchemaRetry(db, () =>
    db
      .prepare(
        `INSERT INTO geek_profile_rate_limits (ip_hash, attempts, window_start, blocked_until)
         VALUES (?, 1, ?, 0)
         ON CONFLICT(ip_hash) DO UPDATE SET
           attempts = CASE
             WHEN (? - geek_profile_rate_limits.window_start) < ? THEN geek_profile_rate_limits.attempts + 1
             ELSE 1
           END,
           window_start = CASE
             WHEN (? - geek_profile_rate_limits.window_start) < ? THEN geek_profile_rate_limits.window_start
             ELSE ?
           END,
           blocked_until = 0
         RETURNING attempts, window_start`
      )
      .bind(bucketKey, nowSec, nowSec, windowSec, nowSec, windowSec, nowSec)
      .first()
  );

  const attempts = Number(row?.attempts || 1);
  const windowStart = Number(row?.window_start || nowSec);
  if (attempts > maxCount) {
    const retryAfter = Math.max(1, windowStart + windowSec - nowSec);
    return { allowed: false, retryAfter };
  }
  return { allowed: true, retryAfter: 0 };
}

export async function getStats(db) {
  const res = await withSchemaRetry(db, () =>
    db
      .prepare("SELECT key, value FROM geek_profile_stats WHERE key IN ('views', 'likes')")
      .all()
  );
  const stats = { views: 0, likes: 0 };
  for (const row of res?.results || []) {
    if (row.key === "views") stats.views = Number(row.value || 0);
    if (row.key === "likes") stats.likes = Number(row.value || 0);
  }
  return stats;
}

export async function incrementStat(db, key) {
  if (key !== "views" && key !== "likes") {
    throw new Error("Invalid stat key");
  }
  const updatedAt = new Date().toISOString();
  await withSchemaRetry(db, () =>
    db
      .prepare(
        `INSERT INTO geek_profile_stats (key, value, updated_at)
         VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = geek_profile_stats.value + 1,
           updated_at = excluded.updated_at`
      )
      .bind(key, updatedAt)
      .run()
  );
  return getStats(db);
}

export async function listGuestbook(db, limit = 40) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 40), 100);
  const [rowsRes, countRow] = await Promise.all([
    withSchemaRetry(db, () =>
      db
        .prepare(
          `SELECT id, nickname, message, tag, created_at
           FROM geek_profile_guestbook
           ORDER BY id DESC
           LIMIT ?`
        )
        .bind(safeLimit)
        .all()
    ),
    withSchemaRetry(db, () =>
      db.prepare("SELECT COUNT(*) AS total FROM geek_profile_guestbook").first()
    ),
  ]);

  const items = (rowsRes?.results || []).map((r) => ({
    id: Number(r.id),
    nickname: String(r.nickname || ""),
    message: String(r.message || ""),
    tag: String(r.tag || ""),
    createdAt: String(r.created_at || ""),
  }));

  return {
    items,
    total: Number(countRow?.total || items.length),
  };
}

export async function addGuestbookEntry(db, { nickname, message, tag, ipHash }) {
  const createdAt = new Date().toISOString();
  const row = await withSchemaRetry(db, () =>
    db
      .prepare(
        `INSERT INTO geek_profile_guestbook (nickname, message, tag, ip_hash, created_at)
         VALUES (?, ?, ?, ?, ?)
         RETURNING id, nickname, message, tag, created_at`
      )
      .bind(nickname, message, tag || "", ipHash, createdAt)
      .first()
  );

  return {
    id: Number(row?.id),
    nickname: String(row?.nickname || nickname),
    message: String(row?.message || message),
    tag: String(row?.tag || tag || ""),
    createdAt: String(row?.created_at || createdAt),
  };
}

export async function deleteGuestbookEntry(db, id) {
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) return false;
  const res = await withSchemaRetry(db, () =>
    db.prepare("DELETE FROM geek_profile_guestbook WHERE id = ?").bind(numId).run()
  );
  return Number(res?.meta?.changes || 0) > 0;
}

export async function getGithubCache(db, handle) {
  const key = `github_cache:${String(handle || "").toLowerCase()}`;
  const row = await withSchemaRetry(db, () =>
    db
      .prepare("SELECT config_json, updated_at FROM geek_profile_config WHERE id = ?")
      .bind(key)
      .first()
  );
  if (!row || typeof row.config_json !== "string") return null;
  try {
    return {
      data: JSON.parse(row.config_json),
      updatedAt: row.updated_at || null,
    };
  } catch {
    return null;
  }
}

export async function saveGithubCache(db, handle, payload) {
  const key = `github_cache:${String(handle || "").toLowerCase()}`;
  const updatedAt = new Date().toISOString();
  await withSchemaRetry(db, () =>
    db
      .prepare(
        `INSERT INTO geek_profile_config (id, config_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           config_json = excluded.config_json,
           updated_at = excluded.updated_at`
      )
      .bind(key, JSON.stringify(payload), updatedAt)
      .run()
  );
  return { updatedAt };
}
