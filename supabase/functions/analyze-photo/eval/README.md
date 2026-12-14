# 사진 분석 AI 비교 평가

같은 사진 세트를 Claude·Gemini·OpenAI 에 **배포 중인 analyze-photo 와 같은 프롬프트·스키마**로 보내고,
정확도·일관성·응답 시간·토큰·비용을 비교한다. 로컬 전용이고 DB·Storage 는 건드리지 않는다
(`index.ts` 가 import 하지 않으므로 배포에도 포함되지 않음).

## 준비

1. **사진 폴더**: 강아지·고양이 사진 20~50장 (jpg/png/heic/webp). 펫이 없는 사진 몇 장을 섞으면 '분석 불가' 판정도 볼 수 있다.
   macOS `sips` 로 앱 업로드와 같은 JPEG·긴 변 1280px 로 바꿔 `build/eval/cache/` 에 캐시한다.
2. **정답 (선택)**: 정확도를 보려면 정답 파일을 만든다.
   ```bash
   deno run -A eval/run.ts ~/Pictures/porumi-eval --init-labels
   ```
   생성된 `labels.csv` 의 `expected` 칸에 `HAPPY` / `RELAXED` / `EXCITED` / `CURIOUS` / `SLEEPY` / `ANXIOUS` / `ANNOYED` 를 적는다.
   애매하면 `HAPPY|EXCITED` 처럼 여러 개, 펫이 없으면 `NO_PET`, 모르겠으면 빈칸(채점 제외).
3. **API 키**: 환경변수 또는 `supabase/functions/.env` (gitignore 됨)
   ```
   ANTHROPIC_API_KEY=...
   GEMINI_API_KEY=...      # 유료 구간 키만 — 무료 구간 데이터는 Google 제품 개선에 쓰일 수 있음
   OPENAI_API_KEY=...
   ```
   키가 없는 회사는 건너뛴다.

## 실행

`supabase/functions/analyze-photo` 에서:

```bash
# 기본: claude-opus-5-5 · gemini-4-hydrogen · gpt-6.2-sol, 사진마다 2번
deno run -A eval/run.ts ~/Pictures/porumi-eval

# 모델 지정 (provider:model, 쉼표 구분) — 저가 모델 비교
deno run -A eval/run.ts ~/Pictures/porumi-eval \
  --models=claude:claude-haiku-5-5,gemini:gemini-3.8-flash,openai:gpt-6-luna

# 사진 크기를 줄였을 때 품질·비용 비교
deno run -A eval/run.ts ~/Pictures/porumi-eval --size=768

# 먼저 몇 장만 시험
deno run -A eval/run.ts ~/Pictures/porumi-eval --limit=3 --repeat=1
```

그 밖의 옵션: `--concurrency=4`, `--krw=1330`, `--monthly=30000`, `--gemini-thinking=LOW|MINIMAL|...|default`,
`--openai-reasoning=low|none|...|default`, `--report=<결과 폴더>` (API 호출 없이 리포트만 다시 생성, 라벨을 고친 뒤 유용).

## 결과

`build/eval/<시각>/` 에 저장된다.

- `results.jsonl` — 호출마다 한 줄 (감정·점수·근거·한마디·토큰·응답 시간·오류)
- `report.md` — 모델별 요약, 모델 간 일치율, 사진별 결과 표 (한마디 포함)

보는 법:

| 항목 | 뜻 |
|---|---|
| 정확도 | `labels.csv` 정답과 주 감정이 맞은 비율. 사진 한 장으로 감정을 정하기 어려워 사람끼리도 갈리므로 절대값보다 모델 간 차이를 본다 |
| 일관성 | 같은 사진을 반복했을 때 주 감정이 매번 같은 비율 (`--repeat` 2 이상) |
| 모델 간 일치율 | 정답이 없어도 볼 수 있는 지표. 모두 다르게 답하는 사진은 원래 애매한 사진일 가능성이 크다 |
| 1장 비용 / 월 비용 | 실측 토큰 × `prices.ts` 단가. **단가는 2026-12-14 기준이라 바뀌었을 수 있다** |

## 비용

호출 수 = 사진 × 모델 × 반복. 기본 설정으로 30장이면 180번, 약 5천 원 안팎 (장당 Opus 44원·hydrogen 16원·gpt-6.2-sol 23원 추정).
`--limit=3 --repeat=1` 로 먼저 모델 이름·키가 맞는지 확인하는 것을 권한다 (모델 이름이 틀리면 404 오류로 표시됨).
