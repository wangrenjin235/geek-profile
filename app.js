(() => {
  const rawDefault = window.PROFILE_CONFIG;
  if (!rawDefault) return;

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  const DEFAULT_CONFIG = deepClone(rawDefault);
  if (!DEFAULT_CONFIG.now) {
    DEFAULT_CONFIG.now = {
      updated: "2026.12",
      focus: "构建零运维个人边缘服务矩阵与 AI Agent 提效工作流",
      items: [],
    };
  }

  let savedConfig = deepClone(DEFAULT_CONFIG);
  let cfg = deepClone(DEFAULT_CONFIG);
  let isPreviewMode = false;
  let profileRevision = 0;
  let cloudMeta = { source: "default", updatedAt: null };
  let initialCloudLoadPromise = Promise.resolve();

  const cloudLoadedListeners = [];
  const enterEditListeners = [];
  const configAppliedListeners = [];

  const THEMES = ["emerald", "cyan", "amber", "violet"];
  let currentTheme = localStorage.getItem("geek-theme") || cfg.terminal.defaultTheme || "emerald";
  if (!THEMES.includes(currentTheme)) currentTheme = "emerald";

  const $ = (id) => document.getElementById(id);

  // ---------------- 工具函数 ----------------
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeHref(url) {
    if (typeof url !== "string") return "";
    const trimmed = url.trim();
    if (!trimmed) return "";
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:") {
        return trimmed;
      }
      return "";
    } catch {
      return "";
    }
  }

  function mergeConfig(base, incoming) {
    const out = deepClone(base);
    if (!incoming || typeof incoming !== "object") return out;

    if (incoming.terminal && typeof incoming.terminal === "object") {
      out.terminal = { ...out.terminal, ...incoming.terminal };
      if (Array.isArray(incoming.terminal.welcomeLines)) {
        out.terminal.welcomeLines = deepClone(incoming.terminal.welcomeLines);
      }
    }
    if (incoming.now && typeof incoming.now === "object") {
      out.now = { ...out.now, ...incoming.now };
      if (Array.isArray(incoming.now.items)) {
        out.now.items = deepClone(incoming.now.items);
      }
    }
    if (incoming.profile && typeof incoming.profile === "object") {
      out.profile = { ...out.profile, ...incoming.profile };
      if (Array.isArray(incoming.profile.typingPhrases)) {
        out.profile.typingPhrases = deepClone(incoming.profile.typingPhrases);
      }
      if (Array.isArray(incoming.profile.specs)) {
        out.profile.specs = deepClone(incoming.profile.specs);
      }
    }
    if (Array.isArray(incoming.socials)) {
      out.socials = deepClone(incoming.socials);
    }
    if (Array.isArray(incoming.services)) {
      out.services = deepClone(incoming.services);
    }
    if (incoming.resume && typeof incoming.resume === "object") {
      out.resume = { ...out.resume, ...incoming.resume };
      if (Array.isArray(incoming.resume.skills)) {
        out.resume.skills = deepClone(incoming.resume.skills);
      }
      if (Array.isArray(incoming.resume.experience)) {
        out.resume.experience = deepClone(incoming.resume.experience);
      }
      if (Array.isArray(incoming.resume.projects)) {
        out.resume.projects = deepClone(incoming.resume.projects);
      }
      if (Array.isArray(incoming.resume.education)) {
        out.resume.education = deepClone(incoming.resume.education);
      }
    }
    return out;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`✓ 已复制 ${label || text}`);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(`✓ 已复制 ${label || text}`);
    }
  }

  const THEME_ICON_COLORS = {
    emerald: ["#10e895", "#38bdf8", "#05080b"],
    cyan: ["#22d3ee", "#818cf8", "#040810"],
    amber: ["#f59e0b", "#fb7185", "#0b0805"],
    violet: ["#a78bfa", "#34d399", "#070511"],
  };

  function updateThemeFavicon(theme) {
    const link = $("faviconLink");
    if (!link) return;
    const [c1, c2, bg] = THEME_ICON_COLORS[theme] || THEME_ICON_COLORS.emerald;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="15" fill="${bg}" stroke="${c1}" stroke-opacity="0.7" stroke-width="2.5"/><path d="M12 22 L21 44 L32 23 L43 44 L52 22" fill="none" stroke="url(#g)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="51" cy="13" r="3.4" fill="${c1}"/></svg>`;
    link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", bg);
  }

  function applyTheme(theme, persist = true) {
    if (!THEMES.includes(theme)) return;
    currentTheme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    if (persist) {
      localStorage.setItem("geek-theme", theme);
    }
    if ($("themeLabel")) {
      $("themeLabel").textContent = theme.toUpperCase();
    }
    updateThemeFavicon(theme);
    window.dispatchEvent(new CustomEvent("geek-theme-change", { detail: { theme } }));
  }

  function cycleTheme() {
    const next = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
    applyTheme(next);
    showToast(`配色已切换: ${next.toUpperCase()}`);
    return next;
  }

  function updateStorageBadge() {
    const badge = $("footerStorageBadge");
    if (!badge) return;
    if (isPreviewMode) {
      badge.textContent = "PREVIEW DRAFT";
    } else if (cloudMeta.source === "d1") {
      badge.textContent = "CLOUDFLARE D1";
    } else {
      badge.textContent = "STATIC CONFIG";
    }
  }

  function updatePreviewBanner() {
    const banner = $("previewBanner");
    if (!banner) return;
    banner.hidden = !isPreviewMode;
  }

  // ---------------- 视图切换 & Hash 路由 ----------------
  let currentView = "home";

  function updateChromeTitle() {
    const promptBase = `${cfg.terminal.user}@${cfg.terminal.host}`;
    if (currentView === "resume") {
      $("chromeTitle").textContent = `${promptBase}: ~/resume.md`;
      $("footerViewMode").textContent = "MODE: RESUME";
    } else if (currentView === "edit") {
      $("chromeTitle").textContent = `${promptBase}: ~/config.edit`;
      $("footerViewMode").textContent = "MODE: EDIT";
    } else {
      $("chromeTitle").textContent = `${promptBase}: ~`;
      $("footerViewMode").textContent = "MODE: CARD";
    }
  }

  function switchView(view, updateHash = true) {
    const target = view === "resume" ? "resume" : view === "edit" ? "edit" : "home";
    currentView = target;

    $("view-home").classList.toggle("active", target === "home");
    $("view-resume").classList.toggle("active", target === "resume");
    if ($("view-edit")) {
      $("view-edit").classList.toggle("active", target === "edit");
    }

    $("tabHome").classList.toggle("active", target === "home");
    $("tabResume").classList.toggle("active", target === "resume");
    if ($("tabEdit")) {
      $("tabEdit").classList.toggle("active", target === "edit");
    }

    updateChromeTitle();

    if (updateHash) {
      const nextHash = target === "resume" ? "#resume" : target === "edit" ? "#edit" : "#home";
      history.replaceState(null, "", nextHash);
    }

    if (target === "edit") {
      enterEditListeners.forEach((fn) => fn());
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------------- 渲染名片主页基础部分 ----------------
  function renderHome() {
    const p = cfg.profile;
    const promptText = `${cfg.terminal.user}@${cfg.terminal.host}:~$`;

    document.title = `${cfg.terminal.user}@${cfg.terminal.host} — ${p.name}`;
    document.querySelectorAll("[data-prompt]").forEach((el) => {
      el.textContent = promptText;
    });

    const avatarHref = safeHref(p.avatarUrl);
    if (avatarHref) {
      $("avatarFrame").innerHTML = `<img src="${escapeHtml(avatarHref)}" alt="${escapeHtml(p.name)}" />`;
    } else {
      const mono = p.avatarText || Array.from(p.name || "U")[0] || "U";
      $("avatarFrame").innerHTML = `<div class="avatar-monogram" id="avatarMonogram">${escapeHtml(mono)}</div>`;
    }

    $("profileStatus").textContent = p.status || "ONLINE";
    $("heroName").textContent = p.name || "";
    $("heroHandle").textContent = p.handle ? `@${p.handle}` : "";
    $("heroTitle").textContent = [p.title, p.location].filter(Boolean).join(" · ");
    $("heroTagline").textContent = p.tagline || "";

    const ghHref = safeHref(p.github);
    const ghBtn = $("githubLinkBtn");
    if (ghHref) {
      ghBtn.href = ghHref;
      ghBtn.hidden = false;
    } else {
      ghBtn.removeAttribute("href");
      ghBtn.hidden = true;
    }

    const ghProfileLink = $("ghProfileLink");
    if (ghProfileLink) {
      if (ghHref) {
        ghProfileLink.href = ghHref;
        ghProfileLink.hidden = false;
      } else {
        ghProfileLink.hidden = true;
      }
    }

    $("copyEmailBtn").hidden = !p.email;

    $("specsList").innerHTML = (p.specs || [])
      .map(
        (s) =>
          `<div class="spec-row"><dt>${escapeHtml(s.key)}</dt><dd>${escapeHtml(s.value)}</dd></div>`
      )
      .join("");

    // Now 近期动态
    const nowCfg = cfg.now || DEFAULT_CONFIG.now;
    if ($("nowFocus")) $("nowFocus").textContent = nowCfg.focus || "持续构建与探索中";
    if ($("nowUpdated")) $("nowUpdated").textContent = nowCfg.updated ? `更新 ${nowCfg.updated}` : "Now";
    if ($("nowList")) {
      const items = Array.isArray(nowCfg.items) ? nowCfg.items : [];
      $("nowList").innerHTML = items.length
        ? items
            .map(
              (item) => `
              <li class="now-item">
                <span class="now-tag">${escapeHtml(item.tag || "动态")}</span>
                <span class="now-text">${escapeHtml(item.text)}</span>
              </li>`
            )
            .join("")
        : `<li class="now-item"><span class="now-text">可在「编辑」面板添加近期关注与在做的项目。</span></li>`;
    }

    // 服务站点矩阵
    const services = cfg.services || [];
    $("servicesCount").textContent = `${services.length} ACTIVE`;
    $("servicesGrid").innerHTML = services
      .map((svc) => {
        const href = safeHref(svc.url);
        const tagOpen = href
          ? `<a class="service-item" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">`
          : `<div class="service-item">`;
        const tagClose = href ? `</a>` : `</div>`;
        return `
        ${tagOpen}
          <div class="service-top">
            <span class="service-name">${escapeHtml(svc.name)}</span>
            <span class="service-status">● ${escapeHtml(svc.status || "UP")}</span>
          </div>
          <p class="service-desc">${escapeHtml(svc.desc)}</p>
          <div class="service-foot">
            <span>${escapeHtml(svc.path)}</span>
            <span>${escapeHtml(svc.tag)}${href ? " ↗" : ""}</span>
          </div>
        ${tagClose}`;
      })
      .join("");

    // 联系方式
    $("socialsGrid").innerHTML = (cfg.socials || [])
      .map((s) => {
        if (s.copyValue) {
          return `
            <button type="button" class="social-item" data-copy="${escapeHtml(s.copyValue)}" data-label="${escapeHtml(s.label)}">
              <span class="social-label">${escapeHtml(s.label)}</span>
              <span class="social-val">${escapeHtml(s.value)}</span>
            </button>`;
        }
        const href = safeHref(s.url);
        if (href) {
          return `
            <a class="social-item" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">
              <span class="social-label">${escapeHtml(s.label)}</span>
              <span class="social-val">${escapeHtml(s.value)} ↗</span>
            </a>`;
        }
        return `
          <div class="social-item">
            <span class="social-label">${escapeHtml(s.label)}</span>
            <span class="social-val">${escapeHtml(s.value)}</span>
          </div>`;
      })
      .join("");

    $("socialsGrid").querySelectorAll("[data-copy]").forEach((btn) => {
      btn.addEventListener("click", () => {
        copyText(btn.dataset.copy, btn.dataset.label);
      });
    });

    updateChromeTitle();
  }

  // ---------------- 渲染完整简历 ----------------
  function renderResume() {
    const p = cfg.profile;
    const r = cfg.resume;

    $("resumeName").textContent = p.name || "";
    $("resumeRole").textContent = p.title || "";

    const metaParts = [];
    if (p.location) metaParts.push(`<span>📍 ${escapeHtml(p.location)}</span>`);
    if (p.email) metaParts.push(`<a href="mailto:${escapeHtml(p.email)}">✉ ${escapeHtml(p.email)}</a>`);
    const ghHref = safeHref(p.github);
    if (ghHref) {
      metaParts.push(
        `<a href="${escapeHtml(ghHref)}" target="_blank" rel="noopener noreferrer">⌘ ${escapeHtml(ghHref.replace(/^https?:\/\//, ""))}</a>`
      );
    }
    const webHref = safeHref(p.website);
    if (webHref) {
      metaParts.push(
        `<a href="${escapeHtml(webHref)}" target="_blank" rel="noopener noreferrer">🌐 ${escapeHtml(webHref.replace(/^https?:\/\//, ""))}</a>`
      );
    }
    $("resumeMeta").innerHTML = metaParts.join("");
    $("resumeSummary").textContent = r.summary || "";

    $("resumeSkills").innerHTML = (r.skills || [])
      .map(
        (g) => `
        <div class="skill-group">
          <div class="skill-cat">${escapeHtml(g.category)}</div>
          <div class="skill-tags">
            ${(g.items || []).map((item) => `<span class="skill-tag">${escapeHtml(item)}</span>`).join("")}
          </div>
        </div>`
      )
      .join("");

    $("resumeExperience").innerHTML = (r.experience || [])
      .map(
        (exp) => `
        <div class="entry-card">
          <div class="entry-head">
            <div>
              <span class="entry-title">${escapeHtml(exp.company)}</span>
              <span class="entry-sub">${escapeHtml(exp.role)}</span>
            </div>
            <span class="entry-period">${escapeHtml([exp.period, exp.location].filter(Boolean).join(" · "))}</span>
          </div>
          <ul class="entry-bullets">
            ${(exp.highlights || []).map((h) => `<li>${escapeHtml(h)}</li>`).join("")}
          </ul>
        </div>`
      )
      .join("");

    $("resumeProjects").innerHTML = (r.projects || [])
      .map((proj) => {
        const projHref = safeHref(proj.url);
        return `
        <div class="entry-card">
          <div class="entry-head">
            <div>
              <span class="entry-title">${escapeHtml(proj.name)}</span>
              <span class="entry-sub">${escapeHtml(proj.role)}</span>
            </div>
            <span class="entry-period">${escapeHtml(proj.period)}</span>
          </div>
          <div class="skill-tags" style="margin-bottom:6px">
            ${(proj.tech || []).map((t) => `<span class="skill-tag">${escapeHtml(t)}</span>`).join("")}
            ${projHref ? `<a class="entry-link" href="${escapeHtml(projHref)}" target="_blank" rel="noopener noreferrer">查看链接 ↗</a>` : ""}
          </div>
          <p class="entry-desc">${escapeHtml(proj.description)}</p>
          <ul class="entry-bullets">
            ${(proj.highlights || []).map((h) => `<li>${escapeHtml(h)}</li>`).join("")}
          </ul>
        </div>`;
      })
      .join("");

    $("resumeEducation").innerHTML = (r.education || [])
      .map(
        (edu) => `
        <div class="entry-card">
          <div class="entry-head">
            <div>
              <span class="entry-title">${escapeHtml(edu.school)}</span>
              <span class="entry-sub">${escapeHtml(edu.degree)}</span>
            </div>
            <span class="entry-period">${escapeHtml(edu.period)}</span>
          </div>
          ${edu.note ? `<p class="entry-desc">${escapeHtml(edu.note)}</p>` : ""}
        </div>`
      )
      .join("");
  }

  // ---------------- 打字机副标题（支持安全重启） ----------------
  let typingTimer = null;
  let typingGen = 0;

  function startTyping() {
    clearTimeout(typingTimer);
    typingGen += 1;
    const gen = typingGen;

    const phrases = (cfg.profile.typingPhrases || []).filter(Boolean);
    const target = $("typingText");
    if (!target) return;
    if (!phrases.length) {
      target.textContent = "";
      return;
    }

    let phraseIdx = 0;
    let charIdx = 0;
    let deleting = false;

    function tick() {
      if (gen !== typingGen) return;
      const current = phrases[phraseIdx];
      if (!deleting) {
        charIdx++;
        target.textContent = current.slice(0, charIdx);
        if (charIdx === current.length) {
          deleting = true;
          typingTimer = setTimeout(tick, 2200);
          return;
        }
        typingTimer = setTimeout(tick, 45);
      } else {
        charIdx--;
        target.textContent = current.slice(0, charIdx);
        if (charIdx === 0) {
          deleting = false;
          phraseIdx = (phraseIdx + 1) % phrases.length;
          typingTimer = setTimeout(tick, 350);
          return;
        }
        typingTimer = setTimeout(tick, 22);
      }
    }
    tick();
  }

  function applyConfig(nextConfig, { isPreview = false } = {}) {
    const normalized = mergeConfig(DEFAULT_CONFIG, nextConfig);
    cfg = normalized;
    isPreviewMode = Boolean(isPreview);
    if (!isPreviewMode) {
      profileRevision += 1;
      savedConfig = deepClone(normalized);
      window.PROFILE_CONFIG = deepClone(normalized);
    }

    if (!localStorage.getItem("geek-theme") && THEMES.includes(cfg.terminal.defaultTheme)) {
      applyTheme(cfg.terminal.defaultTheme, false);
    }

    renderHome();
    renderResume();
    startTyping();
    updatePreviewBanner();
    updateStorageBadge();
    configAppliedListeners.forEach((fn) => fn(deepClone(cfg)));
  }

  function clearPreview() {
    if (!isPreviewMode) return;
    applyConfig(savedConfig, { isPreview: false });
    showToast("已退出草稿预览");
  }

  // ---------------- 交互式命令行引擎 ----------------
  const cliOutput = $("cliOutput");
  const cliInput = $("cliInput");
  const cmdHistory = [];
  let historyIdx = -1;

  function appendLine(text, cls = "") {
    const div = document.createElement("div");
    div.className = `cli-line ${cls}`.trim();
    div.textContent = text;
    cliOutput.appendChild(div);
    cliOutput.scrollTop = cliOutput.scrollHeight;
  }

  const COMMANDS = {
    help() {
      appendLine(
        [
          "可用命令列表:",
          "  whoami       查看个人简介",
          "  now          查看近期动态",
          "  stats        查看站点访问与点赞遥测",
          "  like         给站长点一个赞",
          "  skills       列出核心技术栈",
          "  projects     查看代表项目",
          "  sites        查看已部署的在线站点",
          "  guestbook    跳转到访客留言墙",
          "  contact      显示联系方式并复制邮箱",
          "  resume       切换到完整简历视图",
          "  edit         打开个人信息可视化编辑器",
          "  palette      打开 Ctrl+K 全局命令面板",
          "  print        打印 / 导出 PDF 简历",
          "  theme        切换配色 (emerald / cyan / amber / violet)",
          "  clear        清空终端输出",
        ].join("\n"),
        "is-accent"
      );
    },
    whoami() {
      const p = cfg.profile;
      appendLine(`${p.name} (@${p.handle}) — ${p.title}`);
      appendLine(`坐标: ${p.location} | 状态: ${p.status}`);
      appendLine(cfg.resume.summary);
    },
    now() {
      const n = cfg.now || DEFAULT_CONFIG.now;
      appendLine(`[NOW ${n.updated || ""}] ${n.focus || ""}`, "is-accent");
      (n.items || []).forEach((it) => appendLine(`  · [${it.tag}] ${it.text}`));
    },
    stats() {
      const views = $("statViews")?.textContent || "--";
      const likes = $("statLikes")?.textContent || "--";
      appendLine(`Cloudflare D1 Telemetry -> 累计访问: ${views} | 收获拍手: ${likes}`, "is-accent");
    },
    like() {
      if (window.GeekVisuals?.triggerLike) {
        window.GeekVisuals.triggerLike();
        appendLine("✦ Boost sent to Cloudflare D1!", "is-accent");
      }
    },
    guestbook() {
      switchView("home");
      $("guestbookSection")?.scrollIntoView({ behavior: "smooth" });
      appendLine("Jumping to ~/guestbook ...", "is-accent");
    },
    palette() {
      if (window.GeekVisuals?.openPalette) {
        window.GeekVisuals.openPalette();
      }
    },
    skills() {
      (cfg.resume.skills || []).forEach((g) => {
        appendLine(`[${g.category}] ${(g.items || []).join(" · ")}`);
      });
    },
    projects() {
      (cfg.resume.projects || []).forEach((proj, idx) => {
        appendLine(`${idx + 1}. ${proj.name} (${proj.period}) — ${(proj.tech || []).join(", ")}`, "is-accent");
        appendLine(`   ${proj.description}`);
      });
    },
    sites() {
      (cfg.services || []).forEach((s) => {
        appendLine(`[${s.status}] ${String(s.name || "").padEnd(14, " ")} -> ${s.url}  (${s.desc})`);
      });
    },
    contact() {
      appendLine(`Email  : ${cfg.profile.email}`);
      appendLine(`GitHub : ${cfg.profile.github}`);
      appendLine(`Web    : ${cfg.profile.website}`);
      if (cfg.profile.email) copyText(cfg.profile.email, "邮箱地址");
    },
    resume() {
      appendLine("Opening ./resume.md ...", "is-accent");
      switchView("resume");
    },
    edit() {
      appendLine("Opening ./config.edit ...", "is-accent");
      switchView("edit");
    },
    print() {
      switchView("resume");
      setTimeout(() => window.print(), 250);
    },
    theme(arg) {
      if (arg && THEMES.includes(arg)) {
        applyTheme(arg);
      } else {
        const next = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
        applyTheme(next);
      }
      appendLine(`Theme switched to: ${currentTheme}`, "is-accent");
    },
    clear() {
      cliOutput.innerHTML = "";
    },
    ls() {
      appendLine("README.md   config.js   resume.md   now.md   guestbook/   services/   projects/");
    },
    sudo(arg) {
      if (arg === "hire-me") {
        appendLine("ACCESS GRANTED: 欢迎随时联系！正在打开完整简历并复制邮箱...", "is-accent");
        if (cfg.profile.email) copyText(cfg.profile.email, "邮箱地址");
        setTimeout(() => switchView("resume"), 600);
      } else if (arg === "edit") {
        COMMANDS.edit();
      } else {
        appendLine("Nice try. 试试 `sudo hire-me` 或 `edit` ;)", "is-error");
      }
    },
  };

  function runCommand(raw) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    cmdHistory.unshift(trimmed);
    historyIdx = -1;

    const promptText = `${cfg.terminal.user}@${cfg.terminal.host}:~$`;
    appendLine(`${promptText} ${trimmed}`, "is-cmd");

    if (trimmed === "cat resume" || trimmed === "cat resume.md") {
      COMMANDS.resume();
      return;
    }

    const [cmd, ...rest] = trimmed.split(/\s+/);
    const fn = COMMANDS[cmd.toLowerCase()];
    if (fn) {
      fn(rest.join(" ").toLowerCase());
    } else {
      appendLine(`zsh: command not found: ${cmd} (输入 help 查看可用命令)`, "is-error");
    }
  }

  function isEditableElement(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  // ---------------- 事件绑定 ----------------
  function bindEvents() {
    $("tabHome").addEventListener("click", () => switchView("home"));
    $("tabResume").addEventListener("click", () => switchView("resume"));
    if ($("tabEdit")) $("tabEdit").addEventListener("click", () => switchView("edit"));
    $("openResumeBtn").addEventListener("click", () => switchView("resume"));
    $("backHomeBtn").addEventListener("click", () => switchView("home"));

    if ($("returnToEditBtn")) $("returnToEditBtn").addEventListener("click", () => switchView("edit"));
    if ($("exitPreviewBtn")) $("exitPreviewBtn").addEventListener("click", clearPreview);

    $("copyEmailBtn").addEventListener("click", () => {
      if (cfg.profile.email) copyText(cfg.profile.email, "邮箱");
    });

    const triggerPrint = () => {
      switchView("resume");
      setTimeout(() => window.print(), 180);
    };
    $("printBtn").addEventListener("click", triggerPrint);
    $("resumePrintBtn").addEventListener("click", triggerPrint);

    $("themeBtn").addEventListener("click", cycleTheme);

    $("cliForm").addEventListener("submit", (e) => {
      e.preventDefault();
      runCommand(cliInput.value);
      cliInput.value = "";
    });

    cliInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (historyIdx < cmdHistory.length - 1) {
          historyIdx++;
          cliInput.value = cmdHistory[historyIdx];
        }
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (historyIdx > 0) {
          historyIdx--;
          cliInput.value = cmdHistory[historyIdx];
        } else {
          historyIdx = -1;
          cliInput.value = "";
        }
      } else if (e.key === "Tab") {
        e.preventDefault();
        const val = cliInput.value.trim().toLowerCase();
        if (!val) return;
        const match = Object.keys(COMMANDS).find((c) => c.startsWith(val));
        if (match) cliInput.value = match;
      }
    });

    $("cliChips").querySelectorAll("[data-cmd]").forEach((chip) => {
      chip.addEventListener("click", () => runCommand(chip.dataset.cmd));
    });

    // 全局快捷键（Ctrl+K 全局可用；1/2/3/斜杠在表单内禁用）
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (window.GeekVisuals?.togglePalette) {
          window.GeekVisuals.togglePalette();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableElement(document.activeElement)) return;
      if (e.key === "1") switchView("home");
      else if (e.key === "2") switchView("resume");
      else if (e.key === "3") switchView("edit");
      else if (e.key === "/") {
        e.preventDefault();
        switchView("home");
        cliInput.focus();
      }
    });

    const syncHash = () => {
      const hash = location.hash;
      if (hash === "#resume") switchView("resume", false);
      else if (hash === "#edit") switchView("edit", false);
      else switchView("home", false);
    };
    window.addEventListener("hashchange", syncHash);
  }

  function startClock() {
    const footerEl = $("footerClock");
    const heroEl = $("heroClock");
    const update = () => {
      const t = new Date().toTimeString().slice(0, 8);
      if (footerEl) footerEl.textContent = t;
      if (heroEl) heroEl.textContent = t;
    };
    update();
    setInterval(update, 1000);
  }

  // ---------------- 启动时异步拉取 Cloudflare D1 配置 ----------------
  async function loadCloudProfile() {
    if (location.protocol === "file:") return;
    const startRev = profileRevision;
    try {
      const res = await fetch("/api/profile", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) return;
      const body = await res.json();
      if (isPreviewMode || profileRevision !== startRev) return;
      if (body && body.source === "d1" && body.data) {
        cloudMeta = { source: "d1", updatedAt: body.updatedAt || null };
        applyConfig(body.data, { isPreview: false });
        cloudLoadedListeners.forEach((fn) => fn(deepClone(cfg), { ...cloudMeta }));
      } else {
        cloudMeta = { source: "default", updatedAt: null };
        updateStorageBadge();
      }
    } catch {
      // 静态打开或网络异常时静默使用 config.js 默认配置
    }
  }

  // ---------------- 暴露给 visuals.js / editor.js 的公共接口 ----------------
  window.GeekApp = {
    THEMES,
    getDefaultConfig: () => deepClone(DEFAULT_CONFIG),
    getSavedConfig: () => deepClone(savedConfig),
    getConfig: () => deepClone(cfg),
    waitForCloudLoad: () => initialCloudLoadPromise,
    applyConfig,
    clearPreview,
    switchView,
    applyTheme,
    cycleTheme,
    copyText,
    showToast,
    escapeHtml,
    safeHref,
    deepClone,
    setCloudMeta(meta) {
      cloudMeta = {
        source: meta?.source || "default",
        updatedAt: meta?.updatedAt || null,
      };
      updateStorageBadge();
    },
    getCloudMeta: () => ({ ...cloudMeta }),
    onCloudLoaded(fn) {
      if (typeof fn === "function") cloudLoadedListeners.push(fn);
    },
    onEnterEdit(fn) {
      if (typeof fn === "function") enterEditListeners.push(fn);
    },
    onConfigApplied(fn) {
      if (typeof fn === "function") configAppliedListeners.push(fn);
    },
  };

  // ---------------- 初始化 ----------------
  applyTheme(currentTheme, false);
  renderHome();
  renderResume();
  bindEvents();
  startTyping();
  startClock();
  updateStorageBadge();
  updatePreviewBanner();

  (cfg.terminal.welcomeLines || []).forEach((line) => appendLine(line));

  initialCloudLoadPromise = loadCloudProfile();

  const initHash = location.hash;
  if (initHash === "#resume") switchView("resume", false);
  else if (initHash === "#edit") switchView("edit", false);
  else switchView("home", false);
})();
