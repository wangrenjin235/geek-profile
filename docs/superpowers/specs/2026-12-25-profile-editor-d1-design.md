# Geek-Profile 全量可视化编辑 + Cloudflare D1 + 密码保护设计文档

- **日期**: 2026-12-25
- **项目**: `geek-profile`
- **工作规模**: 中型功能迭代（含后端 Cloudflare Pages Functions、D1 自动建表与鉴权、前端全量分 Tab 编辑器、自动化测试及 GitHub 仓库初始化推送）

---

## 1. 目标与背景（Intent & Why）

当前 `geek-profile` 是纯静态个人名片与在线简历站点，所有数据硬编码在 `config.js` 中，每次修改个人信息或简历都必须改代码并重新推送部署。

用户希望：
1. 在网页内实现**全量个人信息与简历的可视化编辑**；
2. 接入用户已有的 **Cloudflare D1** 作为云端持久化存储，保存后所有访客刷新即可看到最新内容；
3. 为编辑与保存接口增加**密码保护**，防止未授权修改；
4. 完成后初始化 Git 仓库并推送至用户的 GitHub（`wangrenjin235/geek-profile`）。

---

## 2. 范围定义（Goals / Non-Goals / Anti-Goals）

### Goals
- **全量可视化编辑**：覆盖 `PROFILE_CONFIG` 全部字段，包括 `terminal`（终端用户名/主机名/默认主题/欢迎语）、`profile`（姓名/handle/头衔/标语/坐标/状态/头像/邮箱/站点/GitHub/打字机文案/Neofetch 参数）、`services`、`socials`，以及 `resume`（个人简介、技能分组、工作经历、代表项目、教育背景）的增删改与排序。
- **复用现有 D1 数据库**：使用带项目前缀的独立表名（`geek_profile_config`、`geek_profile_rate_limits`），首次访问自动 `CREATE TABLE IF NOT EXISTS`，无需手动执行建表 SQL，也不与同一 D1 中的其他项目表冲突。
- **密码保护与防爆破**：基于 Cloudflare Pages 环境变量 `ADMIN_PASSWORD`，服务端恒定时间比对 + IP 失败次数限流 + HMAC-SHA256 签名 `HttpOnly` Cookie 会话。
- **零构建与优雅降级**：保持纯原生 HTML/CSS/JS 零构建部署；当 D1 中尚无记录、未绑定 D1 或本地直接打开静态页面时，自动回退展示 `config.js` 默认数据，不报错白屏。
- **备份与恢复**：编辑器支持导出 JSON / 导出 `config.js`、导入 JSON 覆写草稿、一键重置云端配置回 `config.js` 默认值。

### Non-Goals
- 多用户账号系统、OAuth 登录或细粒度角色权限（单站长密码模式即可）。
- 头像文件二进制上传到 R2（沿用 `avatarUrl` 图片链接或 `avatarText` 单字母徽章）。
- 历史版本 Diff / 多版本回滚 UI（保留最新配置与更新时间，配合 JSON 导出备份）。
- 直接操作用户的 Cloudflare 账号创建/修改线上 Pages 项目（本次交付边界为完成代码改造、本地验证、更新 `README.md` 部署指引并推送至 GitHub；上线绑定 `DB` 与 `ADMIN_PASSWORD` 由用户在 Cloudflare Pages 控制台完成）。

### Anti-Goals
- 绝不在代码库或配置文件中硬编码真实密码、密钥或真实的 Cloudflare `database_id`。
- 绝不破坏现有 `#home`、`#resume` 视图、交互式终端命令、三套主题切换以及 A4 打印/导出 PDF 排版。
- 绝不允许未登录请求调用 `PUT /api/profile` 或 `DELETE /api/profile`，也绝不把 `javascript:` 等危险协议 URL 渲染到链接或头像中。

---

## 3. 备选方案对比（Approaches）

