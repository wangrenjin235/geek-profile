# Geek-Profile Visual Editor + Cloudflare D1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add full visual personal profile & resume editing to `geek-profile` backed by Cloudflare Pages Functions + Cloudflare D1 (`DB`) with `ADMIN_PASSWORD` protection, then push to `wangrenjin235/geek-profile`.

**Architecture:** Zero-build pure HTML/CSS/JS frontend (`index.html`, `app.js`, `editor.js`, `styles.css`) paired with Cloudflare Pages Functions (`functions/api/[[path]].js` and `functions/lib/{auth,db,validate}.js`). Public reads gracefully fall back to `config.js` when D1 is empty or unavailable; writes require an HMAC-SHA256 signed `HttpOnly` session cookie verified against `ADMIN_PASSWORD` with IP rate limiting.

**Tech Stack:** Vanilla HTML/CSS/ES6+, Cloudflare Pages Functions, Cloudflare D1 (SQLite), Web Crypto API, Bun (`bun:test` + `bun:sqlite`) for local zero-dependency tests.

**Spec:** `docs/superpowers/specs/2026-12-25-profile-editor-d1-design.md`

## Global Constraints

- Zero runtime npm dependencies and zero frontend build step.
- Prefixed D1 table names (`geek_profile_config`, `geek_profile_rate_limits`) auto-created via `CREATE TABLE IF NOT EXISTS`.
- No hardcoded passwords, secrets, or real Cloudflare `database_id` in git.
- Remove Workers-only `wrangler.jsonc` so Cloudflare Pages dashboard bindings (`DB`, `ADMIN_PASSWORD`) work without conflict.
- All `/api/*` responses include `Cache-Control: no-store`.
- Existing `#home`, `#resume`, interactive CLI, 3 themes, and A4 `@media print` layout must keep working.

## Review Focus

- Empty or malformed JSON / wrong types / oversized (>256 KB) bodies sent to `POST /api/auth/login` or `PUT /api/profile` must return `400` or `413` cleanly without crashing.
- `javascript:` or `data:` URLs in `avatarUrl`, `website`, `github`, `socials[].url`, `services[].url`, or `resume.projects[].url` must be rejected by backend validation and never rendered as clickable links.
- Calling `PUT /api/profile` or `DELETE /api/profile` with an expired, tampered, or missing cookie, or after `ADMIN_PASSWORD` changes, must return `401`.
- Typing `1`, `2`, `3`, or `/` inside any editor `<input>` / `<textarea>` / `<select>` must NOT trigger global view-switching or CLI focus shortcuts.
- Re-rendering home after D1 data loads or after saving edits must cleanly cancel the previous typing animation timer (no garbled/duplicated typing text) and preserve theme & prompt updates.

---

### Task 1: Initialize Git Repo & Project Scaffolding

**Files:**
- Create: `.gitignore`
- Create: `_headers`
- Delete: `wrangler.jsonc`

- [ ] **Step 1:** Initialize `git init -b main` in `geek-profile`, create `.gitignore` (ignoring `.wrangler/`, `.dev.vars`, `node_modules/`, `.DS_Store`, `.superpowers/`), create Cloudflare Pages `_headers`, remove `wrangler.jsonc`.
- [ ] **Step 2:** Verify `git status` shows clean tracked files and commit initial baseline.

---

### Task 2: Auth & Config Validation Modules (`functions/lib/auth.js`, `functions/lib/validate.js`)

**Files:**
- Create: `functions/lib/auth.js`
- Create: `functions/lib/validate.js`
- Create: `tests/api.test.mjs`

**Interfaces:**
- Produces (`auth.js`):
  - `timingSafePasswordEquals(provided: string, expected: string): Promise<boolean>`
  - `createSessionToken(env: object, nowMs?: number): Promise<string>`
  - `verifySessionToken(token: string, env: object, nowMs?: number): Promise<boolean>`
  - `parseCookies(cookieHeader: string | null): Record<string, string>`
  - `buildSessionCookie(token: string, isHttps: boolean): string`
  - `buildClearSessionCookie(isHttps: boolean): string`
  - `hashIp(ip: string): Promise<string>`
  - `isSameOrigin(request: Request): boolean`
- Produces (`validate.js`):
  - `validateAndNormalizeConfig(input: unknown): { ok: true, data: object } | { ok: false, error: string }`
  - `isSafeUrl(url: string): boolean`

- [ ] **Step 1:** Write failing unit tests in `tests/api.test.mjs` covering password verification, session sign/verify/tamper/expiry/password-rotation invalidation, `isSameOrigin`, URL whitelist (`http`, `https`, `mailto`, empty vs `javascript:`, `data:`), and full `PROFILE_CONFIG` validation/normalization.
- [ ] **Step 2:** Run `bun test tests/api.test.mjs` and confirm RED (modules missing).
- [ ] **Step 3:** Implement `functions/lib/auth.js` and `functions/lib/validate.js`.
- [ ] **Step 4:** Run `bun test tests/api.test.mjs` and confirm GREEN.
- [ ] **Step 5:** Commit.

