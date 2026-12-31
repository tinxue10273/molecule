import assert from "node:assert/strict";
import http from "node:http";

/**
 * Integration regression for a running molecule-sandbox service.
 *
 * Usage:
 *   SANDBOX_URL=http://127.0.0.1:4100 SANDBOX_TOKEN=local-dev-token node sandbox/test.mjs
 *
 * It intentionally uses a real Chromium. It scripts a local HTTP target to
 * prove the generated page cannot reach the network, and an infinite-loop
 * document to prove the service enforces its timeout and recovers.
 */

const BASE = (process.env.SANDBOX_URL || "http://127.0.0.1:4100").replace(/\/$/, "");
const TOKEN = process.env.SANDBOX_TOKEN;
const TARGET_PORT = Number(process.env.SANDBOX_TARGET_PORT || 4111);
if (!TOKEN) {
  console.error("SANDBOX_TOKEN is required");
  process.exit(1);
}

let targetHits = 0;
const target = http.createServer((request, response) => {
  targetHits += 1;
  response.writeHead(200, { "Content-Type": "image/gif" });
  response.end("GIF89a");
});
await new Promise((resolve) => target.listen(TARGET_PORT, "127.0.0.1", resolve));

function html(script = "", body = "") {
  return `<!doctype html><html><head><title>Sandbox test</title></head><body>${body}<script>${script}</script></body></html>`;
}

async function execute(markup, authorized = true, timeoutMs = 45_000) {
  const response = await fetch(`${BASE}/execute`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authorized ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
    body: JSON.stringify({ html: markup }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

try {
  const health = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(15_000) });
  assert.equal(health.status, 200, "health endpoint should be public");

  const unauthorized = await execute(html("document.body.textContent='x'"), false);
  assert.equal(unauthorized.status, 401, "missing bearer token must be rejected");

  const basic = await execute(
    html(
      `localStorage.setItem('k','v');document.getElementById('out').textContent='ls='+localStorage.getItem('k');`,
      `<button>Add</button><div id="out"></div>`,
    ),
  );
  assert.equal(basic.status, 200);
  assert.equal(basic.data.status, "ok", "ordinary app should pass backend execution");
  assert.equal(basic.data.ok, true);
  assert.equal(basic.data.interactiveElements >= 1, true);
  assert.equal(basic.data.screenshotDataUrl.startsWith("data:image/jpeg;base64,"), true);
  console.log("basic execution + screenshot: ok");

  const runtime = await execute(html("throw new Error('boom-test');"));
  assert.equal(runtime.status, 200);
  assert.equal(runtime.data.status, "runtime_error");
  assert.equal(runtime.data.ok, false);
  assert.equal(runtime.data.errors.some((item) => item.includes("boom-test")), true);
  console.log("runtime error capture: ok");

  const network = await execute(
    html(
      `fetch('http://127.0.0.1:${TARGET_PORT}/fetch').catch(() => {});`,
      `<img src="http://127.0.0.1:${TARGET_PORT}/pixel" alt="remote">`,
    ),
  );
  assert.equal(network.status, 200);
  assert.equal(network.data.status, "ok");
  assert.equal(targetHits, 0, "external network target must receive zero requests");
  assert.equal(network.data.blockedRequests >= 1, true, "blocked network attempts should be counted");
  console.log("network egress blocked: ok");

  const tooLarge = await execute(`<!doctype html><html><body>${"x".repeat(500_001)}</body></html>`);
  assert.equal(tooLarge.status, 413, "oversized HTML must be rejected");

  const timeout = await execute(html("while(true){}"), true, 60_000);
  assert.equal(timeout.status, 200);
  assert.equal(timeout.data.status, "timeout", "infinite loop must be stopped");
  console.log("infinite loop timeout: ok");

  const afterTimeout = await execute(html("document.body.textContent='recovered';"));
  assert.equal(afterTimeout.status, 200);
  assert.equal(afterTimeout.data.status, "ok", "service must recover after killing a hung page");
  console.log("service recovery: ok");

  console.log("SANDBOX_REGRESSION_OK");
} finally {
  target.close();
}
