(() => {
  const App = window.GeekApp;
  const root = document.getElementById("editorRoot");
  if (!App || !root) return;

  const esc = App.escapeHtml;

  const state = {
    authChecked: false,
    authenticated: false,
    configured: false,
    hasDb: false,
    hasPassword: false,
    offline: false,
    localMode: false,
    activeTab: "basic", // basic | links | resume | backup | guestbook
    draft: App.getConfig(),
    dirty: false,
    saving: false,
    loginError: "",
    loggingIn: false,
    showPassword: false,
    lockoutUntil: 0,
    guestbookItems: [],
    guestbookLoading: false,
  };

  let lockoutTimer = null;

  function formatTime(iso) {
    if (!iso) return "尚未保存至云端";
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return d.toLocaleString("zh-CN", { hour12: false });
    } catch {
      return iso;
    }
  }

  function linesToArray(text) {
    return String(text || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function tagsToArray(text) {
    return String(text || "")
      .split(/[,，\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function arrayToLines(arr) {
    return Array.isArray(arr) ? arr.join("\n") : "";
  }

  function arrayToTags(arr) {
    return Array.isArray(arr) ? arr.join(", ") : "";
  }

  function setNestedValue(obj, path, value) {
    const keys = path.split(".");
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      if (cur[k] === undefined || cur[k] === null) {
        cur[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
      }
      cur = cur[k];
    }
    cur[keys[keys.length - 1]] = value;
  }

  function getListByKey(key) {
    if (!state.draft.now) {
      state.draft.now = { updated: "", focus: "", items: [] };
    }
    switch (key) {
      case "specs": return state.draft.profile.specs;
      case "nowItems": return state.draft.now.items;
      case "services": return state.draft.services;
      case "socials": return state.draft.socials;
      case "skills": return state.draft.resume.skills;
      case "experience": return state.draft.resume.experience;
      case "projects": return state.draft.resume.projects;
      case "education": return state.draft.resume.education;
      default: return null;
    }
  }

  function createEmptyItem(key) {
    switch (key) {
      case "specs":
        return { key: "", value: "" };
      case "nowItems":
        return { tag: "构建中", text: "" };
      case "services":
        return { name: "", path: "~/", desc: "", url: "", tag: "", status: "UP" };
      case "socials":
        return { label: "", value: "", url: "", copyValue: "", icon: "globe" };
      case "skills":
        return { category: "", items: [] };
      case "experience":
        return { company: "", role: "", period: "", location: "", highlights: [] };
      case "projects":
        return { name: "", role: "", period: "", tech: [], url: "", description: "", highlights: [] };
      case "education":
        return { school: "", degree: "", period: "", note: "" };
      default:
        return {};
    }
  }

  function markDirty() {
    if (!state.dirty) {
      state.dirty = true;
      const badge = root.querySelector("#editorDirtyBadge");
      if (badge) badge.hidden = false;
    }
  }

  function updateAvatarPreview() {
    const box = root.querySelector("#editorAvatarPreview");
    if (!box) return;
    const p = state.draft.profile;
    const href = App.safeHref(p.avatarUrl);
    if (href) {
      box.innerHTML = `<img src="${esc(href)}" alt="avatar preview" />`;
    } else {
      const mono = p.avatarText || (p.name || "U").slice(0, 1);
      box.innerHTML = `<span class="editor-avatar-mono">${esc(mono)}</span>`;
    }
  }

  // ---------------- 后端 API 交互 ----------------
  async function checkAuthStatus() {
    if (typeof App.waitForCloudLoad === "function") {
      await App.waitForCloudLoad();
      if (!state.dirty) {
        state.draft = App.getSavedConfig();
      }
    }

    if (location.protocol === "file:") {
      state.authChecked = true;
      state.offline = true;
      state.localMode = true;
      render();
      return;
    }

    try {
      const res = await fetch("/api/auth/status", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok || !ct.includes("application/json")) {
        state.authChecked = true;
        state.offline = true;
        state.localMode = true;
        render();
        return;
      }
      const data = await res.json();
      state.authChecked = true;
      state.offline = false;
      state.authenticated = Boolean(data.authenticated);
      state.configured = Boolean(data.configured);
      state.hasDb = Boolean(data.hasDb);
      state.hasPassword = Boolean(data.hasPassword);
      if (state.authenticated) {
        state.localMode = false;
        clearInterval(lockoutTimer);
        state.lockoutUntil = 0;
      }
      render();
    } catch {
      state.authChecked = true;
      state.offline = true;
      state.localMode = true;
      render();
    }
  }

  function startLockoutCountdown(seconds) {
    clearInterval(lockoutTimer);
    state.lockoutUntil = Date.now() + seconds * 1000;
    lockoutTimer = setInterval(() => {
      const left = Math.ceil((state.lockoutUntil - Date.now()) / 1000);
      if (left <= 0) {
        clearInterval(lockoutTimer);
        state.lockoutUntil = 0;
        state.loginError = "";
        if (!state.authenticated && !state.localMode) {
          render();
        }
      } else {
        const errEl = root.querySelector("#loginErrorMsg");
        if (errEl) {
          errEl.textContent = `尝试次数过多，请 ${left} 秒后再试`;
        }
      }
    }, 1000);
  }

  async function handleLogin(password) {
    if (!password) {
      state.loginError = "请输入管理密码";
      render();
      return;
    }
    state.loggingIn = true;
    state.loginError = "";
    render();

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      state.loggingIn = false;

      if (res.ok && data.authenticated) {
        clearInterval(lockoutTimer);
        state.lockoutUntil = 0;
        state.authenticated = true;
        state.localMode = false;
        state.loginError = "";
        if (!state.dirty) {
          state.draft = App.getSavedConfig();
        }
        App.showToast("✓ 密码验证通过，已解锁云端编辑");
        render();
        return;
      }

      if (res.status === 429 && data.retryAfter) {
        state.loginError = data.error || `尝试次数过多，请 ${data.retryAfter} 秒后再试`;
        startLockoutCountdown(Number(data.retryAfter));
      } else {
        state.loginError = data.error || "密码验证失败";
      }
      render();
    } catch {
      state.loggingIn = false;
      state.loginError = "网络异常，无法连接到验证服务";
      render();
    }
  }

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
    } catch {
      // ignore network error
    }
    state.authenticated = false;
    state.loginError = "";
    App.showToast("已退出编辑登录");
    render();
  }

  async function handleSaveCloud() {
    if (state.saving) return;
    if (!state.draft.profile.name || !state.draft.profile.name.trim()) {
      App.showToast("⚠ 请先填写姓名（必填）");
      state.activeTab = "basic";
      render();
      return;
    }

    state.saving = true;
    render();

    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.draft),
      });
      const data = await res.json().catch(() => ({}));
      state.saving = false;

      if (res.status === 401) {
        state.authenticated = false;
        state.loginError = "登录已过期，请重新输入密码（当前表单草稿已保留）";
        App.showToast("⚠ 登录已过期，请重新验证");
        render();
        return;
      }

      if (!res.ok) {
        App.showToast(`✕ 保存失败：${data.error || res.status}`);
        render();
        return;
      }

      state.draft = App.deepClone(data.data);
      state.dirty = false;
      App.setCloudMeta({ source: "d1", updatedAt: data.updatedAt || new Date().toISOString() });
      App.applyConfig(data.data, { isPreview: false });
      App.showToast("✓ 已保存到 Cloudflare D1，所有访客即时生效");
      render();
    } catch {
      state.saving = false;
      App.showToast("✕ 网络异常，保存失败");
      render();
    }
  }

  async function handleResetDefault() {
    const cloudReset = state.authenticated && state.hasDb && !state.offline && !state.localMode;
    const msg = cloudReset
      ? "确认清除 Cloudflare D1 中的云端配置，并恢复为 config.js 默认内容吗？"
      : "确认将当前编辑草稿重置为 config.js 默认内容吗？";
    if (!window.confirm(msg)) return;

    if (cloudReset) {
      try {
        const res = await fetch("/api/profile", {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        if (res.status === 401) {
          state.authenticated = false;
          state.loginError = "登录已过期，请重新输入密码";
          render();
          return;
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          App.showToast(`✕ 重置失败：${data.error || res.status}`);
          return;
        }
        const defaults = App.getDefaultConfig();
        state.draft = defaults;
        state.dirty = false;
        App.setCloudMeta({ source: "default", updatedAt: null });
        App.applyConfig(defaults, { isPreview: false });
        App.showToast("✓ 已清除云端记录并恢复 config.js 默认配置");
        render();
      } catch {
        App.showToast("✕ 网络异常，重置失败");
      }
      return;
    }

    const defaults = App.getDefaultConfig();
    state.draft = defaults;
    state.dirty = false;
    App.applyConfig(defaults, { isPreview: false });
    App.showToast("✓ 已重置为默认配置");
    render();
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleExportJson() {
    downloadFile(
      "geek-profile-config.json",
      JSON.stringify(state.draft, null, 2),
      "application/json;charset=utf-8"
    );
    App.showToast("✓ 已导出 geek-profile-config.json");
  }

  function handleExportConfigJs() {
    const header =
      "/**\n * 由 geek-profile 可视化编辑器导出\n * 替换项目根目录的 config.js 即可更新默认配置\n */\n";
    const body = `${header}window.PROFILE_CONFIG = ${JSON.stringify(state.draft, null, 2)};\n`;
    downloadFile("config.js", body, "application/javascript;charset=utf-8");
    App.showToast("✓ 已导出 config.js");
  }

  function isPlainObj(v) {
    return Boolean(v) && typeof v === "object" && !Array.isArray(v);
  }

  function normalizeImportedArray(arr, mapItem) {
    if (!Array.isArray(arr)) return null;
    const out = [];
    for (const item of arr) {
      if (!isPlainObj(item)) return null;
      out.push(mapItem(item));
    }
    return out;
  }

  function normalizeStrList(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter((s) => typeof s === "string").map((s) => s.trim()).filter(Boolean);
  }

  function handleImportJsonFile(file) {
    if (!file) return;
    if (file.size > 256 * 1024) {
      App.showToast("✕ 文件过大（最大支持 256 KB）");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        if (!isPlainObj(parsed)) {
          App.showToast("✕ JSON 根结构必须为对象");
          return;
        }
        if (parsed.terminal !== undefined && !isPlainObj(parsed.terminal)) {
          App.showToast("✕ terminal 字段格式无效");
          return;
        }
        if (parsed.profile !== undefined && !isPlainObj(parsed.profile)) {
          App.showToast("✕ profile 字段格式无效");
          return;
        }
        if (parsed.resume !== undefined && !isPlainObj(parsed.resume)) {
          App.showToast("✕ resume 字段格式无效");
          return;
        }

        const base = App.getDefaultConfig();
        const tIn = parsed.terminal || {};
        const pIn = parsed.profile || {};
        const rIn = parsed.resume || {};

        const specs = pIn.specs !== undefined
          ? normalizeImportedArray(pIn.specs, (s) => ({ key: String(s.key ?? ""), value: String(s.value ?? "") }))
          : base.profile.specs;
        const socials = parsed.socials !== undefined
          ? normalizeImportedArray(parsed.socials, (s) => ({
              label: String(s.label ?? ""),
              value: String(s.value ?? ""),
              url: String(s.url ?? ""),
              copyValue: String(s.copyValue ?? ""),
              icon: String(s.icon ?? "globe"),
            }))
          : base.socials;
        const services = parsed.services !== undefined
          ? normalizeImportedArray(parsed.services, (s) => ({
              name: String(s.name ?? ""),
              path: String(s.path ?? ""),
              desc: String(s.desc ?? ""),
              url: String(s.url ?? ""),
              tag: String(s.tag ?? ""),
              status: String(s.status ?? "UP"),
            }))
          : base.services;
        const skills = rIn.skills !== undefined
          ? normalizeImportedArray(rIn.skills, (g) => ({
              category: String(g.category ?? ""),
              items: normalizeStrList(g.items),
            }))
          : base.resume.skills;
        const experience = rIn.experience !== undefined
          ? normalizeImportedArray(rIn.experience, (e) => ({
              company: String(e.company ?? ""),
              role: String(e.role ?? ""),
              period: String(e.period ?? ""),
              location: String(e.location ?? ""),
              highlights: normalizeStrList(e.highlights),
            }))
          : base.resume.experience;
        const projects = rIn.projects !== undefined
          ? normalizeImportedArray(rIn.projects, (p) => ({
              name: String(p.name ?? ""),
              role: String(p.role ?? ""),
              period: String(p.period ?? ""),
              tech: normalizeStrList(p.tech),
              url: String(p.url ?? ""),
              description: String(p.description ?? ""),
              highlights: normalizeStrList(p.highlights),
            }))
          : base.resume.projects;
        const education = rIn.education !== undefined
          ? normalizeImportedArray(rIn.education, (e) => ({
              school: String(e.school ?? ""),
              degree: String(e.degree ?? ""),
              period: String(e.period ?? ""),
              note: String(e.note ?? ""),
            }))
          : base.resume.education;

        const nowIn = isPlainObj(parsed.now) ? parsed.now : null;
        const nowItems = nowIn && nowIn.items !== undefined
          ? normalizeImportedArray(nowIn.items, (it) => ({
              tag: String(it.tag ?? ""),
              text: String(it.text ?? ""),
            }))
          : base.now.items;

        if (!specs || !socials || !services || !skills || !experience || !projects || !education || !nowItems) {
          App.showToast("✕ JSON 中存在非法的列表字段结构");
          return;
        }

        state.draft = {
          terminal: {
            user: String(tIn.user ?? base.terminal.user),
            host: String(tIn.host ?? base.terminal.host),
            defaultTheme: ["emerald", "cyan", "amber", "violet"].includes(tIn.defaultTheme)
              ? tIn.defaultTheme
              : base.terminal.defaultTheme,
            welcomeLines: tIn.welcomeLines !== undefined ? normalizeStrList(tIn.welcomeLines) : base.terminal.welcomeLines,
          },
          now: {
            updated: String(nowIn?.updated ?? base.now.updated),
            focus: String(nowIn?.focus ?? base.now.focus),
            items: nowItems,
          },
          profile: {
            name: String(pIn.name ?? base.profile.name),
            handle: String(pIn.handle ?? base.profile.handle),
            title: String(pIn.title ?? base.profile.title),
            tagline: String(pIn.tagline ?? base.profile.tagline),
            location: String(pIn.location ?? base.profile.location),
            status: String(pIn.status ?? base.profile.status),
            avatarText: String(pIn.avatarText ?? base.profile.avatarText),
            avatarUrl: String(pIn.avatarUrl ?? base.profile.avatarUrl),
            email: String(pIn.email ?? base.profile.email),
            website: String(pIn.website ?? base.profile.website),
            github: String(pIn.github ?? base.profile.github),
            typingPhrases: pIn.typingPhrases !== undefined ? normalizeStrList(pIn.typingPhrases) : base.profile.typingPhrases,
            specs,
          },
          socials,
          services,
          resume: {
            summary: String(rIn.summary ?? base.resume.summary),
            skills,
            experience,
            projects,
            education,
          },
        };
        state.dirty = true;
        App.showToast("✓ 已导入草稿，请检查后点击「保存到云端 D1」");
        render();
      } catch {
        App.showToast("✕ 解析 JSON 失败，请检查文件内容");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  // ---------------- 视图模板渲染 ----------------
  function renderAuthGate() {
    if (!state.authChecked) {
      return `
        <div class="panel-card editor-lock-card">
          <div class="cmd-line">
            <span class="prompt-prefix" data-prompt>${esc(state.draft.terminal.user)}@${esc(state.draft.terminal.host)}:~$</span>
            <span class="cmd-text">checking auth status...</span>
          </div>
          <p class="editor-muted">正在检查云端 D1 与登录状态...</p>
        </div>`;
    }

    if (!state.offline && !state.configured && !state.localMode) {
      return `
        <div class="panel-card editor-lock-card">
          <div class="cmd-line">
            <span class="prompt-prefix">${esc(state.draft.terminal.user)}@${esc(state.draft.terminal.host)}:~$</span>
            <span class="cmd-text">sudo edit --check-env</span>
          </div>
          <h2 class="editor-lock-title">云端存储尚未完成绑定</h2>
          <p class="editor-muted">请在 Cloudflare Pages 项目设置中补充以下配置后重新部署：</p>
          <ul class="editor-checklist">
            <li class="${state.hasDb ? "is-ok" : "is-miss"}">
              ${state.hasDb ? "✓" : "✕"} D1 数据库绑定：变量名 <code>DB</code>
            </li>
            <li class="${state.hasPassword ? "is-ok" : "is-miss"}">
              ${state.hasPassword ? "✓" : "✕"} 环境变量 / Secret：<code>ADMIN_PASSWORD</code>
            </li>
          </ul>
          <div class="editor-lock-actions">
            <button type="button" class="btn-secondary" id="enterLocalModeBtn">先在本地试用编辑 &amp; 导出 config.js</button>
          </div>
        </div>`;
    }

    const lockedSec = Math.max(0, Math.ceil((state.lockoutUntil - Date.now()) / 1000));
    return `
      <div class="panel-card editor-lock-card">
        <div class="cmd-line">
          <span class="prompt-prefix">${esc(state.draft.terminal.user)}@${esc(state.draft.terminal.host)}:~$</span>
          <span class="cmd-text">sudo edit --auth</span>
        </div>
        <h2 class="editor-lock-title">🔒 管理员身份验证</h2>
        <p class="editor-muted">输入 Cloudflare Pages 中配置的 <code>ADMIN_PASSWORD</code> 解锁全量可视化编辑与 D1 云端保存。</p>

        <form id="editorLoginForm" class="editor-login-form" autocomplete="off">
          <div class="editor-pass-wrap">
            <input
              id="editorPasswordInput"
              class="editor-input"
              type="${state.showPassword ? "text" : "password"}"
              placeholder="输入管理密码..."
              autocomplete="current-password"
              ${state.loggingIn || lockedSec > 0 ? "disabled" : ""}
              required
            />
            <button type="button" class="btn-secondary btn-sm" id="togglePassBtn">
              ${state.showPassword ? "隐藏" : "显示"}
            </button>
          </div>
          <div class="editor-lock-actions">
            <button type="submit" class="btn-primary" ${state.loggingIn || lockedSec > 0 ? "disabled" : ""}>
              ${state.loggingIn ? "验证中..." : "🔓 解锁编辑器"}
            </button>
          </div>
        </form>
        ${state.loginError ? `<p class="editor-error" id="loginErrorMsg">${esc(state.loginError)}</p>` : ""}
      </div>`;
  }

  function renderBasicTab() {
    const t = state.draft.terminal;
    const p = state.draft.profile;
    const avatarHref = App.safeHref(p.avatarUrl);
    const mono = p.avatarText || (p.name || "U").slice(0, 1);

    return `
      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">PROFILE // 个人基础信息</span>
          <span class="section-hint">同步展示在名片主页与简历页眉</span>
        </div>

        <div class="editor-avatar-row">
          <div class="editor-avatar-preview" id="editorAvatarPreview">
            ${avatarHref ? `<img src="${esc(avatarHref)}" alt="avatar preview" />` : `<span class="editor-avatar-mono">${esc(mono)}</span>`}
          </div>
          <div class="editor-grid-2" style="flex:1">
            <label class="editor-field">
              <span>姓名 *</span>
              <input class="editor-input" data-path="profile.name" value="${esc(p.name)}" required />
            </label>
            <label class="editor-field">
              <span>用户名 / Handle</span>
              <input class="editor-input" data-path="profile.handle" value="${esc(p.handle)}" placeholder="如 wangrenjin235" />
            </label>
            <label class="editor-field">
              <span>头像字母徽章（留空 URL 时显示）</span>
              <input class="editor-input" data-path="profile.avatarText" maxlength="8" value="${esc(p.avatarText)}" placeholder="W" />
            </label>
            <label class="editor-field">
              <span>头像图片 URL（可选，支持 http/https）</span>
              <input class="editor-input" data-path="profile.avatarUrl" value="${esc(p.avatarUrl)}" placeholder="https://..." />
            </label>
          </div>
        </div>

        <div class="editor-grid-2">
          <label class="editor-field">
            <span>头衔 / 职位</span>
            <input class="editor-input" data-path="profile.title" value="${esc(p.title)}" />
          </label>
          <label class="editor-field">
            <span>所在地区</span>
            <input class="editor-input" data-path="profile.location" value="${esc(p.location)}" />
          </label>
          <label class="editor-field">
            <span>在线状态标签</span>
            <input class="editor-input" data-path="profile.status" value="${esc(p.status)}" />
          </label>
          <label class="editor-field">
            <span>联系邮箱</span>
            <input class="editor-input" data-path="profile.email" value="${esc(p.email)}" />
          </label>
          <label class="editor-field">
            <span>个人网站 URL</span>
            <input class="editor-input" data-path="profile.website" value="${esc(p.website)}" placeholder="https://..." />
          </label>
          <label class="editor-field">
            <span>GitHub 主页 URL</span>
            <input class="editor-input" data-path="profile.github" value="${esc(p.github)}" placeholder="https://github.com/..." />
          </label>
        </div>

        <label class="editor-field">
          <span>一句话简介（Tagline）</span>
          <input class="editor-input" data-path="profile.tagline" value="${esc(p.tagline)}" />
        </label>

        <label class="editor-field">
          <span>打字机轮播文案（每行一条）</span>
          <textarea class="editor-textarea" rows="3" data-path="profile.typingPhrases" data-format="lines">${esc(arrayToLines(p.typingPhrases))}</textarea>
        </label>
      </div>

      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">NEOFETCH SPECS // 系统参数行</span>
          <button type="button" class="btn-secondary btn-sm" data-add="specs">+ 添加参数</button>
        </div>
        <div class="editor-list">
          ${(p.specs || [])
            .map(
              (s, i) => `
            <div class="editor-item-row">
              <input class="editor-input" style="max-width:140px" data-path="profile.specs.${i}.key" value="${esc(s.key)}" placeholder="KEY (如 ROLE)" />
              <input class="editor-input" style="flex:1" data-path="profile.specs.${i}.value" value="${esc(s.value)}" placeholder="参数值" />
              <div class="item-controls">
                <button type="button" class="icon-mini" data-move="specs:${i}:-1" title="上移">↑</button>
                <button type="button" class="icon-mini" data-move="specs:${i}:1" title="下移">↓</button>
                <button type="button" class="icon-mini is-danger" data-del="specs:${i}" title="删除">✕</button>
              </div>
            </div>`
            )
            .join("") || `<p class="editor-muted">暂无参数，点击右上角「+ 添加参数」。</p>`}
        </div>
      </div>

      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">TERMINAL // 终端窗口与欢迎语</span>
          <span class="section-hint">自定义提示符 user@host:~$</span>
        </div>
        <div class="editor-grid-3">
          <label class="editor-field">
            <span>终端用户名 (user)</span>
            <input class="editor-input" data-path="terminal.user" value="${esc(t.user)}" />
          </label>
          <label class="editor-field">
            <span>主机名 (host)</span>
            <input class="editor-input" data-path="terminal.host" value="${esc(t.host)}" />
          </label>
          <label class="editor-field">
            <span>默认配色主题</span>
            <select class="editor-input" data-path="terminal.defaultTheme">
              <option value="emerald" ${t.defaultTheme === "emerald" ? "selected" : ""}>Emerald（荧光绿）</option>
              <option value="cyan" ${t.defaultTheme === "cyan" ? "selected" : ""}>Cyan（极客蓝）</option>
              <option value="amber" ${t.defaultTheme === "amber" ? "selected" : ""}>Amber（复古琥珀）</option>
              <option value="violet" ${t.defaultTheme === "violet" ? "selected" : ""}>Violet（赛博紫）</option>
            </select>
          </label>
        </div>
        <label class="editor-field">
          <span>终端欢迎语（每行一条）</span>
          <textarea class="editor-textarea" rows="3" data-path="terminal.welcomeLines" data-format="lines">${esc(arrayToLines(t.welcomeLines))}</textarea>
        </label>
      </div>

      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">NOW // 近期在做与动态</span>
          <button type="button" class="btn-secondary btn-sm" data-add="nowItems">+ 添加动态</button>
        </div>
        <div class="editor-grid-2">
          <label class="editor-field">
            <span>当前主线焦点</span>
            <input class="editor-input" data-path="now.focus" value="${esc(state.draft.now?.focus || "")}" placeholder="如：构建 AI Agent 与边缘工具矩阵" />
          </label>
          <label class="editor-field">
            <span>更新日期标签</span>
            <input class="editor-input" data-path="now.updated" value="${esc(state.draft.now?.updated || "")}" placeholder="如：2026.12" />
          </label>
        </div>
        <div class="editor-list">
          ${(state.draft.now?.items || [])
            .map(
              (item, i) => `
            <div class="editor-item-row">
              <input class="editor-input" style="max-width:120px" data-path="now.items.${i}.tag" value="${esc(item.tag)}" placeholder="标签 (如 构建中)" />
              <input class="editor-input" style="flex:1" data-path="now.items.${i}.text" value="${esc(item.text)}" placeholder="近期在做的事项内容" />
              <div class="item-controls">
                <button type="button" class="icon-mini" data-move="nowItems:${i}:-1" title="上移">↑</button>
                <button type="button" class="icon-mini" data-move="nowItems:${i}:1" title="下移">↓</button>
                <button type="button" class="icon-mini is-danger" data-del="nowItems:${i}" title="删除">✕</button>
              </div>
            </div>`
            )
            .join("") || `<p class="editor-muted">暂无近期动态，点击右上角「+ 添加动态」。</p>`}
        </div>
      </div>`;
  }

  function renderLinksTab() {
    return `
      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">~/SERVICES // 个人站点与工具矩阵</span>
          <button type="button" class="btn-secondary btn-sm" data-add="services">+ 添加站点</button>
        </div>
        <div class="editor-list">
          ${(state.draft.services || [])
            .map(
              (svc, i) => `
            <div class="editor-repeat-card">
              <div class="repeat-head">
                <span class="repeat-title">#${i + 1} ${esc(svc.name || "未命名站点")}</span>
                <div class="item-controls">
                  <button type="button" class="icon-mini" data-move="services:${i}:-1" title="上移">↑</button>
                  <button type="button" class="icon-mini" data-move="services:${i}:1" title="下移">↓</button>
                  <button type="button" class="icon-mini is-danger" data-del="services:${i}" title="删除">✕</button>
                </div>
              </div>
              <div class="editor-grid-3">
                <label class="editor-field">
                  <span>名称</span>
                  <input class="editor-input" data-path="services.${i}.name" value="${esc(svc.name)}" />
                </label>
                <label class="editor-field">
                  <span>路径标识</span>
                  <input class="editor-input" data-path="services.${i}.path" value="${esc(svc.path)}" placeholder="~/tools" />
                </label>
                <label class="editor-field">
                  <span>状态标签</span>
                  <input class="editor-input" data-path="services.${i}.status" value="${esc(svc.status)}" placeholder="UP" />
                </label>
              </div>
              <div class="editor-grid-2">
                <label class="editor-field">
                  <span>访问链接 URL</span>
                  <input class="editor-input" data-path="services.${i}.url" value="${esc(svc.url)}" placeholder="https://..." />
                </label>
                <label class="editor-field">
                  <span>右下角标签</span>
                  <input class="editor-input" data-path="services.${i}.tag" value="${esc(svc.tag)}" placeholder="Cloudflare" />
                </label>
              </div>
              <label class="editor-field">
                <span>简介描述</span>
                <input class="editor-input" data-path="services.${i}.desc" value="${esc(svc.desc)}" />
              </label>
            </div>`
            )
            .join("") || `<p class="editor-muted">暂无站点，点击右上角「+ 添加站点」。</p>`}
        </div>
      </div>

      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">~/CONTACT // 社交与联系方式</span>
          <button type="button" class="btn-secondary btn-sm" data-add="socials">+ 添加联系方式</button>
        </div>
        <div class="editor-list">
          ${(state.draft.socials || [])
            .map(
              (s, i) => `
            <div class="editor-repeat-card">
              <div class="repeat-head">
                <span class="repeat-title">#${i + 1} ${esc(s.label || "未命名方式")}</span>
                <div class="item-controls">
                  <button type="button" class="icon-mini" data-move="socials:${i}:-1" title="上移">↑</button>
                  <button type="button" class="icon-mini" data-move="socials:${i}:1" title="下移">↓</button>
                  <button type="button" class="icon-mini is-danger" data-del="socials:${i}" title="删除">✕</button>
                </div>
              </div>
              <div class="editor-grid-2">
                <label class="editor-field">
                  <span>平台标签</span>
                  <input class="editor-input" data-path="socials.${i}.label" value="${esc(s.label)}" placeholder="GitHub / Email / WeChat" />
                </label>
                <label class="editor-field">
                  <span>展示文案</span>
                  <input class="editor-input" data-path="socials.${i}.value" value="${esc(s.value)}" />
                </label>
                <label class="editor-field">
                  <span>跳转链接（可选）</span>
                  <input class="editor-input" data-path="socials.${i}.url" value="${esc(s.url)}" placeholder="https://... 或 mailto:..." />
                </label>
                <label class="editor-field">
                  <span>点击直接复制的值（填写后优先复制而非跳转）</span>
                  <input class="editor-input" data-path="socials.${i}.copyValue" value="${esc(s.copyValue || "")}" placeholder="如微信号或邮箱" />
                </label>
              </div>
            </div>`
            )
            .join("") || `<p class="editor-muted">暂无联系方式，点击右上角「+ 添加联系方式」。</p>`}
        </div>
      </div>`;
  }

  function renderResumeTab() {
    const r = state.draft.resume;
    return `
      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">01 // 个人简介 SUMMARY</span>
        </div>
        <label class="editor-field">
          <span>简历顶部个人简介</span>
          <textarea class="editor-textarea" rows="4" data-path="resume.summary">${esc(r.summary)}</textarea>
        </label>
      </div>

      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">02 // 技术栈 TECH STACK</span>
          <button type="button" class="btn-secondary btn-sm" data-add="skills">+ 添加技能组</button>
        </div>
        <div class="editor-list">
          ${(r.skills || [])
            .map(
              (g, i) => `
            <div class="editor-repeat-card">
              <div class="repeat-head">
                <span class="repeat-title">#${i + 1} ${esc(g.category || "未命名技能组")}</span>
                <div class="item-controls">
                  <button type="button" class="icon-mini" data-move="skills:${i}:-1" title="上移">↑</button>
                  <button type="button" class="icon-mini" data-move="skills:${i}:1" title="下移">↓</button>
                  <button type="button" class="icon-mini is-danger" data-del="skills:${i}" title="删除">✕</button>
                </div>
              </div>
              <div class="editor-grid-2">
                <label class="editor-field">
                  <span>分类名称</span>
                  <input class="editor-input" data-path="resume.skills.${i}.category" value="${esc(g.category)}" />
                </label>
                <label class="editor-field">
                  <span>技能项（逗号分隔）</span>
                  <input class="editor-input" data-path="resume.skills.${i}.items" data-format="tags" value="${esc(arrayToTags(g.items))}" placeholder="Java, Spring Boot, Redis" />
                </label>
              </div>
            </div>`
            )
            .join("") || `<p class="editor-muted">暂无技能分组。</p>`}
        </div>
      </div>

      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">03 // 工作经历 EXPERIENCE</span>
          <button type="button" class="btn-secondary btn-sm" data-add="experience">+ 添加经历</button>
        </div>
        <div class="editor-list">
          ${(r.experience || [])
            .map(
              (exp, i) => `
            <div class="editor-repeat-card">
              <div class="repeat-head">
                <span class="repeat-title">#${i + 1} ${esc(exp.company || "未命名公司")}</span>
                <div class="item-controls">
                  <button type="button" class="icon-mini" data-move="experience:${i}:-1" title="上移">↑</button>
                  <button type="button" class="icon-mini" data-move="experience:${i}:1" title="下移">↓</button>
                  <button type="button" class="icon-mini is-danger" data-del="experience:${i}" title="删除">✕</button>
                </div>
              </div>
              <div class="editor-grid-2">
                <label class="editor-field">
                  <span>公司名称</span>
                  <input class="editor-input" data-path="resume.experience.${i}.company" value="${esc(exp.company)}" />
                </label>
                <label class="editor-field">
                  <span>职位</span>
                  <input class="editor-input" data-path="resume.experience.${i}.role" value="${esc(exp.role)}" />
                </label>
                <label class="editor-field">
                  <span>起止时间</span>
                  <input class="editor-input" data-path="resume.experience.${i}.period" value="${esc(exp.period)}" placeholder="2023.06 - 至今" />
                </label>
                <label class="editor-field">
                  <span>工作城市</span>
                  <input class="editor-input" data-path="resume.experience.${i}.location" value="${esc(exp.location)}" />
                </label>
              </div>
              <label class="editor-field">
                <span>工作亮点（每行一条）</span>
                <textarea class="editor-textarea" rows="4" data-path="resume.experience.${i}.highlights" data-format="lines">${esc(arrayToLines(exp.highlights))}</textarea>
              </label>
            </div>`
            )
            .join("") || `<p class="editor-muted">暂无工作经历。</p>`}
        </div>
      </div>

      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">04 // 代表项目 PROJECTS</span>
          <button type="button" class="btn-secondary btn-sm" data-add="projects">+ 添加项目</button>
        </div>
        <div class="editor-list">
          ${(r.projects || [])
            .map(
              (proj, i) => `
            <div class="editor-repeat-card">
              <div class="repeat-head">
                <span class="repeat-title">#${i + 1} ${esc(proj.name || "未命名项目")}</span>
                <div class="item-controls">
                  <button type="button" class="icon-mini" data-move="projects:${i}:-1" title="上移">↑</button>
                  <button type="button" class="icon-mini" data-move="projects:${i}:1" title="下移">↓</button>
                  <button type="button" class="icon-mini is-danger" data-del="projects:${i}" title="删除">✕</button>
                </div>
              </div>
              <div class="editor-grid-3">
                <label class="editor-field">
                  <span>项目名称</span>
                  <input class="editor-input" data-path="resume.projects.${i}.name" value="${esc(proj.name)}" />
                </label>
                <label class="editor-field">
                  <span>担任角色</span>
                  <input class="editor-input" data-path="resume.projects.${i}.role" value="${esc(proj.role)}" />
                </label>
                <label class="editor-field">
                  <span>时间周期</span>
                  <input class="editor-input" data-path="resume.projects.${i}.period" value="${esc(proj.period)}" />
                </label>
              </div>
              <div class="editor-grid-2">
                <label class="editor-field">
                  <span>技术栈标签（逗号分隔）</span>
                  <input class="editor-input" data-path="resume.projects.${i}.tech" data-format="tags" value="${esc(arrayToTags(proj.tech))}" />
                </label>
                <label class="editor-field">
                  <span>项目链接 URL（可选）</span>
                  <input class="editor-input" data-path="resume.projects.${i}.url" value="${esc(proj.url)}" placeholder="https://..." />
                </label>
              </div>
              <label class="editor-field">
                <span>项目概述</span>
                <textarea class="editor-textarea" rows="2" data-path="resume.projects.${i}.description">${esc(proj.description)}</textarea>
              </label>
              <label class="editor-field">
                <span>项目亮点（每行一条）</span>
                <textarea class="editor-textarea" rows="3" data-path="resume.projects.${i}.highlights" data-format="lines">${esc(arrayToLines(proj.highlights))}</textarea>
              </label>
            </div>`
            )
            .join("") || `<p class="editor-muted">暂无代表项目。</p>`}
        </div>
      </div>

      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">05 // 教育背景 EDUCATION</span>
          <button type="button" class="btn-secondary btn-sm" data-add="education">+ 添加教育背景</button>
        </div>
        <div class="editor-list">
          ${(r.education || [])
            .map(
              (edu, i) => `
            <div class="editor-repeat-card">
              <div class="repeat-head">
                <span class="repeat-title">#${i + 1} ${esc(edu.school || "未命名学校")}</span>
                <div class="item-controls">
                  <button type="button" class="icon-mini" data-move="education:${i}:-1" title="上移">↑</button>
                  <button type="button" class="icon-mini" data-move="education:${i}:1" title="下移">↓</button>
                  <button type="button" class="icon-mini is-danger" data-del="education:${i}" title="删除">✕</button>
                </div>
              </div>
              <div class="editor-grid-3">
                <label class="editor-field">
                  <span>学校名称</span>
                  <input class="editor-input" data-path="resume.education.${i}.school" value="${esc(edu.school)}" />
                </label>
                <label class="editor-field">
                  <span>专业与学历</span>
                  <input class="editor-input" data-path="resume.education.${i}.degree" value="${esc(edu.degree)}" />
                </label>
                <label class="editor-field">
                  <span>就读时间</span>
                  <input class="editor-input" data-path="resume.education.${i}.period" value="${esc(edu.period)}" />
                </label>
              </div>
              <label class="editor-field">
                <span>备注 / 主修课程（可选）</span>
                <input class="editor-input" data-path="resume.education.${i}.note" value="${esc(edu.note || "")}" />
              </label>
            </div>`
            )
            .join("") || `<p class="editor-muted">暂无教育背景。</p>`}
        </div>
      </div>`;
  }

  function renderBackupTab() {
    const canCloudReset = state.authenticated && state.hasDb && !state.offline && !state.localMode;
    return `
      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">BACKUP // 导入与导出</span>
          <span class="section-hint">随时留存本地副本或同步回静态 config.js</span>
        </div>
        <div class="backup-actions">
          <button type="button" class="btn-secondary" id="exportJsonBtn">⬇ 导出 JSON 备份</button>
          <button type="button" class="btn-secondary" id="exportJsBtn">⬇ 导出 config.js 文件</button>
          <label class="btn-secondary" style="cursor:pointer">
            ⬆ 导入 JSON 到草稿
            <input type="file" id="importJsonInput" accept="application/json,.json" hidden />
          </label>
        </div>
      </div>

      <div class="editor-section-card editor-danger-card">
        <div class="section-header">
          <span class="section-tag">RESET // 恢复默认配置</span>
          <span class="section-hint">以仓库中的 config.js 作为基准</span>
        </div>
        <p class="editor-muted">
          ${
            canCloudReset
              ? "点击下方按钮将删除 Cloudflare D1 中保存的自定义配置，站点将立即回退显示 config.js 的默认内容。"
              : "点击下方按钮将放弃当前本地草稿，恢复为 config.js 的默认内容。"
          }
        </p>
        <button type="button" class="btn-danger" id="resetDefaultBtn">
          ↺ ${canCloudReset ? "清除云端 D1 记录并恢复默认" : "重置本地草稿为默认"}
        </button>
      </div>`;
  }

  async function loadAdminGuestbook() {
    if (location.protocol === "file:" || state.offline) return;
    state.guestbookLoading = true;
    render();
    try {
      const res = await fetch("/api/guestbook", { cache: "no-store", credentials: "same-origin" });
      if (res.ok) {
        const data = await res.json();
        state.guestbookItems = data.items || [];
      }
    } catch {
      // ignore
    } finally {
      state.guestbookLoading = false;
      render();
    }
  }

  async function handleDeleteGuestbook(id) {
    if (!window.confirm("确认永久删除这条访客留言吗？")) return;
    try {
      const res = await fetch(`/api/guestbook/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        state.authenticated = false;
        state.loginError = "登录已过期，请重新验证密码";
        render();
        return;
      }
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        App.showToast(`✕ 删除失败：${d.error || res.status}`);
        return;
      }
      state.guestbookItems = state.guestbookItems.filter((it) => it.id !== id);
      App.showToast("✓ 留言已从 Cloudflare D1 删除");
      if (window.GeekVisuals?.reloadGuestbook) {
        window.GeekVisuals.reloadGuestbook();
      }
      render();
    } catch {
      App.showToast("✕ 网络异常，删除失败");
    }
  }

  function renderGuestbookAdminTab() {
    const canModerate = state.authenticated && state.hasDb && !state.offline && !state.localMode;
    return `
      <div class="editor-section-card">
        <div class="section-header">
          <span class="section-tag">GUESTBOOK // 访客留言审核与管理</span>
          <button type="button" class="btn-secondary btn-sm" id="refreshGbBtn">↻ 刷新列表</button>
        </div>
        ${
          !canModerate
            ? `<p class="editor-muted">需在已绑定 Cloudflare D1 并通过管理员密码登录后管理访客留言。</p>`
            : state.guestbookLoading
              ? `<p class="editor-muted">正在加载 Cloudflare D1 留言记录...</p>`
              : state.guestbookItems.length === 0
                ? `<p class="editor-muted">当前暂无访客留言。</p>`
                : `<div class="editor-list">
                    ${state.guestbookItems
                      .map(
                        (it) => `
                      <div class="admin-gb-row">
                        <div class="admin-gb-main">
                          <div class="gb-entry-head">
                            <span class="gb-nick">${esc(it.nickname)}</span>
                            ${it.tag ? `<span class="gb-badge">${esc(it.tag)}</span>` : ""}
                            <span class="gb-time">${esc(formatTime(it.createdAt))}</span>
                          </div>
                          <p class="gb-msg">${esc(it.message)}</p>
                        </div>
                        <button type="button" class="btn-danger btn-sm" data-del-gb="${it.id}">删除</button>
                      </div>`
                      )
                      .join("")}
                  </div>`
        }
      </div>`;
  }

  function renderEditorWorkspace() {
    const meta = App.getCloudMeta();
    const canSaveCloud = state.authenticated && state.hasDb && !state.offline && !state.localMode;
    let tabHtml = "";
    if (state.activeTab === "basic") tabHtml = renderBasicTab();
    else if (state.activeTab === "links") tabHtml = renderLinksTab();
    else if (state.activeTab === "resume") tabHtml = renderResumeTab();
    else if (state.activeTab === "guestbook") tabHtml = renderGuestbookAdminTab();
    else tabHtml = renderBackupTab();

    return `
      <div class="editor-toolbar panel-card">
        <div class="editor-toolbar-left">
          <div class="cmd-line" style="margin-bottom:4px">
            <span class="prompt-prefix">${esc(state.draft.terminal.user)}@${esc(state.draft.terminal.host)}:~$</span>
            <span class="cmd-text">vim ./profile.config</span>
          </div>
          <div class="editor-meta-line">
            <span class="status-badge">${canSaveCloud ? "CLOUD D1 READY" : "LOCAL EXPORT MODE"}</span>
            <span class="editor-muted">云端更新：${esc(formatTime(meta.updatedAt))}</span>
            <span class="dirty-badge" id="editorDirtyBadge" ${state.dirty ? "" : "hidden"}>● 有未保存修改</span>
          </div>
        </div>

        <div class="editor-toolbar-actions">
          <button type="button" class="btn-secondary btn-sm" id="previewDraftBtn">👁 本地预览</button>
          ${
            canSaveCloud
              ? `<button type="button" class="btn-primary btn-sm" id="saveCloudBtn" ${state.saving ? "disabled" : ""}>
                   ${state.saving ? "保存中..." : "☁ 保存到云端 D1"}
                 </button>
                 <button type="button" class="btn-secondary btn-sm" id="logoutBtn">退出登录</button>`
              : `<button type="button" class="btn-primary btn-sm" id="quickExportJsBtn">⬇ 导出 config.js</button>`
          }
        </div>
      </div>

      ${
        state.offline || state.localMode
          ? `<div class="editor-info-banner">
               当前未连接云端 D1 写入接口（本地静态预览或尚未绑定 <code>DB</code>/<code>ADMIN_PASSWORD</code>）。你可以正常编辑、点击「本地预览」查看效果，或直接导出 <code>config.js</code>。
             </div>`
          : ""
      }

      <div class="editor-tabs" role="tablist">
        <button type="button" class="editor-tab ${state.activeTab === "basic" ? "active" : ""}" data-tab="basic">1. 名片 &amp; 近期动态</button>
        <button type="button" class="editor-tab ${state.activeTab === "links" ? "active" : ""}" data-tab="links">2. 站点 &amp; 联系方式</button>
        <button type="button" class="editor-tab ${state.activeTab === "resume" ? "active" : ""}" data-tab="resume">3. 完整简历</button>
        <button type="button" class="editor-tab ${state.activeTab === "guestbook" ? "active" : ""}" data-tab="guestbook">4. 留言管理</button>
        <button type="button" class="editor-tab ${state.activeTab === "backup" ? "active" : ""}" data-tab="backup">5. 备份 &amp; 重置</button>
      </div>

      <div class="editor-tab-body" id="editorTabBody">
        ${tabHtml}
      </div>`;
  }

  function render() {
    if (!state.authenticated && !state.localMode) {
      root.innerHTML = renderAuthGate();
      bindGateEvents();
      return;
    }
    root.innerHTML = renderEditorWorkspace();
    bindWorkspaceEvents();
  }

  function bindGateEvents() {
    const form = root.querySelector("#editorLoginForm");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = root.querySelector("#editorPasswordInput");
        handleLogin(input ? input.value : "");
      });
    }
    const toggleBtn = root.querySelector("#togglePassBtn");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        const input = root.querySelector("#editorPasswordInput");
        const currentVal = input ? input.value : "";
        state.showPassword = !state.showPassword;
        render();
        const nextInput = root.querySelector("#editorPasswordInput");
        if (nextInput) {
          nextInput.value = currentVal;
          nextInput.focus();
        }
      });
    }
    const localBtn = root.querySelector("#enterLocalModeBtn");
    if (localBtn) {
      localBtn.addEventListener("click", () => {
        state.localMode = true;
        render();
      });
    }
  }

  function bindWorkspaceEvents() {
    root.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        if (state.activeTab === "guestbook") {
          loadAdminGuestbook();
        } else {
          render();
        }
      });
    });

    const refreshGbBtn = root.querySelector("#refreshGbBtn");
    if (refreshGbBtn) refreshGbBtn.addEventListener("click", loadAdminGuestbook);

    root.querySelectorAll("[data-del-gb]").forEach((btn) => {
      btn.addEventListener("click", () => {
        handleDeleteGuestbook(Number(btn.dataset.delGb));
      });
    });

    const previewBtn = root.querySelector("#previewDraftBtn");
    if (previewBtn) {
      previewBtn.addEventListener("click", () => {
        App.applyConfig(state.draft, { isPreview: true });
        App.switchView("home");
        App.showToast("已切换至草稿预览模式，确认无误后返回保存");
      });
    }

    const saveBtn = root.querySelector("#saveCloudBtn");
    if (saveBtn) {
      saveBtn.addEventListener("click", handleSaveCloud);
    }

    const logoutBtn = root.querySelector("#logoutBtn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", handleLogout);
    }

    const quickExportBtn = root.querySelector("#quickExportJsBtn");
    if (quickExportBtn) {
      quickExportBtn.addEventListener("click", handleExportConfigJs);
    }

    const exportJsonBtn = root.querySelector("#exportJsonBtn");
    if (exportJsonBtn) exportJsonBtn.addEventListener("click", handleExportJson);

    const exportJsBtn = root.querySelector("#exportJsBtn");
    if (exportJsBtn) exportJsBtn.addEventListener("click", handleExportConfigJs);

    const importInput = root.querySelector("#importJsonInput");
    if (importInput) {
      importInput.addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        handleImportJsonFile(file);
        e.target.value = "";
      });
    }

    const resetBtn = root.querySelector("#resetDefaultBtn");
    if (resetBtn) resetBtn.addEventListener("click", handleResetDefault);

    // 表单字段实时同步到 draft（不重绘 DOM，保证输入焦点稳定）
    const body = root.querySelector("#editorTabBody");
    if (!body) return;

    const handleFieldChange = (e) => {
      const el = e.target;
      const path = el.dataset && el.dataset.path;
      if (!path) return;
      const format = el.dataset.format;
      let val = el.value;
      if (format === "lines") val = linesToArray(val);
      else if (format === "tags") val = tagsToArray(val);

      setNestedValue(state.draft, path, val);
      markDirty();

      if (path === "profile.avatarUrl" || path === "profile.avatarText" || path === "profile.name") {
        updateAvatarPreview();
      }
    };

    body.addEventListener("input", handleFieldChange);
    body.addEventListener("change", handleFieldChange);

    // 列表增删与上下排序
    body.addEventListener("click", (e) => {
      const addBtn = e.target.closest("[data-add]");
      if (addBtn) {
        const key = addBtn.dataset.add;
        const list = getListByKey(key);
        if (list) {
          list.push(createEmptyItem(key));
          state.dirty = true;
          render();
        }
        return;
      }

      const delBtn = e.target.closest("[data-del]");
      if (delBtn) {
        const [key, idxStr] = delBtn.dataset.del.split(":");
        const list = getListByKey(key);
        const idx = Number(idxStr);
        if (list && idx >= 0 && idx < list.length) {
          list.splice(idx, 1);
          state.dirty = true;
          render();
        }
        return;
      }

      const moveBtn = e.target.closest("[data-move]");
      if (moveBtn) {
        const [key, idxStr, deltaStr] = moveBtn.dataset.move.split(":");
        const list = getListByKey(key);
        const idx = Number(idxStr);
        const nextIdx = idx + Number(deltaStr);
        if (list && idx >= 0 && nextIdx >= 0 && nextIdx < list.length) {
          const [item] = list.splice(idx, 1);
          list.splice(nextIdx, 0, item);
          state.dirty = true;
          render();
        }
      }
    });
  }

  // 云端数据首次加载后，如果草稿尚未修改，自动同步到编辑器草稿
  App.onCloudLoaded((loadedConfig) => {
    if (!state.dirty) {
      state.draft = App.deepClone(loadedConfig);
      if (document.getElementById("view-edit")?.classList.contains("active")) {
        render();
      }
    }
  });

  // 每次进入 ./edit 视图时检测登录状态并渲染
  App.onEnterEdit(() => {
    if (!state.dirty) {
      state.draft = App.getSavedConfig();
    }
    if (!state.authChecked) {
      render();
      checkAuthStatus();
    } else {
      render();
    }
  });

  // 离开页面时提醒未保存草稿
  window.addEventListener("beforeunload", (e) => {
    if (!state.dirty) return;
    e.preventDefault();
    e.returnValue = "";
  });

  // 如果初始 URL 就是 #edit，立刻初始化
  if (location.hash === "#edit") {
    render();
    checkAuthStatus();
  }
})();
