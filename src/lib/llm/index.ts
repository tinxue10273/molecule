import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { z } from "zod";
import { getLlmConfig } from "../env";
import { deriveProjectTitle } from "../projects";
import type { Plan, ProjectFile } from "../types";
import { buildCodeMessages, buildPlanMessages } from "./prompts";

export class LlmError extends Error {
  readonly code: "config" | "auth" | "rate_limit" | "bad_request" | "provider" | "aborted";

  constructor(
    message: string,
    code: LlmError["code"],
  ) {
    super(message);
    this.name = "LlmError";
    this.code = code;
  }
}

export type CodeStreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; finishReason: string | null };

export type PlanInput = {
  prompt: string;
  existing?: Plan;
  signal?: AbortSignal;
};

export type CodeInput = {
  prompt: string;
  plan: Plan;
  current?: { plan: Plan; files: ProjectFile[]; html?: string };
  signal?: AbortSignal;
};

const rawPlanSchema = z.object({
  title: z.string().nullish(),
  tagline: z.string().nullish(),
  summary: z.string().nullish(),
  features: z.union([z.array(z.string()), z.string()]).nullish(),
});

function clamp(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join("") : value;
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”‘’「」《》*#\s]+/, "")
    .replace(/["'“”‘’「」《》*#\s]+$/, "");
  return clamp(cleaned, max);
}

function normalizeFeatures(value: unknown): string[] {
  const raw: unknown[] = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[\n,，、;；]/g)
      : [];

  const seen = new Set<string>();
  const features: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const feature = cleanText(item, 60);
    if (!feature || seen.has(feature)) continue;
    seen.add(feature);
    features.push(feature);
    if (features.length >= 6) break;
  }
  return features;
}

function fallbackPlan(input: PlanInput): Plan {
  if (input.existing) {
    return {
      title: input.existing.title || deriveProjectTitle(input.prompt),
      tagline: input.existing.tagline,
      summary: clamp(`根据你的要求更新：${input.prompt.replace(/\s+/g, " ").trim()}`, 500),
      features: input.existing.features,
    };
  }
  return {
    title: deriveProjectTitle(input.prompt),
    tagline: "",
    summary: "根据你的描述生成的应用",
    features: [],
  };
}

function normalizePlan(rawText: string, input: PlanInput): Plan {
  const fallback = fallbackPlan(input);
  const withoutFence = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(withoutFence);
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(withoutFence.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed || typeof parsed !== "object") return fallback;

  const result = rawPlanSchema.safeParse(parsed);
  if (!result.success) return fallback;
  const data = result.data;

  const title = cleanText(data.title, 40) || fallback.title || "未命名应用";
  const tagline = cleanText(data.tagline, 100) || fallback.tagline;
  const summary = cleanText(data.summary, 500) || fallback.summary;
  let features = normalizeFeatures(data.features);
  if (features.length === 0 && input.existing) features = input.existing.features;

  return { title, tagline, summary, features };
}

function mockPlan(input: PlanInput): Plan {
  const title = input.existing?.title || mockTitle(input.prompt);
  return {
    title,
    tagline: input.existing?.tagline || "把你的想法，变成一个能用的应用",
    summary: input.existing
      ? `Mock 模式：已根据「${clamp(input.prompt.replace(/\s+/g, " "), 80)}」更新。`
      : "Mock 模式生成的一个轻量清单应用，用来验证完整的生成、预览与持久化链路。",
    features: input.existing?.features?.length
      ? input.existing.features
      : ["添加与完成条目", "按状态筛选", "自动保存到本地"],
  };
}

function mockTitle(prompt: string): string {
  const candidates: Array<[RegExp, string]> = [
    [/咖啡因|饮品|摄入/, "咖啡因追踪"],
    [/看板|项目|任务/, "项目看板"],
    [/记账|收支|预算/, "极简记账"],
    [/读书|笔记|书/, "读书笔记"],
    [/咖啡店|咖啡馆|官网/, "独立咖啡店官网"],
    [/番茄|专注/, "番茄钟"],
    [/习惯|打卡/, "习惯打卡"],
    [/旅行|行程/, "旅行计划"],
    [/清单|待办/, "今日清单"],
  ];
  for (const [pattern, title] of candidates) {
    if (pattern.test(prompt)) return title;
  }
  return deriveProjectTitle(prompt);
}

