// 사진 분석 AI 비교 평가 (로컬 전용, 배포되지 않음).
// 같은 사진 세트를 Claude·Gemini·OpenAI 에 배포 중인 것과 같은 프롬프트·스키마로 보내고
// 정확도·일관성·응답 시간·토큰·비용을 리포트로 만든다. DB·Storage 는 건드리지 않는다.
//
// 사용법은 eval/README.md 참고:
//   deno run -A eval/run.ts <사진 폴더> [--models=...] [--repeat=2] [--size=1280]

import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import OpenAI from "openai";
import { EMOTIONS, isAnalyzable, MODEL, normalizeScores, toBase64 } from "../analysis.ts";
import { createClaudeProvider } from "../providers/claude.ts";
import { createGeminiProvider } from "../providers/gemini.ts";
import { createOpenAIProvider, type OpenAIReasoningEffort } from "../providers/openai.ts";
import type { Provider, ProviderName } from "../providers/types.ts";
import { type EvalRecord, type Label, parseLabels, renderMarkdown, summarize } from "./report.ts";

const DEFAULT_MODELS = `claude:${MODEL},gemini:gemini-4-hydrogen,openai:gpt-6.2-sol`;
const PHOTO_EXT = /\.(jpe?g|png|heic|heif|webp)$/i;
const KEY_ENV: Record<ProviderName, string> = {
  claude: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
  openai: "OPENAI_API_KEY",
};
const TIMEOUT_MS = 60_000;

const FUNCTION_DIR = new URL("../", import.meta.url);
const REPO_ROOT = new URL("../../../../", import.meta.url);

function parseArgs(argv: string[]) {
  const flags: Record<string, string> = {};
  const positional: string[] = [];
  for (const a of argv) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (m) flags[m[1]] = m[2] ?? "true";
    else positional.push(a);
  }
  return { flags, positional };
}

function usage(): never {
  console.log(`사용법: deno run -A eval/run.ts <사진 폴더> [옵션]
  --models=claude:${MODEL},gemini:gemini-4-hydrogen,openai:gpt-6.2-sol   비교할 모델 (provider:model, 쉼표 구분)
  --repeat=2              사진마다 반복 횟수 (2 이상이면 일관성 측정)
  --size=1280             긴 변 픽셀 (앱 업로드와 같은 1280 이 기본, 768 등으로 비용 실험)
  --concurrency=4         동시 호출 수
  --limit=N               사진 N장만
  --krw=1330              환율 (원/달러)
  --monthly=30000         월 비용 계산 기준 장수
  --gemini-thinking=LOW   Gemini 생각 수준 (MINIMAL|LOW|MEDIUM|HIGH|default)
  --openai-reasoning=low  OpenAI reasoning effort (none|minimal|low|medium|high|default)
  --init-labels           사진 폴더에 labels.csv 템플릿만 만들고 끝냄
  --report=<결과 폴더>     API 호출 없이 기존 results.jsonl 로 리포트만 다시 만듦
API 키: 환경변수 ANTHROPIC_API_KEY / GEMINI_API_KEY / OPENAI_API_KEY 또는 supabase/functions/.env`);
  Deno.exit(1);
}

/** supabase/functions/.env (gitignore 됨) 의 KEY=VALUE 를 환경변수에 없을 때만 채운다 */
async function loadDotEnv() {
  try {
    const text = await Deno.readTextFile(new URL("../.env", FUNCTION_DIR));
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !Deno.env.get(m[1])) Deno.env.set(m[1], m[2].replace(/^["']|["']$/g, ""));
    }
  } catch { /* 파일 없음 */ }
}

function buildProvider(name: ProviderName, model: string, flags: Record<string, string>): Provider {
  const key = Deno.env.get(KEY_ENV[name])!;
  if (name === "claude") return createClaudeProvider(new Anthropic({ apiKey: key, timeout: TIMEOUT_MS }), model);
  if (name === "gemini") {
    const level = (flags["gemini-thinking"] ?? "LOW").toUpperCase();
    return createGeminiProvider(
      new GoogleGenAI({ apiKey: key, httpOptions: { timeout: TIMEOUT_MS } }),
      model,
      { thinkingLevel: level === "DEFAULT" ? undefined : level as ThinkingLevel },
    );
  }
  const effort = (flags["openai-reasoning"] ?? "low").toLowerCase();
  return createOpenAIProvider(
    new OpenAI({ apiKey: key, timeout: TIMEOUT_MS }),
    model,
    { reasoningEffort: effort === "default" ? undefined : effort as OpenAIReasoningEffort },
  );
}

/** macOS sips 로 앱 업로드와 비슷하게 JPEG·긴 변 size px 로 변환해 캐시에 둔다 */
async function preparePhoto(src: string, name: string, size: number, cacheDir: string): Promise<Uint8Array> {
  const out = `${cacheDir}/${name.replace(PHOTO_EXT, "")}.jpg`;
  try {
    return await Deno.readFile(out);
  } catch { /* 캐시 없음 */ }
  const cmd = new Deno.Command("sips", {
    args: ["-s", "format", "jpeg", "-s", "formatOptions", "85", "-Z", String(size), src, "--out", out],
    stdout: "null",
    stderr: "piped",
  });
  const res = await cmd.output().catch(() => {
    throw new Error("sips 를 실행할 수 없어요 (macOS 에서 실행해 주세요)");
  });
  if (!res.success) throw new Error(`${name} 변환 실패: ${new TextDecoder().decode(res.stderr).trim()}`);
  return await Deno.readFile(out);
}

async function pool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  });
  await Promise.all(workers);
}

