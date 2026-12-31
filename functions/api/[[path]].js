import {
  SESSION_COOKIE_NAME,
  timingSafePasswordEquals,
  createSessionToken,
  verifySessionToken,
  parseCookies,
  buildSessionCookie,
  buildClearSessionCookie,
  hashIp,
  isSameOrigin,
} from "../lib/auth.js";
import {
  getStoredProfile,
  saveStoredProfile,
  deleteStoredProfile,
  checkRateLimit,
  recordFailedAttempt,
  clearRateLimit,
  consumeActionQuota,
  getStats,
  incrementStat,
  listGuestbook,
  addGuestbookEntry,
  deleteGuestbookEntry,
  getGithubCache,
  saveGithubCache,
} from "../lib/db.js";
import {
  validateAndNormalizeConfig,
  validateGuestbookEntry,
} from "../lib/validate.js";

const MAX_BODY_BYTES = 256 * 1024; // 256 KB
const GITHUB_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const GITHUB_HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const decoder = new TextDecoder();

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      ...extraHeaders,
    },
  });
}

function getClientIp(request) {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp) return cfIp.trim();
  const forwarded = request.headers.get("X-Forwarded-For");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "local";
}

function isHttpsRequest(request) {
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return true;
  }
}

function hasValidPasswordEnv(env) {
  return typeof env?.ADMIN_PASSWORD === "string" && env.ADMIN_PASSWORD.length > 0;
}

function hasDbBinding(env) {
  return Boolean(env?.DB && typeof env.DB.prepare === "function");
}

function getApiSubpath(request, params) {
  if (params && params.path !== undefined) {
    if (Array.isArray(params.path)) {
      return params.path.filter(Boolean).join("/");
    }
    if (typeof params.path === "string") {
      return params.path.replace(/^\/+|\/+$/g, "");
    }
  }
  const pathname = new URL(request.url).pathname;
  return pathname.replace(/^\/api\/?/, "").replace(/\/+$/, "");
}

async function readBoundedJson(request, maxBytes = MAX_BODY_BYTES) {
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return { status: 415, error: "请求头 Content-Type 必须为 application/json" };
  }

  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { status: 413, error: `请求体大小超过上限 (${Math.floor(maxBytes / 1024)} KB)` };
    }
  }

  if (!request.body) {
    return { status: 400, error: "请求体不能为空" };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { status: 413, error: `请求体大小超过上限 (${Math.floor(maxBytes / 1024)} KB)` };
      }
      chunks.push(value);
    }
  } catch {
    return { status: 400, error: "读取请求体失败" };
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }

  const text = decoder.decode(merged).trim();
  if (!text) {
    return { status: 400, error: "请求体不能为空" };
  }

  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { status: 400, error: "请求体不是有效的 JSON" };
  }
}

async function isAuthenticated(request, env) {
  if (!hasValidPasswordEnv(env)) return false;
  const cookies = parseCookies(request.headers.get("Cookie"));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return false;
  return verifySessionToken(token, env);
}

