import { describe, test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import {
  timingSafePasswordEquals,
  createSessionToken,
  verifySessionToken,
  parseCookies,
  buildSessionCookie,
  buildClearSessionCookie,
  hashIp,
  isSameOrigin,
  SESSION_COOKIE_NAME,
} from "../functions/lib/auth.js";
import {
  isSafeUrl,
  validateAndNormalizeConfig,
} from "../functions/lib/validate.js";
import { onRequest } from "../functions/api/[[path]].js";

function createMockD1() {
  const sqlite = new Database(":memory:");

  function makeStatement(sql, params = []) {
    return {
      sql,
      params,
      bind(...nextParams) {
        return makeStatement(sql, nextParams);
      },
      async first() {
        const stmt = sqlite.query(sql);
        return stmt.get(...params) ?? null;
      },
      async all() {
        const stmt = sqlite.query(sql);
        const results = stmt.all(...params);
        return { results, success: true };
      },
      async run() {
        const stmt = sqlite.query(sql);
        const info = stmt.run(...params);
        return { success: true, meta: { changes: info.changes } };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStatement(sql);
    },
    async batch(statements) {
      const results = [];
      for (const s of statements) {
        results.push(await s.run());
      }
      return results;
    },
    _sqlite: sqlite,
  };
}

function callApi(path, { method = "GET", body, headers = {}, env = {} } = {}) {
  const url = `https://profile.example.com${path}`;
  const reqHeaders = new Headers(headers);
  let rawBody;
  if (body !== undefined) {
    if (typeof body === "string") {
      rawBody = body;
    } else {
      rawBody = JSON.stringify(body);
      if (!reqHeaders.has("Content-Type")) {
        reqHeaders.set("Content-Type", "application/json");
      }
    }
  }
  const request = new Request(url, {
    method,
    headers: reqHeaders,
    body: method === "GET" || method === "HEAD" ? undefined : rawBody,
  });
  const pathSegments = new URL(url).pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  return onRequest({
    request,
    env,
    params: { path: pathSegments },
  });
}

function sampleValidConfig() {
  return {
    terminal: {
      user: "wrj",
      host: "dev",
      defaultTheme: "emerald",
      welcomeLines: ["Welcome to wrj@dev", "Type help to begin."],
    },
    profile: {
      name: "王同学",
      handle: "wangrenjin235",
      title: "全栈开发工程师",
      tagline: "Building minimal tools.",
      location: "中国 · 上海",
      status: "ONLINE",
      avatarText: "W",
      avatarUrl: "https://example.com/avatar.png",
      email: "hello@example.com",
      website: "https://example.com",
      github: "https://github.com/wangrenjin235",
      typingPhrases: ["Full-Stack Engineer", "Cloudflare Fan"],
      specs: [{ key: "ROLE", value: "Developer" }],
    },
    socials: [
      {
        label: "GitHub",
        value: "github.com/wangrenjin235",
        url: "https://github.com/wangrenjin235",
        copyValue: "",
        icon: "gh",
      },
      {
        label: "Email",
        value: "hello@example.com",
        url: "mailto:hello@example.com",
        copyValue: "hello@example.com",
        icon: "mail",
      },
    ],
    services: [
      {
        name: "IT-Tools",
        path: "~/tools",
        desc: "Dev tools",
        url: "https://tool.example.com",
        tag: "Cloudflare",
        status: "UP",
      },
    ],
    resume: {
      summary: "5 years of engineering experience.",
      skills: [{ category: "Backend", items: ["Java", "Spring Boot"] }],
      experience: [
        {
          company: "Tech Co",
          role: "Senior Engineer",
          period: "2023 - Now",
          location: "Shanghai",
          highlights: ["Improved latency by 45%"],
        },
      ],
      projects: [
        {
          name: "AI-Tools",
          role: "Author",
          period: "2025 - Now",
          tech: ["TypeScript", "Cloudflare"],
          url: "https://github.com/wangrenjin235",
          description: "AI helper suite.",
          highlights: ["Modular workflow"],
        },
      ],
      education: [
        {
          school: "Example University",
          degree: "CS B.S.",
          period: "2017 - 2021",
          note: "Algorithms & Systems",
        },
      ],
    },
  };
}

describe("auth.js", () => {
  test("timingSafePasswordEquals matches exact password and rejects mismatches", async () => {
    expect(await timingSafePasswordEquals("s3cret!", "s3cret!")).toBe(true);
    expect(await timingSafePasswordEquals("s3cret?", "s3cret!")).toBe(false);
    expect(await timingSafePasswordEquals("short", "longer-password")).toBe(false);
    expect(await timingSafePasswordEquals("", "s3cret!")).toBe(false);
    expect(await timingSafePasswordEquals("s3cret!", "")).toBe(false);
  });

  test("createSessionToken and verifySessionToken round-trip, detect tampering, expiry, and password rotation", async () => {
    const env = { ADMIN_PASSWORD: "my-strong-password" };
    const now = 1_700_000_000_000;
    const token = await createSessionToken(env, now);

    expect(token.split(".")).toHaveLength(2);
    expect(await verifySessionToken(token, env, now + 60_000)).toBe(true);

    // Tampered signature
    const [payload, sig] = token.split(".");
    const tamperedSig = `${payload}.${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`;
    expect(await verifySessionToken(tamperedSig, env, now + 60_000)).toBe(false);

    // Expired (> 7 days)
    const eightDaysLater = now + 8 * 24 * 60 * 60 * 1000;
    expect(await verifySessionToken(token, env, eightDaysLater)).toBe(false);

    // Password rotated invalidates old session when SESSION_SECRET is unset
    const rotatedEnv = { ADMIN_PASSWORD: "new-password-2026" };
    expect(await verifySessionToken(token, rotatedEnv, now + 60_000)).toBe(false);
  });

  test("cookie helpers build and parse HttpOnly SameSite=Strict cookies", () => {
    const httpsCookie = buildSessionCookie("abc.def", true);
    expect(httpsCookie).toContain(`${SESSION_COOKIE_NAME}=abc.def`);
    expect(httpsCookie).toContain("HttpOnly");
    expect(httpsCookie).toContain("SameSite=Strict");
    expect(httpsCookie).toContain("Path=/");
    expect(httpsCookie).toContain("Max-Age=604800");
    expect(httpsCookie).toContain("Secure");

    const httpCookie = buildSessionCookie("abc.def", false);
    expect(httpCookie).not.toContain("Secure");

    const cleared = buildClearSessionCookie(true);
    expect(cleared).toContain("Max-Age=0");

    const parsed = parseCookies(`foo=bar; ${SESSION_COOKIE_NAME}=abc.def; x=1`);
    expect(parsed[SESSION_COOKIE_NAME]).toBe("abc.def");
    expect(parsed.foo).toBe("bar");
  });

  test("hashIp returns deterministic 64-char hex digest", async () => {
    const h1 = await hashIp("203.0.113.10");
    const h2 = await hashIp("203.0.113.10");
    const h3 = await hashIp("203.0.113.11");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  test("isSameOrigin accepts same origin or absent Origin and rejects cross-origin", () => {
    const same = new Request("https://me.example.com/api/profile", {
      method: "PUT",
      headers: { Origin: "https://me.example.com" },
    });
    const cross = new Request("https://me.example.com/api/profile", {
      method: "PUT",
      headers: { Origin: "https://evil.example.com" },
    });
    const noOrigin = new Request("https://me.example.com/api/profile", {
      method: "PUT",
    });

    expect(isSameOrigin(same)).toBe(true);
    expect(isSameOrigin(noOrigin)).toBe(true);
    expect(isSameOrigin(cross)).toBe(false);
  });
});

describe("validate.js", () => {
  test("isSafeUrl allows empty, http, https, mailto and blocks javascript/data schemes", () => {
    expect(isSafeUrl("")).toBe(true);
    expect(isSafeUrl("https://example.com/a?b=1")).toBe(true);
    expect(isSafeUrl("http://localhost:8788")).toBe(true);
    expect(isSafeUrl("mailto:test@example.com")).toBe(true);
    expect(isSafeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeUrl("  JaVaScRiPt:alert(1)")).toBe(false);
    expect(isSafeUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeUrl("vbscript:msgbox(1)")).toBe(false);
  });

  test("validateAndNormalizeConfig accepts valid full config", () => {
    const input = sampleValidConfig();
    const res = validateAndNormalizeConfig(input);
    expect(res.ok).toBe(true);
    expect(res.data.profile.name).toBe("王同学");
    expect(res.data.resume.skills[0].items).toEqual(["Java", "Spring Boot"]);
  });

  test("validateAndNormalizeConfig rejects malformed root, invalid theme, and unsafe URLs", () => {
    expect(validateAndNormalizeConfig(null).ok).toBe(false);
    expect(validateAndNormalizeConfig([]).ok).toBe(false);

    const badTheme = sampleValidConfig();
    badTheme.terminal.defaultTheme = "neon-pink";
    expect(validateAndNormalizeConfig(badTheme).ok).toBe(false);

    const badAvatar = sampleValidConfig();
    badAvatar.profile.avatarUrl = "javascript:alert(1)";
    expect(validateAndNormalizeConfig(badAvatar).ok).toBe(false);

    const badService = sampleValidConfig();
    badService.services[0].url = "data:text/html,xss";
    expect(validateAndNormalizeConfig(badService).ok).toBe(false);

    const badProject = sampleValidConfig();
    badProject.resume.projects[0].url = "javascript:void(0)";
    expect(validateAndNormalizeConfig(badProject).ok).toBe(false);

    const badSocial = sampleValidConfig();
    badSocial.socials[0].url = "javascript:alert(2)";
    expect(validateAndNormalizeConfig(badSocial).ok).toBe(false);
  });

  test("validateAndNormalizeConfig rejects oversized strings and trims empty list entries", () => {
    const huge = sampleValidConfig();
    huge.resume.summary = "a".repeat(6000);
    expect(validateAndNormalizeConfig(huge).ok).toBe(false);

    const messy = sampleValidConfig();
    messy.profile.typingPhrases = ["  Line 1  ", "", "   ", "Line 2"];
    messy.resume.experience[0].highlights = ["  Did X ", "  "];
    const res = validateAndNormalizeConfig(messy);
    expect(res.ok).toBe(true);
    expect(res.data.profile.typingPhrases).toEqual(["Line 1", "Line 2"]);
    expect(res.data.resume.experience[0].highlights).toEqual(["Did X"]);
  });
});

describe("Pages Functions /api/* integration (real SQLite D1 adapter)", () => {
  test("GET /api/health reports binding status without leaking secrets", async () => {
    const db = createMockD1();
    const res1 = await callApi("/api/health", {
      env: { DB: db, ADMIN_PASSWORD: "top-secret-password" },
    });
    expect(res1.status).toBe(200);
    expect(res1.headers.get("Cache-Control")).toBe("no-store");
    const text1 = await res1.text();
    expect(text1).not.toContain("top-secret-password");
    expect(JSON.parse(text1)).toEqual({ ok: true, hasDb: true, hasPassword: true });

    const res2 = await callApi("/api/health", { env: {} });
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ ok: true, hasDb: false, hasPassword: false });
  });

  test("GET /api/profile falls back to default when D1 is empty or unbound", async () => {
    const resUnbound = await callApi("/api/profile", { env: {} });
    expect(resUnbound.status).toBe(200);
    expect(await resUnbound.json()).toEqual({ source: "default", data: null, updatedAt: null });

    const db = createMockD1();
    const resEmpty = await callApi("/api/profile", { env: { DB: db } });
    expect(resEmpty.status).toBe(200);
    expect(await resEmpty.json()).toEqual({ source: "default", data: null, updatedAt: null });
  });

  test("login rate-limits after 5 failures and clears limit on success from fresh IP", async () => {
    const db = createMockD1();
    const env = { DB: db, ADMIN_PASSWORD: "correct-password" };

    for (let i = 0; i < 4; i++) {
      const r = await callApi("/api/auth/login", {
        method: "POST",
        headers: { "CF-Connecting-IP": "198.51.100.10" },
        body: { password: "wrong" },
        env,
      });
      expect(r.status).toBe(401);
    }

    // 5th failure triggers lock (429)
    const fifth = await callApi("/api/auth/login", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.10" },
      body: { password: "wrong" },
      env,
    });
    expect(fifth.status).toBe(429);
    const fifthBody = await fifth.json();
    expect(fifthBody.retryAfter).toBeGreaterThan(0);

    // Even correct password from blocked IP stays 429
    const blockedCorrect = await callApi("/api/auth/login", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.10" },
      body: { password: "correct-password" },
      env,
    });
    expect(blockedCorrect.status).toBe(429);

    // Different IP succeeds and receives HttpOnly cookie
    const ok = await callApi("/api/auth/login", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.20" },
      body: { password: "correct-password" },
      env,
    });
    expect(ok.status).toBe(200);
    const setCookie = ok.headers.get("Set-Cookie") || "";
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
  });

  test("full authenticated PUT -> GET -> DELETE -> GET lifecycle and security rejections", async () => {
    const db = createMockD1();
    const env = { DB: db, ADMIN_PASSWORD: "my-admin-pass" };

    // Unauthenticated PUT/DELETE rejected with 401
    const unauthPut = await callApi("/api/profile", {
      method: "PUT",
      body: sampleValidConfig(),
      env,
    });
    expect(unauthPut.status).toBe(401);

    const unauthDel = await callApi("/api/profile", {
      method: "DELETE",
      body: {},
      env,
    });
    expect(unauthDel.status).toBe(401);

    // Login
    const loginRes = await callApi("/api/auth/login", {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.5" },
      body: { password: "my-admin-pass" },
      env,
    });
    expect(loginRes.status).toBe(200);
    const cookiePair = (loginRes.headers.get("Set-Cookie") || "").split(";")[0];

    // Auth status reflects authenticated
    const statusRes = await callApi("/api/auth/status", {
      headers: { Cookie: cookiePair },
      env,
    });
    expect(await statusRes.json()).toEqual({
      authenticated: true,
      configured: true,
      hasDb: true,
      hasPassword: true,
    });

    // Cross-origin rejected with 403
    const crossPut = await callApi("/api/profile", {
      method: "PUT",
      headers: { Cookie: cookiePair, Origin: "https://attacker.example" },
      body: sampleValidConfig(),
      env,
    });
    expect(crossPut.status).toBe(403);

    // Non-JSON Content-Type rejected with 415
    const badCt = await callApi("/api/profile", {
      method: "PUT",
      headers: { Cookie: cookiePair, "Content-Type": "text/plain" },
      body: "not json",
      env,
    });
    expect(badCt.status).toBe(415);

    // Oversized body (>256 KB) rejected with 413
    const huge = sampleValidConfig();
    huge.extra = "x".repeat(270 * 1024);
    const tooBig = await callApi("/api/profile", {
      method: "PUT",
      headers: { Cookie: cookiePair },
      body: huge,
      env,
    });
    expect(tooBig.status).toBe(413);

    // Unsafe URL rejected with 400
    const xssCfg = sampleValidConfig();
    xssCfg.profile.website = "javascript:alert(1)";
    const badUrl = await callApi("/api/profile", {
      method: "PUT",
      headers: { Cookie: cookiePair },
      body: xssCfg,
      env,
    });
    expect(badUrl.status).toBe(400);

    // Valid PUT saves to D1
    const updated = sampleValidConfig();
    updated.profile.name = "更新后的王同学";
    updated.resume.summary = "全新的云端简历简介";
    const saveRes = await callApi("/api/profile", {
      method: "PUT",
      headers: { Cookie: cookiePair },
      body: updated,
      env,
    });
    expect(saveRes.status).toBe(200);
    const savedBody = await saveRes.json();
    expect(savedBody.ok).toBe(true);
    expect(savedBody.data.profile.name).toBe("更新后的王同学");
    expect(typeof savedBody.updatedAt).toBe("string");

    // GET /api/profile returns saved D1 data
    const getRes = await callApi("/api/profile", { env });
    expect(getRes.status).toBe(200);
    const fetched = await getRes.json();
    expect(fetched.source).toBe("d1");
    expect(fetched.data.profile.name).toBe("更新后的王同学");
    expect(fetched.data.resume.summary).toBe("全新的云端简历简介");

    // DELETE /api/profile resets cloud override
    const delRes = await callApi("/api/profile", {
      method: "DELETE",
      headers: { Cookie: cookiePair },
      body: {},
      env,
    });
    expect(delRes.status).toBe(200);

    const afterDel = await callApi("/api/profile", { env });
    expect(await afterDel.json()).toEqual({ source: "default", data: null, updatedAt: null });

    // Logout clears cookie
    const logoutRes = await callApi("/api/auth/logout", {
      method: "POST",
      headers: { Cookie: cookiePair },
      body: {},
      env,
    });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });

  test("unknown API route returns 404", async () => {
    const res = await callApi("/api/unknown-route", { env: {} });
    expect(res.status).toBe(404);
  });
});

