// 월 AI 비용 상한: 1건 최대 비용 상수가 실제 요청 상한을 덮는지, 화면이 off·unavailable·month_full을 나눠 보이는지 본다.
// 합계·동시성·송신 직전 판정은 tests/db/story-jobs.test.ts가 실제 DB로 확인한다.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { generateClaudePhotoStory } from "@/server/stories/claude";
import { STORY_CALL_MAX_MICRO_USD, STORY_CALL_MAX_OUTPUT_TOKENS, STORY_PROMPT_MAX_BYTES } from "@/server/stories/jobs.pg";
import { STORY_INPUT_MAX_BYTES, STORY_MONTHLY_BUDGET_MICRO_USD, STORY_PHOTO_MAX, type StoryDay, type StoryGenerationView } from "@/shared/stories";
import { DailyStory } from "@/ui/d/DailyStory";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

describe("the per-call cost ceiling", () => {
  it("covers the largest request claude-core can send", async () => {
    let sent: { max_tokens: number; system: string; messages: { content: { type: string; text?: string }[] }[] } | undefined;
    const moments = Array.from({ length: STORY_PHOTO_MAX }, () => ({ time: "23:59", text: "가", photo: { mediaType: "image/jpeg" as const, data: "/9j/" } }));
    await generateClaudePhotoStory({ apiKey: "ci-only-budget-key", model: "claude-sonnet-5-5" }, { date: "2026-12-23", moments }, {
      fetch: async (_url, init) => { sent = JSON.parse(String(init?.body)); return new Response(null, { status: 500 }); },
    });
    const texts = sent!.messages[0]!.content.flatMap((b) => (b.type === "text" ? [b.text!] : []));
    // 첫 text의 JSON 자료는 STORY_INPUT_MAX_BYTES로 따로 센다. 나머지 고정 문장 전체가 지시문 상한 안이어야 한다.
    const fixed = [sent!.system, texts[0]!.slice(0, texts[0]!.indexOf("{")), ...texts.slice(1)].join("\n");
    expect(new TextEncoder().encode(fixed).byteLength).toBeLessThan(STORY_PROMPT_MAX_BYTES);
    expect(sent!.max_tokens).toBe(STORY_CALL_MAX_OUTPUT_TOKENS);
  });

  it("is an integer number of micro dollars: (48 KiB + 8 KiB + 30 × 19²) × 2 + 2048 × 10", () => {
    expect(STORY_CALL_MAX_MICRO_USD).toBe((STORY_INPUT_MAX_BYTES + 8192 + 30 * 361) * 2 + 20_480);
    expect(STORY_CALL_MAX_MICRO_USD).toBe(156_828);
    expect(STORY_MONTHLY_BUDGET_MICRO_USD).toBe(50_000_000);
  });
});

describe("DailyStory generation guidance", () => {
  const none: StoryDay = { date: "2026-12-23", inputRevision: "a".repeat(64), story: null, state: "none", generation: "unavailable" };
  const html = (generation: StoryGenerationView | null, data = none) => renderToStaticMarkup(createElement(DailyStory, {
    date: data.date, data, reflectionTime: "20:00", hasMoments: true, generation, requestAction: () => undefined,
  }));
  const OFF = "AI 하루 이야기를 켜면 남긴 조각으로 하루를 글로 정리해 줘요.";
  const NOT_READY = "아직 준비 중이에요";
  const FULL = "이번 달 AI 이야기는 모두 사용했어요. 다음 달 1일부터 다시 만들 수 있어요. 기록은 계속 남길 수 있어요.";

  it("invites a new user to turn it on, and says not ready only when it is unavailable", () => {
    const off = html({ state: "off", manualEnabled: false, autoEnabled: false });
    expect(off).toContain(OFF);
    expect(off).toContain('href="/settings#story-ai"');
    expect(off).not.toContain(NOT_READY);
    for (const generation of [null, { state: "unavailable" } as const]) {
      expect(html(generation)).toContain(NOT_READY);
      expect(html(generation)).not.toContain(OFF);
    }
    expect(html({ state: "off", manualEnabled: false, autoEnabled: true }), "auto-only is already on").not.toContain(OFF);
  });

  it("shows the monthly limit as guidance: no button and no failure text", () => {
    const full = html({ state: "month_full" });
    expect(full).toContain(FULL);
    expect(full).not.toContain("<button");
    expect(full).not.toMatch(/만들지 못했어요|오늘은 더/);
  });

  it("says an AI story was written from memos and photos", () => {
    const story = { id: "0190f0a0-0000-7000-8000-00000000a201", version: 1, body: "합성 이야기", createdAt: "2026-12-23T11:03:00.000Z" };
    expect(html({ state: "ready", autoEnabled: false }, { ...none, story, state: "current" })).toContain("AI가 이날 남긴 조각(메모·사진)으로 쓴 글이에요.");
  });
});
