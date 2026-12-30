/**
 * ============================================================
 *  个人配置文件（只需修改这里，即可更新整个名片主页与简历）
 * ============================================================
 */
window.PROFILE_CONFIG = {
  // 终端提示符 & 页面元信息
  terminal: {
    user: "wrj",
    host: "dev",
    defaultTheme: "emerald", // 可选: "emerald" (荧光绿) | "cyan" (极客蓝) | "amber" (复古琥珀) | "violet" (赛博紫)
    welcomeLines: [
      "Welcome to wrj@dev — Personal Telemetry Deck & Resume v3.0",
      "输入 `help` 查看可用命令，或按 `Ctrl+K` 打开全局命令面板 / 切换顶部 [2] 简历、[3] 编辑。",
    ],
  },

  // 近期在做（Now 动态模块，可在 ./edit 中随时更新）
  now: {
    updated: "2026.12",
    focus: "构建零运维个人边缘服务矩阵与 AI Agent 提效工作流",
    items: [
      { tag: "构建中", text: "基于 Cloudflare Pages + D1 的极客个人门户与加密聊天室" },
      { tag: "探索中", text: "MCP 协议、多 Agent 协作编排与工程自动化脚本" },
      { tag: "沉淀中", text: "Java 高并发架构实践与边缘计算零成本部署方案" },
    ],
  },

  // 个人基本信息
  profile: {
    name: "王同学",
    handle: "wangrenjin235",
    title: "全栈开发工程师 / AI 应用探索者",
    tagline: "用代码构建轻量、优雅且实用的数字工具。",
    location: "中国 · 上海",
    status: "ONLINE · 可交流合作 / 开放机会",
    avatarText: "W", // 终端像素徽章字母（也可换成图片链接，留空 avatarUrl 则显示字母徽章）
    avatarUrl: "",   // 如需使用头像图片，填入图片 URL（如 https://...）
    email: "hello@example.com",
    website: "https://example.com",
    github: "https://github.com/wangrenjin235",
    typingPhrases: [
      "Full-Stack Engineer · Java / TypeScript / AI",
      "Cloudflare Edge & Serverless Enthusiast",
      "Building fast, minimal, ad-free web tools.",
    ],
    // 顶部 Neofetch 风格系统参数展示
    specs: [
      { key: "ROLE", value: "Java / Full-Stack Developer" },
      { key: "FOCUS", value: "Backend, AI Agents, Edge Computing" },
      { key: "STACK", value: "Java · Spring Boot · Vue/TS · Cloudflare" },
      { key: "EDITOR", value: "IntelliJ IDEA / VS Code" },
      { key: "UPTIME", value: "5+ Years Coding" },
    ],
  },

  // 社交与联系方式
  socials: [
    { label: "GitHub", value: "github.com/wangrenjin235", url: "https://github.com/wangrenjin235", icon: "gh" },
    { label: "Email", value: "hello@example.com", url: "mailto:hello@example.com", copyValue: "hello@example.com", icon: "mail" },
    { label: "Blog", value: "blog.example.com", url: "https://example.com", icon: "globe" },
    { label: "Telegram", value: "@yourhandle", url: "https://t.me/yourhandle", icon: "send" },
  ],

  // 个人名片主页：已部署的个人站点 / 工具入口（可换成你自己的域名）
  services: [
    {
      name: "IT-Tools",
      path: "~/tools",
      desc: "无广告开发与日常在线工具箱（80+ 离线工具）",
      url: "https://tool.example.com",
      tag: "Cloudflare",
      status: "UP",
    },
    {
      name: "Free-Video",
      path: "~/media",
      desc: "轻量个人影音聚合站，极速访问无弹窗",
      url: "https://video.example.com",
      tag: "Pages",
      status: "UP",
    },
    {
      name: "Cloud-Drive",
      path: "~/drive",
      desc: "基于 R2 的私有图床与轻量文件分享站",
      url: "https://img.example.com",
      tag: "R2 Storage",
      status: "UP",
    },
    {
      name: "GitHub Labs",
      path: "~/repos",
      desc: "开源代码、自动化脚本与 AI 工具实验仓库",
      url: "https://github.com/wangrenjin235",
      tag: "Open Source",
      status: "UP",
    },
  ],

  // ======================== 完整简历配置 ========================
  resume: {
    summary:
      "5 年以上后端与全栈研发经验，深耕 Java 生态与现代 Web 应用架构，熟悉高并发服务治理、自动化运维及 AI Agent 工具链落地。热爱折腾边缘计算（Cloudflare Workers / Pages / D1）与开源效率工具，注重工程质量、可维护性与极致的用户体验。",

    // 技能矩阵
    skills: [
      {
        category: "后端与架构",
        items: ["Java", "Spring Boot", "Spring Cloud", "MyBatis-Plus", "MySQL", "Redis", "Kafka", "RESTful API"],
      },
      {
        category: "前端与全栈",
        items: ["TypeScript", "Vue 3", "HTML5 / CSS3", "Vite", "Node.js", "Tailwind CSS"],
      },
      {
        category: "云原生与边缘计算",
        items: ["Docker", "Linux", "Nginx", "GitHub Actions", "Cloudflare Workers / Pages / D1 / R2"],
      },
      {
        category: "AI 与效率工具",
        items: ["LLM API 集成", "Prompt Engineering", "RAG 检索增强", "MCP / Agent 工作流"],
      },
    ],

    // 工作经历
    experience: [
      {
        company: "某科技有限公司",
        role: "高级后端 / 全栈开发工程师",
        period: "2023.06 - 至今",
        location: "上海",
        highlights: [
          "主导核心业务中台服务重构，采用 Spring Boot + Redis 多级缓存与异步削峰方案，核心接口 P99 响应耗时降低 45%。",
          "设计并落地内部 AI 研发提效工具链，集成大模型 API 实现日志智能排障与文档自动生成，团队日均排障时间缩短 35%。",
          "负责 CI/CD 流水线标准化与容器化部署改造，将发布回滚时间从 15 分钟压缩至 2 分钟以内。",
        ],
      },
      {
        company: "某互联网信息服务有限公司",
        role: "Java 开发工程师",
        period: "2021.03 - 2023.05",
        location: "上海",
        highlights: [
          "负责订单与对账系统核心模块研发，优化 MySQL 慢查询与索引结构，支撑大促期间 3 倍流量平稳运行。",
          "参与搭建企业级管理后台前端（Vue 3 + TypeScript），封装通用表格、权限与导出组件，提升页面交付效率。",
          "编写完善的接口文档与自动化集成测试，推动核心服务线上故障率下降 60%。",
        ],
      },
    ],

    // 代表项目
    projects: [
      {
        name: "AI-Tools 智能研发助手平台",
        role: "核心作者",
        period: "2025 - 至今",
        tech: ["Java", "TypeScript", "LLM API", "Agent"],
        url: "https://github.com/wangrenjin235",
        description:
          "面向研发日常高频场景的轻量 AI 工具集合，整合代码辅助分析、自动化脚本编排与多模型路由能力，降低重复劳动。",
        highlights: [
          "支持多模型厂商动态切换与统一鉴权，兼顾响应速度与调用成本。",
          "模块化插件结构，支持快速扩展新的垂直工作流。",
        ],
      },
      {
        name: "EdgeKit · 零成本个人边缘服务矩阵",
        role: "独立设计 & 部署",
        period: "2024 - 至今",
        tech: ["Cloudflare Pages", "Workers", "D1", "R2"],
        url: "https://example.com",
        description:
          "基于 Cloudflare 边缘网络构建的一整套零服务器运维个人数字基础设施，涵盖在线工具箱、私有图床、域名邮箱与终端名片站。",
        highlights: [
          "通过 GitOps 实现提交代码即自动全球分发，月度基础设施成本接近零。",
          "全站纯静态/边缘渲染，国内与海外访问首屏加载均在毫秒级。",
        ],
      },
    ],

    // 教育背景
    education: [
      {
        school: "某某大学",
        degree: "计算机科学与技术 · 本科",
        period: "2017.09 - 2021.06",
        note: "主修数据结构与算法、操作系统、计算机网络、数据库系统原理",
      },
    ],
  },
};
