# 极客暗黑终端风 · 个人名片 & 在线简历（支持 Cloudflare D1 云端可视化编辑）

零构建、零前端框架依赖（纯 HTML + CSS + JS）+ **Cloudflare Pages Functions + D1** 云端存储，直接推送到 GitHub 导入 Cloudflare Pages 即可上线。

## 特性
- **三合一视图**：顶部一键切换 `[1] ./home`（极客名片 + 交互式终端 + 个人站点矩阵）、`[2] ./resume`（完整在线简历，支持直链 `#resume` 发给面试官）、`[3] ./edit`（密码保护的全量可视化编辑工作台）。
- **全量在线可视化编辑**：支持在线修改终端提示符/主题、个人基础信息、头像、打字机文案、Neofetch 参数、站点矩阵、联系方式以及完整简历（简介、技能分组、工作经历、代表项目、教育背景），支持列表增删改与上下排序、保存前本地预览、导出 JSON / `config.js`、导入 JSON 备份与一键恢复默认。
- **Cloudflare D1 云端存储（安全复用现有 D1）**：使用独立前缀表名（`geek_profile_config`、`geek_profile_rate_limits`），首次访问自动建表，无需手动执行 SQL，可直接绑定到你已有的 D1 数据库；未绑定或本地双击打开静态文件时自动优雅回退显示 `config.js` 默认内容。
- **密码保护与安全机制**：基于环境变量 `ADMIN_PASSWORD`，服务端采用 SHA-256 恒定时间比对 + IP 失败次数限流（10 分钟内连续输错 5 次锁定 10 分钟）+ HMAC-SHA256 签名 `HttpOnly; SameSite=Strict` 会话 Cookie + 同源 Origin 校验 + URL 安全协议白名单（防 XSS）。
- **交互式命令行 & 三套主题 & A4 PDF 导出**：支持 `help`、`whoami`、`skills`、`projects`、`sites`、`contact`、`resume`、`edit`、`print`、`theme`、`clear` 及彩蛋 `sudo hire-me`；点击右上角 **PDF** 或 `Ctrl+P` 自动切换为白底黑字商务排版。

## 部署到 Cloudflare Pages（3 步上线）

> 无需构建命令，也无需手动建表；首次访问会自动在你的 D1 数据库中初始化表结构。

### 1. 导入 GitHub 仓库
进入 Cloudflare 控制台 → **Workers 和 Pages** → **创建应用程序** → 切换到 **Pages** → **导入现有 Git 存储库**，选择本仓库：
- **框架预设**：`无`
- **构建命令**：留空
- **构建输出目录**：留空（`/`）
- 点击 **保存并部署**。

### 2. 绑定 Cloudflare D1 数据库
进入 Pages 项目 → **设置** → **绑定** → **添加**：
- 类型选择：**D1 数据库**
- 变量名称填：**`DB`**（必须为大写 `DB`）
- D1 数据库选择你已有的 D1 数据库并保存。

### 3. 配置管理员编辑密码
进入 Pages 项目 → **设置** → **变量和机密** → **添加**：
- 类型选择：**机密（Secret）**
- 变量名称填：**`ADMIN_PASSWORD`**
- 值填写你自己的管理密码（修改此密码后，所有已签发的旧登录态会自动失效）。
- （可选）如需自定义会话签名密钥，可额外添加 `SESSION_SECRET`。
- 保存后，前往 **部署** 页面对最新一次部署点击 `...` → **重试部署**，使绑定和环境变量生效。

### 4. 开始在线编辑
部署完成后：
- 可访问 `https://你的域名/api/health` 确认 `hasDb: true` 且 `hasPassword: true`；
- 点击页面顶部 `[3] ./edit`（或按快捷键 `3` / 终端输入 `edit` / 访问 `#edit`），输入密码即可全量可视化编辑并实时保存到云端 D1。

## 本地测试

使用 [Bun](https://bun.sh/) 运行后端接口与安全测试（基于内存 SQLite 模拟 D1，零额外依赖）：

```bash
bun test tests/api.test.mjs
```
