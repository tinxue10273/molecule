# Molecule

> 把一个想法，变成能用的应用。

**Molecule** 是一个受 [Atoms](https://atoms.dev) 启发的全栈 AI 应用工作室：用户用一句自然语言描述想法，智能体先理解需求、规划产品，再生成一个完整的单文件 Web 应用；应用在沙箱中即时预览，可以继续对话修改、查看版本、导出 HTML，并发布成可分享的链接。全程无需注册。

> **在线 Demo**：[https://molecule-atoms-demo.onrender.com](https://molecule-atoms-demo.onrender.com)（Render Free；空闲后首次访问可能需约 1 分钟冷启动）  
> **GitHub 源码**：[tinxue10273/molecule](https://github.com/tinxue10273/molecule)

![Molecule 首页](docs/screenshots/home-fold.png)

![Molecule 创作工作台](docs/screenshots/studio.png)

![真实模型生成的“每日咖啡因”应用](docs/screenshots/example-app.png)

> 上面的工作台与应用截图来自真实模型 `deepseek-v4-pro`（OpenAI 兼容接口）的一次运行：首版生成约 165 秒，出现 `Cannot access 'uidCounter' before initialization` 运行时错误；点击「让 AI 修复」后约 75 秒生成 v2，错误消失并恢复完整流程。工作台左侧保留了错误与修复两轮对话。

## 这个项目要回答什么

把一段 prompt 变成 HTML 并不难。真正难的是让它**可靠、可验证、可修改、可分享**：

- 模型输出会带 markdown 围栏、会截断、会缺 HTML 结构 —— 不能直接把不可信文本塞进 iframe。
- 一次生成不够用。用户需要继续改、看到历史、回滚到上一版，而不是每次从零开始。
- 生成的应用如果断电就丢数据，体验就不成立；预览里的 localStorage 必须能保存下来。
- 生成的应用可能报运行时错误。让错误回到智能体、由用户触发修复，比“生成完就不管”更有用。
- 一个公开的 AI Demo 必须控制费用和滥用：输入、输出、频率、超时都要有边界。

Molecule 把一条完整链路做扎实：**需求 → 规划 → 编码 → 校验 → 预览 → 迭代 → 发布**。

## 功能

- **免注册工作台**：匿名 cookie 会话；项目列表、服务端持久化；无登录/注册流程。
- **两阶段智能体**：Planner 把需求整理成产品规格（标题、定位、功能）；Builder 根据规格写出完整 HTML。规划与编码都是真实模型调用。
- **过程可见**：SSE 流式展示规划、编码、校验步骤；代码生成时实时滚动显示内容。
- **沙箱预览**：iframe sandbox + CSP `sandbox` 双重隔离，生成代码永远没有同源权限；支持桌面/手机尺寸切换。
- **应用内数据持久化**：预览里注入 `localStorage` shim，通过 `postMessage` 把数据写回服务端，刷新和切换版本后仍在。
- **运行时错误修复**：捕获未捕获异常和未处理 Promise rejection，在预览上给出错误条，一键把错误发给智能体修复。
- **版本与导出**：每次生成/修改保存为完整版本；可预览历史版本、设为当前版本、下载 HTML、查看源码。
- **发布与分享**：把当前版本发布为只读快照，生成公开分享页；支持更新发布、取消发布；分享页带“用这个想法开始”回到工作台。
- **工程与安全**：同源 JSON API、Origin 校验、CSRF 防护、输入/输出上限、频率限制、超时、隔离的预览 CSP。

## 体验路径

1. 在首页输入一个想法，或从“灵感”里选一个模板。
2. 进入工作台后看到规划、编写、校验逐步完成；右侧预览实时出现生成的应用。
3. 在预览里添加/修改数据，刷新预览，数据仍在。
4. 在左侧继续对话修改，例如“换一个视觉风格”“加上导出按钮”。
5. 打开代码视图或版本历史；预览任意历史版本、恢复它。
6. 发布当前版本，打开发布页，把链接发给别人。
7. 如果预览里出现运行时错误，点“让 AI 修复”，观察新一轮迭代。

## 架构

```mermaid
flowchart LR
  B["Browser (Home / Studio)"] -->|"REST + SSE"| N["Next.js App Router"]
  N --> DB[("libSQL / Turso")]
  N --> PL["Planner LLM"]
  N --> BL["Builder LLM"]
  N -->|"raw HTML + runtime"| P["Preview route"]
  P --> IF["Sandboxed iframe"]
  IF -.->|"postMessage: storage / runtime errors"| B
  B -->|"PUT storage"| N
  N -->|"published snapshot"| S["Public share page"]
  S --> IF2["Sandboxed iframe (no persistence)"]
```

**栈**

- Next.js 16 App Router + React 19 + TypeScript
- Tailwind CSS 4 + 原生 CSS 变量
- libSQL：本地文件 / Turso（serverless）
- OpenAI 兼容 Chat Completions（DeepSeek / OpenAI / OpenRouter 等）
- Vitest（单测）+ Playwright（E2E）
- Vercel + Turso 作为推荐部署

**目录**

```text
src/app/                      页面与 Route Handlers
  page.tsx                    首页
  p/[id]/page.tsx             匿名工作台
  s/[token]/page.tsx          公开分享页
  api/...                     项目、生成、预览、发布、存储、导出
src/components/               首页、工作台、弹窗
src/lib/                      数据层、LLM、HTML 校验、预览运行时、会话、限额
tests/unit/                   单元测试
tests/e2e/                    全链路 Playwright 测试
```

### 生成链路

1. 首页 `POST /api/projects` 创建项目（只保存初始需求与匿名 visitor id）。
2. 工作台自动调用 `POST /api/projects/:id/generate`，响应是 SSE。
3. **Plan**：Planner 返回 JSON 规格（`title` / `tagline` / `summary` / `features`）。如果服务商不支持 JSON mode，会自动退化为普通文本再解析；计划失败时降级为轻量 fallback，不阻断生成。
4. **Build**：Builder 拿到规格；如果是修改，还会拿到当前版本的完整 HTML 和旧规格。服务端以约 80ms / 400 字符的批次转发 token，客户端实时显示代码尾巴。
5. **Validate**：从模型输出提取 HTML（兼容围栏、前后说明文字），要求完整 `<!DOCTYPE html>…</html>`、有 `<body>`、长度在上下限内；截断/过短会被拒绝并返回可重试错误。
6. **Save**：校验通过后写入完整 HTML 版本，更新项目 `current_version_id`、标题和定位，最后发送 `done`。

生成路由声明了 `maxDuration = 480`，内部超时为 Plan 45s / Build 420s。当前 Render 部署允许长请求，足以覆盖五子棋等更复杂的生成；若回到 Vercel Hobby 备选，需要把超时收回到 300s 内或升级 Pro。

### 预览隔离与数据桥

生成的 HTML 来自模型，被视为不可信内容：

- iframe 使用 `sandbox="allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock"`，**没有** `allow-same-origin`。
- 预览响应同时带 CSP `sandbox` 指令。即使有人直接打开预览 URL，文档仍然是 opaque origin，无法访问 Molecule 的 cookie 或 API。
- CSP 约束脚本、样式、图片、字体、连接目标；`frame-ancestors 'self'` 只允许 Molecule 自己嵌入。
- 注入的运行时脚本会：
  - 用内存 Map 实现 `localStorage` / `sessionStorage`（sandbox 下原生 storage 会抛 SecurityError）；
  - 把本地修改通过 `postMessage` 发给父页面，父页面做 schema 校验后 `PUT /api/projects/:id/storage`；
  - 捕获 `error` / `unhandledrejection` 并转发，父页面只接受来自当前 iframe 的消息。
- 数据桥有双向上限：单 key 200 字符、单值 200KB、最多 300 项、整包 200KB；服务端再次校验并以 413 拒绝超限。
- API 的写请求使用 JSON + `Origin` 与 Host 比对；生成应用的 opaque origin 即使发请求也无法通过同源校验。Origin 校验不依赖 `request.nextUrl.origin`（Next 在本地可能把它解析为 `localhost`，而浏览器用的是 `127.0.0.1`；这个坑由 E2E 暴露并修复）。

### 数据模型（libSQL/SQLite）

- `projects`：`id`、`visitor_id`、`title`、`tagline`、`initial_prompt`、`current_version_id`、`share_token`、`published_version_id`、`published_at`、`created_at`、`updated_at`
- `versions`：`id`、`project_id`、`number`、`prompt`、`title`、`tagline`、`summary`、`features`(JSON)、`html`、`model`、`created_at`；`(project_id, number)` 唯一
- `project_storage`：每个项目的应用数据快照（JSON 字符串）
- `usage_counters`：按小时/天的 visitor、IP hash、全局生成计数

所有者校验按 `visitor_id` 做过滤；没有账号系统，匿名会话就是所有权边界。

## 关键取舍

| 决定 | 替代方案 | 为什么 |
| --- | --- | --- |
| 生成应用限定为**单文件 HTML/CSS/JS** | 多文件 React 工程 + 构建 | 预览最可靠、可以直接导出和托管；在 6–8h 的范围内优先把完整链路做扎实。多文件和真实后端生成放在路线图。 |
| **两阶段** Planner + Builder | 全自动多智能体团队 / 单次大 prompt | 两阶段足够产生“智能体工作过程可见”的真实体验，同时延迟和费用可控；每阶段职责清晰、可替换模型。 |
| 每次修改返回**完整新版 HTML** | 基于 diff/patch 的局部修改 | 对模型更稳定，版本天然是不可变快照；代价是 token 更多，用版本历史和上限控制。 |
| **匿名 cookie** 会话 | 注册登录 / OAuth | 题目明确不要求注册；降低体验摩擦。代价是清 cookie 后无法找回项目。 |
| **快照发布** | 链接永远跟随最新版 | 用户可以继续改草稿，不必担心半成品直接对外；更新发布是显式动作，分享链接保持不变。 |
| 生成应用内数据走 **postMessage 桥** | iframe 加 `allow-same-origin` | 后者会让生成代码拿到 Molecule 的同源权限，风险大。桥接多写几十行，换来真正的隔离。 |
| 运行时错误由**用户一键修复** | 后台自动循环修复 | 避免无限消耗 token / 死循环；用户明确知道什么时候发生了修复。 |
| libSQL / Turso | Postgres 或文件 SQLite | 本地文件可零配置开发，Turso 又适用于 serverless；SQLite 方言足够这个 Demo 使用。 |
| 不接入 Atoms API，自己实现生成链路 | 直接包装 Atoms | 笔试要求展示从产品到工程的判断，而不是调用别人。Molecule 是独立实现，只是灵感来自 Atoms。 |

**明确没做（v1 非目标）**：账号/团队/权限、多文件工程与后端代码生成、生成应用自定义域名、真实第三方 API 集成、支付/计费、自动浏览器级测试闭环。

## 本地运行

环境：Node ≥ 20.9（推荐 24+）、pnpm 11。仓库声明了 `packageManager: pnpm@11.28.5`。

```bash
pnpm install
cp .env.example .env.local
```

在 `.env.local` 中填模型配置：

```bash
LLM_API_KEY=...
LLM_BASE_URL=https://api.deepseek.com   # 或 https://api.openai.com/v1 等
LLM_MODEL=deepseek-chat
```

> 若使用 `deepseek-v4-pro` 这类默认开启思考模式的推理模型，思考 token 会占用输出预算：真实验收时使用了 `LLM_MAX_TOKENS=32768`；规划预算默认 `LLM_PLAN_MAX_TOKENS=2000`。这些都只是上限，不会强制消耗 token。

然后：

```bash
pnpm dev
```

打开 http://localhost:3000 。不配置模型也可以体验 UI：

```bash
LLM_MOCK=1 pnpm dev
```

Mock 模式会使用确定性的规划/代码，不调用外部模型，用于本地 UI 开发和自动化测试。

生产构建（本地长时服务、使用本地 SQLite 文件）：

```bash
pnpm build
ALLOW_LOCAL_DB=1 pnpm start
```

> `ALLOW_LOCAL_DB` 只是为了允许生产模式下使用本地文件数据库；线上部署请使用 Turso，并且**不要**设置这个变量。

## 测试

```bash
pnpm verify        # typecheck + lint + 34 个单元测试
pnpm test          # 只跑单元测试
pnpm test:e2e      # 生产构建 + 独立测试库 + Playwright 全链路（Mock 模式）
pnpm test:provider # 用本地 Fake Provider 验证真实 LLM SDK 路径，不需要 API key
```

- 单测覆盖 HTML 抽取/完整性校验、SSE 增量解析（含单字节切分、CRLF、坏帧）、预览运行时注入与转义、**同源 Origin 校验（含 127.0.0.1 / nextUrl=localhost 回归）**、时间与字节格式化。
- E2E 在 Mock 模式、单独的 `.data/e2e.db` 上运行，覆盖：新建 → 自动生成 → 预览 → localStorage 持久化 → 迭代 → 整页刷新恢复 → 发布 → 分享页 → 运行时错误捕获 → AI 修复 → 导出 → 更新发布 → 历史版本预览与回滚 → 分享页 CTA 预填 → 移动端标签切换。
- E2E 默认使用本机 Google Chrome（Playwright `channel: "chrome"`）。
- `pnpm test:provider` 会在本地启动一个 Fake OpenAI-compatible 服务，实际走一遍 `openai` SDK 的规划 JSON 调用、流式代码生成、编辑调用、预览存储桥和整页刷新恢复，不消耗真实 API。它用于验证协议/集成层，不代表真实模型质量。脚本会运行 `next build`，在 3200 端口启动应用并使用独立的 `.data/fake-llm.db`，同样需要本机 Chrome。
- 真实模型链路已用 DeepSeek V4 Pro 手工验收（记录见下）；自动化测试仍故意使用 mock，避免 CI/本地测试依赖外部模型、产生费用或不稳定。

### 真实模型验收（2026-12-27）

- 模型：`deepseek-v4-pro`，OpenAI 兼容接口。模型默认开启思考模式，推理 token 计入输出预算。
- v1 生成：约 165 秒；Planner 标题为「每日咖啡因」；输出约 24k 字符、711 行 HTML。
- v1 在真实浏览器里出现了 `Uncaught ReferenceError: Cannot access 'uidCounter' before initialization`，被预览运行时捕获并显示错误条。
- 点击「让 AI 修复」后约 75 秒生成 v2：错误消失，9 个快速添加模板、历史记录和累计总量全部恢复（截图见上）。
- 这次真实失败促使我们补充 Builder 的初始化顺序规则（避免 TDZ），并给预览加上 6 秒加载兜底，防止远程字体等资源阻塞 `load` 事件。
- 自动化测试仍使用 mock；真实模型验收未纳入 CI，避免外部依赖、费用和延迟。

### 线上部署验收（Render + Turso，2026-12-27）

- 线上服务：https://molecule-atoms-demo.onrender.com（Render Free，Singapore）。
- `/api/health` 返回 `ok=true, database=true, llmConfigured=true, mock=false`，生产模式确认真实模型 + Turso。
- 在 Render 线上用真实模型生成「简易待办清单」：创建项目返回 HTTP 201，首版耗时约 168 秒，预览正常，未检测到运行时错误。
- 在生成的应用中新增待办后，存储桥 `PUT /storage` 返回 200；整页刷新后数据仍在。发布后公开分享页可正常访问。
- 线上示例分享页：https://molecule-atoms-demo.onrender.com/s/hpHtdUx3CKZe4HIkmqKQ_Lmu 。
- 复杂应用回归：五子棋请求在旧的 Builder 210s 超时下连续失败；把 Build 超时提高到 420s 并部署后，同一 prompt 生成成功（22,237 字符，354 秒），225 格棋盘落子/悔棋交互通过。
- Render 免费实例空闲 15 分钟后休眠，首次请求约 1 分钟冷启动；HTTP 响应最长约 100 分钟，足以容纳真实生成与修复。

## 部署

### Render + Turso（推荐，当前环境使用）

当前线上 Demo 即运行在 Render Free + Turso（Singapore）；下面保留从零复现的步骤。

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/tinxue10273/molecule)

- 仓库根目录的 `render.yaml` 已包含构建/启动命令和非敏感环境变量；Blueprint 表单只会要求填 3 个 secret：`LLM_API_KEY`（你提供的 DeepSeek key）、`TURSO_DATABASE_URL`、`TURSO_AUTH_TOKEN`。
- 免费 Web Service 空闲 15 分钟后会休眠，下一次访问约需 1 分钟冷启动；HTTP 响应最长约 100 分钟，足够当前真实生成（约 165 秒）和一次修复（约 75 秒）。
- 如果 Deploy 按钮没有自动识别 Blueprint：Render Dashboard → Blueprints → New Blueprint Instance，选择 `tinxue10273/molecule`。
- 需要先准备一个 Turso 数据库，创建命令见下方 Vercel 小节第 1 步。

### Vercel + Turso（备选）

1. 在 Turso 创建数据库并拿到 URL / token：

   ```bash
   turso auth login
   turso db create molecule
   turso db show molecule --url
   turso db tokens create molecule
   ```

2. 在 Vercel 导入 GitHub 仓库，配置环境变量：

   ```text
   LLM_API_KEY=...
   LLM_BASE_URL=https://api.deepseek.com
   LLM_MODEL=deepseek-chat
   TURSO_DATABASE_URL=libsql://...
   TURSO_AUTH_TOKEN=...
   ```

   如需顶部导航显示 GitHub 链接，再设置 `NEXT_PUBLIC_REPO_URL`（构建前设置）。

3. 部署。构建命令 `pnpm build`，启动命令 `pnpm start`；本仓库使用 Node runtime（Turso 与 OpenAI SDK 不支持 Edge）。

Vercel Hobby 的 Fluid Compute 默认/最大函数时长为 300s（[Vercel Functions Limits](https://vercel.com/docs/functions/limitations)）。当前代码为 Render 的长请求放宽到 `maxDuration = 480`、内部 Plan 45s / Build 420s；部署到 Vercel Hobby 时需要调低并接受更短的生成窗口，或使用 Pro。

## AI 使用说明

这个项目是在 AI 编程代理（DeepSeek Harness）协助下完成的。按题目要求如实说明：

- AI 编程代理完成了：工程脚手架、数据层/API/前端/预览运行时的实现、测试与文档草稿。
- 作者负责：提出任务、确定产品范围和关键取舍、选择模型与部署方式、配置环境、人工验收与最终提交。
- 不是“AI 生成一次就交付”：关键链路经过 TypeScript、ESLint、34 个单测、生产构建和 Playwright 端到端测试；E2E 暴露的同源校验误判、存储桥空数据等问题已修复。
- 运行时也使用 AI：Planner 把需求变成规格，Builder 把规格 + 现有代码变成完整 HTML；两者都走可替换的 OpenAI 兼容接口。
- 模型输出不被信任：抽取、结构校验、长度上限、iframe 隔离、运行时错误捕获都是独立的工程层。

## 已知限制与下一步

- 生成应用限定在单文件、纯前端、无真实后端/登录/支付的场景。复杂产品（多页面、多用户、真实 API、数据库）需要下一阶段的构建系统与运行环境。
- 匿名项目绑定 cookie；换浏览器/清 cookie 后无法恢复（分享页仍可访问已发布快照）。
- 公开分享页展示的是发布时快照；访客侧的 localStorage 交互不会写回作者的数据（作者预览侧会持久化）。
- 生成/修复是用户触发的；没有后台自动评分或真实浏览器中的自动 QA 循环。
- 真实模型输出可能被截断或超过时长限制，当前以可重试错误呈现；后续可以做自动续写/分段生成和自动修复。
- 真实模型首版仍可能生成带运行时 bug 的代码。当前靠运行时捕获 + 用户触发的「让 AI 修复」兜底；加入防 TDZ 规则后，仍需要更多真实评测样本来衡量首版成功率。
- 生成性能受模型影响，实测约 2–3 分钟（含思考）；Preview 只在完整 HTML 通过校验后出现，而不是流式渲染半成品。
- 下一步优先级：多文件/React 项目与构建、应用模板与 Showcase、真实模型路由与失败重试策略、团队与权限、生成应用的一键部署、浏览器级自动 QA。

## 灵感与独立性

Molecule 是一个独立完成的 Vibe Coding 笔试作品，灵感来自 [Atoms](https://atoms.dev)。它是独立实现，不是 Atoms 官方产品，也没有使用 Atoms 的 API 或代码。
