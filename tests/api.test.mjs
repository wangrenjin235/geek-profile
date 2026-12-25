import { describe, test, expect } from "bun:test";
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
