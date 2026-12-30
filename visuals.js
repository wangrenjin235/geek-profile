(() => {
  const App = window.GeekApp;
  if (!App) return;

  const esc = App.escapeHtml;
  const $ = (id) => document.getElementById(id);

  // ============================================================
  // 1. 精密星阵连线 Canvas 背景（响应指针，遵守 prefers-reduced-motion）
  // ============================================================
  function initAmbientCanvas() {
    const canvas = $("ambientCanvas");
    if (!canvas) return;
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let nodes = [];
    const mouse = { x: -9999, y: -9999 };
    let accentRgb = "16, 232, 149";

    function readAccentRgb() {
      const val = getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim();
      if (val) accentRgb = val;
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(46, Math.max(18, Math.floor((width * height) / 36000)));
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.28,
        vy: (Math.random() - 0.5) * 0.28,
        r: Math.random() * 1.4 + 0.7,
      }));
    }

    window.addEventListener("resize", resize);
    window.addEventListener("geek-theme-change", readAccentRgb);
    window.addEventListener("pointermove", (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    }, { passive: true });
    window.addEventListener("pointerleave", () => {
      mouse.x = -9999;
      mouse.y = -9999;
    });

    readAccentRgb();
    resize();

    function frame() {
      if (document.hidden) {
        requestAnimationFrame(frame);
        return;
      }
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        a.x += a.vx;
        a.y += a.vy;
        if (a.x < 0 || a.x > width) a.vx *= -1;
        if (a.y < 0 || a.y > height) a.vy *= -1;

        // 柔和靠近鼠标产生微引力连线
        const mdx = mouse.x - a.x;
        const mdy = mouse.y - a.y;
        const mDist = Math.hypot(mdx, mdy);
        if (mDist < 170) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(mouse.x, mouse.y);
          ctx.strokeStyle = `rgba(${accentRgb}, ${(1 - mDist / 170) * 0.24})`;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < 135) {
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.strokeStyle = `rgba(${accentRgb}, ${(1 - dist / 135) * 0.13})`;
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
        }

        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${accentRgb}, 0.45)`;
        ctx.fill();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ============================================================
  // 2. 卡片光标聚光灯（Spotlight Border / Glow）
  // ============================================================
  function initSpotlights() {
    document.addEventListener("pointermove", (e) => {
      const card = e.target.closest && e.target.closest(".spotlight-card");
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - rect.left}px`);
      card.style.setProperty("--my", `${e.clientY - rect.top}px`);
    }, { passive: true });
  }

  // ============================================================
  // 3. 能力雷达 SVG（根据 cfg.resume.skills 动态渲染）
  // ============================================================
  function renderSkillRadar(cfg) {
    const wrap = $("skillRadarWrap");
    const pill = $("skillCountPill");
    if (!wrap) return;
    const skills = (cfg?.resume?.skills || []).filter((g) => g.category);
    if (pill) pill.textContent = `${skills.length} 维度`;
    if (skills.length < 3) {
      wrap.innerHTML = `<p class="editor-muted">在简历中添加 3 组以上技能后自动绘制能力雷达。</p>`;
      return;
    }

    const maxItems = Math.max(...skills.map((s) => (s.items || []).length), 4);
    const axes = skills.slice(0, 6).map((g) => {
      const count = (g.items || []).length;
      const score = Math.min(0.96, Math.max(0.42, 0.36 + (count / maxItems) * 0.6));
      return { label: g.category, count, score };
    });

    const cx = 170;
    const cy = 112;
    const radius = 62;
    const n = axes.length;

    const pt = (idx, r) => {
      const angle = (Math.PI * 2 * idx) / n - Math.PI / 2;
      return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
    };

    const rings = [0.33, 0.66, 1]
      .map((ratio) => {
        const pts = axes.map((_, i) => pt(i, radius * ratio).map((v) => v.toFixed(1)).join(",")).join(" ");
        return `<polygon points="${pts}" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="1" />`;
      })
      .join("");

    const spokes = axes
      .map((_, i) => {
        const [x, y] = pt(i, radius);
        return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-width="1" />`;
      })
      .join("");

    const dataPts = axes.map((a, i) => pt(i, radius * a.score));
    const dataPoly = dataPts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
    const dots = dataPts
      .map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" fill="var(--accent)" />`)
      .join("");

    const labels = axes
      .map((a, i) => {
        const [x, y] = pt(i, radius + 18);
        const anchor = x < cx - 10 ? "end" : x > cx + 10 ? "start" : "middle";
        const dy = y < cy - 30 ? -2 : y > cy + 30 ? 10 : 4;
        return `<text x="${x.toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}" class="radar-label">${esc(a.label)}</text>`;
      })
      .join("");

    const bars = axes
      .map(
        (a) => `
        <div class="radar-bar-row">
          <span class="radar-bar-name" title="${esc(a.label)}">${esc(a.label)}</span>
          <div class="radar-bar-track"><div class="radar-bar-fill" style="width:${Math.round(a.score * 100)}%"></div></div>
          <span class="radar-bar-count">${a.count}</span>
        </div>`
      )
      .join("");

    wrap.innerHTML = `
      <svg class="radar-svg" viewBox="0 0 340 226" role="img" aria-label="技术能力雷达图">
        ${rings}
        ${spokes}
        <polygon points="${dataPoly}" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="2" />
        ${dots}
        ${labels}
      </svg>
      <div class="radar-bars">${bars}</div>`;
  }

  // ============================================================
  // 4. 首页精选项目展柜 + 技术筛选 + 详情弹窗
  // ============================================================
  let activeProjectFilter = "全部";
  let cachedProjects = [];

  function openProjectModal(index) {
    const proj = cachedProjects[index];
    const backdrop = $("projectModal");
    const body = $("projectModalBody");
    if (!proj || !backdrop || !body) return;

    const href = App.safeHref(proj.url);
    body.innerHTML = `
      <div class="project-dialog-head">
        <div>
          <span class="deck-pill">${esc(proj.period || "PROJECT")}</span>
          <h3 class="project-dialog-title">${esc(proj.name)}</h3>
          <p class="project-dialog-role">${esc(proj.role || "")}</p>
        </div>
        <button type="button" class="icon-mini" id="closeProjectModalBtn" aria-label="关闭弹窗">✕</button>
      </div>
      <div class="skill-tags" style="margin-bottom:14px">
        ${(proj.tech || []).map((t) => `<span class="skill-tag">${esc(t)}</span>`).join("")}
      </div>
      <p class="project-dialog-desc">${esc(proj.description || "")}</p>
      ${
        (proj.highlights || []).length
          ? `<div class="project-dialog-sub">核心亮点</div>
             <ul class="entry-bullets">${proj.highlights.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>`
          : ""
      }
      <div class="project-dialog-foot">
        ${
          href
            ? `<a class="btn-primary btn-sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer">访问项目链接 ↗</a>`
            : ""
        }
        <button type="button" class="btn-secondary btn-sm" id="closeProjectModalFootBtn">关闭</button>
      </div>`;

    backdrop.hidden = false;
    $("closeProjectModalBtn")?.addEventListener("click", closeProjectModal);
    $("closeProjectModalFootBtn")?.addEventListener("click", closeProjectModal);
  }

  function closeProjectModal() {
    const backdrop = $("projectModal");
    if (backdrop) backdrop.hidden = true;
  }

  function renderFeaturedProjects(cfg) {
    const filterWrap = $("projectFilters");
    const grid = $("homeProjectsGrid");
    if (!filterWrap || !grid) return;

    cachedProjects = cfg?.resume?.projects || [];
    const tagCounts = new Map();
    cachedProjects.forEach((p) => {
      (p.tech || []).forEach((t) => {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      });
    });

    const topTags = ["全部", ...Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k)];
    if (!topTags.includes(activeProjectFilter)) activeProjectFilter = "全部";

    filterWrap.innerHTML = topTags
      .map(
        (tag) =>
          `<button type="button" class="filter-pill ${tag === activeProjectFilter ? "active" : ""}" data-proj-filter="${esc(tag)}">${esc(tag)}</button>`
      )
      .join("");

    filterWrap.querySelectorAll("[data-proj-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeProjectFilter = btn.dataset.projFilter;
        renderFeaturedProjects(App.getConfig());
      });
    });

    const filtered = cachedProjects
      .map((proj, idx) => ({ proj, idx }))
      .filter(({ proj }) => activeProjectFilter === "全部" || (proj.tech || []).includes(activeProjectFilter));

    if (!filtered.length) {
      grid.innerHTML = `<p class="editor-muted">暂无匹配项目。</p>`;
      return;
    }

    grid.innerHTML = filtered
      .map(
        ({ proj, idx }) => `
        <article class="featured-proj-card" tabindex="0" role="button" data-proj-idx="${idx}">
          <div class="fp-top">
            <span class="fp-role">${esc(proj.role || "Project")}</span>
            <span class="fp-period">${esc(proj.period || "")}</span>
          </div>
          <h3 class="fp-name">${esc(proj.name)}</h3>
          <p class="fp-desc">${esc(proj.description || "")}</p>
          <div class="fp-foot">
            <div class="skill-tags">
              ${(proj.tech || []).slice(0, 4).map((t) => `<span class="skill-tag">${esc(t)}</span>`).join("")}
            </div>
            <span class="fp-more">详情 ↗</span>
          </div>
        </article>`
      )
      .join("");

    grid.querySelectorAll("[data-proj-idx]").forEach((card) => {
      const idx = Number(card.dataset.projIdx);
      card.addEventListener("click", () => openProjectModal(idx));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openProjectModal(idx);
        }
      });
    });
  }

  // ============================================================
  // 5. GitHub 实时脉冲（带 10 分钟 localStorage 缓存与离线优雅降级）
  // ============================================================
  const LANG_COLORS = {
    Java: "#e76f00",
    TypeScript: "#3178c6",
    JavaScript: "#f1e05a",
    Vue: "#41b883",
    Python: "#3572a5",
    Go: "#00add8",
    HTML: "#e34c26",
    CSS: "#563d7c",
    Shell: "#89e051",
  };

  function renderGitHubData(payload, handle) {
    const statsEl = $("ghStatsStrip");
    const langBar = $("ghLangBar");
    const reposEl = $("ghReposList");
    const subEl = $("ghSubText");
    if (!statsEl || !reposEl) return;

    const { user, repos, fallback } = payload;
    if (subEl) {
      subEl.textContent = fallback
        ? "离线展示本地精选仓库（GitHub API 暂不可达）"
        : `@${handle} 公开仓库与最近活跃项目`;
    }

    const totalStars = (repos || []).reduce((acc, r) => acc + Number(r.stargazers_count || 0), 0);
    statsEl.innerHTML = `
      <div class="gh-stat"><span>公开仓库</span><strong>${esc(user?.public_repos ?? repos.length)}</strong></div>
      <div class="gh-stat"><span>Followers</span><strong>${esc(user?.followers ?? "--")}</strong></div>
      <div class="gh-stat"><span>Recent Stars</span><strong>${esc(totalStars)}</strong></div>
    `;

    // 语言占比条
    const langCounts = new Map();
    (repos || []).forEach((r) => {
      if (r.language) langCounts.set(r.language, (langCounts.get(r.language) || 0) + 1);
    });
    const totalLang = Array.from(langCounts.values()).reduce((a, b) => a + b, 0);
    if (langBar) {
      if (totalLang > 0) {
        langBar.innerHTML = Array.from(langCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([lang, cnt]) => {
            const pct = ((cnt / totalLang) * 100).toFixed(1);
            const color = LANG_COLORS[lang] || "var(--accent)";
            return `<span class="gh-lang-seg" style="width:${pct}%;background:${color}" title="${esc(lang)} ${pct}%"></span>`;
          })
          .join("");
      } else {
        langBar.innerHTML = "";
      }
    }

    reposEl.innerHTML = (repos || [])
      .slice(0, 4)
      .map((r) => {
        const href = App.safeHref(r.html_url);
        const color = LANG_COLORS[r.language] || "var(--accent)";
        const updated = r.pushed_at ? String(r.pushed_at).slice(0, 10) : "";
        return `
          <a class="gh-repo-row" href="${esc(href || "#")}" target="_blank" rel="noopener noreferrer">
            <div class="gh-repo-main">
              <span class="gh-repo-name">${esc(r.name)}</span>
              <span class="gh-repo-desc">${esc(r.description || "开源代码与实验仓库")}</span>
            </div>
            <div class="gh-repo-meta">
              ${r.language ? `<span><i class="lang-dot" style="background:${color}"></i>${esc(r.language)}</span>` : ""}
              <span>★ ${esc(r.stargazers_count ?? 0)}</span>
              ${updated ? `<span>${esc(updated)}</span>` : ""}
            </div>
          </a>`;
      })
      .join("");
  }

  let loadedGhHandle = "";
  async function loadGitHubPulse(cfg) {
    const handle = (cfg?.profile?.handle || "").trim();
    if (!handle || handle === loadedGhHandle) return;
    loadedGhHandle = handle;

    const cacheKey = `geek-gh-pulse:${handle}`;
    try {
      const cachedRaw = localStorage.getItem(cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
          renderGitHubData(cached.data, handle);
          return;
        }
      }
    } catch {
      // ignore storage error
    }

    const reposEl = $("ghReposList");
    if (reposEl && !reposEl.innerHTML.trim()) {
      reposEl.innerHTML = `<p class="editor-muted">正在拉取 @${esc(handle)} 的 GitHub 实时数据...</p>`;
    }

    try {
      const [uRes, rRes] = await Promise.all([
        fetch(`https://api.github.com/users/${encodeURIComponent(handle)}`),
        fetch(`https://api.github.com/users/${encodeURIComponent(handle)}/repos?sort=pushed&per_page=6`),
      ]);
      if (!uRes.ok || !rRes.ok) throw new Error("GitHub API limit");
      const user = await uRes.json();
      const repos = await rRes.json();
      const payload = {
        user: { public_repos: user.public_repos, followers: user.followers },
        repos: (Array.isArray(repos) ? repos : []).map((r) => ({
          name: r.name,
          description: r.description,
          html_url: r.html_url,
          language: r.language,
          stargazers_count: r.stargazers_count,
          pushed_at: r.pushed_at,
        })),
        fallback: false,
      };
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data: payload }));
      } catch {
        // ignore quota error
      }
      renderGitHubData(payload, handle);
    } catch {
      const fallbackRepos = (cfg?.resume?.projects || []).map((p) => ({
        name: p.name,
        description: p.description,
        html_url: p.url || cfg?.profile?.github || "",
        language: (p.tech && p.tech[0]) || "",
        stargazers_count: 0,
        pushed_at: "",
      }));
      renderGitHubData({ user: { public_repos: fallbackRepos.length, followers: "--" }, repos: fallbackRepos, fallback: true }, handle);
    }
  }

  // ============================================================
  // 6. Cloudflare D1 实时遥测（访问量 & 点赞拍手 + 粒子特效）
  // ============================================================
  function animateNumber(el, nextVal) {
    if (!el) return;
    el.textContent = Number(nextVal).toLocaleString("zh-CN");
  }

  function spawnLikeBurst() {
    const layer = $("likeBurstLayer");
    if (!layer) return;
    const symbols = ["✦", "+", "★", "⚡"];
    for (let i = 0; i < 8; i++) {
      const span = document.createElement("span");
      span.className = "like-spark";
      span.textContent = symbols[i % symbols.length];
      const angle = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.4;
      const dist = 28 + Math.random() * 26;
      span.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
      span.style.setProperty("--ty", `${Math.sin(angle) * dist - 14}px`);
      layer.appendChild(span);
      setTimeout(() => span.remove(), 650);
    }
  }

  async function initTelemetryStats() {
    if (location.protocol === "file:") {
      animateNumber($("statViews"), 1);
      animateNumber($("statLikes"), 0);
      return;
    }

    try {
      const visited = sessionStorage.getItem("geek-visited-session");
      let res;
      if (!visited) {
        sessionStorage.setItem("geek-visited-session", "1");
        res = await fetch("/api/stats/visit", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
      } else {
        res = await fetch("/api/stats", { cache: "no-store" });
      }
      if (res.ok) {
        const data = await res.json();
        animateNumber($("statViews"), data.views || 0);
        animateNumber($("statLikes"), data.likes || 0);
      }
    } catch {
      // silent fallback
    }
  }

  let likeBusy = false;
  async function triggerLike() {
    if (likeBusy) return;
    likeBusy = true;
    const btn = $("likeBtn");
    btn?.classList.add("is-pop");
    spawnLikeBurst();
    setTimeout(() => btn?.classList.remove("is-pop"), 220);

    if (location.protocol === "file:") {
      const cur = Number(($("statLikes")?.textContent || "0").replace(/,/g, "")) || 0;
      animateNumber($("statLikes"), cur + 1);
      App.showToast("✦ 本地预览点赞 +1");
      likeBusy = false;
      return;
    }

    try {
      const res = await fetch("/api/stats/like", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        animateNumber($("statLikes"), data.likes ?? 0);
        animateNumber($("statViews"), data.views ?? 0);
        App.showToast("✦ 感谢拍手！已记录到 Cloudflare D1");
      } else {
        App.showToast(data.error || "点赞暂不可用");
      }
    } catch {
      App.showToast("网络异常，点赞失败");
    } finally {
      likeBusy = false;
    }
  }

  // ============================================================
  // 7. Cloudflare D1 访客留言墙
  // ============================================================
  let selectedGbTag = "路过";

  function formatRelativeTime(iso) {
    if (!iso) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (Number.isNaN(diffSec)) return String(iso).slice(0, 10);
    if (diffSec < 60) return "刚刚";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
    if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`;
    return String(iso).slice(0, 10);
  }

  function renderGuestbookItems(items, total) {
    const listEl = $("guestbookList");
    const countEl = $("guestbookCount");
    if (countEl) countEl.textContent = `${total} 条`;
    if (!listEl) return;

    if (!items || !items.length) {
      listEl.innerHTML = `<div class="gb-empty">还没有访客留言，来做第一个打招呼的人吧。</div>`;
      return;
    }

    listEl.innerHTML = items
      .map(
        (it) => `
        <div class="gb-entry">
          <div class="gb-entry-head">
            <span class="gb-nick">${esc(it.nickname)}</span>
            ${it.tag ? `<span class="gb-badge">${esc(it.tag)}</span>` : ""}
            <span class="gb-time">${esc(formatRelativeTime(it.createdAt))}</span>
          </div>
          <p class="gb-msg">${esc(it.message)}</p>
        </div>`
      )
      .join("");
  }

  async function loadGuestbook() {
    if (location.protocol === "file:") {
      renderGuestbookItems([], 0);
      return;
    }
    try {
      const res = await fetch("/api/guestbook", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      renderGuestbookItems(data.items || [], data.total || 0);
    } catch {
      renderGuestbookItems([], 0);
    }
  }

  function initGuestbook() {
    const tagGroup = $("gbTagGroup");
    if (tagGroup) {
      tagGroup.querySelectorAll("[data-gb-tag]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedGbTag = btn.dataset.gbTag;
          tagGroup.querySelectorAll("[data-gb-tag]").forEach((b) => b.classList.toggle("active", b === btn));
        });
      });
    }

    const form = $("guestbookForm");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const nickEl = $("gbNickname");
        const msgEl = $("gbMessage");
        const btn = $("gbSubmitBtn");
        const nickname = (nickEl?.value || "").trim();
        const message = (msgEl?.value || "").trim();
        if (!nickname || !message) {
          App.showToast("请填写昵称和留言内容");
          return;
        }
        if (location.protocol === "file:") {
          App.showToast("本地静态模式无法写入云端 D1");
          return;
        }

        if (btn) btn.disabled = true;
        try {
          const res = await fetch("/api/guestbook", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nickname, tag: selectedGbTag, message }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.item) {
            if (msgEl) msgEl.value = "";
            App.showToast("✓ 留言已发布到 Cloudflare D1");
            await loadGuestbook();
          } else {
            App.showToast(`✕ ${data.error || "发送失败"}`);
          }
        } catch {
          App.showToast("✕ 网络异常，发送失败");
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }

    loadGuestbook();
  }

  // ============================================================
  // 8. 全局命令面板（Ctrl+K）
  // ============================================================
  let paletteIndex = 0;
  let paletteActions = [];

  function buildPaletteActions() {
    const cfg = App.getConfig();
    const actions = [
      { group: "导航", label: "前往个人名片主页", hint: "1", run: () => App.switchView("home") },
      { group: "导航", label: "查看完整在线简历", hint: "2", run: () => App.switchView("resume") },
      { group: "导航", label: "打开个人信息编辑器（D1 云端）", hint: "3", run: () => App.switchView("edit") },
      {
        group: "跳转区块",
        label: "精选作品与实践",
        hint: "#projects",
        run: () => {
          App.switchView("home");
          $("featuredProjectsSection")?.scrollIntoView({ behavior: "smooth" });
        },
      },
      {
        group: "跳转区块",
        label: "GitHub 实时脉冲",
        hint: "#github",
        run: () => {
          App.switchView("home");
          $("githubPulseCard")?.scrollIntoView({ behavior: "smooth" });
        },
      },
      {
        group: "跳转区块",
        label: "访客留言墙",
        hint: "#guestbook",
        run: () => {
          App.switchView("home");
          $("guestbookSection")?.scrollIntoView({ behavior: "smooth" });
        },
      },
      { group: "快捷操作", label: "给站长点个赞 (Boost)", hint: "✦", run: triggerLike },
      {
        group: "快捷操作",
        label: "打印 / 导出 A4 PDF 简历",
        hint: "PDF",
        run: () => {
          App.switchView("resume");
          setTimeout(() => window.print(), 200);
        },
      },
      ...(cfg.profile.email
        ? [{ group: "快捷操作", label: `复制邮箱 (${cfg.profile.email})`, hint: "copy", run: () => App.copyText(cfg.profile.email, "邮箱") }]
        : []),
      ...App.THEMES.map((t) => ({
        group: "切换主题",
        label: `切换配色主题：${t.toUpperCase()}`,
        hint: t,
        run: () => {
          App.applyTheme(t);
          App.showToast(`配色已切换: ${t.toUpperCase()}`);
        },
      })),
      ...(cfg.services || [])
        .filter((s) => App.safeHref(s.url))
        .map((s) => ({
          group: "自建站点",
          label: `打开 ${s.name} — ${s.desc}`,
          hint: "↗",
          run: () => window.open(App.safeHref(s.url), "_blank", "noopener,noreferrer"),
        })),
      ...(cfg.resume.projects || []).map((p, idx) => ({
        group: "代表项目",
        label: `查看项目：${p.name}`,
        hint: p.period || "",
        run: () => {
          App.switchView("home");
          openProjectModal(idx);
        },
      })),
    ];
    return actions;
  }

  function renderPaletteList(query = "") {
    const container = $("paletteResults");
    if (!container) return;
    const q = query.trim().toLowerCase();
    const all = buildPaletteActions();
    paletteActions = q
      ? all.filter((a) => `${a.group} ${a.label} ${a.hint}`.toLowerCase().includes(q))
      : all;

    if (paletteIndex >= paletteActions.length) paletteIndex = 0;

    if (!paletteActions.length) {
      container.innerHTML = `<div class="palette-empty">未找到匹配项</div>`;
      return;
    }

    container.innerHTML = paletteActions
      .map(
        (a, i) => `
        <button type="button" class="palette-item ${i === paletteIndex ? "active" : ""}" data-pidx="${i}" role="option" aria-selected="${i === paletteIndex}">
          <span class="palette-group">${esc(a.group)}</span>
          <span class="palette-label">${esc(a.label)}</span>
          <span class="palette-hint">${esc(a.hint)}</span>
        </button>`
      )
      .join("");

    container.querySelectorAll("[data-pidx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.pidx);
        const item = paletteActions[idx];
        closePalette();
        if (item) item.run();
      });
    });
  }

  function openPalette() {
    const modal = $("cmdPalette");
    const input = $("paletteInput");
    if (!modal || !input) return;
    modal.hidden = false;
    input.value = "";
    paletteIndex = 0;
    renderPaletteList("");
    setTimeout(() => input.focus(), 10);
  }

  function closePalette() {
    const modal = $("cmdPalette");
    if (modal) modal.hidden = true;
  }

  function togglePalette() {
    const modal = $("cmdPalette");
    if (!modal) return;
    if (modal.hidden) openPalette();
    else closePalette();
  }

  function initPaletteAndModals() {
    $("cmdPaletteBtn")?.addEventListener("click", openPalette);
    $("heroPaletteBtn")?.addEventListener("click", openPalette);
    $("likeBtn")?.addEventListener("click", triggerLike);

    $("cmdPalette")?.addEventListener("click", (e) => {
      if (e.target.id === "cmdPalette") closePalette();
    });
    $("projectModal")?.addEventListener("click", (e) => {
      if (e.target.id === "projectModal") closeProjectModal();
    });

    const input = $("paletteInput");
    if (input) {
      input.addEventListener("input", () => {
        paletteIndex = 0;
        renderPaletteList(input.value);
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          closePalette();
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          if (paletteActions.length) {
            paletteIndex = (paletteIndex + 1) % paletteActions.length;
            renderPaletteList(input.value);
          }
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (paletteActions.length) {
            paletteIndex = (paletteIndex - 1 + paletteActions.length) % paletteActions.length;
            renderPaletteList(input.value);
          }
        } else if (e.key === "Enter") {
          e.preventDefault();
          const item = paletteActions[paletteIndex];
          closePalette();
          if (item) item.run();
        }
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closePalette();
        closeProjectModal();
      }
    });
  }

  function syncWithConfig(cfg) {
    renderSkillRadar(cfg);
    renderFeaturedProjects(cfg);
    loadGitHubPulse(cfg);
  }

  window.GeekVisuals = {
    openPalette,
    closePalette,
    togglePalette,
    triggerLike,
    reloadGuestbook: loadGuestbook,
  };

  // 初始化所有动态视觉与交互模块
  initAmbientCanvas();
  initSpotlights();
  initPaletteAndModals();
  initTelemetryStats();
  initGuestbook();
  syncWithConfig(App.getConfig());
  App.onConfigApplied(syncWithConfig);
})();
