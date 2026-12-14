// analyze-photo: 업로드된 반려동물 사진의 표정을 Claude 로 분석하고 analyses 테이블에 저장한다.
//
// 이 파일은 실제 의존성(Supabase 클라이언트, Anthropic SDK)을 연결하는 진입점이다.
//   analysis.ts  출력 스키마·프롬프트·순수 함수
//   handler.ts   HTTP 처리와 상태 코드 계약 (handler_test.ts 로 검증)
//   providers/   AI 회사별 호출 (지금 배포는 Claude 만 사용, eval/ 이 세 회사를 비교)
//
// 필요 secret: ANTHROPIC_API_KEY  (supabase secrets set ANTHROPIC_API_KEY=...)

import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
import { BUCKET, MODEL } from "./analysis.ts";
import { createHandler } from "./handler.ts";
import { createClaudeProvider } from "./providers/claude.ts";

const claude = createClaudeProvider(new Anthropic(), MODEL); // ANTHROPIC_API_KEY 환경변수 사용

Deno.serve(createHandler({
  forUser(authHeader) {
    // 사용자 JWT 로 동작하는 클라이언트 → Storage/DB 모두 RLS 가 그대로 적용된다
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    return {
      async getUserId(token) {
        const { data, error } = await supabase.auth.getUser(token);
        return error || !data.user ? null : data.user.id;
      },
      async download(path) {
        const { data, error } = await supabase.storage.from(BUCKET).download(path);
        if (error || !data) return null;
        return { bytes: new Uint8Array(await data.arrayBuffer()), type: data.type };
      },
      async remove(path) {
        await supabase.storage.from(BUCKET).remove([path]);
      },
      async isReferenced(path) {
        const { data, error } = await supabase.from("analyses").select("id").eq("image_path", path).limit(1);
        // 확인에 실패하면 지우지 않는 쪽으로 (고아 파일은 탈퇴 시 정리됨)
        return error ? true : (data?.length ?? 0) > 0;
      },
      async insert(row) {
        const { data, error } = await supabase.from("analyses").insert(row).select().single();
        return error ? { error } : { row: data };
      },
    };
  },

  async analyze(image) {
    const outcome = await claude.analyze(image);
    if (outcome.kind === "refused") return { refused: true };
    if (outcome.kind === "invalid") console.error("analysis output invalid:", outcome.detail);
    return { refused: false, output: outcome.kind === "ok" ? outcome.output : null };
  },
}));