| 方案 | 实现方式 | 权衡与取舍 |
|------|----------|------------|
| **方案一（已选）**：零构建原生前端 + Cloudflare Pages Functions + D1 | 保留现有纯 HTML/CSS/JS，新增 `editor.js` 与 `functions/api/[[path]].js`；移除 Workers 专用的 `wrangler.jsonc`，直接在 Pages 控制台绑定 `DB` 与 `ADMIN_PASSWORD`。 | 零构建依赖、推送即部署，与用户现有 `little-chat` 部署习惯完全一致，无需在仓库中暴露真实 `database_id`；代价是原生 JS 表单渲染代码略长，但拆分为独立模块后可维护性良好。 |
| 方案二：原生前端 + Cloudflare Workers Static Assets (`worker.js` + `wrangler.jsonc`) | 静态文件迁入 `public/`，由单文件 `worker.js` 处理 `/api/*` 与 `ASSETS` 绑定。 | 贴合新版 Workers 架构、本地 `wrangler dev` 方便，但与 Cloudflare Pages 不兼容，且 `wrangler.jsonc` 需管理 D1 `database_id` 避免泄露。 |
| 方案三：重构为 Vue 3 + Vite + TypeScript + Pages Functions | 引入前端工程化脚手架重写全部页面与编辑器。 | 复杂表单开发体验更好，但改动面过大，违背项目原本零构建、轻量的定位。 |

**选择理由**：用户明确选择了**方案一**，兼顾零构建轻量特性、全量可视化编辑需求以及 Cloudflare Pages + 既有 D1 的即插即用体验。

---

## 4. 系统架构与文件布局

```text
geek-profile/
├── index.html                      # 新增 [3] ./edit 入口按钮与 #view-edit 编辑视图面板
├── config.js                       # 默认静态基准配置（window.PROFILE_CONFIG）
├── app.js                          # 渲染引擎 + 启动拉取 /api/profile + 暴露 window.GeekApp 接口
├── editor.js                       # 全量可视化编辑器（登录解锁、4 个分 Tab 表单、保存/导入/导出/重置）
├── styles.css                      # 新增编辑面板、表单、可重复项卡片、登录框样式（打印时自动隐藏）
├── _headers                        # Cloudflare Pages 安全响应头
├── .gitignore                      # 忽略本地临时文件与 .dev.vars / .wrangler
├── README.md                       # 更新特性说明与 Cloudflare Pages + D1 + ADMIN_PASSWORD 部署步骤
├── functions/
│   ├── api/
│   │   └── [[path]].js             # Pages Functions 统一入口 (/api/*)
│   └── lib/
│       ├── auth.js                 # 恒定时间密码校验、HMAC-SHA256 Cookie 签发/验签、Origin 校验
│       ├── db.js                   # D1 自动建表、配置读写删、IP 哈希限流
│       └── validate.js             # 配置对象深度归一化、长度/类型校验与安全 URL 校验
└── tests/
    └── api.test.mjs                # 使用 Node 内置 node:test 验证全部后端接口与安全边界
```

> **设计决策（我的提议，便于部署）**：移除原根目录下的 Workers 专用 `wrangler.jsonc`，避免 Cloudflare Pages 导入 Git 仓库时因 `assets` 字段与 Pages 配置冲突，使 Pages 控制台绑定 `DB` 和 `ADMIN_PASSWORD` 直接生效（与 `little-chat` 一致）。

---

## 5. 数据库设计（Cloudflare D1）

表名统一加 `geek_profile_` 前缀，确保可直接复用已有 D1 数据库。服务端在首次读写时通过 `CREATE TABLE IF NOT EXISTS` 自动初始化，无全局可变请求状态：

```sql
CREATE TABLE IF NOT EXISTS geek_profile_config (
  id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS geek_profile_rate_limits (
  ip_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL DEFAULT 0
);
```

- `geek_profile_config` 使用固定主键 `id = 'main'` 存储单条最新 JSON 配置与 ISO-8601 `updated_at`。
- `geek_profile_rate_limits` 仅保存客户端 IP 的 SHA-256 哈希，用于登录失败限流（10 分钟窗口内连续输错 5 次锁定 10 分钟，返回 `HTTP 429` 与剩余秒数 `retryAfter`）。

---

## 6. 后端 API 契约（`/api/*`）

所有接口均返回 JSON 并附带 `Cache-Control: no-store`。

