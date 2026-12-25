(() => {
  const cfg = window.PROFILE_CONFIG;
  if (!cfg) return;

  const THEMES = ["emerald", "cyan", "amber"];
  let currentTheme = localStorage.getItem("geek-theme") || cfg.terminal.defaultTheme || "emerald";
  if (!THEMES.includes(currentTheme)) currentTheme = "emerald";

  const $ = (id) => document.getElementById(id);

  // ---------------- 工具函数 ----------------
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`✓ 已复制 ${label || text}`);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(`✓ 已复制 ${label || text}`);
    }
  }

  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("geek-theme", theme);
    $("themeLabel").textContent = theme.toUpperCase();
  }

  // ---------------- 视图切换 & Hash 路由 ----------------
  function switchView(view, updateHash = true) {
    const target = view === "resume" ? "resume" : "home";
    $("view-home").classList.toggle("active", target === "home");
    $("view-resume").classList.toggle("active", target === "resume");
    $("tabHome").classList.toggle("active", target === "home");
    $("tabResume").classList.toggle("active", target === "resume");

    const promptBase = `${cfg.terminal.user}@${cfg.terminal.host}`;
    $("chromeTitle").textContent =
      target === "resume" ? `${promptBase}: ~/resume.md` : `${promptBase}: ~`;
    $("footerViewMode").textContent =
      target === "resume" ? "MODE: RESUME" : "MODE: CARD";

    if (updateHash) {
      history.replaceState(null, "", target === "resume" ? "#resume" : "#home");
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------------- 渲染名片主页 ----------------
  function renderHome() {
    const p = cfg.profile;
    const promptText = `${cfg.terminal.user}@${cfg.terminal.host}:~$`;

    document.title = `${cfg.terminal.user}@${cfg.terminal.host} — ${p.name}`;
    document.querySelectorAll("[data-prompt]").forEach((el) => {
      el.textContent = promptText;
    });

    if (p.avatarUrl) {
      $("avatarFrame").innerHTML = `<img src="${escapeHtml(p.avatarUrl)}" alt="${escapeHtml(p.name)}" />`;
    } else {
      $("avatarMonogram").textContent = p.avatarText || p.name.slice(0, 1);
    }

    $("profileStatus").textContent = p.status;
    $("heroName").textContent = p.name;
    $("heroHandle").textContent = `@${p.handle}`;
    $("heroTitle").textContent = `${p.title} · ${p.location}`;
    $("heroTagline").textContent = p.tagline;
    $("githubLinkBtn").href = p.github;

    $("specsList").innerHTML = p.specs
      .map(
        (s) =>
          `<div class="spec-row"><dt>${escapeHtml(s.key)}</dt><dd>${escapeHtml(s.value)}</dd></div>`
      )
      .join("");

    // 服务站点矩阵
    $("servicesCount").textContent = `${cfg.services.length} ACTIVE`;
    $("servicesGrid").innerHTML = cfg.services
      .map(
        (svc) => `
        <a class="service-item" href="${escapeHtml(svc.url)}" target="_blank" rel="noopener noreferrer">
          <div class="service-top">
            <span class="service-name">${escapeHtml(svc.name)}</span>
            <span class="service-status">● ${escapeHtml(svc.status)}</span>
          </div>
          <p class="service-desc">${escapeHtml(svc.desc)}</p>
          <div class="service-foot">
            <span>${escapeHtml(svc.path)}</span>
            <span>${escapeHtml(svc.tag)} ↗</span>
          </div>
        </a>`
      )
      .join("");

    // 联系方式
    $("socialsGrid").innerHTML = cfg.socials
      .map((s) => {
        if (s.copyValue) {
          return `
            <button type="button" class="social-item" data-copy="${escapeHtml(s.copyValue)}" data-label="${escapeHtml(s.label)}">
              <span class="social-label">${escapeHtml(s.label)}</span>
              <span class="social-val">${escapeHtml(s.value)}</span>
            </button>`;
        }
        return `
          <a class="social-item" href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">
            <span class="social-label">${escapeHtml(s.label)}</span>
            <span class="social-val">${escapeHtml(s.value)} ↗</span>
          </a>`;
      })
      .join("");

    $("socialsGrid").querySelectorAll("[data-copy]").forEach((btn) => {
      btn.addEventListener("click", () => {
        copyText(btn.dataset.copy, btn.dataset.label);
      });
    });
  }

  // ---------------- 渲染完整简历 ----------------
  function renderResume() {
    const p = cfg.profile;
    const r = cfg.resume;

    $("resumeName").textContent = p.name;
    $("resumeRole").textContent = p.title;
    $("resumeMeta").innerHTML = `
      <span>📍 ${escapeHtml(p.location)}</span>
      <a href="mailto:${escapeHtml(p.email)}">✉ ${escapeHtml(p.email)}</a>
      <a href="${escapeHtml(p.github)}" target="_blank" rel="noopener noreferrer">⌘ ${escapeHtml(p.github.replace(/^https?:\/\//, ""))}</a>
      <a href="${escapeHtml(p.website)}" target="_blank" rel="noopener noreferrer">🌐 ${escapeHtml(p.website.replace(/^https?:\/\//, ""))}</a>
    `;

    $("resumeSummary").textContent = r.summary;

    $("resumeSkills").innerHTML = r.skills
      .map(
        (g) => `
        <div class="skill-group">
          <div class="skill-cat">${escapeHtml(g.category)}</div>
          <div class="skill-tags">
            ${g.items.map((item) => `<span class="skill-tag">${escapeHtml(item)}</span>`).join("")}
          </div>
        </div>`
      )
      .join("");

    $("resumeExperience").innerHTML = r.experience
      .map(
        (exp) => `
        <div class="entry-card">
          <div class="entry-head">
            <div>
              <span class="entry-title">${escapeHtml(exp.company)}</span>
              <span class="entry-sub">${escapeHtml(exp.role)}</span>
            </div>
            <span class="entry-period">${escapeHtml(exp.period)} · ${escapeHtml(exp.location)}</span>
          </div>
          <ul class="entry-bullets">
            ${exp.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}
          </ul>
        </div>`
      )
      .join("");

    $("resumeProjects").innerHTML = r.projects
      .map(
        (proj) => `
        <div class="entry-card">
          <div class="entry-head">
            <div>
              <span class="entry-title">${escapeHtml(proj.name)}</span>
              <span class="entry-sub">${escapeHtml(proj.role)}</span>
            </div>
            <span class="entry-period">${escapeHtml(proj.period)}</span>
          </div>
          <div class="skill-tags" style="margin-bottom:6px">
            ${proj.tech.map((t) => `<span class="skill-tag">${escapeHtml(t)}</span>`).join("")}
            ${proj.url ? `<a class="entry-link" href="${escapeHtml(proj.url)}" target="_blank" rel="noopener noreferrer">查看链接 ↗</a>` : ""}
          </div>
          <p class="entry-desc">${escapeHtml(proj.description)}</p>
          <ul class="entry-bullets">
            ${proj.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}
          </ul>
        </div>`
      )
      .join("");

    $("resumeEducation").innerHTML = r.education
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

  // ---------------- 打字机副标题 ----------------
  function startTyping() {
    const phrases = cfg.profile.typingPhrases || [];
    const target = $("typingText");
    if (!phrases.length) return;

    let phraseIdx = 0;
    let charIdx = 0;
    let deleting = false;

    function tick() {
      const current = phrases[phraseIdx];
      if (!deleting) {
        charIdx++;
        target.textContent = current.slice(0, charIdx);
        if (charIdx === current.length) {
          deleting = true;
          setTimeout(tick, 2200);
          return;
        }
        setTimeout(tick, 45);
      } else {
        charIdx--;
        target.textContent = current.slice(0, charIdx);
        if (charIdx === 0) {
          deleting = false;
          phraseIdx = (phraseIdx + 1) % phrases.length;
          setTimeout(tick, 350);
          return;
        }
        setTimeout(tick, 22);
      }
    }
    tick();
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
          "  skills       列出核心技术栈",
          "  projects     查看代表项目",
          "  sites        查看已部署的在线站点",
          "  contact      显示联系方式并复制邮箱",
          "  resume       切换到完整简历视图",
          "  print        打印 / 导出 PDF 简历",
          "  theme        切换终端配色 (emerald / cyan / amber)",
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
    skills() {
      cfg.resume.skills.forEach((g) => {
        appendLine(`[${g.category}] ${g.items.join(" · ")}`);
      });
    },
    projects() {
      cfg.resume.projects.forEach((proj, idx) => {
        appendLine(`${idx + 1}. ${proj.name} (${proj.period}) — ${proj.tech.join(", ")}`, "is-accent");
        appendLine(`   ${proj.description}`);
      });
    },
    sites() {
      cfg.services.forEach((s) => {
        appendLine(`[${s.status}] ${s.name.padEnd(14, " ")} -> ${s.url}  (${s.desc})`);
      });
    },
    contact() {
      appendLine(`Email  : ${cfg.profile.email}`);
      appendLine(`GitHub : ${cfg.profile.github}`);
      appendLine(`Web    : ${cfg.profile.website}`);
      copyText(cfg.profile.email, "邮箱地址");
    },
    resume() {
      appendLine("Opening ./resume.md ...", "is-accent");
      switchView("resume");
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
      appendLine("README.md   config.js   resume.md   services/   projects/");
    },
    sudo(arg) {
      if (arg === "hire-me") {
        appendLine("ACCESS GRANTED: 欢迎随时联系！正在打开完整简历并复制邮箱...", "is-accent");
        copyText(cfg.profile.email, "邮箱地址");
        setTimeout(() => switchView("resume"), 600);
      } else {
        appendLine("Nice try. 试试 `sudo hire-me` ;)", "is-error");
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

    // 兼容 "cat resume.md" 等自然命令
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

  // ---------------- 事件绑定 ----------------
  function bindEvents() {
    $("tabHome").addEventListener("click", () => switchView("home"));
    $("tabResume").addEventListener("click", () => switchView("resume"));
    $("openResumeBtn").addEventListener("click", () => switchView("resume"));
    $("backHomeBtn").addEventListener("click", () => switchView("home"));

    $("copyEmailBtn").addEventListener("click", () => copyText(cfg.profile.email, "邮箱"));

    const triggerPrint = () => {
      switchView("resume");
      setTimeout(() => window.print(), 180);
    };
    $("printBtn").addEventListener("click", triggerPrint);
    $("resumePrintBtn").addEventListener("click", triggerPrint);

    $("themeBtn").addEventListener("click", () => {
      const next = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
      applyTheme(next);
      showToast(`配色已切换: ${next.toUpperCase()}`);
    });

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

    // 全局快捷键
    document.addEventListener("keydown", (e) => {
      if (document.activeElement === cliInput) return;
      if (e.key === "1") switchView("home");
      else if (e.key === "2") switchView("resume");
      else if (e.key === "/") {
        e.preventDefault();
        switchView("home");
        cliInput.focus();
      }
    });

    window.addEventListener("hashchange", () => {
      switchView(location.hash === "#resume" ? "resume" : "home", false);
    });
  }

  function startClock() {
    const el = $("footerClock");
    const update = () => {
      const now = new Date();
      el.textContent = now.toTimeString().slice(0, 8);
    };
    update();
    setInterval(update, 1000);
  }

  // ---------------- 初始化 ----------------
  applyTheme(currentTheme);
  renderHome();
  renderResume();
  bindEvents();
  startTyping();
  startClock();

  cfg.terminal.welcomeLines.forEach((line) => appendLine(line));
  switchView(location.hash === "#resume" ? "resume" : "home", false);
})();