function isStatus(error: unknown, status: number): boolean {
  if (typeof error !== "object" || error === null) return false;
  if (!("status" in error)) return false;
  return (error as { status?: unknown }).status === status;
}

function mapLlmError(error: unknown): LlmError {
  if (error instanceof LlmError) return error;
  const name = error instanceof Error ? error.name : "";
  if (name === "AbortError" || name === "APIUserAbortError" || name === "TimeoutError") {
    return new LlmError("生成超时，请重试。", "aborted");
  }
  const status = (() => {
    if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
    const value = (error as { status?: unknown }).status;
    return typeof value === "number" ? value : undefined;
  })();

  if (status === 401 || status === 403) {
    return new LlmError("模型服务鉴权失败，请检查服务端的 API Key 配置。", "auth");
  }
  if (status === 429) {
    return new LlmError("模型服务繁忙，请稍后再试。", "rate_limit");
  }
  if (status === 404) {
    return new LlmError("模型或接口地址不存在，请检查服务端配置。", "bad_request");
  }
  if (status === 400 || status === 422) {
    return new LlmError("模型服务拒绝了本次请求，请稍后重试。", "bad_request");
  }
  return new LlmError("模型服务暂时不可用，请稍后重试。", "provider");
}

function createClient(): { client: OpenAI; config: ReturnType<typeof getLlmConfig> } {
  const config = getLlmConfig();
  if (!config.apiKey) {
    throw new LlmError("服务端还未配置模型密钥。", "config");
  }
  return {
    config,
    client: new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
      maxRetries: 1,
    }),
  };
}

export async function planApp(input: PlanInput): Promise<Plan> {
  const config = getLlmConfig();
  if (config.mock) return mockPlan(input);

  const { client } = createClient();
  const messages = buildPlanMessages(input).map((message) => ({
    role: message.role,
    content: message.content,
  })) as ChatCompletionMessageParam[];

  try {
    const base = {
      model: config.planModel,
      messages,
      temperature: 0.4,
    };

    let response;
    try {
      response = await client.chat.completions.create(
        {
          ...base,
          max_tokens: config.planMaxTokens,
          response_format: { type: "json_object" },
        },
        { signal: input.signal },
      );
    } catch (firstError) {
      if (!isStatus(firstError, 400)) throw firstError;
      try {
        response = await client.chat.completions.create(
          { ...base, max_tokens: config.planMaxTokens },
          { signal: input.signal },
        );
      } catch (secondError) {
        if (!isStatus(secondError, 400)) throw secondError;
        response = await client.chat.completions.create(
          { ...base, max_completion_tokens: config.planMaxTokens },
          { signal: input.signal },
        );
      }
    }

    const content = response.choices[0]?.message?.content ?? "";
    return normalizePlan(content, input);
  } catch (error) {
    throw mapLlmError(error);
  }
}