| 接口 | 方法 | 鉴权 | 行为说明 |
|------|------|------|----------|
| `/api/health` | `GET` | 公开 | 返回 `{ ok: true, hasDb: boolean, hasPassword: boolean }`，用于排查绑定是否生效（绝不泄露任何密钥内容）。 |
| `/api/profile` | `GET` | 公开 | 从 D1 读取 `id='main'`。存在则返回 `{ source: "d1", data, updatedAt }`；不存在或未绑定 D1 返回 `{ source: "default", data: null, updatedAt: null }`。 |
| `/api/auth/status` | `GET` | 公开 | 校验请求 Cookie，返回 `{ authenticated: boolean, configured: boolean, hasDb: boolean, hasPassword: boolean }`。 |
| `/api/auth/login` | `POST` | 公开 | 请求体 `{ password: string }`。校验 `ADMIN_PASSWORD` 已配置 -> 检查 IP 限流 -> 恒定时间比对密码 -> 成功则清除限流记录并下发签名 Cookie（有效期 7 天），返回 `{ ok: true, authenticated: true }`；失败则递增失败次数并返回 `401`（或超限时 `429`）。 |
| `/api/auth/logout` | `POST` | 公开 | 清除会话 Cookie（`Max-Age=0`），返回 `{ ok: true }`。 |
| `/api/profile` | `PUT` | **必须登录** | 校验会话 Cookie 与同源 Origin；限制请求体 ≤ 256 KB；校验并归一化完整 `PROFILE_CONFIG` 对象（过滤非法 URL 协议）；写入 D1 `geek_profile_config`；返回 `{ ok: true, data, updatedAt }`。 |
| `/api/profile` | `DELETE` | **必须登录** | 校验会话 Cookie 与同源 Origin；删除 D1 中 `id='main'` 记录，使站点恢复为 `config.js` 默认内容；返回 `{ ok: true }`。 |

### 安全实现要点
- **恒定时间比对**：将输入密码与 `env.ADMIN_PASSWORD` 分别做 SHA-256 摘要，再通过 `crypto.subtle.timingSafeEqual`（若运行环境不支持则降级为定长逐字节 XOR 累加比较）比对，避免长度与时序侧信道泄露。
- **会话签发与失效**：使用 HMAC-SHA256 签发无状态令牌 `<base64url(payload)>.<base64url(sig)>`，密钥由 `SHA-256((env.SESSION_SECRET || env.ADMIN_PASSWORD) + ":geek-profile-session-v1")` 派生。用户只需配置 `ADMIN_PASSWORD` 即可工作，且修改 `ADMIN_PASSWORD` 后旧会话自动全部失效。
- **Cookie 属性**：`geek_profile_session=<token>; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`（HTTPS 下自动加 `Secure`）。
- **CSRF 防护**：所有写操作（`POST` / `PUT` / `DELETE`）要求 `Content-Type: application/json`，并在请求携带 `Origin` 头时验证其与当前请求 origin 一致。
- **URL 白名单校验**：`avatarUrl`、`website`、`github`、`socials[].url`、`services[].url`、`resume.projects[].url` 仅允许空字符串、`http://`、`https://` 或 `mailto:`，防止存储型 XSS。

---

## 7. 前端交互与编辑器设计

### 7.1 入口与视图融合
- 顶部导航栏右侧或标签组增加 `[3] ./edit 编辑` 按钮（支持快捷键 `3`、URL Hash `#edit` 以及交互终端命令 `edit`）。
- 打印 PDF（`@media print`）时自动隐藏 `#view-edit`，不影响原有 A4 简历导出。
- 页面初始化流程：
  1. 同步读取 `config.js` 立即渲染名片与简历（零白屏闪烁）；
  2. 异步请求 `GET /api/profile`，若 `source === "d1"` 且有数据，与默认配置深合并后平滑刷新名片、简历、提示符与打字机动画（确保重启打字机时清理旧 timer 避免文字交错）。

### 7.2 解锁与全量编辑器
- 进入 `./edit` 视图时请求 `GET /api/auth/status`：
  - 若后端不可用（例如本地双击静态打开）或未配置 `ADMIN_PASSWORD` / `DB`：显示清晰的环境提示，但仍允许用户**本地试用编辑并导出 `config.js` / JSON**（优雅降级）。
  - 若已配置但未登录：展示极客终端风格的密码解锁卡片（支持回车提交、显示错误与限流倒计时提示）。
  - 验证通过后展示完整编辑工作台，顶部状态栏显示：登录状态、上次云端保存时间、未保存修改红点提示、**保存到云端 D1**、**实时预览（切回名片/简历）**、**退出登录**。