describe("Code review regression tests", () => {
  test("rotating ADMIN_PASSWORD invalidates sessions even when SESSION_SECRET is set", async () => {
    const env1 = { ADMIN_PASSWORD: "old-password", SESSION_SECRET: "custom-secret-key" };
    const env2 = { ADMIN_PASSWORD: "new-password", SESSION_SECRET: "custom-secret-key" };
    const now = 1_700_000_000_000;
    const token = await createSessionToken(env1, now);

    expect(await verifySessionToken(token, env1, now + 1000)).toBe(true);
    expect(await verifySessionToken(token, env2, now + 1000)).toBe(false);
  });

  test("avatarUrl rejects mailto: scheme while allowing http/https/empty", () => {
    const badAvatar = sampleValidConfig();
    badAvatar.profile.avatarUrl = "mailto:test@example.com";
    expect(validateAndNormalizeConfig(badAvatar).ok).toBe(false);

    const goodAvatar = sampleValidConfig();
    goodAvatar.profile.avatarUrl = "https://example.com/pic.png";
    expect(validateAndNormalizeConfig(goodAvatar).ok).toBe(true);
  });

  test("concurrent failed login attempts atomically enforce 5-attempt limit and success resets same IP", async () => {
    const db = createMockD1();
    const env = { DB: db, ADMIN_PASSWORD: "correct-password" };

    // 4 failed attempts from IP A, then 1 correct login resets counter
    for (let i = 0; i < 4; i++) {
      const r = await callApi("/api/auth/login", {
        method: "POST",
        headers: { "CF-Connecting-IP": "198.51.100.77" },
        body: { password: "wrong" },
        env,
      });
      expect(r.status).toBe(401);
    }

    const okLogin = await callApi("/api/auth/login", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.77" },
      body: { password: "correct-password" },
      env,
    });
    expect(okLogin.status).toBe(200);

    // After reset, 1 wrong attempt should give 401 (remaining 4), NOT 429
    const afterReset = await callApi("/api/auth/login", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.77" },
      body: { password: "wrong" },
      env,
    });
    expect(afterReset.status).toBe(401);
    expect((await afterReset.json()).remaining).toBe(4);

    // 6 concurrent wrong attempts from IP B must result in at least one 429 and block subsequent attempts
    const parallel = await Promise.all(
      Array.from({ length: 6 }, () =>
        callApi("/api/auth/login", {
          method: "POST",
          headers: { "CF-Connecting-IP": "198.51.100.88" },
          body: { password: "wrong" },
          env,
        })
      )
    );
    expect(parallel.some((r) => r.status === 429)).toBe(true);
  });

  test("malformed/empty/oversized login & profile bodies, 503 missing env, and security headers", async () => {
    const db = createMockD1();
    const env = { DB: db, ADMIN_PASSWORD: "pass-123" };

    // Security header on JSON responses
    const health = await callApi("/api/health", { env });
    expect(health.headers.get("X-Content-Type-Options")).toBe("nosniff");

    // Missing ADMIN_PASSWORD -> 503
    const noPass = await callApi("/api/auth/login", {
      method: "POST",
      body: { password: "x" },
      env: { DB: db },
    });
    expect(noPass.status).toBe(503);

    // Malformed JSON -> 400
    const badJson = await callApi("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
      env,
    });
    expect(badJson.status).toBe(400);

    // Oversized login body (>8 KB) -> 413
    const hugeLogin = await callApi("/api/auth/login", {
      method: "POST",
      body: { password: "a".repeat(9000) },
      env,
    });
    expect(hugeLogin.status).toBe(413);

    // Login, then verify PUT with missing DB -> 503
    const login = await callApi("/api/auth/login", {
      method: "POST",
      body: { password: "pass-123" },
      env: { ADMIN_PASSWORD: "pass-123" },
    });
    const cookie = (login.headers.get("Set-Cookie") || "").split(";")[0];

    const noDbPut = await callApi("/api/profile", {
      method: "PUT",
      headers: { Cookie: cookie },
      body: sampleValidConfig(),
      env: { ADMIN_PASSWORD: "pass-123" },
    });
    expect(noDbPut.status).toBe(503);

    // Rotated password rejects old cookie on PUT & DELETE with 401
    const rotatedEnv = { DB: db, ADMIN_PASSWORD: "rotated-pass-456" };
    const stalePut = await callApi("/api/profile", {
      method: "PUT",
      headers: { Cookie: cookie },
      body: sampleValidConfig(),
      env: rotatedEnv,
    });
    expect(stalePut.status).toBe(401);

    const staleDel = await callApi("/api/profile", {
      method: "DELETE",
      headers: { Cookie: cookie },
      body: {},
      env: rotatedEnv,
    });
    expect(staleDel.status).toBe(401);
  });
});

