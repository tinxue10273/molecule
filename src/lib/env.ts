export function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export type LlmConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  planModel: string;
  maxTokens: number;
  planMaxTokens: number;
  mock: boolean;
};

export function getLlmConfig(): LlmConfig {
  const model = process.env.LLM_MODEL?.trim() || "deepseek-chat";
  return {
    apiKey: process.env.LLM_API_KEY?.trim() ?? "",
    baseUrl: process.env.LLM_BASE_URL?.trim() || "https://api.deepseek.com",
    model,
    planModel: process.env.LLM_PLAN_MODEL?.trim() || model,
    maxTokens: envInt("LLM_MAX_TOKENS", 8192),
    planMaxTokens: envInt("LLM_PLAN_MAX_TOKENS", 2000),
    mock: process.env.LLM_MOCK === "1",
  };
}

export function isLlmConfigured(): boolean {
  const config = getLlmConfig();
  return config.mock || config.apiKey.length > 0;
}