- **4 个分 Tab 表单**（采用可折叠/清晰的卡片分组，每条列表项支持“添加 / 上移 / 下移 / 删除”）：
  1. **基础名片 & 终端**：
     - 终端：`user`、`host`、`defaultTheme`（下拉选 emerald/cyan/amber）、`welcomeLines`（多行文本，每行一条）
     - 个人信息：`name`、`handle`、`title`、`tagline`、`location`、`status`、`avatarText`、`avatarUrl`（附实时头像预览）、`email`、`website`、`github`
     - `typingPhrases`（多行文本，每行一句）
     - `specs`（动态键值列表：`key` / `value`）
  2. **站点 & 联系方式**：
     - `services`（动态卡片：`name`、`path`、`desc`、`url`、`tag`、`status`）
     - `socials`（动态卡片：`label`、`value`、`url`、`copyValue`、`icon`）
  3. **完整简历**：
     - `summary`（多行个人简介）
     - `skills`（动态分组：`category` + 逗号/换行分隔的技能标签 `items`）
     - `experience`（动态卡片：`company`、`role`、`period`、`location`、`highlights` 多行要点）
     - `projects`（动态卡片：`name`、`role`、`period`、`tech` 标签、`url`、`description`、`highlights` 多行要点）
     - `education`（动态卡片：`school`、`degree`、`period`、`note`）
  4. **数据备份与重置**：
     - 导出当前配置为 JSON 文件 / 直接导出完整 `config.js` 文件
     - 导入 JSON 文件填充到当前编辑草稿（需用户点击“保存到云端”才正式写入 D1）
     - 一键恢复 `config.js` 默认值（带二次确认，调用 `DELETE /api/profile` 清除云端覆盖并重载默认数据）

### 7.3 草稿预览与未保存提醒
- 在编辑器内修改表单字段时，只更新编辑器草稿状态并标记“有未保存改动”；提供“应用预览（本地暂存）”按钮让用户在未写库前先切回 `./home` / `./resume` 检查视觉效果；点击“保存到云端 D1”后持久化到 D1 并同步刷新整站。
- 在表单输入框聚焦时，屏蔽全局 `1`/`2`/`3`/`/` 快捷键，防止打字时误触切换视图。

---

## 8. 测试与 GitHub 推送计划

- **自动化测试**：使用 Node.js 内置 `node --test` 运行 `tests/api.test.mjs`，内置轻量 D1 模拟实现，覆盖：
  - 首次访问自动建表与默认回退
  - 登录成功签发 Cookie、错误密码 401、连续 5 次输错触发 429 限流、登录成功后清空限流
  - 未登录访问 `PUT`/`DELETE` 返回 401
  - 跨源 Origin / 非 JSON Content-Type 拦截
  - 恶意 `javascript:` URL 拦截与超大请求体 413 拒绝
  - 完整 `PUT -> GET -> DELETE -> GET` 闭环
- **浏览器验证**：本地启动静态服务并在无头/真实浏览器中检查主页、简历、编辑视图、移动端布局与打印样式无报错。
- **GitHub 推送与上线边界**：
  - 在 `d:\JavaDev\IdeaProjects\AI-tools\geek-profile` 初始化 Git 仓库（`main` 分支）并提交代码；
  - 通过 `gh repo create wangrenjin235/geek-profile --public`（若用户希望改为私有可随时调整）创建仓库并推送 `main`；
  - 推送后，由用户按更新后的 `README.md` 在 Cloudflare Pages 控制台导入 `geek-profile` 仓库，并将已有 D1 绑定为 `DB`、配置环境变量 `ADMIN_PASSWORD` 后重试部署即可生效。

---

## 9. 留给实现阶段的细节（Left to the Builder）

- 编辑器表单的具体 CSS 细节（间距、配色变量复用、移动端堆叠断点）。
- `editor.js` 内部 DOM 事件委托与列表重排的具体实现写法。
- `tests/api.test.mjs` 中轻量内存 D1 桩的具体 SQL 语句匹配细节。