function errorText(e: unknown): string {
  if (e instanceof Error) {
    const status = (e as { status?: number }).status;
    return `${status ? `${status} ` : ""}${e.message}`.slice(0, 200);
  }
  return String(e).slice(0, 200);
}

async function readLabels(dir: string): Promise<Map<string, Label>> {
  try {
    return parseLabels(await Deno.readTextFile(`${dir}/labels.csv`), EMOTIONS);
  } catch {
    return new Map();
  }
}

async function writeReport(outDir: string, records: EvalRecord[], labels: Map<string, Label>, flags: Record<string, string>) {
  const md = renderMarkdown(records, labels, {
    krwPerUsd: Number(flags.krw ?? 1330),
    monthlyPhotos: Number(flags.monthly ?? 30000),
    title: `사진 분석 AI 비교 (${outDir.split("/").pop()})`,
  });
  await Deno.writeTextFile(`${outDir}/report.md`, md);
  console.log("\n모델별 요약");
  console.table(summarize(records, labels).map((s) => ({
    모델: s.key,
    성공: `${s.ok}/${s.calls}`,
    거절: s.refused,
    오류: s.invalid + s.errors,
    정확도: s.accuracy === null ? "-" : `${Math.round(s.accuracy * 100)}%`,
    일관성: s.consistency === null ? "-" : `${Math.round(s.consistency * 100)}%`,
    응답초: s.avgLatencyMs === null ? "-" : (s.avgLatencyMs / 1000).toFixed(1),
    "1장(원)": s.avgCostUsd === null ? "-" : (s.avgCostUsd * Number(flags.krw ?? 1330)).toFixed(1),
  })));
  console.log(`리포트: ${outDir}/report.md`);
}

