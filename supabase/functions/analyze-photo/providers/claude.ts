// Claude provider. 배포 중인 analyze-photo 가 쓰는 호출과 같다 (index.ts 가 이 함수를 사용).
import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AnalysisSchema, SYSTEM_PROMPT, USER_PROMPT } from "../analysis.ts";
import { type Provider, type Usage, validateOutput } from "./types.ts";

export function createClaudeProvider(client: Anthropic, model: string): Provider {
  return {
    name: "claude",
    model,
    async analyze({ base64, mediaType }) {
      const response = await client.beta.messages.parse({
        model,
        // 안전 분류기가 거절하면 서버가 다른 모델로 자동 재시도
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        output_config: {
          effort: "low",
          format: betaZodOutputFormat(AnalysisSchema),
        },
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
            { type: "text", text: USER_PROMPT },
          ],
        }],
      });
      const usage: Usage = {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      };
      if (response.stop_reason === "refusal") return { kind: "refused", usage };
      return validateOutput(response.parsed_output ?? null, usage);
    },
  };
}
