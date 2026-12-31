# Molecule 安全模型与威胁模型

> 面向 ROOT 笔试评审的补充说明。这里的“生成应用”指模型输出、未经信任的单文件 HTML/CSS/JS。

## 1. 资产与信任边界

| 资产 | 所在位置 | 边界 |
| --- | --- | --- |
| 匿名项目、版本 HTML、应用存储 | Turso / libSQL | Molecule 主站服务端；按匿名 visitor cookie 做所有者校验 |
| 模型 API key | 主站服务端环境变量 | 永不进入客户端、生成应用、沙箱服务或仓库 |
| Turso token | 主站服务端环境变量 | 只给主站；沙箱没有数据库连接 |
| 沙箱执行 token | 两个服务的私有环境变量 | 仅用于主站 → 沙箱的 `/execute` 调用 |
| 生成的 HTML | 数据库、浏览器预览、沙箱 | 不可信输入；不得获得平台同源权限 |
| 分享快照 | 公开页面 | 只暴露已发布版本的 HTML；不暴露所有者、提示词、统计或沙箱报告 |
| 沙箱截图/执行报告 | `sandbox_runs` 表 | 仅所有者可读的 Studio 数据；不进入公开分享响应 |

信任边界：

```text
User Browser
  │  (opaque-origin iframe for generated apps)
  ▼
Molecule Next.js server ──► Turso (projects, versions, storage, sandbox_runs)
  │       │
  │       ├──► LLM provider (key stays server-side)
  │       └──► molecule-sandbox (HTML only, bearer token)
  │                └──► throwaway Chromium + no network + no platform secrets
  ▼
Viewer / Share page (read-only snapshot)
```

匿名 cookie 是当前产品唯一的所有权边界（没有账号系统）。它由服务端生成的 192-bit 随机值组成，`HttpOnly`、`SameSite=Lax`、HTTPS 下 `Secure`，不能由生成应用的 opaque origin 读取。

## 2. 生成应用执行边界

### 2.1 浏览器预览（交互层）

- `iframe sandbox="allow-scripts allow-forms allow-pointer-lock"`，**没有** `allow-same-origin`、`allow-popups`、`allow-popups-to-escape-sandbox`、`allow-downloads`、`allow-modals`。
- 预览响应同时发送 CSP `sandbox` 指令；直接打开预览 URL 时同样是 opaque origin。
- CSP 收紧为：`default-src 'none'`、`connect-src 'none'`、`frame-src 'none'`、`form-action 'none'`、`base-uri 'none'`、`object-src 'none'`；脚本/样式只允许内联与必要的 blob/worker；图片/字体只允许 data/blob。
- `frame-ancestors 'self'`：只允许 Molecule 自己嵌入预览。生成应用不能开弹窗、下载文件或绕过 sandbox 去导航顶层页面。
- `localStorage` / `sessionStorage` 由注入的运行时 shim 代理，通过 `postMessage` 交给父页面；父页面校验 `event.source` 和消息 schema。生成代码拿不到父页面 DOM、cookie 或同源 API。
- 生成应用没有平台 API、数据库或模型 key；外网请求会被 CSP 和网络层拦截。

### 2.2 独立后端执行沙箱（执行/验证层）

独立服务：`sandbox/`，部署为单独的 Docker Web Service。