async function main() {
  const { flags, positional } = parseArgs(Deno.args);

  if (flags.report) {
    const dir = flags.report.replace(/\/$/, "");
    const text = await Deno.readTextFile(`${dir}/results.jsonl`);
    const records = text.split("\n").filter(Boolean).map((l) => JSON.parse(l) as EvalRecord);
    const photoDir = flags.labels ?? (await Deno.readTextFile(`${dir}/photo-dir.txt`).catch(() => "")).trim();
    await writeReport(dir, records, photoDir ? await readLabels(photoDir) : new Map(), flags);
    return;
  }

  const photoDir = positional[0]?.replace(/\/$/, "");
  if (!photoDir) usage();
  const photos = [...Deno.readDirSync(photoDir)]
    .filter((e) => e.isFile && PHOTO_EXT.test(e.name))
    .map((e) => e.name)
    .sort()
    .slice(0, flags.limit ? Number(flags.limit) : undefined);
  if (!photos.length) {
    console.error(`${photoDir} 에 사진(jpg/png/heic/webp)이 없어요.`);
    Deno.exit(1);
  }

  if (flags["init-labels"]) {
    const path = `${photoDir}/labels.csv`;
    try {
      await Deno.stat(path);
      console.error(`${path} 가 이미 있어요. 지우고 다시 실행하거나 직접 고쳐 주세요.`);
      Deno.exit(1);
    } catch { /* 없음 → 생성 */ }
    const rows = ["file,expected,note", ...photos.map((p) => `${p},,`)];
    await Deno.writeTextFile(path, rows.join("\n") + "\n");
    console.log(`${path} 를 만들었어요. expected 칸에 ${EMOTIONS.join(" / ")} (여러 개는 HAPPY|EXCITED, 펫 없음은 NO_PET) 를 적어 주세요.`);
    return;
  }

  await loadDotEnv();
  const repeat = Math.max(1, Number(flags.repeat ?? 2));
  const size = Number(flags.size ?? 1280);
  const providers: Provider[] = [];
  for (const spec of (flags.models ?? DEFAULT_MODELS).split(",").map((s) => s.trim()).filter(Boolean)) {
    const [name, model] = spec.split(":") as [ProviderName, string];
    if (!(name in KEY_ENV) || !model) {
      console.error(`모델 형식이 잘못됐어요: ${spec} (예: gemini:gemini-4-hydrogen)`);
      Deno.exit(1);
    }
    if (!Deno.env.get(KEY_ENV[name])) {
      console.warn(`⚠️  ${KEY_ENV[name]} 가 없어 ${spec} 를 건너뛰어요.`);
      continue;
    }
    providers.push(buildProvider(name, model, flags));
  }
  if (!providers.length) {
    console.error("사용할 수 있는 모델이 없어요. API 키를 설정해 주세요.");
    Deno.exit(1);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = decodeURIComponent(new URL(`build/eval/${stamp}`, REPO_ROOT).pathname);
  const cacheDir = decodeURIComponent(new URL(`build/eval/cache/${size}`, REPO_ROOT).pathname);
  await Deno.mkdir(outDir, { recursive: true });
  await Deno.mkdir(cacheDir, { recursive: true });
  await Deno.writeTextFile(`${outDir}/photo-dir.txt`, photoDir);

  const images = new Map<string, string>();
  for (const p of photos) images.set(p, toBase64(await preparePhoto(`${photoDir}/${p}`, p, size, cacheDir)));

  const tasks = photos.flatMap((photo) =>
    providers.flatMap((provider) => Array.from({ length: repeat }, (_, i) => ({ photo, provider, run: i + 1 })))
  );
  console.log(
    `사진 ${photos.length}장 × 모델 ${providers.length}개 × ${repeat}회 = ${tasks.length}번 호출 (긴 변 ${size}px)`,
  );

  const records: EvalRecord[] = [];
  const resultsFile = await Deno.open(`${outDir}/results.jsonl`, { create: true, append: true });
  const enc = new TextEncoder();
  let done = 0;
  await pool(tasks, Number(flags.concurrency ?? 4), async ({ photo, provider, run }) => {
    const started = performance.now();
    let rec: EvalRecord;
    try {
      const outcome = await provider.analyze({ base64: images.get(photo)!, mediaType: "image/jpeg" });
      const base = {
        photo,
        provider: provider.name,
        model: provider.model,
        run,
        inputTokens: outcome.usage.inputTokens,
        outputTokens: outcome.usage.outputTokens,
        latencyMs: Math.round(performance.now() - started),
      };
      if (outcome.kind === "ok") {
        const o = outcome.output;
        const scores = normalizeScores(o.scores);
        rec = {
          ...base,
          kind: "ok",
          analyzable: isAnalyzable(o),
          species: o.species,
          primary: o.primary_emotion,
          confidence: scores[o.primary_emotion] ?? 0,
          scores,
          cues: o.cues,
          summary: o.summary,
        };
      } else if (outcome.kind === "refused") {
        rec = { ...base, kind: "refused" };
      } else {
        rec = { ...base, kind: "invalid", error: outcome.detail };
      }
    } catch (e) {
      rec = {
        photo,
        provider: provider.name,
        model: provider.model,
        run,
        kind: "error",
        inputTokens: 0,
        outputTokens: 0,
        latencyMs: Math.round(performance.now() - started),
        error: errorText(e),
      };
    }
    records.push(rec);
    await resultsFile.write(enc.encode(JSON.stringify(rec) + "\n"));
    done++;
    const tag = rec.kind === "ok" ? (rec.analyzable ? rec.primary : "분석 불가") : rec.kind;
    console.log(`[${done}/${tasks.length}] ${provider.model} ${photo} #${run} → ${tag}${rec.error ? ` (${rec.error})` : ""}`);
  });
  resultsFile.close();

  await writeReport(outDir, records, await readLabels(photoDir), flags);
}

if (import.meta.main) await main();
