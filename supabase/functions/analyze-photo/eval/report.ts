// 평가 결과 집계와 마크다운 리포트 (순수 함수, report_test.ts 로 검증).
import type { Emotion } from "../analysis.ts";
import { costUsd, PRICES } from "./prices.ts";

/** 호출 1번의 기록 (results.jsonl 한 줄) */
export interface EvalRecord {
  photo: string;
  provider: string;
  model: string;
  run: number;
  /** ok: 스키마 통과 / refused: 거절 / invalid: 형식 오류 / error: API·네트워크 오류 */
  kind: "ok" | "refused" | "invalid" | "error";
  /** ok 이면서 강아지·고양이 얼굴이 보인다고 판단했는지 (false 면 앱에서는 NO_PET_FACE) */
  analyzable?: boolean;
  species?: string;
  primary?: Emotion;
  confidence?: number;
  scores?: Record<string, number>;
  cues?: string[];
  summary?: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  error?: string;
}

/** 사진별 정답. emotions 중 하나면 정답, noPet 이면 '분석 불가' 판정이 정답 */
export interface Label {
  emotions: Emotion[];
  noPet: boolean;
}

export const EMOTION_KO: Record<Emotion, string> = {
  HAPPY: "😊 행복",
  RELAXED: "😌 편안",
  EXCITED: "🤩 신남",
  CURIOUS: "🧐 궁금",
  SLEEPY: "😴 졸림",
  ANXIOUS: "😟 불안",
  ANNOYED: "😾 예민",
};

/** labels.csv 파싱. 형식: file,expected,note — expected 는 HAPPY 또는 HAPPY|EXCITED 또는 NO_PET (빈칸이면 정답 없음) */
export function parseLabels(csv: string, emotions: readonly string[]): Map<string, Label> {
  const labels = new Map<string, Label>();
  for (const line of csv.split(/\r?\n/).slice(1)) {
    const [file, expected = ""] = line.split(",").map((s) => s.trim());
    if (!file || !expected) continue;
    const parts = expected.toUpperCase().split("|").map((s) => s.trim()).filter(Boolean);
    const noPet = parts.includes("NO_PET");
    const valid = parts.filter((p) => emotions.includes(p)) as Emotion[];
    if (noPet || valid.length > 0) labels.set(file, { emotions: valid, noPet });
  }
  return labels;
}

export interface ModelSummary {
  key: string;
  calls: number;
  ok: number;
  notAnalyzable: number;
  refused: number;
  invalid: number;
  errors: number;
  /** 정답이 있는 호출 중 맞힌 비율 (정답 없으면 null) */
  accuracy: number | null;
  labeledCalls: number;
  /** 2번 이상 성공한 사진 중 모든 반복의 주 감정이 같은 비율 */
  consistency: number | null;
  consistencyPhotos: number;
  avgLatencyMs: number | null;
  avgInputTokens: number | null;
  avgOutputTokens: number | null;
  /** 성공 호출 1번당 평균 비용 (USD), 단가 모르면 null */
  avgCostUsd: number | null;
}

export const modelKey = (r: { provider: string; model: string }) => `${r.provider}:${r.model}`;

const avg = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

function isCorrect(r: EvalRecord, label: Label): boolean | null {
  if (r.kind === "error" || r.kind === "invalid") return null; // 정확도가 아니라 오류로 집계
  const judgedNoPet = r.kind === "refused" || !r.analyzable;
  if (label.noPet) return judgedNoPet;
  if (judgedNoPet) return false;
  return r.primary !== undefined && label.emotions.includes(r.primary);
}

export function summarize(records: EvalRecord[], labels: Map<string, Label>): ModelSummary[] {
  const byModel = new Map<string, EvalRecord[]>();
  for (const r of records) {
    const k = modelKey(r);
    byModel.set(k, [...(byModel.get(k) ?? []), r]);
  }
  return [...byModel.entries()].map(([key, rs]) => {
    const ok = rs.filter((r) => r.kind === "ok");
    const judged = rs
      .map((r) => {
        const label = labels.get(r.photo);
        return label ? isCorrect(r, label) : null;
      })
      .filter((c): c is boolean => c !== null);

    const primariesByPhoto = new Map<string, string[]>();
    for (const r of ok) {
      if (!r.analyzable || !r.primary) continue;
      primariesByPhoto.set(r.photo, [...(primariesByPhoto.get(r.photo) ?? []), r.primary]);
    }
    const repeated = [...primariesByPhoto.values()].filter((ps) => ps.length >= 2);
    const stable = repeated.filter((ps) => ps.every((p) => p === ps[0]));

    const costs = ok.map((r) => costUsd(r.model, r.inputTokens, r.outputTokens));
    return {
      key,
      calls: rs.length,
      ok: ok.length,
      notAnalyzable: ok.filter((r) => !r.analyzable).length,
      refused: rs.filter((r) => r.kind === "refused").length,
      invalid: rs.filter((r) => r.kind === "invalid").length,
      errors: rs.filter((r) => r.kind === "error").length,
      accuracy: judged.length ? judged.filter(Boolean).length / judged.length : null,
      labeledCalls: judged.length,
      consistency: repeated.length ? stable.length / repeated.length : null,
      consistencyPhotos: repeated.length,
      avgLatencyMs: avg(ok.map((r) => r.latencyMs)),
      avgInputTokens: avg(ok.map((r) => r.inputTokens)),
      avgOutputTokens: avg(ok.map((r) => r.outputTokens)),
      avgCostUsd: costs.length && costs.every((c) => c !== null) ? avg(costs as number[]) : null,
    };
  });
}

