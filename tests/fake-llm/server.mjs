import http from "node:http";

const PLAN = {
  title: "咖啡因追踪",
  tagline: "记录每日咖啡因摄入",
  summary: "一个用来记录饮品和咖啡因摄入量的轻量应用。",
  features: ["记录饮品", "查看今日总量", "本地保存"],
};

const HTML_CREATE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>咖啡因追踪</title>
  <style>
    :root { --ink:#1d1a14; --muted:#716a5c; --paper:#f4efe2; --card:#fffdf7; --line:#e1d8c5; --accent:#e5522d; }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; color:var(--ink); background:radial-gradient(800px 500px at 90% -10%, #f3d6c7, transparent 65%), var(--paper); font-family: ui-sans-serif, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
    main { width:min(560px, 92vw); margin:0 auto; padding:48px 0; }
    h1 { margin:0; font-size:clamp(32px, 6vw, 48px); letter-spacing:-.04em; }
    .lead { margin:10px 0 24px; color:var(--muted); }
    .card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:18px; box-shadow:0 20px 50px -32px rgba(29,26,20,.6); }
    #summary { margin:0 0 14px; font-weight:600; }
    form { display:flex; gap:8px; }
    input { flex:1; min-width:0; border:1px solid var(--line); border-radius:10px; padding:11px 12px; font:inherit; background:#fbf8f0; }
    button { border:0; border-radius:10px; padding:11px 16px; background:var(--ink); color:#fffaf0; font:inherit; font-weight:600; cursor:pointer; }
    button:hover { background:var(--accent); }
    ul { list-style:none; margin:16px 0 0; padding:0; display:grid; gap:8px; }
    li { display:flex; justify-content:space-between; gap:12px; border:1px solid var(--line); background:#fbf8f0; border-radius:10px; padding:10px 12px; }
    .mg { color:var(--muted); font-variant-numeric:tabular-nums; }
    #edit-marker { margin:16px 0 0; color:var(--accent); font-size:13px; }
  </style>
</head>
<body>
  <main>
    <h1>咖啡因追踪</h1>
    <p class="lead">记录今天的每一杯。</p>
    <section class="card">
      <p id="summary">今日摄入：0 mg</p>
      <form id="form">
        <input id="drink" maxlength="30" placeholder="饮品名称" autocomplete="off">
        <button type="submit">添加</button>
      </form>
      <ul id="list"></ul>
    </section>
    <p id="edit-marker" hidden>已更新</p>
  </main>
  <script>
    (function () {
      var KEY = "fake_llm_caffeine_v1";
      var items = null;
      try {
        var saved = JSON.parse(localStorage.getItem(KEY) || "null");
        if (Array.isArray(saved)) items = saved;
      } catch (error) {}
      if (!items) items = [{ name: "美式", mg: 95 }, { name: "拿铁", mg: 150 }];
      var form = document.getElementById("form");
      var drink = document.getElementById("drink");
      var list = document.getElementById("list");
      var summary = document.getElementById("summary");
      function save() {
        try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (error) {}
      }
      function render() {
        var total = 0;
        list.replaceChildren();
        items.forEach(function (item) {
          total += Number(item.mg) || 0;
          var li = document.createElement("li");
          var name = document.createElement("span");
          name.textContent = item.name;
          var mg = document.createElement("span");
          mg.className = "mg";
          mg.textContent = (Number(item.mg) || 0) + " mg";
          li.appendChild(name);
          li.appendChild(mg);
          list.appendChild(li);
        });
        summary.textContent = "今日摄入：" + total + " mg";
      }
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var value = drink.value.trim();
        if (!value) return;
        items.unshift({ name: value, mg: 80 });
        drink.value = "";
        save();
        render();
      });
      render();
    })();
  </script>
</body>
</html>`;

const HTML_EDIT = HTML_CREATE.replace(
  '<p id="edit-marker" hidden>已更新</p>',
  '<p id="edit-marker">已更新</p>',
);

function sseChunk(model, delta, finishReason = null) {
  return `data: ${JSON.stringify({
    id: "chatcmpl-fake",
    object: "chat.completion.chunk",
    created: 1700000000,
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  })}\n\n`;
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A tiny OpenAI-compatible endpoint used to verify the provider integration
 * without an API key. It intentionally returns a fixed plan + a fixed HTML app.
 * It is NOT a substitute for real-model quality testing.
 */
export async function startFakeLlmServer({ port = 0, chunkDelayMs = 2 } = {}) {
  const stats = { requests: 0, planCalls: 0, codeCalls: 0 };

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");

      if (request.method === "GET" && url.pathname === "/health") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ ok: true }));
        return;
      }

      if (
        request.method !== "POST" ||
        !url.pathname.endsWith("/chat/completions")
      ) {
        response.writeHead(404, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: { message: "Not found" } }));
        return;
      }

      const body = JSON.parse((await readBody(request)) || "{}");
      const model = typeof body.model === "string" ? body.model : "fake-model";
      const messagesText = Array.isArray(body.messages)
        ? body.messages.map((message) => String(message.content ?? "")).join("\n")
        : "";
      stats.requests += 1;

      if (body.stream === true) {
        stats.codeCalls += 1;
        const isEdit = messagesText.includes("<current_app>");
        const html = isEdit ? HTML_EDIT : HTML_CREATE;

        response.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        response.write(sseChunk(model, { role: "assistant" }));
        for (let offset = 0; offset < html.length; offset += 160) {
          response.write(
            sseChunk(model, { content: html.slice(offset, offset + 160) }),
          );
          if (chunkDelayMs > 0) await sleep(chunkDelayMs);
        }
        response.write(sseChunk(model, {}, "stop"));
        response.write("data: [DONE]\n\n");
        response.end();
        return;
      }

      stats.planCalls += 1;
      const isEdit = messagesText.includes("This is an EDIT");
      const plan = isEdit ? { ...PLAN, summary: "已更新界面" } : PLAN;
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          id: "chatcmpl-fake-plan",
          object: "chat.completion",
          created: 1700000000,
          model,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: JSON.stringify(plan) },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
        }),
      );
    } catch (error) {
      if (!response.headersSent) {
        response.writeHead(500, { "Content-Type": "application/json" });
      }
      response.end(JSON.stringify({ error: { message: String(error) } }));
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  const actualPort =
    typeof address === "object" && address ? address.port : port;

  return {
    server,
    port: actualPort,
    stats,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