export async function onRequest(context) {
  const { request, env = {}, params } = context;
  const method = request.method.toUpperCase();
  const subpath = getApiSubpath(request, params);
  const https = isHttpsRequest(request);

  try {
    // 1. GET /api/health
    if (subpath === "health" && method === "GET") {
      return jsonResponse({
        ok: true,
        hasDb: hasDbBinding(env),
        hasPassword: hasValidPasswordEnv(env),
      });
    }

    // 2. GET /api/profile
    if (subpath === "profile" && method === "GET") {
      if (!hasDbBinding(env)) {
        return jsonResponse({ source: "default", data: null, updatedAt: null });
      }
      const stored = await getStoredProfile(env.DB);
      if (!stored) {
        return jsonResponse({ source: "default", data: null, updatedAt: null });
      }
      return jsonResponse({
        source: "d1",
        data: stored.data,
        updatedAt: stored.updatedAt,
      });
    }

    // 3. GET /api/auth/status
    if (subpath === "auth/status" && method === "GET") {
      const hasDb = hasDbBinding(env);
      const hasPassword = hasValidPasswordEnv(env);
      const authenticated = hasPassword ? await isAuthenticated(request, env) : false;
      return jsonResponse({
        authenticated,
        configured: hasDb && hasPassword,
        hasDb,
        hasPassword,
      });
    }

    // CSRF origin check for all mutating endpoints
    if (method === "POST" || method === "PUT" || method === "DELETE") {
      if (!isSameOrigin(request)) {
        return jsonResponse({ error: "跨源请求被拒绝" }, 403);
      }
    }

    // 4. POST /api/auth/login
    if (subpath === "auth/login" && method === "POST") {
      if (!hasValidPasswordEnv(env)) {
        return jsonResponse({ error: "服务端尚未配置 ADMIN_PASSWORD 环境变量" }, 503);
      }

      const parsed = await readBoundedJson(request, 8 * 1024);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, parsed.status);
      }

      const password = parsed.data?.password;
      if (typeof password !== "string" || !password) {
        return jsonResponse({ error: "请输入管理密码" }, 400);
      }

      const dbAvailable = hasDbBinding(env);
      const ipHash = dbAvailable ? await hashIp(getClientIp(request)) : null;

      if (dbAvailable) {
        const limit = await checkRateLimit(env.DB, ipHash);
        if (!limit.allowed) {
          return jsonResponse(
            {
              error: `密码错误次数过多，请 ${Math.ceil(limit.retryAfter / 60)} 分钟后再试`,
              retryAfter: limit.retryAfter,
            },
            429,
            { "Retry-After": String(limit.retryAfter) }
          );
        }
      }

      const matched = await timingSafePasswordEquals(password, env.ADMIN_PASSWORD);
      if (!matched) {
        if (dbAvailable) {
          const rec = await recordFailedAttempt(env.DB, ipHash);
          if (rec.blocked) {
            return jsonResponse(
              {
                error: "连续输错次数过多，登录已暂时锁定 10 分钟",
                retryAfter: rec.retryAfter,
              },
              429,
              { "Retry-After": String(rec.retryAfter) }
            );
          }
          return jsonResponse(
            {
              error: `密码错误（还可尝试 ${rec.remaining} 次）`,
              remaining: rec.remaining,
            },
            401
          );
        }
        return jsonResponse({ error: "密码错误" }, 401);
      }

      if (dbAvailable) {
        await clearRateLimit(env.DB, ipHash);
      }

      const token = await createSessionToken(env);
      return jsonResponse(
        { ok: true, authenticated: true },
        200,
        { "Set-Cookie": buildSessionCookie(token, https) }
      );
    }

    // 5. POST /api/auth/logout
    if (subpath === "auth/logout" && method === "POST") {
      return jsonResponse(
        { ok: true, authenticated: false },
        200,
        { "Set-Cookie": buildClearSessionCookie(https) }
      );
    }

    // 6. PUT /api/profile
    if (subpath === "profile" && method === "PUT") {
      if (!(await isAuthenticated(request, env))) {
        return jsonResponse({ error: "未登录或登录已过期，请重新验证密码" }, 401);
      }
      if (!hasDbBinding(env)) {
        return jsonResponse({ error: "服务端尚未绑定 Cloudflare D1 数据库 (DB)" }, 503);
      }

      const parsed = await readBoundedJson(request, MAX_BODY_BYTES);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, parsed.status);
      }

      const validated = validateAndNormalizeConfig(parsed.data);
      if (!validated.ok) {
        return jsonResponse({ error: validated.error }, 400);
      }

      const { updatedAt } = await saveStoredProfile(env.DB, validated.data);
      return jsonResponse({
        ok: true,
        source: "d1",
        data: validated.data,
        updatedAt,
      });
    }

    // 7. DELETE /api/profile
    if (subpath === "profile" && method === "DELETE") {
      if (!(await isAuthenticated(request, env))) {
        return jsonResponse({ error: "未登录或登录已过期，请重新验证密码" }, 401);
      }
      if (!hasDbBinding(env)) {
        return jsonResponse({ error: "服务端尚未绑定 Cloudflare D1 数据库 (DB)" }, 503);
      }

      await deleteStoredProfile(env.DB);
      return jsonResponse({ ok: true, source: "default" });
    }

    // 8. GET /api/stats
    if (subpath === "stats" && method === "GET") {
      if (!hasDbBinding(env)) {
        return jsonResponse({ views: 0, likes: 0 });
      }
      const stats = await getStats(env.DB);
      return jsonResponse(stats);
    }

    // 9. POST /api/stats/visit
    if (subpath === "stats/visit" && method === "POST") {
      if (!hasDbBinding(env)) {
        return jsonResponse({ ok: true, views: 0, likes: 0 });
      }
      const ipHash = await hashIp(getClientIp(request));
      const quota = await consumeActionQuota(env.DB, `visit:${ipHash}`, 30, 3600);
      if (!quota.allowed) {
        const current = await getStats(env.DB);
        return jsonResponse({ ok: true, ...current });
      }
      const stats = await incrementStat(env.DB, "views");
      return jsonResponse({ ok: true, ...stats });
    }

    // 10. POST /api/stats/like
    if (subpath === "stats/like" && method === "POST") {
      if (!hasDbBinding(env)) {
        return jsonResponse({ error: "服务端尚未绑定 Cloudflare D1 数据库 (DB)" }, 503);
      }
      const ipHash = await hashIp(getClientIp(request));
      const quota = await consumeActionQuota(env.DB, `like:${ipHash}`, 20, 3600);
      if (!quota.allowed) {
        return jsonResponse(
          { error: "点赞太热情啦，稍后再继续拍手吧！", retryAfter: quota.retryAfter },
          429,
          { "Retry-After": String(quota.retryAfter) }
        );
      }
      const stats = await incrementStat(env.DB, "likes");
      return jsonResponse({ ok: true, ...stats });
    }

    // 11. GET /api/guestbook
    if (subpath === "guestbook" && method === "GET") {
      if (!hasDbBinding(env)) {
        return jsonResponse({ items: [], total: 0 });
      }
      const list = await listGuestbook(env.DB, 40);
      return jsonResponse(list);
    }

    // 12. POST /api/guestbook
    if (subpath === "guestbook" && method === "POST") {
      if (!hasDbBinding(env)) {
        return jsonResponse({ error: "服务端尚未绑定 Cloudflare D1 数据库 (DB)" }, 503);
      }
      const parsed = await readBoundedJson(request, 8 * 1024);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, parsed.status);
      }
      const validated = validateGuestbookEntry(parsed.data);
      if (!validated.ok) {
        return jsonResponse({ error: validated.error }, 400);
      }
      const ipHash = await hashIp(getClientIp(request));
      const quota = await consumeActionQuota(env.DB, `gb:${ipHash}`, 3, 10 * 60);
      if (!quota.allowed) {
        return jsonResponse(
          {
            error: `留言频率太快了，请 ${Math.ceil(quota.retryAfter / 60)} 分钟后再发`,
            retryAfter: quota.retryAfter,
          },
          429,
          { "Retry-After": String(quota.retryAfter) }
        );
      }
      const item = await addGuestbookEntry(env.DB, { ...validated.data, ipHash });
      return jsonResponse({ ok: true, item }, 201);
    }

    // 13. DELETE /api/guestbook/:id (admin only)
    const gbDeleteMatch = subpath.match(/^guestbook\/(\d+)$/);
    if (gbDeleteMatch && method === "DELETE") {
      if (!(await isAuthenticated(request, env))) {
        return jsonResponse({ error: "未登录或登录已过期，请重新验证密码" }, 401);
      }
      if (!hasDbBinding(env)) {
        return jsonResponse({ error: "服务端尚未绑定 Cloudflare D1 数据库 (DB)" }, 503);
      }
      const deleted = await deleteGuestbookEntry(env.DB, Number(gbDeleteMatch[1]));
      if (!deleted) {
        return jsonResponse({ error: "该留言不存在或已被删除" }, 404);
      }
      return jsonResponse({ ok: true, id: Number(gbDeleteMatch[1]) });
    }

    // 14. GET /api/github (D1-cached GitHub proxy with optional GITHUB_TOKEN)
    if (subpath === "github" && method === "GET") {
      const urlObj = new URL(request.url);
      let handle = (urlObj.searchParams.get("handle") || "").trim();
      if (!handle && hasDbBinding(env)) {
        const stored = await getStoredProfile(env.DB);
        handle = String(stored?.data?.profile?.handle || "").trim();
      }
      if (!handle || !GITHUB_HANDLE_RE.test(handle)) {
        return jsonResponse({ ok: false, error: "无效的 GitHub 用户名" }, 400);
      }

      const dbAvailable = hasDbBinding(env);
      const cached = dbAvailable ? await getGithubCache(env.DB, handle) : null;
      const cacheAgeMs = cached?.updatedAt ? Date.now() - new Date(cached.updatedAt).getTime() : Infinity;

      if (cached && Number.isFinite(cacheAgeMs) && cacheAgeMs >= 0 && cacheAgeMs < GITHUB_CACHE_TTL_MS) {
        return jsonResponse({
          ok: true,
          cached: true,
          stale: false,
          user: cached.data.user,
          repos: cached.data.repos,
          updatedAt: cached.updatedAt,
        });
      }

      const ghHeaders = {
        Accept: "application/vnd.github+json",
        "User-Agent": "geek-profile-pages",
      };
      if (typeof env?.GITHUB_TOKEN === "string" && env.GITHUB_TOKEN.trim()) {
        ghHeaders.Authorization = `Bearer ${env.GITHUB_TOKEN.trim()}`;
      }

      try {
        const [uRes, rRes] = await Promise.all([
          fetch(`https://api.github.com/users/${encodeURIComponent(handle)}`, { headers: ghHeaders }),
          fetch(`https://api.github.com/users/${encodeURIComponent(handle)}/repos?sort=pushed&per_page=6`, {
            headers: ghHeaders,
          }),
        ]);

        if (!uRes.ok || !rRes.ok) {
          const rateLimited = uRes.status === 403 || uRes.status === 429 || rRes.status === 403 || rRes.status === 429;
          if (cached) {
            return jsonResponse({
              ok: true,
              cached: true,
              stale: true,
              user: cached.data.user,
              repos: cached.data.repos,
              updatedAt: cached.updatedAt,
            });
          }
          return jsonResponse({
            ok: false,
            rateLimited,
            error: rateLimited ? "GitHub API 限流，请在 Pages 环境变量配置 GITHUB_TOKEN" : "GitHub API 暂不可用",
          });
        }

        const [userRaw, reposRaw] = await Promise.all([uRes.json(), rRes.json()]);
        const payload = {
          user: {
            public_repos: Number(userRaw?.public_repos ?? 0),
            followers: Number(userRaw?.followers ?? 0),
          },
          repos: (Array.isArray(reposRaw) ? reposRaw : []).map((r) => ({
            name: String(r?.name || ""),
            description: String(r?.description || ""),
            html_url: String(r?.html_url || ""),
            language: String(r?.language || ""),
            stargazers_count: Number(r?.stargazers_count ?? 0),
            pushed_at: String(r?.pushed_at || ""),
          })),
        };

        let updatedAt = new Date().toISOString();
        if (dbAvailable) {
          const saved = await saveGithubCache(env.DB, handle, payload);
          updatedAt = saved.updatedAt;
        }

        return jsonResponse({
          ok: true,
          cached: false,
          stale: false,
          user: payload.user,
          repos: payload.repos,
          updatedAt,
        });
      } catch {
        if (cached) {
          return jsonResponse({
            ok: true,
            cached: true,
            stale: true,
            user: cached.data.user,
            repos: cached.data.repos,
            updatedAt: cached.updatedAt,
          });
        }
        return jsonResponse({ ok: false, rateLimited: false, error: "拉取 GitHub 数据失败" });
      }
    }

    return jsonResponse({ error: `未找到接口: /api/${subpath}` }, 404);
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "api_unhandled_error",
        method,
        subpath,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return jsonResponse({ error: "服务器内部错误，请检查 Cloudflare D1 绑定与日志" }, 500);
  }
}
