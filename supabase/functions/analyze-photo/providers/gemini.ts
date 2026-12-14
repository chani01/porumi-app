// Gemini provider (@google/genai). 유료 키만 쓸 것 — 무료 구간 데이터는 Google 제품 개선에 쓰일 수 있다.
import { BlockedReason, FinishReason, type GoogleGenAI, type ThinkingLevel } from "@google/genai";
import { z } from "zod";
import { AnalysisSchema, SYSTEM_PROMPT, USER_PROMPT } from "../analysis.ts";
import { type Provider, type Usage, validateOutput } from "./types.ts";

/** 안전 정책 때문에 답이 막힌 것으로 보는 종료 사유 */
const REFUSAL_FINISH = new Set<string>([
  FinishReason.SAFETY,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.BLOCKLIST,
  FinishReason.SPII,
]);

/** Gemini 의 responseJsonSchema 로 보낼 JSON Schema ($schema 키는 뺀다) */
export function geminiResponseSchema(): Record<string, unknown> {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(AnalysisSchema) as Record<string, unknown>;
  return schema;
}

export function createGeminiProvider(
  client: GoogleGenAI,
  model: string,
  opts: { thinkingLevel?: ThinkingLevel } = {},
): Provider {
  return {
    name: "gemini",
    model,
    async analyze({ base64, mediaType }) {
      const response = await client.models.generateContent({
        model,
        contents: [{
          role: "user",
          parts: [{ inlineData: { mimeType: mediaType, data: base64 } }, { text: USER_PROMPT }],
        }],
        config: {
          systemInstruction: SYSTEM_PROMPT,
          responseMimeType: "application/json",
          responseJsonSchema: geminiResponseSchema(),
          maxOutputTokens: 4096,
          ...(opts.thinkingLevel ? { thinkingConfig: { thinkingLevel: opts.thinkingLevel } } : {}),
        },
      });
      const meta = response.usageMetadata;
      // 생각 토큰도 출력 단가로 과금된다
      const usage: Usage = {
        inputTokens: meta?.promptTokenCount ?? 0,
        outputTokens: (meta?.candidatesTokenCount ?? 0) + (meta?.thoughtsTokenCount ?? 0),
      };
      const blocked = response.promptFeedback?.blockReason;
      if (blocked && blocked !== BlockedReason.BLOCKED_REASON_UNSPECIFIED) return { kind: "refused", usage };
      const finish = response.candidates?.[0]?.finishReason;
      if (finish && REFUSAL_FINISH.has(finish)) return { kind: "refused", usage };
      return validateOutput(response.text ?? null, usage);
    },
  };
}
