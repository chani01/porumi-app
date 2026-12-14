// 평가 리포트용 모델 단가 (USD / 100만 토큰). 2026-12-14 각 회사 공식 가격 페이지 기준.
// 가격은 자주 바뀐다 — 리포트를 의사결정에 쓰기 전에 다시 확인할 것.
//   Claude  https://platform.claude.com/docs/en/about-claude/pricing
//   Gemini  https://aistudio.google.com/docs/pricing  (출력 단가에 생각 토큰 포함)
//   OpenAI  https://developers.openai.com/api/docs/pricing

export interface Price {
  input: number;
  output: number;
  note?: string;
}

export const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "gemini-4-carbon": { input: 4, output: 20 },
  "gemini-4-neon": { input: 3, output: 15 },
  "gemini-4-hydrogen": { input: 1.5, output: 7.5 },
  "gemini-3.8-flash": { input: 0.75, output: 3.75, note: "2027-01-01 부터 $1.50/$7.50" },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gpt-5.6-sol": { input: 5, output: 30 },
  "gpt-6.2-sol": { input: 2, output: 10 },
  "gpt-6.1-terra": { input: 1, output: 5 },
  "gpt-6-luna": { input: 0.1, output: 0.5 },
};

/** 한 번 호출 비용 (USD). 단가를 모르면 null */
export function costUsd(model: string, inputTokens: number, outputTokens: number): number | null {
  const p = PRICES[model];
  if (!p) return null;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}
