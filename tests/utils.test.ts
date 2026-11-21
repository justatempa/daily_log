import assert from "node:assert/strict";
import test from "node:test";

import { baseUrlIssue } from "@/server/ai/url-safety";
import { maskApiKey } from "@/server/ai/config";
import { DEFAULT_AI_PROMPT, buildPrompt } from "@/server/ai/default-prompt";
import { extractHashtags, parseRichText } from "@/utils/hashtag";

test("AI 接口地址拒绝内网、明文、凭据嵌入", () => {
  delete process.env.AI_ALLOW_HTTP_BASEURL;
  assert.equal(baseUrlIssue("https://api.example.com/v1"), null);

  for (const url of [
    "http://api.example.com/v1",
    "https://localhost/v1",
    "https://api.local/v1",
    "https://api.internal/v1",
    "https://127.0.0.1/v1",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.5/v1",
    "https://192.168.1.2/v1",
    "https://172.16.0.1/v1",
    "https://[::1]/v1",
    "https://user:pass@api.example.com/v1",
    "not-a-url",
  ]) {
    assert.ok(baseUrlIssue(url), `应拒绝不安全的接口地址：${url}`);
  }
});

test("API Key 脱敏不再保留前缀", () => {
  assert.equal(maskApiKey(""), "");
  assert.equal(maskApiKey("short"), "****");
  assert.equal(maskApiKey("abcdefghijkl"), "****");
  assert.equal(maskApiKey("sk-abcdefghijklmnop"), "****mnop");
});

test("提示词用标签包裹日志并补齐缺失占位符", () => {
  const prompt = buildPrompt(DEFAULT_AI_PROMPT, {
    date: "2026-11-11",
    logs: "今天完成了代码审查",
  });
  assert.ok(prompt.includes("<logs>\n今天完成了代码审查\n</logs>"));
  assert.ok(prompt.includes("2026-11-11"));

  const custom = buildPrompt("只总结这些内容：", {
    date: "2026-11-11",
    logs: "内容",
  });
  assert.ok(custom.includes("<logs>\n内容\n</logs>"));
  assert.ok(custom.includes("日期：2026-11-11"));
});

test("hashtag 解析覆盖中文标点与 CJK 扩展汉字", () => {
  const tags = extractHashtags("今天，#工作 完成了（#𠮷野）和 #todo");
  assert.deepEqual(tags, ["工作", "𠮷野", "todo"]);

  const segments = parseRichText("今天，#工作 完成");
  assert.ok(segments.some((segment) => segment.isHashtag && segment.text === "#工作"));
});