export async function* streamAppCode(input: CodeInput): AsyncGenerator<CodeStreamEvent> {
  const config = getLlmConfig();
  if (config.mock) {
    const html = buildMockHtml(input.plan, input.prompt);
    for (let index = 0; index < html.length; index += 160) {
      yield { type: "delta", text: html.slice(index, index + 160) };
      await new Promise((resolve) => setTimeout(resolve, 6));
    }
    yield { type: "done", finishReason: "stop" };
    return;
  }

  const { client } = createClient();
  const messages = buildCodeMessages(input).map((message) => ({
    role: message.role,
    content: message.content,
  })) as ChatCompletionMessageParam[];

  try {
    const base = {
      model: config.model,
      messages,
      temperature: 0.7,
      stream: true as const,
    };

    let stream;
    try {
      stream = await client.chat.completions.create(
        { ...base, max_tokens: config.maxTokens },
        { signal: input.signal },
      );
    } catch (firstError) {
      if (!isStatus(firstError, 400)) throw firstError;
      stream = await client.chat.completions.create(
        { ...base, max_completion_tokens: config.maxTokens },
        { signal: input.signal },
      );
    }

    let finishReason: string | null = null;
    for await (const chunk of stream) {
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta?.content;
      if (typeof delta === "string" && delta.length > 0) {
        yield { type: "delta", text: delta };
      }
      if (choice.finish_reason) finishReason = choice.finish_reason;
    }
    yield { type: "done", finishReason };
  } catch (error) {
    throw mapLlmError(error);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildMockHtml(plan: Plan, instruction: string): string {
  const title = escapeHtml(plan.title || "今日清单");
  const tagline = escapeHtml(plan.tagline || "一个轻量的本地待办应用");
  const note = escapeHtml(instruction.replace(/\s+/g, " ").trim());
  const chips = plan.features
    .slice(0, 4)
    .map((feature) => `<span class="chip">${escapeHtml(feature)}</span>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { --ink:#17150f; --muted:#74705f; --paper:#f5f1e6; --card:#fffdf7; --line:#e2dac8; --accent:#e5522d; --lime:#bfd95a; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; background:radial-gradient(900px 500px at 85% -10%, #f3d7c9 0%, transparent 70%), var(--paper); color:var(--ink); font-family: ui-sans-serif, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
  .wrap { width:min(720px, 92vw); margin:0 auto; padding:48px 0 40px; }
  .brand { display:flex; align-items:center; gap:10px; font-size:12px; letter-spacing:.14em; text-transform:uppercase; color:var(--muted); }
  .brand i { width:9px; height:9px; border-radius:50%; background:var(--accent); box-shadow:16px 0 0 var(--lime); margin-right:18px; }
  h1 { font-size:clamp(34px, 6vw, 54px); line-height:1.02; letter-spacing:-.04em; margin:28px 0 12px; }
  .lead { color:var(--muted); font-size:15px; line-height:1.7; margin:0 0 22px; }
  .chips { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:24px; }
  .chip { background:var(--card); border:1px solid var(--line); border-radius:999px; padding:6px 11px; font-size:12px; color:#4a4639; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:18px; box-shadow:0 18px 50px -30px rgba(23,21,15,.5); }
  form { display:flex; gap:10px; }
  input { flex:1; min-width:0; border:1px solid var(--line); background:#fbf8f0; border-radius:12px; padding:12px 14px; font-size:15px; color:var(--ink); outline:none; }
  input:focus { border-color:var(--ink); box-shadow:0 0 0 3px rgba(229,82,45,.15); }
  button { border:0; border-radius:12px; background:var(--ink); color:#fffaf0; font-size:14px; font-weight:600; padding:12px 18px; cursor:pointer; }
  button:hover { background:var(--accent); }
  .bar { display:flex; align-items:center; justify-content:space-between; margin:18px 2px 10px; gap:12px; flex-wrap:wrap; }
  .count { font-size:13px; color:var(--muted); }
  .tabs { display:flex; gap:4px; background:#ede7d8; border-radius:10px; padding:3px; }
  .tabs button { background:transparent; color:var(--muted); font-size:12px; padding:6px 10px; border-radius:8px; }
  .tabs button.on { background:var(--card); color:var(--ink); box-shadow:0 1px 5px rgba(23,21,15,.1); }
  ul { list-style:none; margin:0; padding:0; display:grid; gap:8px; }
  li { display:flex; align-items:center; gap:12px; background:#fbf8f0; border:1px solid var(--line); border-radius:12px; padding:11px 12px; }
  li.done .text { text-decoration:line-through; color:var(--muted); }
  .check { width:20px; height:20px; border-radius:50%; border:1.5px solid #b8b09d; background:transparent; padding:0; flex:none; }
  li.done .check { background:var(--lime); border-color:var(--ink); }
  .text { flex:1; font-size:14px; line-height:1.4; word-break:break-word; }
  .del { background:transparent; color:#b1a999; font-size:18px; line-height:1; padding:4px 6px; }
  .del:hover { color:var(--accent); background:transparent; }
  .empty { text-align:center; color:var(--muted); font-size:14px; padding:26px 0; }
  .foot { margin-top:20px; display:flex; justify-content:space-between; gap:12px; align-items:center; flex-wrap:wrap; color:var(--muted); font-size:11px; }
  .foot a { color:var(--accent); }
  .mock { margin-top:16px; border-top:1px dashed var(--line); padding-top:12px; color:#9a9382; font-size:11px; line-height:1.6; word-break:break-word; }
</style>
</head>
<body data-mock-prompt="${note}">
  <main class="wrap">
    <div class="brand"><i></i>Molecule · 演示模式</div>
    <h1>${title}</h1>
    <p class="lead">${tagline}</p>
    <div class="chips">${chips}</div>
    <section class="card">
      <form id="form">
        <input id="input" maxlength="120" placeholder="写下接下来要做的一件事…" autocomplete="off" aria-label="新条目">
        <button type="submit">添加</button>
      </form>
      <div class="bar">
        <span class="count" id="count"></span>
        <div class="tabs" role="tablist" aria-label="筛选">
          <button type="button" data-filter="all" class="on">全部</button>
          <button type="button" data-filter="active">进行中</button>
          <button type="button" data-filter="done">已完成</button>
        </div>
      </div>
      <ul id="list"></ul>
      <div class="foot"><span>数据保存在浏览器本地</span><span>由 Molecule 生成</span></div>
      <div class="mock">Mock 指令：${note}</div>
    </section>
  </main>
  <script>
    (function () {
      var KEY = "molecule_mock_tasks_v1";
      var seed = [
        { id: 1, text: "给这周定一个清晰的小目标", done: false },
        { id: 2, text: "试一下点击左边的圆点", done: true },
        { id: 3, text: "删除这条，体验本地持久化", done: false }
      ];
      var tasks;
      try {
        var saved = JSON.parse(window.localStorage.getItem(KEY) || "null");
        tasks = Array.isArray(saved) ? saved : seed;
      } catch (error) { tasks = seed; }
      var filter = "all";
      var form = document.getElementById("form");
      var input = document.getElementById("input");
      var list = document.getElementById("list");
      var count = document.getElementById("count");
      var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-filter]"));

      function save() {
        try { window.localStorage.setItem(KEY, JSON.stringify(tasks)); } catch (error) {}
      }
      function render() {
        var visible = tasks.filter(function (task) {
          if (filter === "active") return !task.done;
          if (filter === "done") return task.done;
          return true;
        });
        list.replaceChildren();
        if (visible.length === 0) {
          var empty = document.createElement("li");
          empty.className = "empty";
          empty.textContent = filter === "done" ? "还没有完成的事项。" : "列表是空的，添加一件事开始吧。";
          empty.style.justifyContent = "center";
          list.appendChild(empty);
        }
        visible.forEach(function (task) {
          var li = document.createElement("li");
          li.className = task.done ? "done" : "";
          var button = document.createElement("button");
          button.type = "button";
          button.className = "check";
          button.setAttribute("aria-label", task.done ? "标记为未完成" : "标记为完成");
          button.addEventListener("click", function () { task.done = !task.done; save(); render(); });
          var text = document.createElement("span");
          text.className = "text";
          text.textContent = task.text;
          var del = document.createElement("button");
          del.type = "button";
          del.className = "del";
          del.setAttribute("aria-label", "删除");
          del.textContent = "×";
          del.addEventListener("click", function () {
            tasks = tasks.filter(function (item) { return item.id !== task.id; });
            save();
            render();
          });
          li.appendChild(button);
          li.appendChild(text);
          li.appendChild(del);
          list.appendChild(li);
        });
        var remaining = tasks.filter(function (task) { return !task.done; }).length;
        count.textContent = remaining + " 项待完成 · 共 " + tasks.length + " 项";
      }
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var value = input.value.trim();
        if (!value) return;
        tasks.unshift({ id: Date.now(), text: value, done: false });
        input.value = "";
        save();
        render();
      });
      tabs.forEach(function (tab) {
        tab.addEventListener("click", function () {
          filter = tab.getAttribute("data-filter");
          tabs.forEach(function (item) { item.classList.toggle("on", item === tab); });
          render();
        });
      });
      render();
    })();
  </script>
</body>
</html>`;
}