- **进程隔离**：与 Next.js 主站分成独立服务/容器；它只持有自己的 `SANDBOX_TOKEN`，没有 `LLM_*`、`TURSO_*` 或数据库连接。
- **一次任务一个浏览器**：每个 `/execute` 启动新的 Chromium 进程和 fresh browser context，结束后关闭；不共享 cookie、localStorage、缓存或进程状态。
- **断网**：生成文档从一个被拦截的假 origin 提供；所有其他请求被 `context.route` abort，页面 CSP 再以 `connect-src 'none'`/`img-src data: blob:` 等限制资源加载；对真实外部目标的测试收到 0 次请求。
- **无凭据**：浏览器进程环境过滤掉 `TOKEN`、`SECRET`、`KEY`、`DATABASE`、`TURSO`、`LLM_*` 等变量；生成页不能读取 Node、文件系统或平台环境。
- **资源上限**：请求体最大 1.5 MB、HTML 最大 500k 字符、并发 1、等待队列 2、任务超时（默认 15 秒）、页面加载超时、返回错误/文本/截图长度均截断。超时会强制关闭浏览器，后续任务仍可执行。
- **认证**：`/execute` 需要 bearer token；比较使用 SHA-256 + `timingSafeEqual`；token 不存在时服务拒绝启动；健康检查 `/health` 不暴露内部信息。
- **浏览器沙箱**：默认以 Playwright `chromiumSandbox: true` 启动，并在 Docker 镜像中以非 root 的 `pwuser` 运行；若特定容器内核不支持 Chromium sandbox，可显式设置 `SANDBOX_DISABLE_CHROMIUM_SANDBOX=1`。当前 Render 免费容器宿主不允许 Chromium 的 user-namespace sandbox，因此生产服务显式设置了该兼容开关；此时防护仍包括独立容器、非 root、断网、无平台密钥和每任务一次性浏览器，但浏览器进程级沙箱关闭。该状态在 `render.yaml` 中可见，不应被误读为 Chromium sandbox 已启用。
- **报告**：只返回状态、运行时异常、控制台错误、阻断的请求数、页面标题/文本摘要、交互元素数和服务端截图；不返回完整 HTML、不返回沙箱环境信息。主站将报告写入 `sandbox_runs`，并只通过所有者接口返回。

## 3. 生成与版本链路

### 3.1 生成

- 输入校验：prompt 长度/格式由 zod 限制；只接受 JSON，拒绝非 JSON content-type。
- 模型输出是不可信内容：先抽取并校验完整 HTML（doctype、html/body 闭合、大小上下限），长度/截断/结构不合格直接拒绝。
- 保存版本后，主站将 HTML 发送给独立沙箱执行；沙箱的运行时异常、阻断请求、截图、耗时写入 `sandbox_runs`。浏览器预览仍保留 iframe 隔离。
- 模型 key 只存在主站服务端环境变量和 provider 请求中；日志不打印 key/HTML。
- 公开生成有 per-visitor/per-IP/global 配额、生成超时（plan 45s + build 420s）和输入/输出上限；所有写请求有 Origin 校验。
- 沙箱在生成开始时只发出一个 best-effort 健康唤醒请求，避免免费实例冷启动影响最后执行；唤醒请求不携带 HTML 或凭据。

### 3.2 回滚

- `POST /api/projects/:id/restore` 先校验 visitor cookie、项目所有权和版本是否属于该项目；不能通过构造 versionId 恢复别人的版本。
- 回滚成功后再次把目标版本送进独立后端沙箱执行并记录 `trigger=restore`；回滚不能绕过服务端执行边界。
- 版本 HTML 是不可变快照；发布时只指向某个版本。回滚不会修改已发布快照，除非用户显式再次发布。
- 跨身份回滚/读取/导出/存储/发布的拒绝行为有 E2E 测试覆盖。

### 3.3 发布与分享

- 发布要求已登录的匿名会话、项目所有者和当前版本。
- 发布后再次在沙箱中执行当前版本并记录 `trigger=publish`；分享页只读取已发布的版本 HTML，不返回沙箱报告/截图或所有者信息。
- 分享 token 为 144-bit 随机值；取消发布清空公开版本指针。
- 分享页的 iframe/CSP 与 Studio 预览相同（断网、无同源权限、不可弹窗/下载）。

### 3.4 存储与数据接口

- 项目数据、版本、存储、预览、导出、回滚、发布 API 都先按 visitor cookie 校验项目所有权。
- 写接口要求 `Content-Type: application/json`；现在规则进一步要求非空 `Origin` 且与 Host/X-Forwarded-Host/协议一致；缺失或跨源 Origin 一律 403。生成应用是 opaque/sandboxed origin，不能带父页面 cookie 调用这些接口。
- 存储桥限制：单 key 200 字符、单值 200KB、最多 300 项、整包 200KB；服务端再次校验并以 413 拒绝超限；禁止 `__proto__`、`prototype`、`constructor` 作为 key。
- 响应设置 `Cache-Control: no-store`；预览/导出设置 `X-Content-Type-Options: nosniff`、`Referrer-Policy`、`Permissions-Policy`，预览还有 CSP。
- 生成、存储、回滚、发布不会在 Next.js 主进程中 eval 或执行生成代码。

## 4. 安全测试与证据