---

### Task 3: D1 Storage & Pages Functions API (`functions/lib/db.js`, `functions/api/[[path]].js`)

**Files:**
- Create: `functions/lib/db.js`
- Create: `functions/api/[[path]].js`
- Modify: `tests/api.test.mjs`

**Interfaces:**
- Consumes: `auth.js`, `validate.js`
- Produces (`db.js`):
  - `ensureSchema(db): Promise<void>`
  - `getStoredProfile(db): Promise<{ data: object, updatedAt: string } | null>`
  - `saveStoredProfile(db, data: object): Promise<{ updatedAt: string }>`
  - `deleteStoredProfile(db): Promise<void>`
  - `checkRateLimit(db, ipHash: string, nowSec?: number): Promise<{ allowed: boolean, retryAfter: number }>`
  - `recordFailedAttempt(db, ipHash: string, nowSec?: number): Promise<{ blocked: boolean, retryAfter: number, remaining: number }>`
  - `clearRateLimit(db, ipHash: string): Promise<void>`
- Produces (`functions/api/[[path]].js`):
  - `onRequest(context): Promise<Response>`

- [ ] **Step 1:** Add failing API integration tests in `tests/api.test.mjs` using real in-memory `bun:sqlite` wrapped in a D1 adapter (`prepare().bind().first()/run()/all()`, `batch()`), testing `/api/health`, `/api/profile` default fallback, login + rate limit (5 failures -> 429) + success reset, `PUT /api/profile` auth/CSRF/413/XSS/persistence, `DELETE /api/profile` reset, and logout.
- [ ] **Step 2:** Run `bun test tests/api.test.mjs` and confirm RED.
- [ ] **Step 3:** Implement `functions/lib/db.js` and `functions/api/[[path]].js`.
- [ ] **Step 4:** Run `bun test tests/api.test.mjs` and confirm GREEN.
- [ ] **Step 5:** Commit.

---

### Task 4: Frontend App Integration & Full Visual Editor (`index.html`, `app.js`, `editor.js`, `styles.css`)

**Files:**
- Modify: `index.html`
- Modify: `app.js`
- Create: `editor.js`
- Modify: `styles.css`

**Interfaces:**
- Produces (`app.js` -> `window.GeekApp`):
  - `getDefaultConfig(): object`
  - `getConfig(): object`
  - `applyConfig(nextConfig: object, options?: { isPreview?: boolean }): void`
  - `switchView(view: "home" | "resume" | "edit", updateHash?: boolean): void`
  - `showToast(msg: string): void`
  - `escapeHtml(str: string): string`
  - `setCloudMeta(meta: { source: string, updatedAt: string | null }): void`
  - `getCloudMeta(): { source: string, updatedAt: string | null }`

- [ ] **Step 1:** Update `index.html` to add `[3] ./edit 编辑` nav button, preview banner placeholder, `#view-edit` section, updated footer key hint, and `<script src="./editor.js"></script>`.
- [ ] **Step 2:** Update `app.js` to preserve immutable default config, fetch `/api/profile` on boot with graceful fallback, fix typing timer cancellation on re-render, handle `#edit` / `3` / CLI `edit` command, ignore global shortcuts while editing form inputs, and expose `window.GeekApp`.
- [ ] **Step 3:** Implement `editor.js` with auth lock screen, offline/unconfigured fallback mode, 4-tab full visual form editor (`基础名片 & 终端`, `站点 & 联系方式`, `完整简历`, `数据备份 & 重置`), dynamic list add/up/down/remove, live avatar preview, draft preview mode, cloud D1 save (`PUT /api/profile`), JSON / `config.js` export, JSON import, and cloud reset (`DELETE /api/profile`).
- [ ] **Step 4:** Add terminal-themed editor CSS to `styles.css` (tabs, grids, inputs, repeatable cards, action bars, mobile layout, `@media print` exclusions).
- [ ] **Step 5:** Commit.

---

### Task 5: Docs, Full Verification & Whole-Branch Code Review

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Update `README.md` with visual editor features, security architecture, and 3-step Cloudflare Pages + D1 (`DB`) + `ADMIN_PASSWORD` deployment instructions.
- [ ] **Step 2:** Run full `bun test` suite and verify all tests pass with 0 failures.
- [ ] **Step 3:** Spin up a temporary local Bun server serving static files + `functions/api/[[path]].js` wired to an in-memory SQLite D1 adapter, and run an automated end-to-end verification script / browser check confirming full login -> edit -> save -> reload -> reset flow and zero JS/console errors.
- [ ] **Step 4:** Dispatch fresh code-reviewer subagent over the full git diff; fix any Critical/Important issues via TDD.
- [ ] **Step 5:** Commit final updates.

---

### Task 6: Create GitHub Repository & Push `main`

- [ ] **Step 1:** Run `gh repo create wangrenjin235/geek-profile --public --source . --remote origin --push` (via plugin `gh.cmd` or create + `git push -u origin main`).
- [ ] **Step 2:** Verify `git status` is clean and remote repository URL is live and populated.
