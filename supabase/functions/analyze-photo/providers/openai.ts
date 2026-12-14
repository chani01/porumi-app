// OpenAI provider (Responses API + 구조화 출력).
import type OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { AnalysisSchema, SYSTEM_PROMPT, USER_PROMPT } from "../analysis.ts";
import { type Provider, type Usage, validateOutput } from "./types.ts";

export type OpenAIReasoningEffort = "none" | "minimal" | "low" | "medium" | "high";

export function createOpenAIProvider(
  client: OpenAI,
  model: string,
  opts: { reasoningEffort?: OpenAIReasoningEffort } = {},
): Provider {
  return {
    name: "openai",
    model,
    async analyze({ base64, mediaType }) {
      const response = await client.responses.parse({
        model,
        instructions: SYSTEM_PROMPT,
        input: [{
          role: "user",
          content: [
            { type: "input_image", image_url: `data:${mediaType};base64,${base64}`, detail: "auto" },
            { type: "input_text", text: USER_PROMPT },
          ],
        }],
        text: { format: zodTextFormat(AnalysisSchema, "pet_expression") },
        max_output_tokens: 4096,
        ...(opts.reasoningEffort ? { reasoning: { effort: opts.reasoningEffort } } : {}),
      });
      // output_tokens 에 reasoning 토큰이 포함된다
      const usage: Usage = {
        inputTokens: response.usage?.input_tokens ?? 0,
        outputTokens: response.usage?.output_tokens ?? 0,
      };
      const refused = response.output.some((item) =>
        item.type === "message" && item.content.some((c) => c.type === "refusal")
      );
      if (refused) return { kind: "refused", usage };
      return validateOutput(response.output_parsed ?? null, usage);
    },
  };
}
