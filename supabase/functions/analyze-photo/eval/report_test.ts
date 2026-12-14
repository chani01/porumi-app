import { assert, assertEquals } from "@std/assert";
import { EMOTIONS } from "../analysis.ts";
import { costUsd } from "./prices.ts";
import { type EvalRecord, pairwiseAgreement, parseLabels, renderMarkdown, summarize } from "./report.ts";

function rec(overrides: Partial<EvalRecord>): EvalRecord {
  return {
    photo: "a.jpg",
    provider: "claude",
    model: "claude-opus-5-5",
    run: 1,
    kind: "ok",
    analyzable: true,
    species: "DOG",
    primary: "HAPPY",
    confidence: 0.7,
    summary: "나 기분 최고야!",
    inputTokens: 3000,
    outputTokens: 1000,
    latencyMs: 2000,
    ...overrides,
  };
}

Deno.test("parseLabels: 여러 정답·NO_PET·빈칸·잘못된 감정 처리", () => {
  const labels = parseLabels(
    "file,expected,note\na.jpg,HAPPY|excited,\nb.jpg,NO_PET,\nc.jpg,,\nd.jpg,SAD,\n",
    EMOTIONS,
  );
  assertEquals(labels.get("a.jpg"), { emotions: ["HAPPY", "EXCITED"], noPet: false });
  assertEquals(labels.get("b.jpg"), { emotions: [], noPet: true });
  assertEquals(labels.has("c.jpg"), false);
  assertEquals(labels.has("d.jpg"), false);
});

Deno.test("costUsd: 단가표로 계산, 모르는 모델은 null", () => {
  assertEquals(costUsd("claude-opus-5-5", 3000, 1000), 0.032);
  assertEquals(costUsd("unknown-model", 1, 1), null);
});

Deno.test("summarize: 정확도·일관성·오류 집계", () => {
  const labels = parseLabels("file,expected\na.jpg,HAPPY\nb.jpg,NO_PET\n", EMOTIONS);
  const records = [
    rec({ photo: "a.jpg", run: 1, primary: "HAPPY" }),
    rec({ photo: "a.jpg", run: 2, primary: "EXCITED" }), // 오답 + 불일치
    rec({ photo: "b.jpg", run: 1, analyzable: false }), // NO_PET 정답
    rec({ photo: "b.jpg", run: 2, kind: "error", error: "500", analyzable: undefined }), // 채점 제외
    rec({ photo: "c.jpg", run: 1, primary: "SLEEPY" }),
    rec({ photo: "c.jpg", run: 2, primary: "SLEEPY" }),
  ];
  const [s] = summarize(records, labels);
  assertEquals(s.calls, 6);
  assertEquals(s.ok, 5);
  assertEquals(s.errors, 1);
  assertEquals(s.notAnalyzable, 1);
  assertEquals(s.labeledCalls, 3);
  assertEquals(s.accuracy, 2 / 3);
  assertEquals(s.consistencyPhotos, 2); // a, c (b 는 분석 가능 결과 1개뿐)
  assertEquals(s.consistency, 0.5);
  assertEquals(s.avgCostUsd, 0.032);
});

Deno.test("pairwiseAgreement: 두 모델 모두 성공한 사진만 비교", () => {
  const records = [
    rec({ photo: "a.jpg", primary: "HAPPY" }),
    rec({ photo: "b.jpg", primary: "SLEEPY" }),
    rec({ photo: "a.jpg", provider: "gemini", model: "g", primary: "HAPPY" }),
    rec({ photo: "b.jpg", provider: "gemini", model: "g", primary: "RELAXED" }),
    rec({ photo: "c.jpg", provider: "gemini", model: "g", primary: "RELAXED" }),
  ];
  assertEquals(pairwiseAgreement(records), [
    { a: "claude:claude-opus-5-5", b: "gemini:g", agree: 0.5, photos: 2 },
  ]);
});

Deno.test("renderMarkdown: 요약·사진별 표와 원화 비용이 들어감", () => {
  const md = renderMarkdown(
    [rec({}), rec({ provider: "openai", model: "gpt-6.2-sol", kind: "refused", analyzable: undefined })],
    parseLabels("file,expected\na.jpg,HAPPY\n", EMOTIONS),
    { krwPerUsd: 1000, monthlyPhotos: 30000, title: "t" },
  );
  assert(md.includes("| claude:claude-opus-5-5 |"));
  assert(md.includes("32.0원"));
  assert(md.includes("✅ 😊 행복 70%"));
  assert(md.includes("🚫 거절"));
  assert(!md.includes("가격 미등록")); // 성공 호출이 없으면 비용은 "-"
});
