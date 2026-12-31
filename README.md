# 极客暗黑遥测风 · 个人主页 & 在线简历（Cloudflare Pages + D1 全栈版）

零构建、零前端框架依赖（纯 HTML + CSS + JS）+ **Cloudflare Pages Functions + D1** 云端存储，直接推送到 GitHub 导入 Cloudflare Pages 即可上线。

## 核心特性
- **精密遥测 Bento 主页**：
  - **动态星阵 Canvas + 光标聚光灯**：细腻响应指针的星阵节点背景（自动遵守系统 `prefers-reduced-motion`）与卡片聚光灯边框。
  - **非对称 Hero + 实时遥测舱**：SVG 示波器信号轨迹、实时时钟、D1 累计访问量 & 拍手点赞计数（带粒子爆发反馈）。
  - **近期在做（Now）+ SVG 能力雷达**：自动根据简历技能矩阵绘制多维能力雷达图与占比条，`Now` 动态可在 `./edit` 随时更新。
  - **精选项目展柜**：支持按技术栈标签筛选，点击卡片弹出项目架构亮点详情弹窗。
  - **GitHub 实时脉冲**：自动拉取公开仓库数、Followers、Stars、语言分布条与近期活跃仓库（10 分钟本地缓存 + 离线降级）。
  - **D1 访客留言墙**：支持身份标签与防刷限流，站长可在 `./edit` 后台一键删除留言。
  - **全局命令面板（`Ctrl+K` / `⌘K`）**：一键搜索跳转视图、区块、项目、自建站点与配色主题。
- **全量可视化编辑工作台（`[3] ./edit`）**：密码保护（SHA-256 恒定时间比对 + IP 防爆破限流 + HMAC-SHA256 `HttpOnly` Cookie），支持可视化编辑名片、近期动态、站点、联系方式、完整简历、审核访客留言，以及 JSON / `config.js` 导入导出与一键恢复默认。
- **四套配色主题 + 交互终端 + A4 PDF 简历**：支持 `Emerald`（荧光绿）、`Cyan`（极客蓝）、`Amber`（复古琥珀）、`Violet`（赛博紫）；`[2] ./resume` 支持 `Ctrl+P` 一键导出白底黑字 A4 PDF 简历。
- **安全复用现有 Cloudflare D1**：所有表名均带 `geek_profile_` 前缀（`geek_profile_config`、`geek_profile_rate_limits`、`geek_profile_stats`、`geek_profile_guestbook`），首次访问自动建表，不与其他项目冲突。

## 部署到 Cloudflare Pages（3 步上线）

1. **导入仓库**：Cloudflare Pages 导入本仓库，框架预设选 `无`，构建命令与输出目录留空。
2. **绑定 D1 数据库**：Pages 项目 **设置 → 绑定 → 添加 D1 数据库**，变量名填 **`DB`**。
3. **配置管理密码**：Pages 项目 **设置 → 变量和机密 → 添加机密（Secret）**，名称填 **`ADMIN_PASSWORD`**，保存后重试部署即可。
4. **（可选）提升 GitHub 脉冲额度**：GitHub 实时脉冲已通过服务端 `/api/github` + D1 30 分钟持久化缓存代理（断流时自动回退旧缓存），如需彻底避免共享 IP 限流，可在 **变量和机密** 中额外添加一个只读 `GITHUB_TOKEN`（将额度从 60 次/小时提升至 5,000 次/小时）。

## 本地测试

使用 [Bun](https://bun.sh/) 运行后端接口与安全测试（基于内存 SQLite 模拟 D1，零额外依赖）：

```bash
bun test tests/api.test.mjs
```
