# molecule-sandbox

Molecule 的独立后端执行沙箱：只接收 HTML，在一次性 Chromium 容器中执行，并返回运行时异常、阻断的外部请求数、交互元素数、页面标题与截图。它没有数据库连接，也没有模型 API key。

## Contract

- `GET /health` → `{ ok: true, service, version, uptimeSeconds }`（公开，仅用于唤醒/存活探测）
- `POST /execute`（需要 `Authorization: Bearer $SANDBOX_TOKEN`）
  - 请求：`{ html: string }`（HTML ≤ 500k 字符，请求体 ≤ 1.5MB）
  - 响应：`{ status: "ok" | "runtime_error" | "timeout", ok, errors, consoleErrors, blockedRequests, durationMs, title, previewText, interactiveElements, screenshotDataUrl }`
  - 并发 1，队列 2；默认任务超时 15s；超时会关闭浏览器并在下一次请求时重建。
  - 返回截图是 1280×800 JPEG data URL，超过上限会省略。
- 生成文档从被拦截的假 origin 提供；其余请求全部 abort，页面再应用严格 CSP。浏览器进程环境会过滤 token/secret/key/database 类变量。

## Build / run

```bash
docker build -t molecule-sandbox ./sandbox
docker run --rm -p 4100:10000 -e SANDBOX_TOKEN=local-dev-token molecule-sandbox
```

主站环境：

```bash
SANDBOX_URL=http://127.0.0.1:4100
SANDBOX_TOKEN=local-dev-token
```

本地 E2E 可以不带沙箱运行，此时报告会明确标记 `skipped`；生产部署需要独立部署该服务并配置两端一致的 token。

## Regression

```bash
SANDBOX_URL=http://127.0.0.1:4100 SANDBOX_TOKEN=local-dev-token node sandbox/test.mjs
```

测试覆盖：未授权 401、正常执行 + localStorage + 截图、运行时异常、外网请求（本地目标收到 0 次请求）、超大 HTML 拒绝、死循环超时、超时后服务恢复。

## Security notes

- 默认使用 Playwright 的 `chromiumSandbox: true`，Docker 中以非 root `pwuser` 运行。
- 若宿主内核限制 user namespace 导致 Chromium sandbox 无法启动，可显式设置 `SANDBOX_DISABLE_CHROMIUM_SANDBOX=1`；这会降低浏览器进程级沙箱，但仍保留独立容器、断网、无平台密钥和每任务独立浏览器。当前 Render 生产环境需要该兼容开关（见仓库 `render.yaml`）；本地 Docker 回归可以在开启 Chromium sandbox 时通过。
- 这不是 Firecracker/gVisor 级硬件隔离。完整威胁模型见 [../docs/SECURITY.md](../docs/SECURITY.md)。
