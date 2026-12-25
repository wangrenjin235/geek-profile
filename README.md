# 极客暗黑终端风 · 个人名片 & 在线简历（二合一）

纯静态零构建（HTML + CSS + JS），无需 `npm` / `pnpm` / `Vite`，可直接部署到 **Cloudflare Pages** 或 **Cloudflare Workers Static Assets**。

## 特性
- **二合一视图**：顶部一键切换 `[1] ./home`（极客名片 + 交互式终端 + 个人站点矩阵）与 `[2] ./resume`（完整在线简历），支持直链 `#resume` 发给面试官。
- **交互式命令行**：支持 `help`、`whoami`、`skills`、`projects`、`sites`、`contact`、`resume`、`print`、`theme`、`clear` 及彩蛋 `sudo hire-me`，支持 `Tab` 补全与 `↑/↓` 历史记录。
- **三套终端配色**：荧光绿（Emerald）、极客蓝（Cyan）、复古琥珀（Amber），点击右上角或输入 `theme` 一键切换。
- **A4 PDF 导出**：点击右上角 **PDF** 或浏览器 `Ctrl+P`，自动切换为白底黑字商务排版，直接导出可投递的 PDF 简历。

## 如何改成自己的信息
只需编辑 **`config.js`** 一个文件，里面所有字段均有中文注释。

## 部署到 Cloudflare（零构建坑）
1. 在 GitHub 新建一个仓库（例如 `me` 或 `profile`），把本文件夹里的全部文件上传进去。
2. **方式 A（Cloudflare Pages，推荐）**：
   - 创建 Pages -> 导入该 Git 仓库 -> **框架预设**选 `无`，**构建命令**留空，**构建输出目录**留空（`/`）-> 保存并部署。
3. **方式 B（Cloudflare Workers）**：
   - 本目录已自带 `wrangler.jsonc`，即使直接通过 Workers 导入仓库也能零报错部署。
4. 在项目 **自定义域** 里绑定你的域名（例如 `me.你的域名`）。
