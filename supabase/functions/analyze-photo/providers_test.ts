// provider 별 응답 해석 테스트 (가짜 SDK 클라이언트, 네트워크 없음).
import { assertEquals } from "@std/assert";
import type Anthropic from "@anthropic-ai/sdk";
import type { GoogleGenAI } from "@google/genai";
import type OpenAI from "openai";
import { createClaudeProvider } from "./providers/claude.ts";
import { createGeminiProvider, geminiResponseSchema } from "./providers/gemini.ts";
import { createOpenAIProvider } from "./providers/openai.ts";
import { validateOutput } from "./providers/types.ts";
import { sampleOutput } from "./test_fixtures.ts";

const IMAGE = { base64: "AAAA", mediaType: "image/jpeg" as const };

function fakeClaude(response: unknown) {
  return { beta: { messages: { parse: () => Promise.resolve(response) } } } as unknown as Anthropic;
}
function fakeGemini(response: unknown, seen: unknown[] = []) {
  return {
    models: {
      generateContent: (req: unknown) => {
        seen.push(req);
        return Promise.resolve(response);
      },
    },
  } as unknown as GoogleGenAI;
}
function fakeOpenAI(response: unknown) {
  return { responses: { parse: () => Promise.resolve(response) } } as unknown as OpenAI;
}

Deno.test("validateOutput: JSON 문자열·객체를 검증하고, 깨진 응답은 invalid", () => {
  const usage = { inputTokens: 1, outputTokens: 2 };
  assertEquals(validateOutput(JSON.stringify(sampleOutput()), usage).kind, "ok");
  assertEquals(validateOutput(sampleOutput(), usage).kind, "ok");
  assertEquals(validateOutput("{not json", usage).kind, "invalid");
  assertEquals(validateOutput(null, usage).kind, "invalid");
  assertEquals(validateOutput({ ...sampleOutput(), primary_emotion: "SAD" }, usage).kind, "invalid");
});

Deno.test("claude: 결과·사용량을 돌려주고 refusal 은 refused", async () => {
  const usage = { input_tokens: 3000, output_tokens: 500 };
  const ok = await createClaudeProvider(
    fakeClaude({ stop_reason: "end_turn", parsed_output: sampleOutput(), usage }),
    "claude-x",
  ).analyze(IMAGE);
  assertEquals(ok, { kind: "ok", output: sampleOutput(), usage: { inputTokens: 3000, outputTokens: 500 } });

  const refused = await createClaudeProvider(
    fakeClaude({ stop_reason: "refusal", parsed_output: null, usage }),
    "claude-x",
  ).analyze(IMAGE);
  assertEquals(refused.kind, "refused");

  const invalid = await createClaudeProvider(
    fakeClaude({ stop_reason: "end_turn", parsed_output: null, usage }),
    "claude-x",
  ).analyze(IMAGE);
  assertEquals(invalid.kind, "invalid");
});

Deno.test("gemini: 생각 토큰을 출력 토큰에 합치고, 안전 차단은 refused", async () => {
  const seen: unknown[] = [];
  const ok = await createGeminiProvider(
    fakeGemini({
      text: JSON.stringify(sampleOutput()),
      candidates: [{ finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, thoughtsTokenCount: 200 },
    }, seen),
    "gemini-x",
  ).analyze(IMAGE);
  assertEquals(ok, { kind: "ok", output: sampleOutput(), usage: { inputTokens: 1200, outputTokens: 500 } });
  const config = (seen[0] as { config: Record<string, unknown> }).config;
  assertEquals(config.responseMimeType, "application/json");
  assertEquals("thinkingConfig" in config, false); // 지정하지 않으면 모델 기본값

  const blocked = await createGeminiProvider(
    fakeGemini({ promptFeedback: { blockReason: "SAFETY" }, usageMetadata: {} }),
    "gemini-x",
  ).analyze(IMAGE);
  assertEquals(blocked.kind, "refused");

  const safety = await createGeminiProvider(
    fakeGemini({ text: "", candidates: [{ finishReason: "SAFETY" }], usageMetadata: {} }),
    "gemini-x",
  ).analyze(IMAGE);
  assertEquals(safety.kind, "refused");

  const truncated = await createGeminiProvider(
    fakeGemini({ text: '{"is_pet": tr', candidates: [{ finishReason: "MAX_TOKENS" }], usageMetadata: {} }),
    "gemini-x",
  ).analyze(IMAGE);
  assertEquals(truncated.kind, "invalid");
});

Deno.test("gemini: 응답 스키마에 감정 7개가 모두 있고 $schema 키는 없음", () => {
  const schema = geminiResponseSchema() as { properties: Record<string, { enum?: string[] }> };
  assertEquals("$schema" in schema, false);
  assertEquals(schema.properties.primary_emotion.enum?.length, 7);
});

Deno.test("openai: output_parsed 를 검증하고, refusal 콘텐츠는 refused", async () => {
  const usage = { input_tokens: 900, output_tokens: 400 };
  const ok = await createOpenAIProvider(
    fakeOpenAI({
      output: [{ type: "message", content: [{ type: "output_text", text: "{}" }] }],
      output_parsed: sampleOutput(),
      usage,
    }),
    "gpt-x",
  ).analyze(IMAGE);
  assertEquals(ok, { kind: "ok", output: sampleOutput(), usage: { inputTokens: 900, outputTokens: 400 } });

  const refused = await createOpenAIProvider(
    fakeOpenAI({
      output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }],
      output_parsed: null,
      usage,
    }),
    "gpt-x",
  ).analyze(IMAGE);
  assertEquals(refused.kind, "refused");
});