/** 모델 쌍마다, 둘 다 첫 실행에서 분석에 성공한 사진 중 주 감정이 같은 비율 */
export function pairwiseAgreement(records: EvalRecord[]): { a: string; b: string; agree: number; photos: number }[] {
  const first = new Map<string, Map<string, string>>(); // model → photo → primary
  for (const r of records) {
    if (r.run !== 1 || r.kind !== "ok" || !r.analyzable || !r.primary) continue;
    const k = modelKey(r);
    if (!first.has(k)) first.set(k, new Map());
    first.get(k)!.set(r.photo, r.primary);
  }
  const keys = [...first.keys()].sort();
  const out = [];
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const a = first.get(keys[i])!, b = first.get(keys[j])!;
      const shared = [...a.keys()].filter((p) => b.has(p));
      if (!shared.length) continue;
      const same = shared.filter((p) => a.get(p) === b.get(p)).length;
      out.push({ a: keys[i], b: keys[j], agree: same / shared.length, photos: shared.length });
    }
  }
  return out;
}

const pct = (x: number | null) => x === null ? "-" : `${Math.round(x * 100)}%`;
const num = (x: number | null, digits = 0) => x === null ? "-" : x.toFixed(digits);
const cell = (s: string) => s.replaceAll("|", "\\|").replaceAll("\n", " ");

export function renderMarkdown(
  records: EvalRecord[],
  labels: Map<string, Label>,
  opts: { krwPerUsd: number; monthlyPhotos: number; title: string },
): string {
  const summaries = summarize(records, labels);
  const lines: string[] = [`# ${opts.title}`, ""];

  lines.push(
    "## 모델별 요약",
    "",
    "| 모델 | 호출 | 성공 | 분석 불가 | 거절 | 형식 오류 | API 오류 | 정확도 | 일관성 | 평균 응답 | 입력/출력 토큰 | 1장 비용 | 월 비용 |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  );
  for (const s of summaries) {
    const krw = s.avgCostUsd === null ? null : s.avgCostUsd * opts.krwPerUsd;
    lines.push(
      `| ${s.key} | ${s.calls} | ${s.ok} | ${s.notAnalyzable} | ${s.refused} | ${s.invalid} | ${s.errors} | ` +
        `${pct(s.accuracy)} (${s.labeledCalls}) | ${pct(s.consistency)} (${s.consistencyPhotos}장) | ` +
        `${s.avgLatencyMs === null ? "-" : `${(s.avgLatencyMs / 1000).toFixed(1)}초`} | ` +
        `${num(s.avgInputTokens)}/${num(s.avgOutputTokens)} | ` +
        `${s.ok === 0 ? "-" : krw === null ? "가격 미등록" : `${krw.toFixed(1)}원 ($${s.avgCostUsd!.toFixed(4)})`} | ` +
        `${krw === null ? "-" : `${Math.round((krw * opts.monthlyPhotos) / 10000).toLocaleString()}만 원`} |`,
    );
  }
  const notes = [...new Set(summaries.map((s) => s.key.split(":")[1]))]
    .filter((m) => PRICES[m]?.note)
    .map((m) => `- ${m}: ${PRICES[m].note}`);
  lines.push(
    "",
    `- 정확도: labels.csv 정답과 주 감정이 맞은 비율 (괄호: 채점된 호출 수). 일관성: 같은 사진을 반복했을 때 주 감정이 모두 같은 비율.`,
    `- 비용: 성공 호출 평균, 1달러 = ${opts.krwPerUsd}원, 월 비용은 ${opts.monthlyPhotos.toLocaleString()}장 기준.`,
    ...notes,
    "",
  );

  const pairs = pairwiseAgreement(records);
  if (pairs.length) {
    lines.push("## 모델 간 일치율 (첫 실행 주 감정)", "", "| 모델 A | 모델 B | 일치 | 사진 수 |", "|---|---|---|---|");
    for (const p of pairs) lines.push(`| ${p.a} | ${p.b} | ${pct(p.agree)} | ${p.photos} |`);
    lines.push("");
  }

  const models = summaries.map((s) => s.key);
  const photos = [...new Set(records.map((r) => r.photo))].sort();
  lines.push(
    "## 사진별 결과 (첫 실행)",
    "",
    `| 사진 | 정답 | ${models.join(" | ")} |`,
    `|---|---|${models.map(() => "---").join("|")}|`,
  );
  for (const photo of photos) {
    const label = labels.get(photo);
    const expected = !label ? "" : label.noPet ? "NO_PET" : label.emotions.map((e) => EMOTION_KO[e]).join(", ");
    const cells = models.map((m) => {
      const r = records.find((x) => modelKey(x) === m && x.photo === photo && x.run === 1);
      if (!r) return "";
      if (r.kind === "error") return `⚠️ 오류: ${cell(r.error ?? "")}`;
      if (r.kind === "invalid") return `⚠️ 형식 오류`;
      if (r.kind === "refused") return "🚫 거절";
      if (!r.analyzable) return `분석 불가 (${r.species ?? "?"})`;
      const mark = label && !label.noPet ? (label.emotions.includes(r.primary!) ? "✅ " : "❌ ") : "";
      return `${mark}${EMOTION_KO[r.primary!]} ${pct(r.confidence ?? null)}<br>“${cell(r.summary ?? "")}”`;
    });
    lines.push(`| ${cell(photo)} | ${expected} | ${cells.join(" | ")} |`);
  }
  lines.push("");
  return lines.join("\n");
}
