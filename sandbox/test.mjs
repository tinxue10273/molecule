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

async function execute(
  markup,
  authorized = true,
  timeoutMs = 45_000,
  checks = undefined,
) {
  const payload = { html: markup };
  if (checks) payload.checks = checks;
  const response = await fetch(`${BASE}/execute`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authorized ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
    body: JSON.stringify(payload),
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
      `<input id="qa-in" aria-label="new item"><button id="qa-btn" type="button" onclick="document.getElementById('out').textContent=document.getElementById('qa-in').value+'|ls='+localStorage.getItem('k')">添加</button><div id="out"></div>`,
    ),
  );
  assert.equal(basic.status, 200);
  assert.equal(basic.data.status, "ok", "ordinary app should pass backend execution");
  assert.equal(basic.data.ok, true);
  assert.equal(basic.data.interactiveElements >= 1, true);
  assert.equal(basic.data.interactions?.[0]?.name, "自动交互探测");
  assert.equal(basic.data.interactions?.[0]?.status, "passed");
  assert.equal(basic.data.interactions?.[0]?.steps.some((step) => step.action === "fill"), true);
  assert.equal(basic.data.screenshotDataUrl.startsWith("data:image/jpeg;base64,"), true);
  console.log("basic execution + auto interaction + screenshot: ok");

  const explicit = await execute(
    html(
      `document.getElementById('qa-btn').addEventListener('click',function(){document.getElementById('qa-out').textContent=document.getElementById('qa-in').value;});`,
      `<input id="qa-in" aria-label="name"><button id="qa-btn" type="button">提交</button><div id="qa-out"></div>`,
    ),
    true,
    45_000,
    [
      {
        name: "提交文本",
        steps: [
          { action: "fill", selector: "#qa-in", value: "QA Journey" },
          { action: "click", selector: "#qa-btn" },
          { action: "expectText", text: "QA Journey" },
        ],
      },
    ],
  );
  assert.equal(explicit.status, 200);
  assert.equal(explicit.data.status, "ok");
  assert.equal(explicit.data.interactions?.length, 1);
  assert.equal(explicit.data.interactions[0].status, "passed");
  assert.equal(explicit.data.interactions[0].steps.length, 3);
  console.log("explicit interaction journey: ok");

  const failedJourney = await execute(
    html(
      `document.getElementById('qa-btn').addEventListener('click',function(){});`,
      `<button id="qa-btn" type="button">提交</button>`,
    ),
    true,
    45_000,
    [
      {
        name: "假定的结果",
        steps: [
          { action: "click", selector: "#qa-btn" },
          { action: "expectText", text: "这个文本不存在" },
        ],
      },
    ],
  );
  assert.equal(failedJourney.status, 200);
  assert.equal(failedJourney.data.status, "qa_failed");
  assert.equal(failedJourney.data.interactions?.[0]?.status, "failed");
  console.log("failed interaction journey reported: ok");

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