describe("Expanded interactive features (now config, stats, guestbook)", () => {
  test("validateAndNormalizeConfig accepts violet theme and optional now section", () => {
    const cfg = sampleValidConfig();
    cfg.terminal.defaultTheme = "violet";
    cfg.now = {
      updated: "2026.12",
      focus: "AI Agents & Cloudflare Edge",
      items: [
        { tag: "构建中", text: "个人边缘工具矩阵" },
        { tag: "", text: "" },
      ],
    };
    const res = validateAndNormalizeConfig(cfg);
    expect(res.ok).toBe(true);
    expect(res.data.terminal.defaultTheme).toBe("violet");
    expect(res.data.now.updated).toBe("2026.12");
    expect(res.data.now.items).toEqual([{ tag: "构建中", text: "个人边缘工具矩阵" }]);

    // Existing saved configs without `now` still validate cleanly
    const legacy = sampleValidConfig();
    const resLegacy = validateAndNormalizeConfig(legacy);
    expect(resLegacy.ok).toBe(true);
  });

  test("GET /api/stats, POST /api/stats/visit, and POST /api/stats/like persist to D1 with like rate limit", async () => {
    const db = createMockD1();
    const env = { DB: db, ADMIN_PASSWORD: "pass" };

    const init = await callApi("/api/stats", { env });
    expect(init.status).toBe(200);
    expect(await init.json()).toEqual({ views: 0, likes: 0 });

    const v1 = await callApi("/api/stats/visit", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.31" },
      body: {},
      env,
    });
    expect(v1.status).toBe(200);
    expect(await v1.json()).toEqual({ ok: true, views: 1, likes: 0 });

    const l1 = await callApi("/api/stats/like", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.31" },
      body: {},
      env,
    });
    expect(l1.status).toBe(200);
    expect(await l1.json()).toEqual({ ok: true, views: 1, likes: 1 });

    // Exceed 20 likes/hour from same IP -> 429
    for (let i = 0; i < 19; i++) {
      const r = await callApi("/api/stats/like", {
        method: "POST",
        headers: { "CF-Connecting-IP": "198.51.100.31" },
        body: {},
        env,
      });
      expect(r.status).toBe(200);
    }
    const over = await callApi("/api/stats/like", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.31" },
      body: {},
      env,
    });
    expect(over.status).toBe(429);
  });

  test("guestbook CRUD: public GET/POST with validation & rate limit, admin-only DELETE", async () => {
    const db = createMockD1();
    const env = { DB: db, ADMIN_PASSWORD: "admin-secret" };

    // Empty initially
    const empty = await callApi("/api/guestbook", { env });
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ items: [], total: 0 });

    // Validation: empty message rejected
    const bad = await callApi("/api/guestbook", {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.50" },
      body: { nickname: "Alice", message: "   " },
      env,
    });
    expect(bad.status).toBe(400);

    // Create 3 messages from same IP -> succeed; 4th -> 429
    let firstId = null;
    for (let i = 1; i <= 3; i++) {
      const post = await callApi("/api/guestbook", {
        method: "POST",
        headers: { "CF-Connecting-IP": "203.0.113.50" },
        body: { nickname: `访客${i}`, tag: "同行", message: `很酷的主页 #${i}` },
        env,
      });
      expect(post.status).toBe(201);
      const body = await post.json();
      expect(body.ok).toBe(true);
      expect(body.item.nickname).toBe(`访客${i}`);
      if (i === 1) firstId = body.item.id;
    }

    const rateLimited = await callApi("/api/guestbook", {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.50" },
      body: { nickname: "访客4", message: "刷屏测试" },
      env,
    });
    expect(rateLimited.status).toBe(429);

    // Public list returns 3 items, newest first, without ip_hash leaked
    const listRes = await callApi("/api/guestbook", { env });
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.total).toBe(3);
    expect(listBody.items[0].nickname).toBe("访客3");
    expect(listBody.items[0].ip_hash).toBeUndefined();

    // Unauthenticated DELETE rejected with 401
    const unauthDel = await callApi(`/api/guestbook/${firstId}`, {
      method: "DELETE",
      body: {},
      env,
    });
    expect(unauthDel.status).toBe(401);

    // Login as admin and DELETE firstId
    const login = await callApi("/api/auth/login", {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.99" },
      body: { password: "admin-secret" },
      env,
    });
    const cookie = (login.headers.get("Set-Cookie") || "").split(";")[0];

    const delRes = await callApi(`/api/guestbook/${firstId}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
      body: {},
      env,
    });
    expect(delRes.status).toBe(200);

    const afterDel = await callApi("/api/guestbook", { env });
    const afterBody = await afterDel.json();
    expect(afterBody.total).toBe(2);
    expect(afterBody.items.some((x) => x.id === firstId)).toBe(false);
  });
});

describe("GET /api/github proxy with D1 caching & rate-limit resilience", () => {
  test("rejects invalid GitHub handle with 400", async () => {
    const db = createMockD1();
    const res = await callApi("/api/github?handle=bad/handle!!", { env: { DB: db } });
    expect(res.status).toBe(400);
  });

  test("fetches with optional GITHUB_TOKEN, caches in D1, and serves stale cache on 403 rate limit", async () => {
    const db = createMockD1();
    let fetchCalls = 0;
    let sawAuthHeader = "";
    let forceRateLimit = false;

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      fetchCalls += 1;
      const headers = new Headers(init.headers || {});
      sawAuthHeader = headers.get("Authorization") || "";
      if (forceRateLimit) {
        return new Response(
          JSON.stringify({ message: "API rate limit exceeded" }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }
      if (String(url).includes("/repos")) {
        return new Response(
          JSON.stringify([
            {
              name: "geek-profile",
              description: "Personal terminal",
              html_url: "https://github.com/wangrenjin235/geek-profile",
              language: "JavaScript",
              stargazers_count: 5,
              pushed_at: "2026-12-30T09:00:00Z",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ public_repos: 6, followers: 12 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    try {
      // 1. Cold fetch hits GitHub (2 calls: user + repos) with GITHUB_TOKEN
      const r1 = await callApi("/api/github?handle=wangrenjin235", {
        env: { DB: db, GITHUB_TOKEN: "ghp_test_token_123" },
      });
      expect(r1.status).toBe(200);
      const b1 = await r1.json();
      expect(b1.ok).toBe(true);
      expect(b1.cached).toBe(false);
      expect(b1.user.public_repos).toBe(6);
      expect(b1.repos[0].name).toBe("geek-profile");
      expect(fetchCalls).toBe(2);
      expect(sawAuthHeader).toBe("Bearer ghp_test_token_123");

      // 2. Second request serves from D1 cache (0 new GitHub calls)
      const r2 = await callApi("/api/github?handle=wangrenjin235", {
        env: { DB: db, GITHUB_TOKEN: "ghp_test_token_123" },
      });
      expect(r2.status).toBe(200);
      const b2 = await r2.json();
      expect(b2.ok).toBe(true);
      expect(b2.cached).toBe(true);
      expect(fetchCalls).toBe(2);

      // 3. Expire cache in SQLite & simulate GitHub 403 rate limit -> returns stale cache cleanly
      await db
        .prepare("UPDATE geek_profile_config SET updated_at = ? WHERE id = ?")
        .bind("2020-01-01T00:00:00.000Z", "github_cache:wangrenjin235")
        .run();
      forceRateLimit = true;

      const r3 = await callApi("/api/github?handle=wangrenjin235", {
        env: { DB: db },
      });
      expect(r3.status).toBe(200);
      const b3 = await r3.json();
      expect(b3.ok).toBe(true);
      expect(b3.stale).toBe(true);
      expect(b3.repos[0].name).toBe("geek-profile");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
