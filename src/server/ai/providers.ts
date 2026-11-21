/**
 * OpenAI 兼容的 Chat Completions 调用封装。
 *
 * 只支持一个提供商一个模型；所有提供商共用同一套请求格式，
 * 地址、Key、模型均来自 AiProvider 配置。
 */

import { baseUrlIssue } from "./url-safety";

export type ChatMessage = {
  role: "system" | "user";
  content: string;
};

export type ProviderConfig = {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
};

export type ChatResult = {
  content: string;
  durationMs: number;
};

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_SUCCESS_BODY_BYTES = 2 * 1024 * 1024;
const MAX_ERROR_BODY_BYTES = 64 * 1024;

/** 把用户填写的接口根地址补全为 /chat/completions 地址 */
export function resolveChatEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("接口地址为空");
  }
  if (/\/chat\/completions$/i.test(trimmed)) {
    return trimmed;
  }
  const lastSegment = trimmed.split("/").pop() ?? "";
  // 已经带了版本段（/v1、/v4、/compatible-mode/v1 等）时只补 /chat/completions
  if (/^v\d(\.\d+)?$/i.test(lastSegment)) {
    return `${trimmed}/chat/completions`;
  }
  return `${trimmed}/v1/chat/completions`;
}

function truncate(text: string, limit: number): string {
  const value = text.trim();
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}…`;
}

/** 流式读取并限制响应体大小，避免恶意/异常上游返回超大内容打满内存。 */
async function readTextWithLimit(response: Response, limit: number): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > limit) {
    if (response.body) await response.body.cancel().catch(() => undefined);
    throw new Error("接口响应过大");
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = "";
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > limit) {
        await reader.cancel();
        throw new Error("接口响应过大");
      }
      result += decoder.decode(value, { stream: true });
    }
    return result + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function extractContent(payload: unknown): string {
  const data = payload as {
    choices?: Array<{
      message?: { content?: unknown };
      text?: unknown;
    }>;
  };
  const first = data?.choices?.[0];
  const raw = first?.message?.content ?? first?.text;
  let content = "";
  if (typeof raw === "string") {
    content = raw;
  } else if (Array.isArray(raw)) {
    content = raw
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const value = (part as { text?: unknown }).text;
          return typeof value === "string" ? value : "";
        }
        return "";
      })
      .join("");
  }
  return content.trim();
}

async function readErrorMessage(response: Response): Promise<string> {
  let body = "";
  try {
    body = await readTextWithLimit(response, MAX_ERROR_BODY_BYTES);
  } catch {
    // 响应过大或读取失败，只保留状态码
  }
  let detail = body;
  try {
    const parsed = JSON.parse(body) as {
      error?: { message?: unknown };
      message?: unknown;
    };
    const message = parsed?.error?.message ?? parsed?.message;
    if (typeof message === "string" && message.trim()) {
      detail = message;
    }
  } catch {
    // 非 JSON，保留原文
  }
  const suffix = detail.trim() ? `：${truncate(detail, 300)}` : "";
  return `HTTP ${response.status}${suffix}`;
}

/**
 * 调用一次 Chat Completions，失败时抛出带可读原因的错误。
 * 超时、网络错误、非 2xx、空回复都会抛错，由上层继续尝试下一个提供商。
 */
export async function callChatCompletion(params: {
  provider: ProviderConfig;
  messages: ChatMessage[];
  temperature?: number;
  timeoutMs?: number;
}): Promise<ChatResult> {
  const { provider } = params;
  const endpoint = resolveChatEndpoint(provider.baseUrl);
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // 即使绕过 tRPC 直接调用（调度器、历史配置），也不允许把 Key POST 到内网/明文地址。
  const issue = baseUrlIssue(endpoint);
  if (issue) {
    throw new Error(`接口地址不安全：${issue}`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${provider.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: provider.model,
          messages: params.messages,
          temperature: params.temperature ?? 0.4,
          stream: false,
        }),
        signal: controller.signal,
        // 禁止跟随重定向，避免 Key 被带到第三方地址。
        redirect: "error",
        cache: "no-store",
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
      }
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`网络请求失败：${reason}`);
    }

    if (!response.ok) {
      throw new Error(await readErrorMessage(response));
    }

    let payload: unknown;
    try {
      const text = await readTextWithLimit(response, MAX_SUCCESS_BODY_BYTES);
      payload = JSON.parse(text) as unknown;
    } catch (error) {
      if (error instanceof Error && error.message === "接口响应过大") throw error;
      throw new Error("接口返回的不是合法 JSON");
    }

    const content = extractContent(payload);
    if (!content) {
      throw new Error("模型返回内容为空");
    }

    return { content, durationMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }
}