- 单元测试：`pnpm verify`（类型检查 + ESLint + Vitest）。覆盖 HTML 抽取/完整性、SSE、预览运行时/转义、Origin 回归、sandbox policy（无 `allow-same-origin`/弹窗/下载、无外网 CSP）、沙箱客户端协议与不可信响应归一化。
- 安全 E2E：`tests/e2e/security.spec.ts`
  - 匿名身份 B 读取/预览/导出/回滚/写存储/发布 A 的项目 → 404；
  - A 的版本和发布状态不被 B 改变；
  - 缺失 Origin 与 `https://evil.example` Origin 的写请求 → 403。
- 全链路 E2E：`tests/e2e/flow.spec.ts`，包含生成、预览、localStorage 持久化、迭代、发布、运行时错误修复、回滚、更新发布、历史版本、分享 CTA 和移动端标签切换。
- `sandbox/` 服务本地回归（启动真实 Chromium 后）验证：未授权 401；正常页面 ok + 截图；抛错页面 `runtime_error`；外网目标收到 0 次请求；死循环在超时后终止且服务能继续处理下一次执行。
- 本地主站 → 沙箱集成实测：生成后 Studio 显示“沙箱通过”，弹窗展示服务端截图；发布和回滚各自生成 `trigger=publish`/`trigger=restore` 的沙箱记录。
- 线上验证（2027-01-01，Render）：真实模型生成 + 后端沙箱执行 `ok`（3.18s，9 个交互元素，0 个运行时异常）；生产 Playwright 验证 storage 持久化、发布分享，真实 v2 后回滚 v1 且分享快照不变、跨匿名身份访问仍 404。Render 宿主不允许 Chromium user-namespace sandbox，生产使用 `SANDBOX_DISABLE_CHROMIUM_SANDBOX=1`；这一降级已在部署配置与残余风险中明确记录。

## 5. 已知残余风险与边界

1. **沙箱不是硬件虚拟化**：它是独立容器 + 一次性 Chromium 进程，适合本笔试 Demo；若变成多租户、面向不可信公开用户的高价值平台，应增加 Firecracker/gVisor/独立节点等硬件或内核级隔离，并用队列/工作池隔离突发负载。
2. **Chromium 沙箱能力依赖容器内核**：当前 Render 生产容器不允许 Chromium 的 user-namespace sandbox，因此显式关闭了进程级 sandbox；生产仍有非 root 容器、断网、无密钥和每任务独立浏览器。该降级已在 `render.yaml` 中记录，本地 Docker 回归在开启 Chromium sandbox 时也通过。若未来迁移到支持 user namespace 的宿主，应移除 `SANDBOX_DISABLE_CHROMIUM_SANDBOX` 并重新验证。
3. **匿名 cookie 就是身份**：清 cookie/换浏览器即失去项目；cookie 被盗则项目可被访问。没有账号体系，也不支持团队权限、审计账户或项目找回。
4. **生成应用不能访问外网**：这是有意限制，可能让依赖远程字体/图片/CDN 的旧版本显示降级，也会阻止生成“连接真实第三方 API”的应用。Builder 提示词已明确要求离线自包含。
5. **后端沙箱只自动验证初始加载/运行时异常并生成截图**，不自动执行所有交互旅程；交互回归依赖浏览器 E2E 和用户预览。后续可增加可配置的交互脚本到沙箱。
6. **免费部署限制**：Render Free 会休眠/冷启动，沙箱和主站都需要等待；沙箱服务中断时，生成仍会保存版本，但报告会标记 `unavailable`，不会假装执行成功。
7. **模型服务与提示词**：prompt 和迭代 HTML 会发给模型 provider；provider 的数据处理不在本平台控制内。生成应用可能生成误导性或低质量 UI，平台只保证它不能拿到平台权限。
8. **截图数据**：沙箱截图以压缩后的 data URL 存在 Turso 的 `sandbox_runs` 中；它可能包含生成应用内的用户数据，访问范围与项目 HTML 一样只给所有者，但仍属于敏感业务数据。

## 6. 明确的非目标

- 不做账号注册/OAuth/团队 RBAC。
- 不执行任意多文件工程构建、服务端后端代码或真实支付。
- 不宣称后端沙箱能替代云厂商的强隔离；它是本 Demo 的独立执行边界和证据链。
- 不把沙箱 token、Turso token、模型 key 放进前端、生成 HTML、仓库或交付压缩包。
