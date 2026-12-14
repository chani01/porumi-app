// 사진 분석 AI(Claude·Gemini·OpenAI) 공통 인터페이스.
// 각 provider 는 analysis.ts 의 SYSTEM_PROMPT·USER_PROMPT·AnalysisSchema 를 그대로 쓰고,
// 결과를 같은 모양(ProviderOutcome)으로 돌려준다. 네트워크·API 오류는 SDK 오류 그대로 throw 한다.

import { type AnalysisOutput, AnalysisSchema } from "../analysis.ts";

export type ProviderName = "claude" | "gemini" | "openai";

export interface ImageInput {
  base64: string;
  mediaType: "image/png" | "image/jpeg";
}

/** 과금 기준 토큰 수. outputTokens 에는 생각(thinking/reasoning) 토큰도 포함한다 */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export type ProviderOutcome =
  /** 스키마 검증을 통과한 결과 */
  | { kind: "ok"; output: AnalysisOutput; usage: Usage }
  /** 안전 정책 등으로 AI 가 답을 거절함 — 다른 회사로 재전송하지 않는다 */
  | { kind: "refused"; usage: Usage }
  /** 답은 왔지만 형식이 스키마와 맞지 않음 */
  | { kind: "invalid"; usage: Usage; detail: string };

export interface Provider {
  name: ProviderName;
  model: string;
  analyze(image: ImageInput): Promise<ProviderOutcome>;
}

export const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0 };

/** JSON 문자열(또는 이미 파싱된 값)을 AnalysisSchema 로 검증 */
export function validateOutput(raw: unknown, usage: Usage): ProviderOutcome {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { kind: "invalid", usage, detail: "JSON 파싱 실패" };
    }
  }
  if (value === null || value === undefined) return { kind: "invalid", usage, detail: "응답이 비어 있음" };
  const parsed = AnalysisSchema.safeParse(value);
  if (!parsed.success) return { kind: "invalid", usage, detail: parsed.error.message.slice(0, 300) };
  return { kind: "ok", output: parsed.data, usage };
}
